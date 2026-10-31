"""Versioned care records. Sensor findings and patient self-reports remain separate."""
from datetime import date, datetime, timezone
import json
import re
import sqlite3
from typing import Annotated, Literal
from uuid import uuid4
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from fastapi import Depends, HTTPException, Query, Response
from pydantic import Field, field_validator, model_validator

from .database import iso_time
from .models import Contract, Identifier
from .security import hash_password, verify_password

Text = Annotated[str, Field(min_length=1, max_length=160)]


class Contact(Contract):
    name: Text
    relationship: Annotated[str, Field(min_length=1, max_length=80)]
    phone: Annotated[str, Field(min_length=1, max_length=80)]
    emergency: bool = Field(default=False, strict=True)


class Details(Contract):
    name: Text
    date_of_birth: date | None = None
    phone: str = Field(default='', max_length=80)
    contacts: list[Contact] = Field(default_factory=list, max_length=12)


class Medication(Contract):
    name: Text
    dose: str = Field(max_length=160)
    instructions: str = Field(max_length=1000)
    status: Literal['active', 'stopped'] = 'active'
    start_date: date | None = None
    end_date: date | None = None

    @model_validator(mode='after')
    def dates(self):
        if self.start_date and self.end_date and self.end_date < self.start_date:
            raise ValueError('Medication end must not precede start')
        return self


class Treatment(Contract):
    plan: str = Field(max_length=6000)
    medications: list[Medication] = Field(default_factory=list, max_length=30)


class ClinicalObservation(Contract):
    text: Annotated[str, Field(min_length=1, max_length=6000)]
    observed_at: datetime

    @field_validator('observed_at')
    @classmethod
    def explicit_time(cls, value):
        if value.utcoffset() is None:
            raise ValueError('Observation time needs a timezone')
        return value.astimezone(timezone.utc)


class Profile(Contract):
    name: Text
    phone: str = Field(default='', max_length=80)
    language: Literal['en', 'ta'] = 'en'
    timezone: str = Field(default='UTC', max_length=80)
    reduce_motion: bool = Field(default=False, strict=True)
    reduce_transparency: bool = Field(default=False, strict=True)

    @field_validator('timezone')
    @classmethod
    def known_timezone(cls, value):
        try:
            ZoneInfo(value)
        except (ZoneInfoNotFoundError, ValueError):
            raise ValueError('Choose an IANA timezone')
        return value


class Change(Contract):
    request_id: Identifier
    expected_version: int = Field(strict=True, ge=0)
    change_reason: str = Field(min_length=1, max_length=300)

    @field_validator('change_reason')
    @classmethod
    def reason(cls, value):
        if not value.strip():
            raise ValueError('A change reason is required')
        return value.strip()


class DetailsChange(Change):
    data: Details


class TreatmentChange(Change):
    data: Treatment


class ObservationChange(Change):
    data: ClinicalObservation


class ProfileChange(Change):
    data: Profile


class CaregiverAssignment(Contract):
    username: str | None = Field(default=None, max_length=128)

    @field_validator('username')
    @classmethod
    def normalize(cls, value):
        return value.strip().lower() or None if value is not None else None


class CaregiverChange(Change):
    data: CaregiverAssignment


class PatientCreate(Contract):
    request_id: Identifier
    username: str = Field(min_length=3, max_length=128)
    password: str = Field(min_length=12, max_length=256)
    details: Details

    @field_validator('username')
    @classmethod
    def email(cls, value):
        value = value.strip().lower()
        if not re.fullmatch(r'[^\s@]+@[^\s@]+\.[^\s@]+', value):
            raise ValueError('A valid email address is required')
        return value


SCHEMA = '''
CREATE TABLE IF NOT EXISTS care_versions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    subject_id TEXT NOT NULL REFERENCES users(id), kind TEXT NOT NULL,
    record_id TEXT NOT NULL, version INTEGER NOT NULL,
    request_id TEXT NOT NULL, actor_id TEXT NOT NULL REFERENCES users(id),
    data_json TEXT NOT NULL, change_reason TEXT NOT NULL, created_at REAL NOT NULL,
    UNIQUE(subject_id,kind,record_id,version), UNIQUE(subject_id,kind,record_id,request_id)
);
CREATE INDEX IF NOT EXISTS care_subject ON care_versions(subject_id,kind,record_id,version DESC);
CREATE TABLE IF NOT EXISTS patient_registrations (
    actor_id TEXT NOT NULL REFERENCES users(id), request_id TEXT NOT NULL,
    patient_id TEXT NOT NULL REFERENCES users(id), content_json TEXT NOT NULL,
    PRIMARY KEY(actor_id,request_id)
);
'''


def canonical(value):
    return json.dumps(value, ensure_ascii=False, sort_keys=True, separators=(',', ':'))


def version_response(con, row):
    author = con.execute('SELECT name FROM users WHERE id=?', (row['actor_id'],)).fetchone()
    return {'record_id': row['record_id'], 'version': row['version'], 'data': json.loads(row['data_json']),
            'author_id': row['actor_id'], 'author_name': author['name'],
            'created_at': iso_time(row['created_at']), 'change_reason': row['change_reason']}


def latest(con, subject, kind, record_id='current'):
    return con.execute('''SELECT * FROM care_versions WHERE subject_id=? AND kind=? AND record_id=?
        ORDER BY version DESC LIMIT 1''', (subject, kind, record_id)).fetchone()


def capture_baseline(con, subject, kind, data, user, now):
    if latest(con, subject, kind) is None:
        con.execute('''INSERT INTO care_versions(subject_id,kind,record_id,version,request_id,actor_id,data_json,change_reason,created_at)
            VALUES (?,?,'current',0,?,?,?,?,?)''', (subject, kind, 'baseline-' + uuid4().hex, user['id'], canonical(data), 'Initial account state captured before editing', now))


def store_version(con, subject, kind, record_id, body, user, now):
    payload = canonical(body.data.model_dump(mode='json'))
    existing = con.execute('''SELECT * FROM care_versions WHERE subject_id=? AND kind=? AND record_id=? AND request_id=?''',
                           (subject, kind, record_id, body.request_id)).fetchone()
    if existing:
        if existing['actor_id'] != user['id'] or existing['data_json'] != payload or existing['change_reason'] != body.change_reason or body.expected_version != existing['version'] - 1:
            raise HTTPException(409, 'Submission identity has different content')
        return version_response(con, existing)
    current = latest(con, subject, kind, record_id)
    version = current['version'] if current else 0
    if body.expected_version != version:
        raise HTTPException(409, 'Record changed; reload and review before saving')
    con.execute('''INSERT INTO care_versions(subject_id,kind,record_id,version,request_id,actor_id,data_json,change_reason,created_at)
        VALUES (?,?,?,?,?,?,?,?,?)''', (subject, kind, record_id, version + 1, body.request_id, user['id'], payload, body.change_reason, now))
    return version_response(con, latest(con, subject, kind, record_id))


def register_care_management(app, database, current_user, require_patient, clock):
    def staff(user, patient_id=None, clinician=False):
        if patient_id is not None:
            require_patient(user, patient_id)
        if user['role'] == 'patient' or (clinician and user['role'] != 'clinician'):
            raise HTTPException(403, 'This action requires an assigned clinician' if clinician else 'Staff access required')

    def valid_details(data):
        if not data.name.strip() or any(not contact.name.strip() or not contact.phone.strip() or not contact.relationship.strip() for contact in data.contacts):
            raise HTTPException(422, 'Names and contact fields must not be blank')
        if data.date_of_birth and data.date_of_birth > datetime.fromtimestamp(clock(), timezone.utc).date():
            raise HTTPException(422, 'Date of birth cannot be in the future')

    def read_current(subject, kind, fallback):
        with database.connect() as con:
            row = latest(con, subject, kind)
            return version_response(con, row) if row else {
                'record_id': 'current', 'version': 0, 'data': fallback,
                'author_id': None, 'author_name': None, 'created_at': None, 'change_reason': None}

    @app.post('/api/v1/patients', status_code=201)
    def create_patient(body: PatientCreate, response: Response, user=Depends(current_user)):
        staff(user, clinician=True)
        valid_details(body.details)
        identity = canonical(body.model_dump(mode='json', exclude={'password', 'request_id'}))
        encoded_password = hash_password(body.password)
        with database.connect() as con:
            con.execute('BEGIN IMMEDIATE')
            existing = con.execute('''SELECT r.*,u.password_hash FROM patient_registrations r JOIN users u ON r.patient_id=u.id
                WHERE r.actor_id=? AND r.request_id=?''', (user['id'], body.request_id)).fetchone()
            if existing:
                if existing['content_json'] != identity or not verify_password(body.password, existing['password_hash']):
                    raise HTTPException(409, 'Submission identity has different content')
                response.status_code = 200
                return {'id': existing['patient_id'], 'name': body.details.name.strip()}
            patient_id = 'patient-' + uuid4().hex
            try:
                con.execute("INSERT INTO users(id,username,name,role,password_hash) VALUES (?,?,?,'patient',?)",
                            (patient_id, body.username, body.details.name.strip(), encoded_password))
            except sqlite3.IntegrityError:
                raise HTTPException(409, 'Account already exists; contact your administrator for access')
            con.execute('INSERT INTO assignments VALUES (?,?)', (user['id'], patient_id))
            con.execute('INSERT INTO patient_registrations VALUES (?,?,?,?)', (user['id'], body.request_id, patient_id, identity))
            store_version(con, patient_id, 'details', 'current', DetailsChange(request_id=body.request_id,
                          expected_version=0, change_reason='Patient registered', data=body.details), user, clock())
            return {'id': patient_id, 'name': body.details.name.strip()}

    @app.get('/api/v1/patients/{patient_id}/details')
    def details(patient_id: str, user=Depends(current_user)):
        require_patient(user, patient_id)
        with database.connect() as con:
            name = con.execute('SELECT name FROM users WHERE id=?', (patient_id,)).fetchone()['name']
        return read_current(patient_id, 'details', {'name': name, 'date_of_birth': None, 'phone': '', 'contacts': []})

    @app.get('/api/v1/patients/{patient_id}/care-team')
    def care_team(patient_id: str, user=Depends(current_user)):
        require_patient(user, patient_id)
        with database.connect() as con:
            rows = con.execute("SELECT u.id,u.name,u.role FROM users u JOIN assignments a ON a.user_id=u.id WHERE a.patient_id=? AND u.active=1 AND u.role IN ('clinician','caregiver') ORDER BY u.role,u.name", (patient_id,)).fetchall()
            return {'items': [dict(row) for row in rows]}

    @app.post('/api/v1/patients/{patient_id}/details')
    def save_details(patient_id: str, body: DetailsChange, user=Depends(current_user)):
        staff(user, patient_id)
        valid_details(body.data)
        with database.connect() as con:
            con.execute('BEGIN IMMEDIATE')
            row = latest(con, patient_id, 'details')
            prior = json.loads(row['data_json']) if row else {'name': con.execute('SELECT name FROM users WHERE id=?', (patient_id,)).fetchone()['name'], 'date_of_birth': None, 'phone': '', 'contacts': []}
            if user['role'] == 'caregiver' and any(body.data.model_dump(mode='json')[key] != prior[key] for key in ('name', 'date_of_birth')):
                raise HTTPException(403, 'Caregivers may update contact information only')
            capture_baseline(con, patient_id, 'details', prior, user, clock())
            result = store_version(con, patient_id, 'details', 'current', body, user, clock())
            # A retry of an older version must never revert the current identity.
            current = latest(con, patient_id, 'details')
            con.execute('UPDATE users SET name=? WHERE id=?', (json.loads(current['data_json'])['name'].strip(), patient_id))
            return result

    @app.get('/api/v1/patients/{patient_id}/treatment')
    def treatment(patient_id: str, user=Depends(current_user)):
        require_patient(user, patient_id)
        return read_current(patient_id, 'treatment', {'plan': '', 'medications': []})

    @app.post('/api/v1/patients/{patient_id}/treatment')
    def save_treatment(patient_id: str, body: TreatmentChange, user=Depends(current_user)):
        staff(user, patient_id, clinician=True)
        if not body.data.plan.strip() and not body.data.medications:
            raise HTTPException(422, 'A treatment plan or medication is required')
        if any(not medication.name.strip() for medication in body.data.medications):
            raise HTTPException(422, 'Medication names must not be blank')
        with database.connect() as con:
            con.execute('BEGIN IMMEDIATE')
            return store_version(con, patient_id, 'treatment', 'current', body, user, clock())

    @app.get('/api/v1/patients/{patient_id}/clinical-observations')
    def observations(patient_id: str, limit: int = Query(20, ge=1, le=100), before_id: int | None = Query(None, ge=1), user=Depends(current_user)):
        require_patient(user, patient_id)
        with database.connect() as con:
            rows = con.execute('''SELECT v.* FROM care_versions v WHERE subject_id=? AND kind='observation'
                AND version=(SELECT MAX(version) FROM care_versions x WHERE x.subject_id=v.subject_id AND x.kind=v.kind AND x.record_id=v.record_id)
                AND (? IS NULL OR id < ?) ORDER BY id DESC LIMIT ?''', (patient_id, before_id, before_id, limit + 1)).fetchall()
            return {'items': [version_response(con, row) for row in rows[:limit]], 'next_before_id': rows[limit - 1]['id'] if len(rows) > limit else None}

    @app.post('/api/v1/patients/{patient_id}/clinical-observations/{record_id}')
    def save_observation(patient_id: str, record_id: Identifier, body: ObservationChange, user=Depends(current_user)):
        staff(user, patient_id, clinician=True)
        if not body.data.text.strip():
            raise HTTPException(422, 'Observation text must not be blank')
        with database.connect() as con:
            con.execute('BEGIN IMMEDIATE')
            return store_version(con, patient_id, 'observation', record_id, body, user, clock())

    @app.get('/api/v1/patients/{patient_id}/clinical-observations/{record_id}')
    def observation(patient_id: str, record_id: Identifier, user=Depends(current_user)):
        require_patient(user, patient_id)
        with database.connect() as con:
            row = latest(con, patient_id, 'observation', record_id)
            if not row:
                raise HTTPException(404, 'Observation not found')
            return version_response(con, row)

    @app.get('/api/v1/patients/{patient_id}/versions/{kind}/{record_id}')
    def versions(patient_id: str, kind: Literal['details', 'treatment', 'observation', 'appointment', 'caregiver'], record_id: Identifier,
                 limit: int = Query(20, ge=1, le=100), before_version: int | None = Query(None, ge=0), user=Depends(current_user)):
        staff(user, patient_id)
        with database.connect() as con:
            rows = con.execute('''SELECT * FROM care_versions WHERE subject_id=? AND kind=? AND record_id=?
                AND (? IS NULL OR version < ?) ORDER BY version DESC LIMIT ?''',
                (patient_id, kind, record_id, before_version, before_version, limit + 1)).fetchall()
            return {'items': [version_response(con, row) for row in rows[:limit]], 'next_before_version': rows[limit - 1]['version'] if len(rows) > limit else None}

    @app.get('/api/v1/profile')
    def profile(user=Depends(current_user)):
        return read_current(user['id'], 'profile', {'name': user['name'], 'phone': '', 'language': 'en', 'timezone': 'UTC'})

    @app.post('/api/v1/profile')
    def save_profile(body: ProfileChange, user=Depends(current_user)):
        if not body.data.name.strip():
            raise HTTPException(422, 'Name must not be blank')
        if user['role'] == 'patient' and body.data.name != user['name']:
            raise HTTPException(403, 'Patient identity changes require an assigned clinician')
        with database.connect() as con:
            con.execute('BEGIN IMMEDIATE')
            capture_baseline(con, user['id'], 'profile', {'name': user['name'], 'phone': '', 'language': 'en', 'timezone': 'UTC'}, user, clock())
            result = store_version(con, user['id'], 'profile', 'current', body, user, clock())
            current = latest(con, user['id'], 'profile')
            con.execute('UPDATE users SET name=? WHERE id=?', (json.loads(current['data_json'])['name'].strip(), user['id']))
            return result

    def assigned_caregiver(con, patient_id):
        row = con.execute("SELECT u.username FROM users u JOIN assignments a ON a.user_id=u.id WHERE a.patient_id=? AND u.role='caregiver' ORDER BY u.id LIMIT 1", (patient_id,)).fetchone()
        return {'username': row['username'] if row else None}

    @app.get('/api/v1/patients/{patient_id}/caregiver')
    def caregiver_assignment(patient_id: str, user=Depends(current_user)):
        require_patient(user, patient_id)
        with database.connect() as con:
            fallback = assigned_caregiver(con, patient_id)
        return read_current(patient_id, 'caregiver', fallback)

    @app.post('/api/v1/patients/{patient_id}/caregiver')
    def save_caregiver(patient_id: str, body: CaregiverChange, user=Depends(current_user)):
        staff(user, patient_id, clinician=True)
        with database.connect() as con:
            con.execute('BEGIN IMMEDIATE')
            retry = con.execute("SELECT 1 FROM care_versions WHERE subject_id=? AND kind='caregiver' AND request_id=?", (patient_id, body.request_id)).fetchone()
            target = None
            if not retry and body.data.username:
                target = con.execute("SELECT id FROM users WHERE username=? AND role='caregiver' AND active=1", (body.data.username,)).fetchone()
                if not target:
                    raise HTTPException(422, 'Enter an existing active caregiver account')
                if con.execute('SELECT 1 FROM assignments WHERE user_id=? AND patient_id<>?', (target['id'], patient_id)).fetchone():
                    raise HTTPException(409, 'This caregiver is already assigned to another patient')
            capture_baseline(con, patient_id, 'caregiver', assigned_caregiver(con, patient_id), user, clock())
            result = store_version(con, patient_id, 'caregiver', 'current', body, user, clock())
            if not retry:
                con.execute("DELETE FROM assignments WHERE patient_id=? AND user_id IN (SELECT id FROM users WHERE role='caregiver')", (patient_id,))
                if target:
                    con.execute('INSERT INTO assignments(user_id,patient_id) VALUES (?,?)', (target['id'], patient_id))
            return result
