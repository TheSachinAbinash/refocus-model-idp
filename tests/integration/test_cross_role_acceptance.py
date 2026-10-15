"""Cross-role acceptance uses only the per-test temporary database."""
from datetime import datetime, timezone

from fastapi.testclient import TestClient

from conftest import device_headers, login_headers
from refocus_api.main import create_app
from test_care_management import change


def test_registered_patient_care_schedule_support_and_revoked_caregiver(system):
    client = system['client']
    clinician = login_headers(client, 'clinician-a')
    caregiver = login_headers(client, 'caregiver-a')
    outsider = login_headers(client, 'patient-b')
    registration = {
        'request_id': 'acceptance-register', 'username': 'qa.workflow@example.test',
        'password': 'isolated-test-password',
        'details': {'name': 'QA Workflow Patient', 'phone': '555-0100', 'contacts': [
            {'name': 'QA Contact', 'relationship': 'Test contact', 'phone': '555-0101', 'emergency': True},
        ]},
    }
    registered = client.post('/api/v1/patients', headers=clinician, json=registration)
    assert registered.status_code == 201
    patient_id = registered.json()['id']
    root = f'/api/v1/patients/{patient_id}'
    signed_in = client.post('/api/v1/auth/login', json={
        'username': registration['username'], 'password': registration['password'],
    })
    assert signed_in.status_code == 200
    patient = {'Authorization': 'Bearer ' + signed_in.json()['access_token']}
    assert client.get(root + '/details', headers=caregiver).status_code == 404
    # Move this isolated caregiver from the seeded patient using the public API.
    assert client.post('/api/v1/patients/patient-a/caregiver', headers=clinician,
                       json=change({'username': None}, 'release-caregiver')).status_code == 200
    assert client.post(root + '/caregiver', headers=clinician,
                       json=change({'username': 'caregiver-a'}, 'assign-caregiver')).status_code == 200
    assert client.get('/api/v1/patients', headers=caregiver).json()['items'] == [registered.json()]
    assert {member['role'] for member in client.get(root + '/care-team', headers=patient).json()['items']} == {'clinician', 'caregiver'}

    treatment = {'plan': 'QA plan version one', 'medications': [
        {'name': 'QA placeholder medicine', 'dose': 'Test-only recorded dose', 'instructions': 'Not medical advice'},
    ]}
    first_body = change(treatment, 'care-one')
    first = client.post(root + '/treatment', headers=clinician, json=first_body)
    assert first.status_code == 200
    for actor in (patient, caregiver):
        assert client.get(root + '/treatment', headers=actor).json() == first.json()
        assert client.post(root + '/treatment', headers=actor, json=first_body).status_code == 403
    second = client.post(root + '/treatment', headers=clinician,
                         json=change({**treatment, 'plan': 'QA revised plan'}, 'care-two', 1))
    assert second.status_code == 200 and second.json()['version'] == 2
    # Lost-response replay must not overwrite an intervening confirmed revision.
    assert client.post(root + '/treatment', headers=clinician, json=first_body).json()['version'] == 1
    assert client.get(root + '/treatment', headers=patient).json() == second.json()
    assert client.post(root + '/treatment', headers=clinician,
                       json=change(treatment, 'stale-care', 1)).status_code == 409

    details = client.get(root + '/details', headers=caregiver).json()
    contact_change = change({**details['data'], 'phone': '555-0102'}, 'contact-update', details['version'])
    contact = client.post(root + '/details', headers=caregiver, json=contact_change)
    assert contact.status_code == 200
    assert client.get(root + '/details', headers=patient).json() == contact.json()
    forbidden_identity = change({**contact.json()['data'], 'name': 'Forbidden rename'}, 'identity', contact.json()['version'])
    assert client.post(root + '/details', headers=caregiver, json=forbidden_identity).status_code == 403
    assert client.post(root + '/details', headers=patient, json=forbidden_identity).status_code == 403

    observed_at = datetime.fromtimestamp(system['now'][0], timezone.utc).isoformat()
    observation = client.post(root + '/clinical-observations/qa-observation', headers=clinician,
                              json=change({'text': 'QA clinician observation', 'observed_at': observed_at}, 'observe'))
    assert observation.status_code == 200
    for actor in (patient, caregiver):
        assert client.get(root + '/clinical-observations', headers=actor).json()['items'] == [observation.json()]

    start = system['now'][0] + 3600
    appointment_data = {'title': 'QA review appointment',
                        'start_at': datetime.fromtimestamp(start, timezone.utc).isoformat(),
                        'end_at': datetime.fromtimestamp(start + 1800, timezone.utc).isoformat(),
                        'timezone': 'Asia/Kolkata', 'clinician_id': 'clinician-a', 'status': 'scheduled', 'notes': 'Synthetic QA session'}
    appointment_route = root + '/appointments/qa-visit'
    appointment = client.post(appointment_route, headers=clinician, json=change(appointment_data, 'schedule'))
    assert appointment.status_code == 200
    for actor in (patient, caregiver):
        assert client.get(appointment_route, headers=actor).json() == appointment.json()
        assert client.post(appointment_route, headers=actor, json=change(appointment_data, 'denied')).status_code == 403
    query = {'from_utc': observed_at, 'to_utc': datetime.fromtimestamp(start + 86400, timezone.utc).isoformat()}
    assert client.get('/api/v1/appointments', headers=caregiver, params=query).json()['items'] == [appointment.json()]
    assert client.get(root + '/appointments', headers=patient, params=query).json()['items'] == [appointment.json()]
    # The staff calendar remains separate from the patient-scoped list.
    assert client.get('/api/v1/appointments', headers=patient, params=query).status_code == 403
    profile = client.get('/api/v1/profile', headers=patient).json()
    preferences = change({**profile['data'], 'language': 'ta', 'timezone': 'Asia/Kolkata'}, 'preferences', profile['version'])
    assert client.post('/api/v1/profile', headers=patient, json=preferences).json()['data']['language'] == 'ta'

    note_body = {'request_id': 'qa-note', 'text': 'Synthetic patient note'}
    support_body = {'request_id': 'qa-support', 'text': 'Synthetic support request', 'request_type': 'special_request', 'urgent': True}
    note = client.post(root + '/notes', headers=patient, json=note_body)
    support = client.post(root + '/support', headers=patient, json=support_body)
    assert note.status_code == support.status_code == 201
    assert client.post(root + '/notes', headers=patient, json=note_body).json() == note.json()
    assert client.post(root + '/support', headers=patient, json=support_body).json() == support.json()
    for actor in (clinician, caregiver):
        assert client.get(root + '/notes', headers=actor).json()['items'] == [note.json()]
    notification_id = 'support:' + str(support.json()['id'])
    assert client.post('/api/v1/notifications/state', headers=caregiver,
                       json={'ids': [notification_id], 'read': True}).status_code == 200
    assert client.get(root + '/support', headers=patient).json()['items'][0]['status'] == 'open'
    ack_route = root + f"/support/{support.json()['id']}/ack"
    for actor in (patient, clinician):
        assert client.post(ack_route, headers=actor).status_code == 403
    acknowledged = client.post(ack_route, headers=caregiver)
    assert acknowledged.status_code == 200 and acknowledged.json()['acknowledged_by'] == 'caregiver-a'
    system['now'][0] += 1
    assert client.post(ack_route, headers=caregiver).json() == acknowledged.json()
    assert client.get(root + '/support', headers=patient).json()['items'] == [acknowledged.json()]

    protected_reads = ['/details', '/treatment', '/clinical-observations', '/clinical-observations/qa-observation',
                       '/care-team', '/caregiver', '/appointments/qa-visit', '/notes', '/support', '/checks', '/devices']
    for suffix in protected_reads:
        assert client.get(root + suffix, headers=outsider).status_code == 404
        assert client.get(root + suffix, headers=device_headers()).status_code == 401
    assert client.post(root + '/caregiver', headers=clinician,
                       json=change({'username': None}, 'revoke-caregiver', 1)).status_code == 200
    for suffix in protected_reads:
        assert client.get(root + suffix, headers=caregiver).status_code == 404
    assert client.post(ack_route, headers=caregiver).status_code == 404
    assert client.post(root + '/details', headers=caregiver, json=contact_change).status_code == 404
    assert client.post('/api/v1/notifications/state', headers=caregiver,
                       json={'ids': [notification_id], 'read': False}).status_code == 404
    assert not client.get('/api/v1/notifications', headers=caregiver).json()['items']
    with TestClient(create_app(system['settings'], clock=lambda: system['now'][0])) as restarted:
        assert restarted.get(root + '/treatment', headers=patient).json() == second.json()
        assert restarted.get(root + '/support', headers=patient).json()['items'] == [acknowledged.json()]
        assert restarted.get(root + '/details', headers=caregiver).status_code == 404
        assert restarted.post('/api/v1/auth/logout', headers=patient).status_code == 204
        assert restarted.get(root + '/treatment', headers=patient).status_code == 401
