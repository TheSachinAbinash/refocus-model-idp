"""Isolated hardware QA provisioning and fixture-only transport rehearsal.

All databases/credentials/reports live under a new .local/qa/hardware-* directory.
Software checks run in a disposable SQLite backup, never the board's live database.
"""
import argparse
from copy import deepcopy
from datetime import datetime, timezone
import hashlib
import json
from pathlib import Path
import re
import sqlite3
import time
from urllib.parse import urlsplit
from uuid import uuid4

from .cli import provision_device, seed_demo
from .config import ROOT, Settings
from .database import Database
from .main import create_app


KIND = 'refocus-hardware-integration-qa-v1'
PORT = 8002
POLICY = 'person035-055-speech023-043-v1'
MANUAL_CHECKS = (
    'hardware_profile_and_build', 'bundle_hash_and_board_fixture_comparison',
    'real_camera_decode_resize_and_audio_capture', 'flash_ram_arena_and_latency',
    'physical_button_and_independent_findings', 'patient_android_remote_check',
    'command_ack_retry_without_duplicate_execution', 'wifi_disconnect_pending_result_and_reconnect',
    'boot_identity_and_persistent_upload_queue', 'unavailable_sensors_and_uncertainty',
    'real_device_log_upload_retry_conflict_and_assigned_reads',
)


def read_json(path):
    return json.loads(Path(path).read_text(encoding='utf-8'))


def fresh_json(path, value):
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open('x', encoding='utf-8') as stream:
        json.dump(value, stream, indent=2, allow_nan=False)
        stream.write('\n')


def specification_digest(value):
    return hashlib.sha256(json.dumps(value,sort_keys=True,separators=(',',':'),allow_nan=False).encode()).hexdigest()


def fingerprint(path):
    """Read-only logical digest; never initialize another database."""
    path = Path(path)
    if not path.exists():
        return {'exists': False}
    with sqlite3.connect(path.resolve().as_uri()+'?mode=ro', uri=True) as con:
        result = {}
        for name, in con.execute("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name"):
            rows = con.execute('SELECT * FROM "'+name.replace('"','""')+'" ORDER BY rowid').fetchall()
            result[name] = {'rows': len(rows), 'sha256': hashlib.sha256(json.dumps(rows, ensure_ascii=False, separators=(',',':')).encode()).hexdigest()}
    return {'exists': True, 'tables': result}


def load_run(run):
    if Path(run).is_symlink():
        raise ValueError('QA run must not be a directory symlink.')
    run = Path(run).resolve()
    if not run.name.startswith('hardware-'):
        raise ValueError('Select a prepared hardware-* QA run directory.')
    meta = read_json(run/'run.json')
    if meta.get('kind') != KIND or meta.get('run_id') != run.name:
        raise ValueError('Directory is not a matching hardware QA run.')
    if type(meta.get('port')) is not int or not 1024 <= meta['port'] <= 65535:
        raise ValueError('Invalid QA server port in run metadata.')
    for name in ('qa.sqlite3','credentials.private.json','hardware-device.private.json','model-identities.json'):
        path = run/name
        if not path.is_file() or path.is_symlink() or not path.resolve().is_relative_to(run):
            raise ValueError('QA database/credential path is missing or escapes the run.')
    if specification_digest(read_json(run/'model-identities.json')) != meta.get('frozen_spec_sha256'):
        raise ValueError('Frozen model specification changed after QA preparation.')
    database = Database(run/'qa.sqlite3')
    fixture = read_json(run/'credentials.private.json')['device']
    hardware = read_json(run/'hardware-device.private.json')
    # Check actual provisioned scope, not just labels inside credential files.
    for credential, expected_id, expected_fixture in ((fixture, 'fixture-001', 1), (hardware, meta['hardware_device_id'], 0)):
        device = database.device_for_token(credential['token'])
        if (credential.get('device_id') != expected_id or credential.get('data_source') != ('fixture' if expected_fixture else 'hardware') or
                device is None or device['id'] != expected_id or device['patient_id'] != 'patient-a' or device['is_fixture'] != expected_fixture):
            raise ValueError('QA credential does not match its intended fixture/hardware device scope.')
    return run, meta, database, fixture, hardware


def prepare(root=ROOT, port=PORT):
    root = Path(root).resolve()
    if type(port) is not int or not 1024 <= port <= 65535:
        raise ValueError('Choose a nonprivileged server port.')
    qa = root/'.local/qa'
    protected = [root/'.local/refocus.sqlite3', *sorted(qa.glob('*/*.sqlite3'))]
    before = {str(p.relative_to(root)):fingerprint(p) for p in protected}
    run = qa/('hardware-'+uuid4().hex[:12])
    run.mkdir(parents=True, exist_ok=False)
    fresh_json(run/'protected-before.json', before)
    database = Database(run/'qa.sqlite3')
    database.initialize()
    seed_demo(database, run/'credentials.private.json')
    with database.connect() as con:
        for uid, name in [('patient-a','QA Hardware Patient A'), ('patient-b','QA Unassigned Patient B'),
                          ('clinician-a','QA Hardware Clinician'), ('caregiver-a','QA Hardware Caregiver')]:
            con.execute('UPDATE users SET name=? WHERE id=?', (name,uid))
    device_id = 'hardware-qa-'+run.name.removeprefix('hardware-')
    provision_device(database, device_id, 'patient-a', run/'hardware-device.private.json')
    frozen_spec = read_json(ROOT/'ml/frozen-models.json')
    frozen = frozen_spec['models']
    meta = {'kind':KIND, 'schema_version':1, 'run_id':run.name, 'port':port, 'patient_id':'patient-a',
            'hardware_device_id':device_id, 'fixture_device_id':'fixture-001',
            'created_at_utc':datetime.now(timezone.utc).isoformat(),
            'model_versions':{k:v['version'] for k,v in frozen.items()}, 'policy_version':POLICY,
            'frozen_spec_sha256':specification_digest(frozen_spec),
            'scope':'isolated QA; software tests use fixture credentials only; physical acceptance pending'}
    fresh_json(run/'run.json',meta)
    fresh_json(run/'hardware-acceptance.json', {'run_id':run.name,'evidence_kind':'manual_physical_hardware_acceptance',
        'status':'not_run','checks':[{'id':item,'status':'not_run','evidence':[],'notes':''} for item in MANUAL_CHECKS]})
    fresh_json(run/'model-identities.json',frozen_spec)
    # Sensor/error templates deliberately contain no fabricated model scores/timings.
    heartbeat = read_json(ROOT/'packages/contracts/fixtures/heartbeat.v1.json')
    heartbeat.update(device_id=device_id, boot_id='REPLACE_WITH_UNIQUE_BOOT_ID', firmware_version='REPLACE_WITH_FIRMWARE_VERSION',
                     uptime_ms=0, sensors={'vision':'unavailable','audio':'unavailable'})
    fresh_json(run/'templates/heartbeat.template.json',heartbeat)
    check = read_json(ROOT/'packages/contracts/fixtures/check.v1.json')
    check.update(device_id=device_id,boot_id=heartbeat['boot_id'],check_id='REPLACE_WITH_STABLE_CHECK_ID',
                 firmware_version=heartbeat['firmware_version'],policy_version=POLICY,
                 started_uptime_ms=0,completed_uptime_ms=0,total_latency_ms=0)
    for kind in ('vision','audio'):
        check[kind].update(capture_status='unavailable',observation='unable_to_assess',score=None,
            model_version=None,preprocessing_version=None,window_start_uptime_ms=None,window_end_uptime_ms=None,
            inference_ms=None,quality_flags=['template_not_captured'],error_code='template_not_captured')
    fresh_json(run/'templates/button-check.template.json',check)
    fresh_json(run/'templates/command-ack.template.json',{'schema_version':1,'boot_id':heartbeat['boot_id'],
                                                        'status':'accepted','reason_code':None})
    fresh_json(run/'templates/logs.template.json',{'schema_version':1,'device_id':device_id,'boot_id':heartbeat['boot_id'],
        'batch_id':'REPLACE_WITH_STABLE_BATCH_ID','firmware_version':heartbeat['firmware_version'],
        'entries':[{'uptime_ms':0,'level':'info','message':'Replace with an actual operational event'}]})
    (run/'device-config.example.h').write_text(
        '#pragma once\n// Fill using the config command; do not commit a real bearer credential.\n'
        'constexpr char kApiBaseUrl[] = "http://SERVER_LAN_ADDRESS:'+str(port)+'";\n'
        'constexpr char kDeviceId[] = "'+device_id+'";\n'
        'constexpr char kDeviceBearerToken[] = "LOAD_FROM_PRIVATE_DEVICE_CREDENTIAL";\n',encoding='utf-8')
    after = {str(p.relative_to(root)):fingerprint(p) for p in protected}
    fresh_json(run/'protected-after.json',after)
    if before != after:
        raise ValueError('An existing database changed during setup; inspect snapshots before continuing. No existing database was a setup write target.')
    # This separate pointer never replaces workflow-current.json or existing QA databases.
    pointer = qa/'hardware-current.json'
    temp = qa/('hardware-current-'+uuid4().hex+'.tmp')
    fresh_json(temp,{'kind':KIND,'run_directory':str(run)})
    temp.replace(pointer)
    return run


def export_config(run, server_url, name='device-config.private.h'):
    run,meta,_,_,hardware = load_run(run)
    parsed = urlsplit(server_url)
    try:
        port = parsed.port
    except ValueError:
        raise ValueError('Invalid server port.') from None
    if (parsed.scheme not in ('http','https') or not parsed.hostname or parsed.username is not None or
            parsed.password is not None or parsed.query or parsed.fragment or parsed.path not in ('','/') or
            any(c.isspace() for c in server_url) or parsed.hostname in ('0.0.0.0','::') or port == 0):
        raise ValueError('Use a reachable HTTP(S) server origin without credentials, paths, query or wildcard bind address.')
    if not re.fullmatch(r'[A-Za-z0-9][A-Za-z0-9._-]*\.h',name):
        raise ValueError('Header name must be a plain .h filename inside the QA run.')
    target = run/name
    pins = read_json(run/'model-identities.json')['models']
    values = {'kApiBaseUrl':server_url.rstrip('/'),'kDeviceId':hardware['device_id'],
              'kDeviceBearerToken':hardware['token'],'kPolicyVersion':meta['policy_version'],
              'kPersonModelVersion':pins['person']['version'],'kPersonPreprocessingVersion':pins['person']['preprocessing_version'],
              'kSpeechModelVersion':pins['speech']['version'],'kSpeechPreprocessingVersion':pins['speech']['preprocessing_version']}
    with target.open('x',encoding='utf-8') as stream:
        stream.write('#pragma once\n// PRIVATE QA configuration. Share securely with the firmware teammate; keep out of Git/logs.\n')
        for key,value in values.items():
            stream.write('constexpr char '+key+'[] = '+json.dumps(value)+';\n')
        for modality in ('person','speech'):
            for boundary in ('uncertain_low','uncertain_high'):
                key='k'+modality.title()+''.join(part.title() for part in boundary.split('_'))
                stream.write(f'constexpr float {key} = {pins[modality][boundary]}f;\n')
    return target


class QAError(Exception):
    pass


def software_check(run):
    """Exercise transport on a backup only. Never send a hardware credential."""
    from fastapi.testclient import TestClient
    run,meta,source,fixture,hardware = load_run(run)
    work = run/('software-check-'+uuid4().hex[:12])
    work.mkdir()
    copy_path = work/'qa.sqlite3'
    with sqlite3.connect(source.path.resolve().as_uri()+'?mode=ro',uri=True) as src, sqlite3.connect(copy_path) as dst:
        src.backup(dst)
    db = Database(copy_path)
    now = [time.time()]
    settings = Settings(database_path=copy_path)
    credentials = read_json(run/'credentials.private.json')
    device_headers = {'Authorization':'Bearer '+fixture['token']}
    boot = 'fixture-qa-'+uuid4().hex
    report = {'run_id':meta['run_id'],'scope':'fixture_only_in_process_transport_rehearsal',
              'evidence_kind':'software_fixture','database':str(copy_path),'base_qa_database_used_read_only':True,
              'physical_hardware_tested':False,'real_network_disconnect_tested':False,'checks':[],
              'physical_acceptance':'not_run; requires board and handset evidence'}
    def require(value,message):
        if not value:
            raise QAError(message)
    def expect(response,status,label):
        if response.status_code != status:
            raise QAError(f'{label}: expected HTTP {status}, got {response.status_code}; response body omitted.')
        return response
    def passed(name):
        report['checks'].append({'id':name,'status':'passed'})
    def login(client,uid):
        user=next(u for u in credentials['users'] if u['id']==uid)
        response=expect(client.post('/api/v1/auth/login',json={'username':user['username'],'password':user['password']}),200,'QA login')
        return {'Authorization':'Bearer '+response.json()['access_token']}
    heartbeat=read_json(ROOT/'packages/contracts/fixtures/heartbeat.v1.json')
    heartbeat.update(boot_id=boot)
    def send_heartbeat(client,busy=False):
        heartbeat['busy']=busy
        result=expect(client.post('/api/v1/device/heartbeat',json=heartbeat,headers=device_headers),200,'fixture heartbeat')
        require(result.json()['data_source']=='fixture','Heartbeat provenance was not fixture.')
    def make_check(suffix,command_id=None):
        body=read_json(ROOT/'packages/contracts/fixtures/check.v1.json')
        body.update(boot_id=boot,check_id=boot+':'+suffix,origin='app' if command_id else 'button',command_id=command_id)
        return body
    with db.connect() as con:
        hardware_before=dict(con.execute('SELECT * FROM devices WHERE id=?',(hardware['device_id'],)).fetchone())
    try:
        with TestClient(create_app(settings,clock=lambda:now[0])) as client:
            patient=login(client,'patient-a'); outsider=login(client,'patient-b')
            caregiver=login(client,'caregiver-a'); clinician=login(client,'clinician-a')
            expect(client.get('/health'),200,'health')
            expect(client.post('/api/v1/device/heartbeat',json=heartbeat),401,'missing device auth')
            expect(client.post('/api/v1/device/heartbeat',json=heartbeat,headers=patient),401,'patient credential rejected for device endpoint')
            wrong=deepcopy(heartbeat); wrong['device_id']=hardware['device_id']
            expect(client.post('/api/v1/device/heartbeat',json=wrong,headers=device_headers),403,'device body mismatch')
            passed('credential_scope')
            send_heartbeat(client)
            route='/api/v1/patients/patient-a'
            def fixture_status():
                items=client.get(route+'/devices',headers=patient).json()['items']
                return next(x for x in items if x['device_id']=='fixture-001')['connection_status']
            require(fixture_status()=='online','Fixture did not become online.')
            now[0]+=31
            require(fixture_status()=='stale','Fixture did not become stale.')
            send_heartbeat(client)
            require(fixture_status()=='online','Fixture heartbeat did not recover.')
            passed('heartbeat_stale_and_recovery_simulated_clock')
            physical=make_check('button')
            first=expect(client.post('/api/v1/device/checks',json=physical,headers=device_headers),201,'fixture button completion')
            require(first.json()['record']['data_source']=='fixture','Software check was not labelled fixture.')
            record_id=first.json()['record']['record_id']
            expect(client.post('/api/v1/device/checks',json=physical,headers=device_headers),200,'identical retry')
            conflict=deepcopy(physical); conflict['vision']['score']=.99
            expect(client.post('/api/v1/device/checks',json=conflict,headers=device_headers),409,'conflicting retry')
            passed('button_transport_duplicate_and_conflict')
            for actor in (patient,caregiver,clinician):
                row=expect(client.get(f'/api/v1/checks/{record_id}',headers=actor),200,'assigned check read').json()
                require(row['data_source']=='fixture','Assigned record lost fixture provenance.')
            expect(client.get(f'/api/v1/checks/{record_id}',headers=outsider),404,'patient isolation')
            passed('assigned_reads_and_patient_isolation')
            # Saved data survives an application restart; this is not a Wi-Fi test.
            with TestClient(create_app(settings,clock=lambda:now[0])) as restarted:
                replay=expect(restarted.post('/api/v1/device/checks',json=physical,headers=device_headers),200,'restart lost-response retry')
                require(replay.json()['record']['record_id']==record_id,'Restart retry created another record.')
            passed('restart_and_lost_response_replay')
            def issue(suffix):
                send_heartbeat(client)
                body={'request_id':boot+':request-'+suffix,'device_id':'fixture-001'}
                response=expect(client.post(route+'/commands',json=body,headers=patient),201,'issue fixture command')
                require(response.json()['data_source']=='fixture','Command provenance was not fixture.')
                expect(client.post(route+'/commands',json=body,headers=patient),200,'same command request retry')
                return response.json()['command_id']
            def ack(command,status='accepted',reason=None):
                return client.post(f'/api/v1/device/commands/{command}/ack',headers=device_headers,
                    json={'schema_version':1,'boot_id':boot,'status':status,'reason_code':reason})
            command=issue('complete')
            polled=expect(client.get('/api/v1/device/commands/next',headers=device_headers),200,'command poll').json()
            require(polled['command_id']==command,'Polled the wrong command.')
            remote=make_check('remote',command)
            expect(client.post('/api/v1/device/checks',json=remote,headers=device_headers),409,'completion before acceptance')
            expect(ack(command),200,'command acceptance'); expect(ack(command),200,'ack retry')
            other_boot={'schema_version':1,'boot_id':'different-boot','status':'accepted','reason_code':None}
            expect(client.post(f'/api/v1/device/commands/{command}/ack',json=other_boot,headers=device_headers),409,'wrong boot')
            completed=expect(client.post('/api/v1/device/checks',json=remote,headers=device_headers),201,'remote completion')
            expect(client.post('/api/v1/device/checks',json=remote,headers=device_headers),200,'remote result retry')
            require(expect(ack(command),200,'completed ack retry').json()['status']=='completed','Completed command could execute twice.')
            items=client.get(route+'/commands',headers=patient).json()['items']
            require(next(x for x in items if x['command_id']==command)['record_id']==completed.json()['record']['record_id'],'Command/result correlation failed.')
            passed('remote_poll_ack_correlation_and_retries')
            expired=issue('expiry'); now[0]+=31
            expect(client.get('/api/v1/device/commands/next',headers=device_headers),204,'expired poll')
            expect(ack(expired),409,'expired ack')
            rejected=issue('reject'); expect(ack(rejected,'rejected','busy'),200,'busy rejection')
            expect(client.post('/api/v1/device/checks',json=make_check('reject',rejected),headers=device_headers),409,'rejected completion')
            late=issue('late'); expect(ack(late),200,'late acceptance'); now[0]+=121
            client.get(route+'/commands',headers=patient)
            expect(client.post('/api/v1/device/checks',json=make_check('late',late),headers=device_headers),201,'late accepted result')
            item=next(x for x in client.get(route+'/commands',headers=patient).json()['items'] if x['command_id']==late)
            require(item['status']=='completed' and item['late_completion'],'Late result was not recovered.')
            passed('expiry_rejection_and_late_delivery_simulated_clock')
            missing=make_check('missing-audio')
            missing['audio'].update(capture_status='unavailable',observation='unable_to_assess',score=None,
                model_version=None,preprocessing_version=None,inference_ms=None,window_start_uptime_ms=None,
                window_end_uptime_ms=None,error_code='fixture_microphone_missing')
            row=expect(client.post('/api/v1/device/checks',json=missing,headers=device_headers),201,'unavailable audio').json()['record']
            require(row['check']['audio']['score'] is None and row['check']['vision']['observation']=='detected','Independent unavailable result lost.')
            passed('unavailable_sensor_transport_independent_findings')
            speech_only=make_check('speech-only')
            speech_only['vision'].update(observation='not_detected',score=.05)
            speech_only['audio'].update(observation='detected',score=.9)
            row=expect(client.post('/api/v1/device/checks',json=speech_only,headers=device_headers),201,'speech-only fixture').json()['record']['check']
            require(row['vision']['observation']=='not_detected' and row['audio']['observation']=='detected','Independent speech-only findings were merged.')
            uncertain=make_check('uncertain')
            for modality in ('vision','audio'):
                uncertain[modality].update(observation='uncertain',score=.5)
            row=expect(client.post('/api/v1/device/checks',json=uncertain,headers=device_headers),201,'uncertainty fixture').json()['record']['check']
            require(row['vision']['observation']==row['audio']['observation']=='uncertain','Uncertainty states changed during transport.')
            passed('speech_only_and_uncertain_fixture_states')
            logs={'schema_version':1,'device_id':'fixture-001','boot_id':boot,'batch_id':boot+':logs',
                'firmware_version':'fixture-qa-v1','entries':[{'uptime_ms':100,'level':'info','message':'Fixture initialization'},
                                                         {'uptime_ms':200,'level':'warning','message':'Fixture reconnect rehearsal'}]}
            expect(client.post('/api/v1/device/logs',json=logs,headers=device_headers),201,'logs stored')
            expect(client.post('/api/v1/device/logs',json=logs,headers=device_headers),200,'logs duplicate')
            changed=deepcopy(logs); changed['entries'][0]['message']='Changed fixture event'
            expect(client.post('/api/v1/device/logs',json=changed,headers=device_headers),409,'logs conflict')
            logs_route=route+'/devices/fixture-001/logs'
            for actor in (patient,caregiver,clinician):
                data=expect(client.get(logs_route,headers=actor),200,'assigned logs').json()
                require(data['data_source']=='fixture' and data['items'],'Log fixture provenance/read failed.')
            expect(client.get(logs_route,headers=outsider),404,'log patient isolation')
            passed('log_upload_retry_conflict_and_assigned_reads')
        with db.connect() as con:
            hardware_after=dict(con.execute('SELECT * FROM devices WHERE id=?',(hardware['device_id'],)).fetchone())
        require(hardware_after==hardware_before,'Software rehearsal changed hardware device state.')
        passed('hardware_credential_unused_and_device_state_unchanged')
        report['pass']=True
    except QAError as error:
        report['pass']=False
        report['checks'].append({'id':'rehearsal_failure','status':'failed','reason':str(error)})
    report['created_at_utc']=datetime.now(timezone.utc).isoformat()
    fresh_json(work/'report.json',report)
    return work/'report.json',report


def main(argv=None):
    parser=argparse.ArgumentParser(description=__doc__)
    sub=parser.add_subparsers(dest='command',required=True)
    setup=sub.add_parser('prepare'); setup.add_argument('--port',type=int,default=PORT)
    for name in ('serve','software-check','config'):
        item=sub.add_parser(name); item.add_argument('--run',type=Path,required=True)
        if name=='serve':
            item.add_argument('--host',default='127.0.0.1')
        if name=='config':
            item.add_argument('--server-url',required=True); item.add_argument('--name',default='device-config.private.h')
    args=parser.parse_args(argv)
    try:
        if args.command=='prepare':
            print('Isolated hardware QA ready: '+str(prepare(port=args.port)))
        elif args.command=='config':
            print('Private configuration saved: '+str(export_config(args.run,args.server_url,args.name)))
        elif args.command=='software-check':
            path,report=software_check(args.run)
            print(('PASS' if report['pass'] else 'FAIL')+': fixture-only transport rehearsal. Report: '+str(path))
            print('Physical board/handset/network verification: not run.')
            return 0 if report['pass'] else 1
        else:
            run,meta,_,_,_=load_run(args.run)
            import uvicorn
            web=ROOT/'apps/web/dist'
            settings=Settings(database_path=run/'qa.sqlite3',web_directory=web if web.is_dir() else None)
            print(f'Serving isolated QA database on {args.host}:{meta["port"]}; private credentials stay in {run}.')
            uvicorn.run(create_app(settings),host=args.host,port=meta['port'],workers=1)
    except (ValueError,OSError,KeyError,sqlite3.Error) as error:
        parser.exit(2,f'Hardware QA failed: {type(error).__name__}. Check the run/configuration; no credential values printed.\n')
    return 0


if __name__=='__main__':
    raise SystemExit(main())
