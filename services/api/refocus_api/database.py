from contextlib import contextmanager
from datetime import datetime, timezone
import json
from pathlib import Path
import sqlite3

from .security import token_hash


def iso_time(timestamp: float) -> str:
    return datetime.fromtimestamp(timestamp, timezone.utc).isoformat()


class Database:
    def __init__(self, path: Path):
        self.path = Path(path)

    @contextmanager
    def connect(self):
        con = sqlite3.connect(self.path, timeout=5)
        con.row_factory = sqlite3.Row
        con.execute('PRAGMA foreign_keys = ON')
        try:
            with con:
                yield con
        finally:
            con.close()

    def initialize(self):
        self.path.parent.mkdir(parents=True, exist_ok=True)
        with self.connect() as con:
            con.execute('PRAGMA journal_mode = WAL')
            con.executescript('''
                CREATE TABLE IF NOT EXISTS users (
                    id TEXT PRIMARY KEY, username TEXT NOT NULL UNIQUE,
                    name TEXT NOT NULL, role TEXT NOT NULL CHECK(role IN ('patient','caregiver','clinician')),
                    password_hash TEXT NOT NULL, active INTEGER NOT NULL DEFAULT 1
                );
                CREATE TABLE IF NOT EXISTS assignments (
                    user_id TEXT NOT NULL REFERENCES users(id),
                    patient_id TEXT NOT NULL REFERENCES users(id),
                    PRIMARY KEY(user_id, patient_id)
                );
                CREATE TABLE IF NOT EXISTS devices (
                    id TEXT PRIMARY KEY, patient_id TEXT NOT NULL REFERENCES users(id),
                    credential_hash TEXT NOT NULL UNIQUE,
                    is_fixture INTEGER NOT NULL CHECK(is_fixture IN (0,1)),
                    heartbeat_json TEXT, heartbeat_received_at REAL
                );
                CREATE TABLE IF NOT EXISTS sessions (
                    credential_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id),
                    expires_at REAL NOT NULL
                );
                CREATE TABLE IF NOT EXISTS checks (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    device_id TEXT NOT NULL REFERENCES devices(id), patient_id TEXT NOT NULL REFERENCES users(id),
                    boot_id TEXT NOT NULL, check_id TEXT NOT NULL,
                    payload_json TEXT NOT NULL, received_at REAL NOT NULL,
                    is_fixture INTEGER NOT NULL CHECK(is_fixture IN (0,1)),
                    UNIQUE(device_id, boot_id, check_id)
                );
                CREATE INDEX IF NOT EXISTS checks_patient_id ON checks(patient_id, id DESC);
            ''')

    def user_by_name(self, username):
        with self.connect() as con:
            return con.execute('SELECT * FROM users WHERE username = ? AND active = 1', (username,)).fetchone()

    def user_for_token(self, token, now):
        with self.connect() as con:
            return con.execute('''SELECT u.* FROM users u JOIN sessions s ON u.id = s.user_id
                WHERE s.credential_hash = ? AND s.expires_at > ? AND u.active = 1''', (token_hash(token), now)).fetchone()

    def device_for_token(self, token):
        with self.connect() as con:
            return con.execute('SELECT * FROM devices WHERE credential_hash = ?', (token_hash(token),)).fetchone()

    def create_session(self, user_id, token, expires, now):
        with self.connect() as con:
            con.execute('DELETE FROM sessions WHERE expires_at <= ?', (now,))
            con.execute('INSERT INTO sessions VALUES (?,?,?)', (token_hash(token), user_id, expires))

    def logout(self, token):
        with self.connect() as con:
            con.execute('DELETE FROM sessions WHERE credential_hash = ?', (token_hash(token),))

    def patients_for(self, user):
        with self.connect() as con:
            if user['role'] == 'patient':
                return con.execute("SELECT id, name FROM users WHERE id = ? AND role = 'patient'", (user['id'],)).fetchall()
            return con.execute('''SELECT p.id, p.name FROM users p JOIN assignments a ON p.id = a.patient_id
                WHERE a.user_id = ? AND p.role = 'patient' ORDER BY p.name, p.id''', (user['id'],)).fetchall()

    def can_view(self, user, patient_id):
        return any(p['id'] == patient_id for p in self.patients_for(user))

    def heartbeat(self, device, payload, now):
        with self.connect() as con:
            con.execute('UPDATE devices SET heartbeat_json = ?, heartbeat_received_at = ? WHERE id = ?',
                        (json.dumps(payload, sort_keys=True), now, device['id']))

    def ingest(self, device, payload, now):
        canonical = json.dumps(payload, sort_keys=True, separators=(',', ':'), allow_nan=False)
        key = (device['id'], payload['boot_id'], payload['check_id'])
        with self.connect() as con:
            cursor = con.execute('''INSERT INTO checks
                (device_id,patient_id,boot_id,check_id,payload_json,received_at,is_fixture)
                VALUES (?,?,?,?,?,?,?) ON CONFLICT(device_id,boot_id,check_id) DO NOTHING''',
                (device['id'], device['patient_id'], key[1], key[2], canonical, now, device['is_fixture']))
            row = con.execute('SELECT * FROM checks WHERE device_id = ? AND boot_id = ? AND check_id = ?', key).fetchone()
            if row['payload_json'] != canonical:
                return 'conflict', row
            return ('created' if cursor.rowcount == 1 else 'duplicate'), row

    def list_checks(self, patient_id, limit, before_id):
        with self.connect() as con:
            return con.execute('''SELECT * FROM checks WHERE patient_id = ? AND (? IS NULL OR id < ?)
                ORDER BY id DESC LIMIT ?''', (patient_id, before_id, before_id, limit + 1)).fetchall()

    def check_by_id(self, record_id):
        with self.connect() as con:
            return con.execute('SELECT * FROM checks WHERE id = ?', (record_id,)).fetchone()

    def devices_for_patient(self, patient_id):
        with self.connect() as con:
            return con.execute('''SELECT id, is_fixture, heartbeat_json, heartbeat_received_at
                FROM devices WHERE patient_id = ? ORDER BY id''', (patient_id,)).fetchall()


def check_response(row):
    return {
        'record_id': row['id'], 'patient_id': row['patient_id'],
        'received_at': iso_time(row['received_at']),
        'data_source': 'fixture' if row['is_fixture'] else 'hardware',
        'check': json.loads(row['payload_json']),
    }
