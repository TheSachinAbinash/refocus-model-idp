from copy import deepcopy

from fastapi.testclient import TestClient
import pytest

from conftest import device_headers, login_headers
from refocus_api.main import create_app


def change(data, request='change-1', version=0):
    return {'request_id': request, 'expected_version': version, 'change_reason': 'Reviewed at visit', 'data': data}


def test_patient_registration_assignment_retry_and_duplicates(system):
    client = system['client']
    clinician = login_headers(client, 'clinician-a')
    body = {'request_id': 'register-1', 'username': 'new.patient@example.test', 'password': 'long-test-password',
            'details': {'name': 'New patient', 'date_of_birth': '1990-01-01'}}
    for actor in ('patient-a', 'caregiver-a'):
        assert client.post('/api/v1/patients', headers=login_headers(client, actor), json=body).status_code == 403
    created = client.post('/api/v1/patients', headers=clinician, json=body)
    assert created.status_code == 201
    patient = created.json()
    assert set(patient) == {'id', 'name'}
    assert client.post('/api/v1/patients', headers=clinician, json=body).json() == patient
    assert client.post('/api/v1/patients', headers=clinician, json={**body, 'request_id': 'register-2'}).status_code == 409
    assert client.post('/api/v1/patients', headers=clinician, json={**body, 'password': 'different-test-password'}).status_code == 409
    assert patient in client.get('/api/v1/patients', headers=clinician).json()['items']
    assert client.get(f"/api/v1/patients/{patient['id']}/details", headers=login_headers(client, 'caregiver-a')).status_code == 404
    signed_in = client.post('/api/v1/auth/login', json={'username': body['username'], 'password': body['password']})
    assert signed_in.status_code == 200 and signed_in.json()['user']['role'] == 'patient'
    assert client.post('/api/v1/patients', headers=device_headers(), json=body).status_code == 401
    with system['database'].connect() as con:
        assert body['password'] not in con.execute('SELECT content_json FROM patient_registrations').fetchone()[0]


@pytest.mark.parametrize('resource,data', [
    ('details', {'name': 'Test patient-a', 'date_of_birth': None, 'phone': '123', 'contacts': []}),
    ('treatment', {'plan': 'Recorded care instructions', 'medications': [{'name': 'Recorded medicine', 'dose': 'As prescribed', 'instructions': 'Existing prescription'}]}),
    ('clinical-observations/observation-1', {'text': 'Clinician-authored observation', 'observed_at': '2026-10-15T09:00:00+05:30'}),
])
def test_versioned_records_conflicts_history_ownership_and_restart(system, resource, data):
    client = system['client']
    clinician = login_headers(client, 'clinician-a')
    route = '/api/v1/patients/patient-a/' + resource
    first_body = change(data)
    first = client.post(route, headers=clinician, json=first_body)
    assert first.status_code == 200, first.text
    assert first.json()['version'] == 1 and first.json()['author_id'] == 'clinician-a'
    assert client.post(route, headers=clinician, json=first_body).json() == first.json()
    second_body = change(data, request='change-2', version=1)
    assert client.post(route, headers=clinician, json=second_body).json()['version'] == 2
    assert client.post(route, headers=clinician, json=change(data, request='stale')).status_code == 409
    assert client.post(route, headers=clinician, json={**first_body, 'expected_version': 1}).status_code == 409
    assert client.post(route.replace('patient-a', 'patient-b'), headers=clinician, json=first_body).status_code == 404
    assert client.post(route, headers=login_headers(client), json=first_body).status_code == 403
    if resource != 'details':
        assert client.post(route, headers=login_headers(client, 'caregiver-a'), json=first_body).status_code == 403
    kind = {'details': 'details', 'treatment': 'treatment'}.get(resource, 'observation')
    record = 'observation-1' if kind == 'observation' else 'current'
    history = f'/api/v1/patients/patient-a/versions/{kind}/{record}'
    page = client.get(history + '?limit=1', headers=clinician).json()
    assert page['items'][0]['version'] == 2 and page['next_before_version'] == 2
    assert client.get(history + '?before_version=2', headers=clinician).json()['items'][0]['version'] == 1
    assert client.get(history, headers=login_headers(client)).status_code == 403
    with TestClient(create_app(system['settings'], clock=lambda: system['now'][0])) as restarted:
        assert len(restarted.get(history, headers=clinician).json()['items']) == (3 if kind == 'details' else 2)


def test_caregiver_assignment_is_clinician_scoped_and_immediately_revokes_reads(system):
    client = system['client']
    clinician = login_headers(client, 'clinician-a')
    caregiver = login_headers(client, 'caregiver-a')
    route = '/api/v1/patients/patient-a/caregiver'
    assert client.get(route, headers=clinician).json()['data']['username'] == 'caregiver-a'
    remove = change({'username': None}, 'remove', 0)
    assert client.post(route, headers=caregiver, json=remove).status_code == 403
    assert client.post(route, headers=clinician, json=remove).json()['version'] == 1
    assert client.get('/api/v1/patients', headers=caregiver).json()['items'] == []
    assert client.get('/api/v1/patients/patient-a/checks', headers=caregiver).status_code == 404
    assert client.get('/api/v1/patients/patient-a/details', headers=caregiver).status_code == 404
    assert client.post(route, headers=clinician, json=change({'username': 'patient-a'}, 'bad-account', 1)).status_code == 422
    restore = change({'username': 'caregiver-a'}, 'restore', 1)
    assert client.post(route, headers=clinician, json=restore).json()['version'] == 2
    assert client.get('/api/v1/patients/patient-a/details', headers=caregiver).status_code == 200
    assert client.post(route, headers=clinician, json=remove).json()['version'] == 1
    assert client.get('/api/v1/patients/patient-a/details', headers=caregiver).status_code == 200
    assert client.post(route.replace('patient-a', 'patient-b'), headers=clinician, json=restore).status_code == 404


def test_caregiver_can_edit_contacts_but_not_identity_and_retry_cannot_revert_name(system):
    client = system['client']
    caregiver = login_headers(client, 'caregiver-a')
    clinician = login_headers(client, 'clinician-a')
    route = '/api/v1/patients/patient-a/details'
    original = client.get(route, headers=caregiver).json()
    contacts = {**original['data'], 'contacts': [{'name': 'Family member', 'relationship': 'Sibling', 'phone': '12345', 'emergency': True}]}
    first = change(contacts)
    assert client.post(route, headers=caregiver, json=first).json()['version'] == 1
    assert client.post(route, headers=caregiver, json=change({**contacts, 'name': 'Changed identity'}, 'forbidden', 1)).status_code == 403
    assert client.post(route, headers=clinician, json=change({**contacts, 'name': 'Updated identity'}, 'rename', 1)).status_code == 200
    # A clinician retry of an old confirmed submission must not revert later edits.
    old = change({**contacts, 'name': 'Updated identity'}, 'rename', 1)
    assert client.post(route, headers=clinician, json=change({**contacts, 'name': 'Latest identity'}, 'rename-2', 2)).status_code == 200
    assert client.post(route, headers=clinician, json=old).json()['version'] == 2
    assert client.get('/api/v1/patients', headers=clinician).json()['items'][0]['name'] == 'Latest identity'


def test_profile_only_changes_own_allowed_fields_and_keeps_identity_history(system):
    client = system['client']
    clinician = login_headers(client, 'clinician-a')
    profile = client.get('/api/v1/profile', headers=clinician).json()
    body = change({**profile['data'], 'name': 'Updated Clinician', 'language': 'ta', 'timezone': 'Asia/Kolkata'})
    assert client.post('/api/v1/profile', headers=clinician, json=body).json()['version'] == 1
    assert client.get('/api/v1/auth/me', headers=clinician).json()['name'] == 'Updated Clinician'
    assert client.get('/api/v1/profile', headers=login_headers(client, 'caregiver-a')).json()['version'] == 0
    assert client.post('/api/v1/profile', headers=clinician, json={**body, 'role': 'patient'}).status_code == 422
    invalid = deepcopy(body)
    invalid['data']['timezone'] = 'Unknown/Zone'
    assert client.post('/api/v1/profile', headers=clinician, json=invalid).status_code == 422
    patient = login_headers(client)
    data = client.get('/api/v1/profile', headers=patient).json()['data']
    assert client.post('/api/v1/profile', headers=patient, json=change({**data, 'name': 'Self changed clinical identity'})).status_code == 403


def test_validation_rejects_blank_and_ambiguous_clinical_records(system):
    client = system['client']
    clinician = login_headers(client, 'clinician-a')
    root = '/api/v1/patients/patient-a/'
    assert client.post(root + 'details', headers=clinician, json=change({'name': '   '})).status_code == 422
    assert client.post(root + 'details', headers=clinician, json=change({'name': 'Patient', 'date_of_birth': '2999-01-01'})).status_code == 422
    assert client.post(root + 'treatment', headers=clinician, json=change({'plan': '  ', 'medications': []})).status_code == 422
    assert client.post(root + 'clinical-observations/o1', headers=clinician, json=change({'text': 'Note', 'observed_at': '2026-10-15T09:00:00'})).status_code == 422
