from datetime import datetime, timedelta, timezone

from conftest import login_headers, device_headers
from test_care_management import change


def event(system, offset=3600, duration=1800, status='scheduled'):
    start = system['now'][0] + offset
    return {'title': 'Patient session', 'start_at': datetime.fromtimestamp(start, timezone.utc).isoformat(),
            'end_at': datetime.fromtimestamp(start + duration, timezone.utc).isoformat(),
            'timezone': 'Asia/Kolkata', 'clinician_id': 'clinician-a', 'status': status, 'notes': 'Session notes'}


def test_schedule_overlap_reschedule_history_permissions_and_range(system):
    client = system['client']
    clinician = login_headers(client, 'clinician-a')
    route = '/api/v1/patients/patient-a/appointments/session-1'
    body = change(event(system))
    first = client.post(route, headers=clinician, json=body)
    assert first.status_code == 200, first.text
    assert first.json()['patient_name'] == 'Test patient-a'
    assert client.post(route, headers=clinician, json=body).json() == first.json()
    assert client.post(route.replace('session-1', 'session-2'), headers=clinician, json=change(event(system, 4000))).status_code == 409
    assert client.post(route.replace('session-1', 'session-2'), headers=clinician, json=change(event(system, 5400))).status_code == 200
    rescheduled = change(event(system, 7200), 'reschedule', 1)
    assert client.post(route, headers=clinician, json=rescheduled).json()['version'] == 2
    assert client.post(route, headers=clinician, json=change(event(system, 10000), 'stale', 1)).status_code == 409
    assert len(client.get('/api/v1/patients/patient-a/versions/appointment/session-1', headers=clinician).json()['items']) == 2
    for actor in ('caregiver-a', 'patient-a'):
        headers = login_headers(client, actor)
        assert client.get(route, headers=headers).status_code == 200
        assert client.post(route, headers=headers, json=rescheduled).status_code == 403
        assert client.get(route.replace('patient-a', 'patient-b'), headers=headers).status_code == 404
    assert client.post(route, headers=clinician, json=change({**event(system), 'clinician_id': 'caregiver-a'}, 'owner', 2)).status_code == 403
    start = datetime.fromtimestamp(system['now'][0], timezone.utc).isoformat()
    end = datetime.fromtimestamp(system['now'][0] + 86400, timezone.utc).isoformat()
    query = {'from_utc': start, 'to_utc': end, 'limit': 1}
    page = client.get('/api/v1/appointments', params=query, headers=clinician).json()
    assert len(page['items']) == 1 and page['next_after_id']
    assert len(client.get('/api/v1/appointments', params={**query, 'after_id': page['next_after_id']}, headers=clinician).json()['items']) == 1
    assert client.get('/api/v1/appointments', params={**query, 'patient_id': 'patient-b'}, headers=clinician).status_code == 404
    assert client.get('/api/v1/appointments', params={**query, 'from_utc': '2026-10-15T00:00:00'}, headers=clinician).status_code == 422
    assert client.get('/api/v1/appointments', params=query, headers=login_headers(client)).status_code == 403


def test_appointment_retry_after_time_passed_and_invalid_terminal_states(system):
    client = system['client']
    headers = login_headers(client, 'clinician-a')
    route = '/api/v1/patients/patient-a/appointments/retry'
    body = change(event(system, 1, 1))
    assert client.post(route, headers=headers, json=body).status_code == 200
    system['now'][0] += 5
    assert client.post(route, headers=headers, json=body).json()['version'] == 1
    assert client.post(route, headers=headers, json=change(event(system, status='completed'), 'future-complete', 1)).status_code == 422
    assert client.post(route, headers=headers, json=change(event(system, -1000, 100, 'completed'), 'complete', 1)).json()['data']['status'] == 'completed'


def test_inbox_persistent_bulk_state_is_separate_from_ack_and_scoped(system):
    client = system['client']
    patient = login_headers(client)
    caregiver = login_headers(client, 'caregiver-a')
    clinician = login_headers(client, 'clinician-a')
    for index in range(3):
        assert client.post('/api/v1/patients/patient-a/support', headers=patient,
                           json={'request_id': f's{index}', 'text': f'Patient request {index}', 'urgent': index == 0, 'request_type': 'special_request'}).status_code == 201
    page = client.get('/api/v1/notifications?limit=2', headers=caregiver).json()
    assert len(page['items']) == 2 and page['next_cursor']
    older = client.get('/api/v1/notifications', params={'limit': 2, 'cursor': page['next_cursor']}, headers=caregiver).json()
    assert len(older['items']) == 1 and not older['next_cursor']
    all_events = page['items'] + older['items']
    assert sum(item['urgent'] for item in all_events) == 1
    assert all(item['patient_id'] == 'patient-a' and item['target'] == 'support' for item in all_events)
    ids = [item['id'] for item in all_events]
    assert client.post('/api/v1/notifications/state', headers=caregiver, json={'ids': ids, 'read': True, 'important': True}).json()['updated'] == 3
    assert not client.get('/api/v1/notifications?state=unread', headers=caregiver).json()['items']
    assert len(client.get('/api/v1/notifications?state=important', headers=caregiver).json()['items']) == 3
    # Inbox reading did not acknowledge the underlying requests, or affect another user's read state.
    assert all(item['status'] == 'open' for item in client.get('/api/v1/patients/patient-a/support', headers=caregiver).json()['items'])
    assert len(client.get('/api/v1/notifications?state=unread', headers=clinician).json()['items']) == 3
    assert client.post('/api/v1/notifications/state', headers=caregiver, json={'ids': [ids[0], 'support:999999'], 'read': False}).status_code == 404
    assert not client.get('/api/v1/notifications?state=unread', headers=caregiver).json()['items']
    assert client.get('/api/v1/notifications?cursor=not-a-cursor', headers=caregiver).status_code == 422
    assert client.get('/api/v1/notifications', headers=patient).status_code == 403
    assert client.get('/api/v1/notifications', headers=device_headers()).status_code == 401
    client.post('/api/v1/patients/patient-b/support', headers=login_headers(client, 'patient-b'), json={'request_id': 'unassigned', 'text': 'Other private request'})
    assert not client.get('/api/v1/notifications?query=Other', headers=caregiver).json()['items']


def test_appointment_notifications_reminders_and_changed_assignment_scope(system):
    client = system['client']
    clinician = login_headers(client, 'clinician-a')
    caregiver = login_headers(client, 'caregiver-a')
    assert client.post('/api/v1/patients/patient-a/appointments/upcoming', headers=clinician, json=change(event(system))).status_code == 200
    messages = client.get('/api/v1/notifications?source=appointment', headers=caregiver).json()['items']
    assert len(messages) == 2
    assert any(item['id'].startswith('reminder:') for item in messages)
    assert not any(item['urgent'] for item in messages)
    with system['database'].connect() as con:
        con.execute("DELETE FROM assignments WHERE user_id='caregiver-a'")
    assert not client.get('/api/v1/notifications', headers=caregiver).json()['items']
    assert client.post('/api/v1/notifications/state', headers=caregiver, json={'ids': [messages[0]['id']], 'read': True}).status_code == 404


def test_patient_appointment_discovery_latest_versions_and_isolation(system):
    client = system['client']
    clinician = login_headers(client, 'clinician-a')
    patient = login_headers(client)
    other = login_headers(client, 'patient-b')
    root = '/api/v1/patients/patient-a/appointments'
    query = {'from_utc': datetime.fromtimestamp(system['now'][0], timezone.utc).isoformat(),
             'to_utc': datetime.fromtimestamp(system['now'][0] + 86400, timezone.utc).isoformat(), 'limit': 1}
    assert client.get(root, params=query, headers=patient).json() == {'items': [], 'next_after_id': None}
    for name, offset in [('later', 7200), ('earlier', 3600)]:
        assert client.post(root + '/' + name, headers=clinician, json=change(event(system, offset))).status_code == 200
    page = client.get(root, params=query, headers=patient).json()
    assert page['items'][0]['record_id'] == 'later' and page['next_after_id']
    second = client.get(root, params={**query, 'after_id': page['next_after_id']}, headers=patient).json()
    assert [item['record_id'] for item in second['items']] == ['earlier'] and second['next_after_id'] is None
    # Rescheduling replaces the old slot. Cancellation is still discoverable with its latest details.
    revised = {**event(system, 10800), 'title': 'Moved appointment', 'notes': 'Patient-facing updated details'}
    assert client.post(root + '/earlier', headers=clinician, json=change(revised, 'move', 1)).status_code == 200
    old_slot = {**query, 'to_utc': datetime.fromtimestamp(system['now'][0] + 5400, timezone.utc).isoformat()}
    assert not client.get(root, params=old_slot, headers=patient).json()['items']
    cancelled = {**revised, 'status': 'cancelled'}
    assert client.post(root + '/earlier', headers=clinician, json=change(cancelled, 'cancel', 2)).status_code == 200
    listed = client.get(root, params={**query, 'limit': 100}, headers=patient).json()['items']
    changed = next(item for item in listed if item['record_id'] == 'earlier')
    assert len(listed) == 2 and changed['version'] == 3
    assert changed['data'] == client.get(root + '/earlier', headers=patient).json()['data']
    assert changed['data']['status'] == 'cancelled' and changed['clinician_name'] == 'Test clinician-a'
    assert client.get(root, params=query, headers=other).status_code == 404
    assert client.get(root, params=query).status_code == 401
    assert client.get(root, params=query, headers=device_headers()).status_code == 401
    for actor in ('clinician-a', 'caregiver-a'):
        assert client.get(root, params=query, headers=login_headers(client, actor)).status_code == 403
    # The new patient route does not expand the staff calendar or grant writes.
    assert client.get('/api/v1/appointments', params=query, headers=patient).status_code == 403
    assert client.post(root + '/earlier', headers=patient, json=change(cancelled, 'forbidden', 3)).status_code == 403
    with system['database'].connect() as con:
        con.execute("INSERT INTO assignments VALUES ('clinician-a','patient-b')")
    other_root = root.replace('patient-a', 'patient-b')
    assert client.post(other_root + '/own', headers=clinician, json=change(event(system, 18000))).status_code == 200
    own = client.get(other_root, params=query, headers=other).json()['items']
    assert [item['record_id'] for item in own] == ['own'] and own[0]['patient_id'] == 'patient-b'
    assert client.get(other_root, params=query, headers=patient).status_code == 404


def test_patient_appointment_range_boundaries_and_invalid_queries(system):
    client = system['client']
    clinician = login_headers(client, 'clinician-a')
    patient = login_headers(client)
    root = '/api/v1/patients/patient-a/appointments'
    assert client.post(root + '/boundary', headers=clinician, json=change(event(system))).status_code == 200
    stamp = lambda offset: datetime.fromtimestamp(system['now'][0] + offset, timezone.utc).isoformat()
    query = {'from_utc': stamp(0), 'to_utc': stamp(86400)}
    assert not client.get(root, params={**query, 'to_utc': stamp(3600)}, headers=patient).json()['items']
    assert not client.get(root, params={**query, 'from_utc': stamp(5400)}, headers=patient).json()['items']
    offset_query = {'from_utc': datetime.fromtimestamp(system['now'][0], timezone.utc).astimezone(
        timezone(timedelta(hours=5, minutes=30))).isoformat(), 'to_utc': stamp(86400)}
    assert len(client.get(root, params=offset_query, headers=patient).json()['items']) == 1
    for bad in [{'from_utc': '2026-10-15T00:00:00'}, {'to_utc': stamp(0)}, {'to_utc': stamp(368 * 86400)},
                {'limit': 0}, {'limit': 201}, {'after_id': -1}]:
        assert client.get(root, params={**query, **bad}, headers=patient).status_code == 422
