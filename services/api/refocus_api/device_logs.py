"""Optional device-log transport; independent of the frozen check/heartbeat contract."""
from hashlib import sha256
import re
from typing import Literal

from fastapi import Depends, HTTPException, Query, Response
from pydantic import Field, model_validator, field_validator

from .care_management import canonical
from .database import iso_time
from .models import Contract, Identifier, Milliseconds, Version


class LogEntry(Contract):
    uptime_ms: Milliseconds
    level: Literal['debug', 'info', 'warning', 'error']
    message: str = Field(min_length=1, max_length=1000)

    @field_validator('message')
    @classmethod
    def omit_credentials(cls, value):
        if not value.strip() or re.search(r'(?i)(authorization\s*:|bearer\s+[\w.-]+|(?:password|api[_ -]?key|access[_ -]?token|device[_ -]?token)\s*[:=]\s*\S+)', value):
            raise ValueError('Logs must be nonblank and omit credentials')
        return value


class DeviceLogBatch(Contract):
    schema_version: Literal[1]
    device_id: Identifier
    boot_id: Identifier
    batch_id: Identifier
    firmware_version: Version
    entries: list[LogEntry] = Field(min_length=1, max_length=100)

    @model_validator(mode='after')
    def order(self):
        if any(b.uptime_ms < a.uptime_ms for a, b in zip(self.entries, self.entries[1:])):
            raise ValueError('Entries must be ordered by uptime within a boot')
        return self


SCHEMA = '''
CREATE TABLE IF NOT EXISTS device_log_batches (
    id INTEGER PRIMARY KEY AUTOINCREMENT, device_id TEXT NOT NULL REFERENCES devices(id),
    boot_id TEXT NOT NULL, batch_id TEXT NOT NULL, firmware_version TEXT NOT NULL,
    payload_hash TEXT NOT NULL, received_at REAL NOT NULL, UNIQUE(device_id,boot_id,batch_id)
);
CREATE TABLE IF NOT EXISTS device_logs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    batch_id INTEGER NOT NULL REFERENCES device_log_batches(id) ON DELETE CASCADE,
    device_id TEXT NOT NULL REFERENCES devices(id), uptime_ms INTEGER NOT NULL,
    level TEXT NOT NULL, message TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS log_device ON device_logs(device_id,id DESC);
'''


def register_device_logs(app, database, current_user, current_device, require_patient, clock):
    def expire(con):
        con.execute('DELETE FROM device_log_batches WHERE received_at<?', (clock() - 7 * 86400,))

    @app.post('/api/v1/device/logs', status_code=201)
    def upload_logs(body: DeviceLogBatch, response: Response, device=Depends(current_device)):
        if device['id'] != body.device_id:
            raise HTTPException(403, 'Device identity does not match credential')
        fingerprint = sha256(canonical(body.model_dump(mode='json')).encode()).hexdigest()
        with database.connect() as con:
            con.execute('BEGIN IMMEDIATE')
            expire(con)
            prior = con.execute('SELECT * FROM device_log_batches WHERE device_id=? AND boot_id=? AND batch_id=?', (device['id'], body.boot_id, body.batch_id)).fetchone()
            if prior:
                if prior['payload_hash'] != fingerprint:
                    raise HTTPException(409, 'Log batch identity has different content')
                response.status_code = 200
                return {'status': 'duplicate', 'received_at': iso_time(prior['received_at'])}
            result = con.execute('INSERT INTO device_log_batches(device_id,boot_id,batch_id,firmware_version,payload_hash,received_at) VALUES (?,?,?,?,?,?)', (device['id'], body.boot_id, body.batch_id, body.firmware_version, fingerprint, clock()))
            con.executemany('INSERT INTO device_logs(batch_id,device_id,uptime_ms,level,message) VALUES (?,?,?,?,?)', [(result.lastrowid, device['id'], entry.uptime_ms, entry.level, entry.message) for entry in body.entries])
            con.execute('DELETE FROM device_logs WHERE device_id=? AND id NOT IN (SELECT id FROM device_logs WHERE device_id=? ORDER BY id DESC LIMIT 1000)', (device['id'], device['id']))
            con.execute('DELETE FROM device_log_batches WHERE device_id=? AND id NOT IN (SELECT id FROM device_log_batches WHERE device_id=? ORDER BY id DESC LIMIT 1000)', (device['id'], device['id']))
            return {'status': 'stored', 'received_at': iso_time(clock())}

    @app.get('/api/v1/patients/{patient_id}/devices/{device_id}/logs')
    def logs(patient_id: str, device_id: str, limit: int = Query(40, ge=1, le=100), before_id: int | None = Query(None, ge=1), user=Depends(current_user)):
        require_patient(user, patient_id)
        with database.connect() as con:
            device = con.execute('SELECT * FROM devices WHERE id=? AND patient_id=?', (device_id, patient_id)).fetchone()
            if not device:
                raise HTTPException(404, 'Device not found')
            expire(con)
            batch = con.execute('SELECT * FROM device_log_batches WHERE device_id=? ORDER BY id DESC LIMIT 1', (device_id,)).fetchone()
            rows = con.execute('''SELECT l.*,b.boot_id,b.firmware_version,b.received_at FROM device_logs l JOIN device_log_batches b ON l.batch_id=b.id
                WHERE l.device_id=? AND (? IS NULL OR l.id<?) ORDER BY l.id DESC LIMIT ?''', (device_id, before_id, before_id, limit + 1)).fetchall()
            return {'device_id': device_id, 'data_source': 'fixture' if device['is_fixture'] else 'hardware',
                    'last_synced_at': iso_time(batch['received_at']) if batch else None,
                    'items': [{'id': row['id'], 'boot_id': row['boot_id'], 'firmware_version': row['firmware_version'], 'received_at': iso_time(row['received_at']),
                               'uptime_ms': row['uptime_ms'], 'level': row['level'], 'message': row['message']} for row in rows[:limit]],
                    'next_before_id': rows[limit - 1]['id'] if len(rows) > limit else None,
                    'retention_days': 7, 'entry_limit': 1000}
