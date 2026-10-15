from copy import deepcopy
import csv
from concurrent.futures import ThreadPoolExecutor
import io

from fastapi.testclient import TestClient
import pytest

from conftest import device_headers, login_headers
from refocus_api.main import create_app


def issue(system, heartbeat, request_id='request-001'):
    client = system['client']
    assert client.post('/api/v1/device/heartbeat', json=heartbeat, headers=device_headers()).status_code == 200
    return client.post('/api/v1/patients/patient-a/commands', headers=login_headers(client),
                       json={'request_id': request_id, 'device_id': heartbeat['device_id']})


def ack(system, command_id, status='accepted', boot='fixture-boot-001', reason=None):
    return system['client'].post(f'/api/v1/device/commands/{command_id}/ack', headers=device_headers(),
                                json={'schema_version': 1, 'boot_id': boot, 'status': status, 'reason_code': reason})


@pytest.mark.parametrize('resource', ['notes', 'support'])
def test_care_write_retries_conflicts_and_assigned_reads(system, resource):
    client = system['client']
    route = f'/api/v1/patients/patient-a/{resource}'
    headers = login_headers(client)
    body = {'request_id': 'care-001', 'text': '  I would like to talk.  '}
    original = client.post(route, json=body, headers=headers)
    assert original.status_code == 201
    assert original.json()['text'] == 'I would like to talk.'
    assert client.post(route, json=body, headers=headers).status_code == 200
    assert client.post(route, json={**body, 'text': 'Different content'}, headers=headers).status_code == 409
    for role in ('patient-a', 'caregiver-a', 'clinician-a'):
        result = client.get(route, headers=login_headers(client, role))
        assert len(result.json()['items']) == 1
        assert client.get(f'/api/v1/patients/patient-b/{resource}', headers=login_headers(client, role)).status_code == 404
    assert client.get(route, headers=login_headers(client, 'patient-b')).status_code == 404
    assert client.post(route, json=body, headers=login_headers(client, 'caregiver-a')).status_code == 403
    assert client.post(route, json=body, headers=device_headers()).status_code == 401


@pytest.mark.parametrize('resource', ['notes', 'support'])
def test_care_link_ownership_validation_and_pagination(system, check, resource):
    client = system['client']
    record_id = client.post('/api/v1/device/checks', json=check, headers=device_headers()).json()['record']['record_id']
    route = f'/api/v1/patients/patient-a/{resource}'
    headers = login_headers(client)
    body = {'request_id': 'care-001', 'text': 'தமிழில் ஒரு பதிவு', 'check_record_id': record_id}
    assert client.post(route, json=body, headers=headers).status_code == 201
    assert client.post('/api/v1/patients/patient-b/' + resource, json=body, headers=login_headers(client, 'patient-b')).status_code == 404
    assert client.post(route, json={**body, 'request_id': 'r2', 'text': '  '}, headers=headers).status_code == 422
    assert client.post(route, json={**body, 'request_id': 'r2', 'text': 'x'*2001}, headers=headers).status_code == 422
    for i in range(2, 4):
        assert client.post(route, json={**body, 'request_id': f'care-{i}'}, headers=headers).status_code == 201
    page = client.get(route + '?limit=2', headers=headers).json()
    older = client.get(route + f'?limit=2&before_id={page["next_before_id"]}', headers=headers).json()
    assert len(page['items']) == 2 and len(older['items']) == 1
    with TestClient(create_app(system['settings'], clock=lambda: system['now'][0])) as restarted:
        assert len(restarted.get(route, headers=headers).json()['items']) == 3


def test_acknowledgement_is_caregiver_only_and_preserves_first_actor_time(system):
    client = system['client']
    request = client.post('/api/v1/patients/patient-a/support', json={'request_id': 's1', 'text': 'Please contact me'}, headers=login_headers(client)).json()
    route = f'/api/v1/patients/patient-a/support/{request["id"]}/ack'
    for role in ('patient-a', 'clinician-a'):
        assert client.post(route, headers=login_headers(client, role)).status_code == 403
    caregiver = login_headers(client, 'caregiver-a')
    first = client.post(route, headers=caregiver).json()
    system['now'][0] += 10
    assert client.post(route, headers=caregiver).json() == first
    assert first['status'] == 'acknowledged' and first['acknowledged_by'] == 'caregiver-a'
    assert client.post('/api/v1/patients/patient-b/support/1/ack', headers=caregiver).status_code == 404


def test_command_poll_ack_completion_duplicate_and_restart(system, heartbeat, check):
    client = system['client']
    issued = issue(system, heartbeat)
    assert issued.status_code == 201
    command_id = issued.json()['command_id']
    retry = client.post('/api/v1/patients/patient-a/commands', headers=login_headers(client), json={'request_id': 'request-001','device_id':'fixture-001'})
    assert retry.status_code == 200 and retry.json()['command_id'] == command_id
    poll = '/api/v1/device/commands/next'
    first = client.get(poll, headers=device_headers()).json()
    system['now'][0] += 1
    second = client.get(poll, headers=device_headers()).json()
    assert first['command_id'] == second['command_id'] and first['expires_in_ms'] > second['expires_in_ms']
    assert client.get(poll, headers=device_headers('fixture-002')).status_code == 204
    check.update(origin='app', command_id=command_id)
    assert client.post('/api/v1/device/checks', json=check, headers=device_headers()).status_code == 409
    accepted = ack(system, command_id)
    assert accepted.status_code == 200 and ack(system, command_id).json() == accepted.json()
    assert ack(system, command_id, boot='different-boot').status_code == 409
    assert client.get(poll, headers=device_headers()).status_code == 204
    with TestClient(create_app(system['settings'], clock=lambda: system['now'][0])) as restarted:
        result = restarted.post('/api/v1/device/checks', json=check, headers=device_headers())
        assert result.status_code == 201
        assert restarted.post('/api/v1/device/checks', json=check, headers=device_headers()).status_code == 200
        records = restarted.get('/api/v1/patients/patient-a/commands', headers=login_headers(restarted)).json()['items']
        assert records[0]['status'] == 'completed' and records[0]['record_id'] == result.json()['record']['record_id']
        check['check_id'] = 'another-check'
        assert restarted.post('/api/v1/device/checks', json=check, headers=device_headers()).status_code == 409


def test_command_cannot_be_created_offline_busy_or_for_other_patient(system, heartbeat):
    client = system['client']
    route = '/api/v1/patients/patient-a/commands'
    body = {'device_id':'fixture-001','request_id':'cmd-request'}
    assert client.post(route, json=body, headers=login_headers(client)).status_code == 409
    heartbeat['busy'] = True
    assert issue(system, heartbeat).status_code == 409
    heartbeat['busy'] = False
    assert issue(system, heartbeat).status_code == 201
    assert issue(system, heartbeat, 'another-request').status_code == 409
    assert client.post(route, json={**body,'device_id':'fixture-002'}, headers=login_headers(client)).status_code == 404
    assert client.post(route, json=body, headers=login_headers(client,'caregiver-a')).status_code == 403
    assert client.post(route, json=body, headers=login_headers(client,'patient-b')).status_code == 404


def test_only_one_command_can_win_concurrent_creation(system, heartbeat):
    client = system['client']
    client.post('/api/v1/device/heartbeat', json=heartbeat, headers=device_headers())
    headers = login_headers(client)
    def create(i):
        return client.post('/api/v1/patients/patient-a/commands', headers=headers, json={'device_id':'fixture-001','request_id':f'concurrent-{i}'}).status_code
    with ThreadPoolExecutor(max_workers=2) as pool:
        assert sorted(pool.map(create, range(2))) == [201, 409]


def test_command_expiry_rejection_failure_and_late_result_recovery(system, heartbeat, check):
    client = system['client']
    expired = issue(system, heartbeat).json()['command_id']
    system['now'][0] += 30
    assert client.get('/api/v1/device/commands/next', headers=device_headers()).status_code == 204
    assert ack(system, expired).status_code == 409
    commands = client.get('/api/v1/patients/patient-a/commands', headers=login_headers(client)).json()['items']
    assert commands[0]['status'] == 'expired'
    rejected = issue(system, heartbeat, 'reject-request').json()['command_id']
    assert ack(system, rejected, 'rejected', reason='busy').json()['status'] == 'rejected'
    assert ack(system, rejected, 'rejected', reason='busy').status_code == 200
    accepted = issue(system, heartbeat, 'accept-request').json()['command_id']
    assert ack(system, accepted).status_code == 200
    system['now'][0] += 121
    commands = client.get('/api/v1/patients/patient-a/commands', headers=login_headers(client)).json()['items']
    assert next(item for item in commands if item['command_id'] == accepted)['status'] == 'failed'
    check.update(origin='app', command_id=accepted)
    assert client.post('/api/v1/device/checks', json=check, headers=device_headers()).status_code == 201
    commands = client.get('/api/v1/patients/patient-a/commands', headers=login_headers(client)).json()['items']
    recovered = next(item for item in commands if item['command_id'] == accepted)
    assert recovered['status'] == 'completed' and recovered['late_completion'] is True
    failed = issue(system, heartbeat, 'failed-request').json()['command_id']
    ack(system, failed)
    assert ack(system, failed, 'failed', reason='capture_timeout').json()['status'] == 'failed'
    check.update(check_id='failed-check', command_id=failed)
    assert client.post('/api/v1/device/checks', json=check, headers=device_headers()).status_code == 409


def test_command_ack_does_not_accept_bad_reason_or_wrong_device(system, heartbeat):
    command_id = issue(system, heartbeat).json()['command_id']
    assert ack(system, command_id, 'rejected').status_code == 422
    assert ack(system, command_id, reason='unexpected').status_code == 422
    assert system['client'].post(f'/api/v1/device/commands/{command_id}/ack', headers=device_headers('fixture-002'),
                                 json={'schema_version':1,'boot_id':'b2','status':'accepted'}).status_code == 404


def test_server_filters_summary_csv_role_guards_and_formula_safety(system, check):
    client = system['client']
    for i, observation in enumerate(['detected','not_detected','uncertain']):
        sample = deepcopy(check)
        sample['check_id'] = f'filter-{i}'
        sample['vision']['observation'] = observation
        sample['firmware_version'] = '=unsafe-formula'
        assert client.post('/api/v1/device/checks', json=sample, headers=device_headers()).status_code == 201
        system['now'][0] += 1
    clinician = login_headers(client, 'clinician-a')
    base = '/api/v1/patients/patient-a'
    assert len(client.get(base+'/checks?vision=detected', headers=clinician).json()['items']) == 1
    assert client.get(base+'/checks?source=hardware', headers=clinician).json()['items'] == []
    report = client.get(base+'/report', headers=clinician).json()
    assert report['total'] == 3 and report['vision']['uncertain'] == 1 and report['audio']['not_detected'] == 3
    filtered = client.get(base+'/report?vision=uncertain', headers=clinician).json()
    assert filtered['total'] == 1
    exported = client.get(base+'/checks.csv?vision=detected', headers=clinician)
    rows = list(csv.DictReader(io.StringIO(exported.text)))
    assert len(rows) == 1 and rows[0]['firmware_version'] == "'=unsafe-formula"
    assert rows[0]['captured_at_utc'] == '' and rows[0]['audio_score'] == '0.08'
    assert exported.headers['cache-control'] == 'no-store'
    for suffix in ('report','checks.csv'):
        assert client.get(base+'/'+suffix, headers=login_headers(client)).status_code == 403
        assert client.get('/api/v1/patients/patient-b/'+suffix, headers=clinician).status_code == 404
    assert client.get(base+'/checks?from_utc=2026-01-01T00:00:00', headers=clinician).status_code == 422
    assert client.get(base+'/checks?from_utc=2027-01-01T00:00:00Z&to_utc=2026-01-01T00:00:00Z', headers=clinician).status_code == 422
