import csv
from datetime import datetime
import io
import json
import math
from typing import Literal
from uuid import uuid4

from fastapi import Depends, HTTPException, Query, Response

from .database import check_response, check_where, expire_commands, iso_time
from .models import CommandAck, CommandCreate, NoteCreate, Observation, RemoteCommand, SupportCreate


def command_response(row):
    return {
        'command_id': row['command_id'], 'request_id': row['request_id'], 'device_id': row['device_id'],
        'status': row['status'], 'created_at': iso_time(row['created_at']), 'expires_at': iso_time(row['expires_at']),
        'accepted_at': iso_time(row['accepted_at']) if row['accepted_at'] is not None else None,
        'finished_at': iso_time(row['finished_at']) if row['finished_at'] is not None else None,
        'reason_code': row['reason_code'], 'record_id': row['record_id'],
        'late_completion': bool(row['late_completion']),
        'data_source': 'fixture' if row['is_fixture'] else 'hardware',
    }


def care_response(row, support=False):
    result = {key: row[key] for key in ('id', 'patient_id', 'request_id', 'text', 'check_record_id')}
    result['created_at'] = iso_time(row['created_at'])
    result['record_type'] = 'support_request' if support else 'self_report'
    if support:
        result.update(status='acknowledged' if row['acknowledged_at'] is not None else 'open',
                      acknowledged_at=iso_time(row['acknowledged_at']) if row['acknowledged_at'] is not None else None,
                      acknowledged_by=row['acknowledged_by'], request_type=row['request_type'], urgent=bool(row['urgent']))
    return result


def filters(from_utc: datetime | None = None, to_utc: datetime | None = None,
            vision: Observation | None = None, audio: Observation | None = None,
            source: Literal['fixture', 'hardware'] | None = None):
    for value in (from_utc, to_utc):
        if value is not None and value.utcoffset() is None:
            raise HTTPException(422, 'Date filters need an explicit timezone')
    if from_utc and to_utc and from_utc >= to_utc:
        raise HTTPException(422, 'Date range end must follow start')
    return {'from_utc': from_utc.timestamp() if from_utc else None,
            'to_utc': to_utc.timestamp() if to_utc else None, 'vision': vision, 'audio': audio, 'source': source}


def register_workflows(app, database, current_user, current_device, require_patient, settings, clock):
    def require_role(user, patient_id, role):
        require_patient(user, patient_id)
        if user['role'] != role:
            raise HTTPException(403, f'This action requires a {role} account')

    def create_care(table, patient_id, body, user, response):
        require_role(user, patient_id, 'patient')
        with database.connect() as con:
            con.execute('BEGIN IMMEDIATE')
            if body.check_record_id is not None and not con.execute(
                'SELECT 1 FROM checks WHERE id=? AND patient_id=?', (body.check_record_id, patient_id)).fetchone():
                raise HTTPException(404, 'Linked check not found')
            existing = con.execute(f'SELECT * FROM {table} WHERE patient_id=? AND request_id=?',
                                   (patient_id, body.request_id)).fetchone()
            if existing:
                if existing['text'] != body.text or existing['check_record_id'] != body.check_record_id:
                    raise HTTPException(409, 'Request identity already has different content')
                if table == 'support_requests' and (existing['request_type'] != body.request_type or bool(existing['urgent']) != body.urgent):
                    raise HTTPException(409, 'Request identity already has different content')
                response.status_code = 200
                return care_response(existing, table == 'support_requests')
            if table == 'support_requests':
                cursor = con.execute('INSERT INTO support_requests(patient_id,request_id,text,check_record_id,created_at,request_type,urgent) VALUES (?,?,?,?,?,?,?)',
                                     (patient_id, body.request_id, body.text, body.check_record_id, clock(), body.request_type, body.urgent))
            else:
                cursor = con.execute('INSERT INTO notes(patient_id,request_id,text,check_record_id,created_at) VALUES (?,?,?,?,?)',
                                     (patient_id, body.request_id, body.text, body.check_record_id, clock()))
            row = con.execute(f'SELECT * FROM {table} WHERE id=?', (cursor.lastrowid,)).fetchone()
            return care_response(row, table == 'support_requests')

    def list_care(table, patient_id, limit, before_id, user):
        require_patient(user, patient_id)
        with database.connect() as con:
            rows = con.execute(f'''SELECT * FROM {table} WHERE patient_id=? AND (? IS NULL OR id < ?)
                ORDER BY id DESC LIMIT ?''', (patient_id, before_id, before_id, limit + 1)).fetchall()
        return {'items': [care_response(row, table == 'support_requests') for row in rows[:limit]],
                'next_before_id': rows[limit - 1]['id'] if len(rows) > limit else None}

    @app.post('/api/v1/patients/{patient_id}/notes', status_code=201)
    def create_note(patient_id: str, body: NoteCreate, response: Response, user=Depends(current_user)):
        return create_care('notes', patient_id, body, user, response)

    @app.get('/api/v1/patients/{patient_id}/notes')
    def notes(patient_id: str, limit: int = Query(20, ge=1, le=100), before_id: int | None = Query(None, ge=1), user=Depends(current_user)):
        return list_care('notes', patient_id, limit, before_id, user)

    @app.post('/api/v1/patients/{patient_id}/support', status_code=201)
    def create_support(patient_id: str, body: SupportCreate, response: Response, user=Depends(current_user)):
        return create_care('support_requests', patient_id, body, user, response)

    @app.get('/api/v1/patients/{patient_id}/support')
    def support(patient_id: str, limit: int = Query(20, ge=1, le=100), before_id: int | None = Query(None, ge=1), user=Depends(current_user)):
        return list_care('support_requests', patient_id, limit, before_id, user)

    @app.post('/api/v1/patients/{patient_id}/support/{request_id}/ack')
    def acknowledge_support(patient_id: str, request_id: int, user=Depends(current_user)):
        require_role(user, patient_id, 'caregiver')
        with database.connect() as con:
            con.execute('BEGIN IMMEDIATE')
            row = con.execute('SELECT * FROM support_requests WHERE id=? AND patient_id=?', (request_id, patient_id)).fetchone()
            if not row:
                raise HTTPException(404, 'Support request not found')
            con.execute('UPDATE support_requests SET acknowledged_at=?, acknowledged_by=? WHERE id=? AND acknowledged_at IS NULL',
                        (clock(), user['id'], request_id))
            return care_response(con.execute('SELECT * FROM support_requests WHERE id=?', (request_id,)).fetchone(), True)

    @app.get('/api/v1/patients/{patient_id}/report')
    def report(patient_id: str, criteria=Depends(filters), user=Depends(current_user)):
        require_role(user, patient_id, 'clinician')
        where, values = check_where(patient_id, criteria)
        with database.connect() as con:
            total = con.execute(f'SELECT count(*) FROM checks WHERE {where}', values).fetchone()[0]
            counts = {}
            for branch in ('vision', 'audio'):
                counts[branch] = {row['observation']: row['count'] for row in con.execute(
                    f"SELECT json_extract(payload_json, '$.{branch}.observation') AS observation, count(*) AS count FROM checks WHERE {where} GROUP BY observation", values)}
            sources = {('fixture' if row['is_fixture'] else 'hardware'): row['count'] for row in con.execute(
                f'SELECT is_fixture,count(*) AS count FROM checks WHERE {where} GROUP BY is_fixture', values)}
        return {'total': total, **counts, 'sources': sources, 'time_basis': 'server_received'}

    @app.get('/api/v1/patients/{patient_id}/checks.csv')
    def export(patient_id: str, criteria=Depends(filters), user=Depends(current_user)):
        require_role(user, patient_id, 'clinician')
        rows = database.list_checks(patient_id, 5000, None, criteria)
        if len(rows) > 5000:
            raise HTTPException(413, 'Narrow the filters to at most 5000 checks')
        output = io.StringIO(newline='')
        writer = csv.writer(output)
        fields = ['record_id','received_at','captured_at_utc','clock_status','data_source','device_id','check_id','origin','command_id',
                  'firmware_version','policy_version','total_latency_ms']
        branch_fields = ['capture_status','observation','score','model_version','preprocessing_version','inference_ms','error_code','quality_flags']
        writer.writerow(fields + [f'{branch}_{field}' for branch in ('vision','audio') for field in branch_fields])
        def safe(value):
            if value is None:
                return ''
            if isinstance(value, list):
                value = '|'.join(value)
            if isinstance(value, str) and value.lstrip().startswith(('=', '+', '-', '@')):
                return "'" + value
            return value
        for row in rows:
            record = check_response(row)
            check = record['check']
            writer.writerow([safe(record.get(field, check.get(field))) for field in fields] +
                            [safe(check[branch][field]) for branch in ('vision','audio') for field in branch_fields])
        return Response(output.getvalue(), media_type='text/csv; charset=utf-8', headers={
            'Content-Disposition': 'attachment; filename="refocus-checks.csv"', 'Cache-Control': 'no-store'})

    def command_row(con, command_id):
        return con.execute('''SELECT c.*,d.is_fixture FROM commands c JOIN devices d ON c.device_id=d.id
            WHERE command_id=?''', (command_id,)).fetchone()

    @app.post('/api/v1/patients/{patient_id}/commands', status_code=201)
    def create_command(patient_id: str, body: CommandCreate, response: Response, user=Depends(current_user)):
        require_role(user, patient_id, 'patient')
        now = clock()
        with database.connect() as con:
            con.execute('BEGIN IMMEDIATE')
            expire_commands(con, now)
            existing = con.execute('SELECT command_id,device_id FROM commands WHERE patient_id=? AND request_id=?', (patient_id,body.request_id)).fetchone()
            if existing:
                if existing['device_id'] != body.device_id:
                    raise HTTPException(409, 'Request identity already has a different device')
                response.status_code = 200
                return command_response(command_row(con, existing['command_id']))
            device = con.execute('SELECT * FROM devices WHERE id=? AND patient_id=?', (body.device_id, patient_id)).fetchone()
            if not device:
                raise HTTPException(404, 'Device not found')
            last = device['heartbeat_received_at']
            if last is None or not 0 <= now - last <= settings.heartbeat_timeout_seconds:
                raise HTTPException(409, 'Device heartbeat is overdue')
            if json.loads(device['heartbeat_json'])['busy'] or con.execute(
                "SELECT 1 FROM commands WHERE device_id=? AND status IN ('queued','accepted')", (body.device_id,)).fetchone():
                raise HTTPException(409, 'Device already has work in progress')
            command_id = 'cmd-' + uuid4().hex
            con.execute('''INSERT INTO commands(command_id,patient_id,device_id,request_id,status,created_at,expires_at)
                VALUES (?,?,?,?,'queued',?,?)''', (command_id,patient_id,body.device_id,body.request_id,now,now+30))
            return command_response(command_row(con, command_id))

    @app.get('/api/v1/patients/{patient_id}/commands')
    def commands(patient_id: str, user=Depends(current_user)):
        require_patient(user, patient_id)
        with database.connect() as con:
            expire_commands(con, clock())
            rows = con.execute('''SELECT c.*,d.is_fixture FROM commands c JOIN devices d ON c.device_id=d.id
                WHERE c.patient_id=? ORDER BY c.created_at DESC,c.command_id DESC LIMIT 20''', (patient_id,)).fetchall()
        return {'items': [command_response(row) for row in rows]}

    @app.get('/api/v1/device/commands/next', response_model=RemoteCommand)
    def next_command(device=Depends(current_device)):
        now = clock()
        with database.connect() as con:
            expire_commands(con, now)
            row = con.execute("SELECT * FROM commands WHERE device_id=? AND status='queued' ORDER BY created_at LIMIT 1", (device['id'],)).fetchone()
        if not row:
            return Response(status_code=204)
        return {'schema_version': 1, 'command_id': row['command_id'], 'type': 'check', 'modalities': ['vision','audio'],
                'expires_in_ms': max(0, math.ceil((row['expires_at'] - now) * 1000))}

    @app.post('/api/v1/device/commands/{command_id}/ack')
    def command_ack(command_id: str, body: CommandAck, device=Depends(current_device)):
        now = clock()
        with database.connect() as con:
            con.execute('BEGIN IMMEDIATE')
            expire_commands(con, now)
            row = command_row(con, command_id)
            if not row or row['device_id'] != device['id']:
                raise HTTPException(404, 'Command not found')
            if row['boot_id'] is not None and row['boot_id'] != body.boot_id:
                raise HTTPException(409, 'Command already acknowledged by another boot')
            if row['status'] == body.status and row['reason_code'] == body.reason_code:
                return command_response(row)
            if row['status'] == 'completed' and body.status == 'accepted':
                return command_response(row)
            if row['status'] == 'queued' and body.status in ('accepted','rejected'):
                con.execute('''UPDATE commands SET status=?,boot_id=?,reason_code=?,accepted_at=?,execution_deadline=?,finished_at=? WHERE command_id=?''',
                            (body.status,body.boot_id,body.reason_code,now if body.status=='accepted' else None,
                             now+120 if body.status=='accepted' else None,now if body.status=='rejected' else None,command_id))
            elif row['status'] == 'accepted' and body.status == 'failed':
                con.execute("UPDATE commands SET status='failed',reason_code=?,finished_at=? WHERE command_id=?", (body.reason_code,now,command_id))
            else:
                # Commit time-based transitions even though this acknowledgement was rejected.
                con.commit()
                raise HTTPException(409, 'Command cannot enter the requested state')
            return command_response(command_row(con, command_id))
