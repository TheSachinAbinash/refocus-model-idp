import json
from pathlib import Path
import sqlite3

import pytest

from refocus_api import hardware_qa as qa
from refocus_api.models import DeviceCheck, Heartbeat, CommandAck


@pytest.fixture
def hardware_run(tmp_path):
    return qa.prepare(tmp_path)


def test_preparation_preserves_demo_previous_qa_and_ignores_database_environment(tmp_path, monkeypatch):
    demo=tmp_path/'.local/refocus.sqlite3'
    old=tmp_path/'.local/qa/workflow-existing/qa.sqlite3'
    for path in (demo,old):
        path.parent.mkdir(parents=True,exist_ok=True)
        with sqlite3.connect(path) as con:
            con.execute('CREATE TABLE sentinel (value TEXT)')
            con.execute("INSERT INTO sentinel VALUES ('existing record')")
    pointer=tmp_path/'.local/qa/workflow-current.json'
    pointer.write_text('{"keep":"existing workflow"}')
    before={str(p):qa.fingerprint(p) for p in (demo,old)}
    monkeypatch.setenv('REFOCUS_DATABASE_PATH',str(demo))
    run=qa.prepare(tmp_path)
    _,meta,db,fixture,hardware=qa.load_run(run)
    assert db.path != demo and db.path.parent==run
    assert {str(p):qa.fingerprint(p) for p in (demo,old)}==before
    assert json.loads(pointer.read_text())=={'keep':'existing workflow'}
    assert meta['port']==8002 and fixture['data_source']=='fixture' and hardware['data_source']=='hardware'
    assert qa.read_json(run/'protected-before.json')==qa.read_json(run/'protected-after.json')
    with db.connect() as con:
        rows=con.execute('SELECT id,patient_id,is_fixture,heartbeat_received_at FROM devices ORDER BY id').fetchall()
    assert len(rows)==2 and all(r['patient_id']=='patient-a' and r['heartbeat_received_at'] is None for r in rows)
    assert sorted(r['is_fixture'] for r in rows)==[0,1]


def test_software_rehearsal_uses_copy_and_never_claims_hardware(hardware_run,capsys):
    before=qa.fingerprint(hardware_run/'qa.sqlite3')
    acceptance=(hardware_run/'hardware-acceptance.json').read_bytes()
    path,report=qa.software_check(hardware_run)
    assert report['pass'],report
    assert {'credential_scope','remote_poll_ack_correlation_and_retries','restart_and_lost_response_replay',
            'speech_only_and_uncertain_fixture_states','hardware_credential_unused_and_device_state_unchanged'} <= {c['id'] for c in report['checks']}
    assert not report['physical_hardware_tested'] and not report['real_network_disconnect_tested']
    assert Path(report['database']).parent==path.parent and Path(report['database']) != hardware_run/'qa.sqlite3'
    assert qa.fingerprint(hardware_run/'qa.sqlite3')==before
    assert (hardware_run/'hardware-acceptance.json').read_bytes()==acceptance
    assert all(c['status']=='not_run' for c in qa.read_json(hardware_run/'hardware-acceptance.json')['checks'])
    with sqlite3.connect(report['database']) as con:
        assert con.execute('SELECT COUNT(*) FROM checks WHERE is_fixture=0').fetchone()[0]==0
        assert con.execute('SELECT COUNT(*) FROM checks WHERE is_fixture=1').fetchone()[0]>=4
    credentials=qa.read_json(hardware_run/'credentials.private.json')
    private=qa.read_json(hardware_run/'hardware-device.private.json')
    output=path.read_text()+capsys.readouterr().out+json.dumps(report)
    assert private['token'] not in output and credentials['device']['token'] not in output
    assert all(user['password'] not in output for user in credentials['users'])


def test_scope_tampering_is_rejected_before_software_database_is_created(hardware_run):
    hardware=qa.read_json(hardware_run/'hardware-device.private.json')
    path=hardware_run/'credentials.private.json'
    credentials=qa.read_json(path)
    credentials['device']['token']=hardware['token']  # File still claims fixture scope.
    path.write_text(json.dumps(credentials))
    with pytest.raises(ValueError,match='scope'):
        qa.software_check(hardware_run)
    assert not list(hardware_run.glob('software-check-*'))


def test_private_header_uses_frozen_versions_and_does_not_overwrite(hardware_run):
    output=qa.export_config(hardware_run,'http://192.0.2.10:8002/')
    body=output.read_text()
    hardware=qa.read_json(hardware_run/'hardware-device.private.json')
    assert hardware['token'] in body and 'person-baseline-01' in body and 'speech-en-bn-recovery-01' in body
    assert 'rgb96-pillow-bilinear-v1' in body and 'audio16k-logmel40-480-320-v1' in body
    assert 'kPersonUncertainLow = 0.35f' in body and 'kSpeechUncertainHigh = 0.43f' in body
    with pytest.raises(FileExistsError):
        qa.export_config(hardware_run,'https://example.invalid')
    assert output.read_text()==body
    for url in ('http://user:secret@example.invalid','http://example.invalid/api','http://example.invalid?token=secret',
                'file:///etc/passwd','http://0.0.0.0:8002','http://example.invalid:bad'):
        with pytest.raises(ValueError):
            qa.export_config(hardware_run,url,'invalid.private.h')
    with pytest.raises(ValueError,match='filename'):
        qa.export_config(hardware_run,'http://192.0.2.10:8002','../escape.h')


def test_generated_templates_are_valid_but_do_not_fabricate_capture(hardware_run):
    heartbeat=Heartbeat.model_validate(qa.read_json(hardware_run/'templates/heartbeat.template.json'))
    check=DeviceCheck.model_validate(qa.read_json(hardware_run/'templates/button-check.template.json'))
    CommandAck.model_validate(qa.read_json(hardware_run/'templates/command-ack.template.json'))
    assert heartbeat.sensors.audio=='unavailable' and heartbeat.sensors.vision=='unavailable'
    assert check.audio.score is None and check.vision.score is None and check.command_id is None
    assert check.audio.observation==check.vision.observation=='unable_to_assess'
    assert all('fixture-' not in result.model_dump_json() for result in (check.audio,check.vision))


def test_preparation_is_fresh_and_wrong_marker_or_port_cannot_serve(hardware_run):
    root=hardware_run.parents[2]
    second=qa.prepare(root)
    assert second != hardware_run and (hardware_run/'qa.sqlite3').exists()
    marker=hardware_run/'run.json'
    meta=qa.read_json(marker); meta['kind']='some-other-database'; marker.write_text(json.dumps(meta))
    with pytest.raises(ValueError,match='matching'):
        qa.load_run(hardware_run)
    for port in (80,0,65536,True):
        with pytest.raises(ValueError,match='port'):
            qa.prepare(root,port)


def test_model_specification_cannot_drift_silently(hardware_run):
    path=hardware_run/'model-identities.json'
    spec=qa.read_json(path)
    spec['models']['speech']['uncertain_high']=.9
    path.write_text(json.dumps(spec))
    with pytest.raises(ValueError,match='specification changed'):
        qa.export_config(hardware_run,'http://192.0.2.10:8002')
    assert not (hardware_run/'device-config.private.h').exists()
