from copy import deepcopy

from fastapi.testclient import TestClient
import pytest

from refocus_api.main import create_app
from refocus_api.models import DeviceCheck
from refocus_api.security import verify_password
from conftest import device_headers, login_headers


def post_check(system, check, device='fixture-001'):
    return system['client'].post('/api/v1/device/checks', json=check, headers=device_headers(device))


def test_device_to_assigned_user_history(system, check):
    result = post_check(system, check)
    assert result.status_code == 201
    record = result.json()['record']
    assert record['data_source'] == 'fixture'
    assert record['check']['captured_at_utc'] is None
    assert record['received_at'].endswith('+00:00')
    for user in ['patient-a', 'caregiver-a', 'clinician-a']:
        history = system['client'].get('/api/v1/patients/patient-a/checks', headers=login_headers(system['client'], user))
        assert history.json()['items'] == [record]


def test_retry_is_duplicate_and_conflicting_retry_does_not_overwrite(system, check):
    original = post_check(system, check).json()['record']
    system['now'][0] += 5
    retry = post_check(system, dict(reversed(list(check.items()))))
    assert retry.status_code == 200
    assert retry.json()['record'] == original
    check['vision']['score'] = 0.99
    assert post_check(system, check).status_code == 409
    assert system['database'].check_by_id(original['record_id'])['payload_json'].find('0.84') != -1


def test_reboot_changes_deduplication_identity(system, check):
    first = post_check(system, check).json()['record']['record_id']
    check['boot_id'] = 'new-boot'
    response = post_check(system, check)
    assert response.status_code == 201
    assert response.json()['record']['record_id'] != first


@pytest.mark.parametrize('path', ['/api/v1/patients/patient-a/checks', '/api/v1/patients/patient-a/devices', '/api/v1/checks/1'])
def test_patient_cannot_access_another_patient(system, check, path):
    post_check(system, check)
    assert system['client'].get(path, headers=login_headers(system['client'], 'patient-b')).status_code == 404


def test_staff_only_see_assigned_patients(system):
    headers = login_headers(system['client'], 'clinician-a')
    assert system['client'].get('/api/v1/patients', headers=headers).json()['items'] == [{'id': 'patient-a', 'name': 'Test patient-a'}]
    assert system['client'].get('/api/v1/patients/patient-b/checks', headers=headers).status_code == 404


def test_credentials_are_scoped_to_principal_and_device(system, check):
    assert system['client'].post('/api/v1/device/checks', json=check).status_code == 401
    assert system['client'].get('/api/v1/patients', headers=device_headers()).status_code == 401
    assert system['client'].post('/api/v1/device/checks', json=check, headers=login_headers(system['client'])).status_code == 401
    assert post_check(system, check, 'fixture-002').status_code == 403


def test_unavailable_audio_is_persisted_without_a_fabricated_score(system, check):
    check['audio'].update(capture_status='unavailable', observation='unable_to_assess', score=None,
                          inference_ms=None, window_start_uptime_ms=None, window_end_uptime_ms=None,
                          error_code='microphone_unavailable')
    result = post_check(system, check)
    assert result.status_code == 201
    assert result.json()['record']['check']['audio']['score'] is None
    assert result.json()['record']['check']['vision']['observation'] == 'detected'


def test_off_camera_speech_preserves_independent_findings(system, check):
    check['vision'].update(observation='not_detected', score=0.05)
    check['audio'].update(observation='detected', score=0.9)
    record = post_check(system, check).json()['record']['check']
    assert record['vision']['observation'] == 'not_detected'
    assert record['audio']['observation'] == 'detected'


@pytest.mark.parametrize('mutate', [
    lambda x: x.update(schema_version=True),
    lambda x: x.update(captured_at_utc='2026-10-14T12:00:00Z'),
    lambda x: x.update(total_latency_ms=42),
    lambda x: x.update(completed_uptime_ms=1),
    lambda x: x['audio'].update(score=1.1),
    lambda x: x['vision'].update(score=None),
    lambda x: x['vision'].update(capture_status='failed', score=0),
    lambda x: x['audio'].update(window_end_uptime_ms=9999999),
    lambda x: x.update(raw_audio='unexpected-media'),
    lambda x: x.update(started_uptime_ms='12000'),
])
def test_invalid_contract_is_rejected(system, check, mutate):
    mutate(check)
    assert post_check(system, check).status_code == 422


def test_session_expiry_logout_and_role_spoofing(system):
    client = system['client']
    assert client.post('/api/v1/auth/login', json={'username': 'patient-a', 'password': 'test-password-only', 'role': 'clinician'}).status_code == 422
    headers = login_headers(client)
    assert client.get('/api/v1/auth/me', headers=headers).json()['role'] == 'patient'
    assert client.post('/api/v1/auth/logout', headers=headers).status_code == 204
    assert client.get('/api/v1/auth/me', headers=headers).status_code == 401
    headers = login_headers(client)
    system['now'][0] += 61
    assert client.get('/api/v1/auth/me', headers=headers).status_code == 401


def test_login_throttle(system):
    client = system['client']
    for _ in range(5):
        assert client.post('/api/v1/auth/login', json={'username': 'patient-a', 'password': 'wrong'}).status_code == 401
    assert client.post('/api/v1/auth/login', json={'username': 'patient-a', 'password': 'wrong'}).status_code == 429
    system['now'][0] += 61
    assert client.post('/api/v1/auth/login', json={'username': 'patient-a', 'password': 'test-password-only'}).status_code == 200


def test_heartbeat_expires_instead_of_claiming_permanent_connection(system, heartbeat):
    client = system['client']
    headers = login_headers(client)
    route = '/api/v1/patients/patient-a/devices'
    assert client.get(route, headers=headers).json()['items'][0]['connection_status'] == 'never_seen'
    assert client.post('/api/v1/device/heartbeat', json=heartbeat, headers=device_headers()).status_code == 200
    assert client.get(route, headers=headers).json()['items'][0]['connection_status'] == 'online'
    system['now'][0] += 31
    assert client.get(route, headers=headers).json()['items'][0]['connection_status'] == 'stale'


def test_hardware_provenance_cannot_be_claimed_by_fixture_payload(system, check):
    check['device_id'] = 'hardware-001'
    result = post_check(system, check, 'hardware-001')
    assert result.json()['record']['data_source'] == 'hardware'
    check['data_source'] = 'hardware'
    assert post_check(system, check, 'hardware-001').status_code == 422


def test_history_pagination_and_restart_persistence(system, check):
    ids = []
    for n in range(3):
        check['check_id'] = f'fixture-boot-001:{n}'
        ids.append(post_check(system, deepcopy(check)).json()['record']['record_id'])
    client = system['client']
    headers = login_headers(client)
    page = client.get('/api/v1/patients/patient-a/checks?limit=2', headers=headers).json()
    assert [r['record_id'] for r in page['items']] == ids[::-1][:2]
    second = client.get(f'/api/v1/patients/patient-a/checks?limit=2&before_id={page["next_before_id"]}', headers=headers).json()
    assert [r['record_id'] for r in second['items']] == ids[:1]
    with TestClient(create_app(system['settings'], clock=lambda: system['now'][0])) as restarted:
        assert len(restarted.get('/api/v1/patients/patient-a/checks', headers=headers).json()['items']) == 3


def test_remote_completion_is_not_faked_before_command_lifecycle_exists(system, check):
    check.update(origin='app', command_id='not-issued')
    assert post_check(system, check).status_code == 409


def test_passwords_are_hashed_and_device_token_not_returned(system):
    user = system['database'].user_by_name('patient-a')
    assert user['password_hash'] != 'test-password-only'
    assert verify_password('test-password-only', user['password_hash'])
    devices = system['client'].get('/api/v1/patients/patient-a/devices', headers=login_headers(system['client'])).json()
    assert 'credential' not in str(devices)


def test_openapi_and_explicit_cors(system):
    client = system['client']
    schema = client.get('/openapi.json').json()
    assert 'DeviceCheck' in schema['components']['schemas']
    allowed = client.get('/health', headers={'Origin': 'http://localhost:5173'})
    assert allowed.headers['access-control-allow-origin'] == 'http://localhost:5173'
    assert 'access-control-allow-origin' not in client.get('/health', headers={'Origin': 'https://unlisted.example'}).headers


def test_schema_export_matches_current_models():
    import json
    from conftest import ROOT
    assert json.loads((ROOT / 'packages/contracts/device-check.v1.schema.json').read_text()) == DeviceCheck.model_json_schema()
