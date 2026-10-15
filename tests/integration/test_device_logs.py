from copy import deepcopy

from conftest import device_headers, login_headers


def batch():
    return {'schema_version': 1, 'device_id': 'fixture-001', 'boot_id': 'test-boot', 'batch_id': 'logs-1',
            'firmware_version': 'test-fw', 'entries': [{'uptime_ms': 100, 'level': 'info', 'message': 'Device initialized'},
                                                    {'uptime_ms': 200, 'level': 'warning', 'message': 'Camera unavailable'}]}


def test_logs_idempotent_upload_scope_cache_pagination_and_retention(system):
    client = system['client']
    body = batch()
    assert client.post('/api/v1/device/logs', headers=device_headers(), json=body).status_code == 201
    assert client.post('/api/v1/device/logs', headers=device_headers(), json=body).status_code == 200
    changed = deepcopy(body); changed['entries'][0]['message'] = 'Different content'
    assert client.post('/api/v1/device/logs', headers=device_headers(), json=changed).status_code == 409
    route = '/api/v1/patients/patient-a/devices/fixture-001/logs'
    for actor in ('patient-a', 'caregiver-a', 'clinician-a'):
        headers = login_headers(client, actor)
        page = client.get(route + '?limit=1', headers=headers).json()
        assert page['data_source'] == 'fixture' and page['last_synced_at'] and len(page['items']) == 1
        assert page['items'][0]['boot_id'] == body['boot_id'] and page['next_before_id']
        older = client.get(route + f"?before_id={page['next_before_id']}", headers=headers).json()
        assert len(older['items']) == 1
        assert client.get(route.replace('patient-a', 'patient-b'), headers=headers).status_code == 404
    assert client.get(route, headers=login_headers(client, 'patient-b')).status_code == 404
    assert client.post('/api/v1/device/logs', headers=login_headers(client), json=body).status_code == 401
    assert client.post('/api/v1/device/logs', headers=device_headers('fixture-002'), json=body).status_code == 403
    # No heartbeat is needed to read the stored copy.
    assert client.get(route, headers=login_headers(client)).json()['items']
    system['now'][0] += 8 * 86400
    expired = client.get(route, headers=login_headers(client)).json()
    assert not expired['items'] and expired['last_synced_at'] is None


def test_logs_validate_credentials_and_order(system):
    client = system['client']; body = batch()
    for message in ('Authorization: Bearer secret-value', 'device_token=secret-value', 'password: secret-value', '   '):
        changed = deepcopy(body); changed['entries'][0]['message'] = message
        assert client.post('/api/v1/device/logs', headers=device_headers(), json=changed).status_code == 422
    body['entries'].reverse()
    assert client.post('/api/v1/device/logs', headers=device_headers(), json=body).status_code == 422
