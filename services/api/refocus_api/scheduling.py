import base64
from datetime import datetime, timezone
import json
import math
from typing import Annotated, Literal

from fastapi import Depends, HTTPException, Query
from pydantic import Field, model_validator

from .care_management import Change, Profile, canonical, latest, store_version, version_response
from .database import iso_time
from .models import Contract, Identifier


class Appointment(Contract):
    title: str = Field(min_length=1, max_length=160)
    start_at: datetime
    end_at: datetime
    timezone: str = Field(min_length=1, max_length=80)
    clinician_id: Identifier
    status: Literal['scheduled', 'completed', 'cancelled', 'missed'] = 'scheduled'
    notes: str = Field(default='', max_length=2000)

    @model_validator(mode='after')
    def valid_time(self):
        if not self.title.strip():
            raise ValueError('Appointment title is required')
        if self.start_at.utcoffset() is None or self.end_at.utcoffset() is None:
            raise ValueError('Appointment times need explicit timezones')
        self.start_at = self.start_at.astimezone(timezone.utc)
        self.end_at = self.end_at.astimezone(timezone.utc)
        if not 0 < (self.end_at - self.start_at).total_seconds() <= 86400:
            raise ValueError('An appointment must last more than zero and at most 24 hours')
        Profile(name='Timezone validation', timezone=self.timezone)
        return self


class AppointmentChange(Change):
    data: Appointment


class InboxUpdate(Contract):
    ids: list[Annotated[str, Field(min_length=1, max_length=160)]] = Field(min_length=1, max_length=100)
    read: bool | None = Field(default=None, strict=True)
    important: bool | None = Field(default=None, strict=True)

    @model_validator(mode='after')
    def action(self):
        if self.read is None and self.important is None:
            raise ValueError('Choose an inbox action')
        return self


SCHEMA = '''
CREATE TABLE IF NOT EXISTS notification_state (
    user_id TEXT NOT NULL REFERENCES users(id), notification_id TEXT NOT NULL,
    is_read INTEGER NOT NULL DEFAULT 0, important INTEGER NOT NULL DEFAULT 0,
    updated_at REAL NOT NULL, PRIMARY KEY(user_id,notification_id)
);
'''

# Events are derived from authoritative records, scoped on every read/update. Read state is
# independent of support acknowledgement. Device findings never generate urgent events.
EVENTS = '''
SELECT 'support:'||s.id AS notification_id,s.patient_id,s.created_at,'support' AS source,
       'support' AS target,s.text AS text,s.urgent AS urgent,NULL AS appointment_at,NULL AS appointment_status
FROM support_requests s
UNION ALL
SELECT 'appointment:'||v.record_id||':'||v.version,v.subject_id,v.created_at,'appointment',
       'appointments',json_extract(v.data_json,'$.title'),0,json_extract(v.data_json,'$.start_at'),json_extract(v.data_json,'$.status')
FROM care_versions v WHERE v.kind='appointment'
UNION ALL
SELECT 'reminder:'||v.record_id||':'||v.version,v.subject_id,
       unixepoch(json_extract(v.data_json,'$.start_at'))-86400,'appointment','appointments',
       json_extract(v.data_json,'$.title'),0,json_extract(v.data_json,'$.start_at'),'scheduled'
FROM care_versions v WHERE v.kind='appointment' AND json_extract(v.data_json,'$.status')='scheduled'
AND v.version=(SELECT MAX(x.version) FROM care_versions x WHERE x.subject_id=v.subject_id AND x.kind=v.kind AND x.record_id=v.record_id)
AND unixepoch(json_extract(v.data_json,'$.start_at')) BETWEEN :now AND :now+86400
UNION ALL
SELECT 'care:'||v.id,v.subject_id,v.created_at,'care_update',
       CASE WHEN v.kind IN ('details','caregiver') THEN 'details' WHEN v.kind='treatment' THEN 'treatment' ELSE 'observations' END,
       v.change_reason,0,NULL,NULL FROM care_versions v WHERE v.kind IN ('details','treatment','observation','caregiver') AND v.version>0 AND v.actor_id<>:user_id
'''
SCOPED_EVENTS = f'''SELECT e.*,p.name AS patient_name,COALESCE(n.is_read,0) AS is_read,COALESCE(n.important,0) AS important
FROM ({EVENTS}) e JOIN users p ON p.id=e.patient_id AND p.active=1
JOIN assignments a ON a.patient_id=e.patient_id AND a.user_id=:user_id
LEFT JOIN notification_state n ON n.user_id=:user_id AND n.notification_id=e.notification_id'''


def register_scheduling(app, database, current_user, require_patient, clock):
    def staff(user):
        if user['role'] == 'patient':
            raise HTTPException(403, 'Staff access required')

    def appointment_response(con, row):
        result = version_response(con, row)
        patient = con.execute('SELECT name FROM users WHERE id=?', (row['subject_id'],)).fetchone()
        clinician = con.execute('SELECT name FROM users WHERE id=?', (json.loads(row['data_json'])['clinician_id'],)).fetchone()
        return {**result, 'patient_id': row['subject_id'], 'patient_name': patient['name'], 'clinician_name': clinician['name']}

    @app.post('/api/v1/patients/{patient_id}/appointments/{record_id}')
    def save_appointment(patient_id: str, record_id: Identifier, body: AppointmentChange, user=Depends(current_user)):
        require_patient(user, patient_id)
        if user['role'] != 'clinician' or body.data.clinician_id != user['id']:
            raise HTTPException(403, 'Only the appointment clinician can schedule or edit a session')
        now = clock()
        with database.connect() as con:
            con.execute('BEGIN IMMEDIATE')
            prior = latest(con, patient_id, 'appointment', record_id)
            if prior and json.loads(prior['data_json'])['clinician_id'] != user['id']:
                raise HTTPException(403, 'Another clinician owns this session')
            retry = con.execute('''SELECT 1 FROM care_versions WHERE subject_id=? AND kind='appointment' AND record_id=? AND request_id=?''', (patient_id, record_id, body.request_id)).fetchone()
            if not retry and body.data.status == 'scheduled' and body.data.end_at.timestamp() <= now:
                raise HTTPException(422, 'A scheduled session must end in the future')
            if not retry and body.data.status in ('completed', 'missed') and body.data.end_at.timestamp() > now:
                raise HTTPException(422, 'Future sessions cannot be completed or missed')
            if not retry and body.data.status == 'scheduled':
                overlap = con.execute('''SELECT 1 FROM care_versions v WHERE v.kind='appointment'
                    AND NOT(v.subject_id=? AND v.record_id=?)
                    AND v.version=(SELECT MAX(x.version) FROM care_versions x WHERE x.subject_id=v.subject_id AND x.kind=v.kind AND x.record_id=v.record_id)
                    AND json_extract(v.data_json,'$.clinician_id')=? AND json_extract(v.data_json,'$.status')='scheduled'
                    AND julianday(json_extract(v.data_json,'$.start_at'))<julianday(?)
                    AND julianday(json_extract(v.data_json,'$.end_at'))>julianday(?)''',
                    (patient_id, record_id, user['id'], body.data.end_at.isoformat(), body.data.start_at.isoformat())).fetchone()
                if overlap:
                    raise HTTPException(409, 'This clinician already has an overlapping session')
            result = store_version(con, patient_id, 'appointment', record_id, body, user, now)
            row = con.execute('''SELECT * FROM care_versions WHERE subject_id=? AND kind='appointment' AND record_id=? AND version=?''', (patient_id, record_id, result['version'])).fetchone()
            return appointment_response(con, row)

    @app.get('/api/v1/patients/{patient_id}/appointments/{record_id}')
    def appointment(patient_id: str, record_id: Identifier, user=Depends(current_user)):
        require_patient(user, patient_id)
        with database.connect() as con:
            row = latest(con, patient_id, 'appointment', record_id)
            if not row:
                raise HTTPException(404, 'Appointment not found')
            return appointment_response(con, row)

    @app.get('/api/v1/appointments')
    def appointments(from_utc: datetime, to_utc: datetime, patient_id: str | None = None,
                     limit: int = Query(100, ge=1, le=200), after_id: int = Query(0, ge=0), user=Depends(current_user)):
        staff(user)
        if patient_id:
            require_patient(user, patient_id)
        if from_utc.utcoffset() is None or to_utc.utcoffset() is None or not 0 < (to_utc - from_utc).total_seconds() <= 367 * 86400:
            raise HTTPException(422, 'Choose a timezone-aware range of at most a year')
        with database.connect() as con:
            rows = con.execute('''SELECT v.* FROM care_versions v JOIN assignments a ON v.subject_id=a.patient_id AND a.user_id=?
                WHERE v.kind='appointment' AND (? IS NULL OR v.subject_id=?) AND v.id>?
                AND v.version=(SELECT MAX(x.version) FROM care_versions x WHERE x.subject_id=v.subject_id AND x.kind=v.kind AND x.record_id=v.record_id)
                AND julianday(json_extract(v.data_json,'$.start_at'))<julianday(?)
                AND julianday(json_extract(v.data_json,'$.end_at'))>julianday(?) ORDER BY v.id LIMIT ?''',
                (user['id'], patient_id, patient_id, after_id, to_utc.isoformat(), from_utc.isoformat(), limit + 1)).fetchall()
            return {'items': [appointment_response(con, row) for row in rows[:limit]], 'next_after_id': rows[limit - 1]['id'] if len(rows) > limit else None}

    @app.get('/api/v1/patients/{patient_id}/appointments')
    def patient_appointments(patient_id: str, from_utc: datetime, to_utc: datetime,
                             limit: int = Query(100, ge=1, le=200), after_id: int = Query(0, ge=0), user=Depends(current_user)):
        require_patient(user, patient_id)
        if user['role'] != 'patient':
            raise HTTPException(403, 'Use the staff calendar for assigned patient appointments')
        if from_utc.utcoffset() is None or to_utc.utcoffset() is None or not 0 < (to_utc - from_utc).total_seconds() <= 367 * 86400:
            raise HTTPException(422, 'Choose a timezone-aware range of at most a year')
        with database.connect() as con:
            # The subject comes from the authorized path, never from a caller-supplied staff filter.
            # Include cancelled sessions so refresh can communicate the latest saved status.
            rows = con.execute('''SELECT v.* FROM care_versions v
                WHERE v.subject_id=? AND v.kind='appointment' AND v.id>?
                AND v.version=(SELECT MAX(x.version) FROM care_versions x WHERE x.subject_id=v.subject_id AND x.kind=v.kind AND x.record_id=v.record_id)
                AND julianday(json_extract(v.data_json,'$.start_at'))<julianday(?)
                AND julianday(json_extract(v.data_json,'$.end_at'))>julianday(?) ORDER BY v.id LIMIT ?''',
                (patient_id, after_id, to_utc.isoformat(), from_utc.isoformat(), limit + 1)).fetchall()
            return {'items': [appointment_response(con, row) for row in rows[:limit]], 'next_after_id': rows[limit - 1]['id'] if len(rows) > limit else None}

    @app.get('/api/v1/notifications')
    def notifications(state: Literal['all', 'unread', 'important'] = 'all', source: Literal['all', 'support', 'appointment', 'care_update'] = 'all',
                      query: str = Query('', max_length=160), cursor: str | None = Query(None, max_length=2048), limit: int = Query(40, ge=1, le=100), user=Depends(current_user)):
        staff(user)
        before, before_id = None, None
        if cursor:
            try:
                before, before_id = json.loads(base64.urlsafe_b64decode(cursor.encode()))
                if not isinstance(before, (float, int)) or not math.isfinite(before) or not isinstance(before_id, str) or len(before_id) > 160:
                    raise ValueError()
            except (ValueError, TypeError, UnicodeError):
                raise HTTPException(422, 'Invalid inbox cursor')
        params = {'user_id': user['id'], 'now': clock(), 'state': state, 'source': source, 'query': '%' + query + '%',
                  'before': before, 'before_id': before_id, 'limit': limit + 1}
        with database.connect() as con:
            rows = con.execute(f'''SELECT * FROM ({SCOPED_EVENTS}) WHERE (:state='all' OR (:state='unread' AND is_read=0) OR (:state='important' AND important=1))
                AND (:source='all' OR source=:source) AND (patient_name LIKE :query OR text LIKE :query)
                AND (:before IS NULL OR created_at<:before OR (created_at=:before AND notification_id<:before_id))
                ORDER BY created_at DESC,notification_id DESC LIMIT :limit''', params).fetchall()
            items = [{'id': row['notification_id'], 'patient_id': row['patient_id'], 'patient_name': row['patient_name'],
                      'created_at': iso_time(row['created_at']), 'source': row['source'], 'target': row['target'], 'text': row['text'],
                      'appointment_at': row['appointment_at'], 'appointment_status': row['appointment_status'],
                      'urgent': bool(row['urgent']), 'read': bool(row['is_read']), 'important': bool(row['important'])} for row in rows[:limit]]
            next_cursor = base64.urlsafe_b64encode(canonical([rows[limit-1]['created_at'], rows[limit-1]['notification_id']]).encode()).decode() if len(rows) > limit else None
            unread_total = con.execute(f'SELECT COUNT(*) FROM ({SCOPED_EVENTS}) WHERE is_read=0', params).fetchone()[0]
            return {'items': items, 'next_cursor': next_cursor, 'unread_total': unread_total}

    @app.post('/api/v1/notifications/state')
    def inbox_state(body: InboxUpdate, user=Depends(current_user)):
        staff(user)
        ids = list(dict.fromkeys(body.ids))
        with database.connect() as con:
            con.execute('BEGIN IMMEDIATE')
            params = {'user_id': user['id'], 'now': clock(), **{f'id{i}': value for i, value in enumerate(ids)}}
            placeholders = ','.join(f':id{i}' for i in range(len(ids)))
            allowed = con.execute(f'SELECT notification_id FROM ({SCOPED_EVENTS}) WHERE notification_id IN ({placeholders})', params).fetchall()
            if {row['notification_id'] for row in allowed} != set(ids):
                raise HTTPException(404, 'Notification not found')
            for notification_id in ids:
                con.execute('''INSERT INTO notification_state(user_id,notification_id,is_read,important,updated_at) VALUES (?,?,?,?,?)
                    ON CONFLICT(user_id,notification_id) DO UPDATE SET is_read=COALESCE(?,is_read),important=COALESCE(?,important),updated_at=excluded.updated_at''',
                    (user['id'], notification_id, int(body.read or False), int(body.important or False), clock(), body.read, body.important))
        return {'updated': len(ids)}
