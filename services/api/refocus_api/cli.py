import argparse
import json
import sqlite3
from pathlib import Path

from .config import ROOT, Settings
from .database import Database
from .models import Identifier
from .security import hash_password, new_token, token_hash
from pydantic import TypeAdapter


def seed_demo(db, output: Path):
    if output.exists():
        raise SystemExit('Credentials file already exists; use its existing credentials.')
    output.parent.mkdir(parents=True, exist_ok=True)
    users = [
        ('patient-a', 'patient.a@refocus.test', 'Demo Patient A', 'patient'),
        ('patient-b', 'patient.b@refocus.test', 'Demo Patient B', 'patient'),
        ('caregiver-a', 'caregiver@refocus.test', 'Demo Caregiver', 'caregiver'),
        ('clinician-a', 'clinician@refocus.test', 'Demo Clinician', 'clinician'),
    ]
    credentials = {'users': [], 'device': {'device_id': 'fixture-001', 'token': new_token(), 'data_source': 'fixture'}}
    with db.connect() as con:
        if con.execute('SELECT 1 FROM users LIMIT 1').fetchone():
            raise SystemExit('Database already has users; seed-demo only initializes an empty database.')
        for uid, username, name, role in users:
            password = new_token()
            con.execute('INSERT INTO users (id, username, name, role, password_hash) VALUES (?,?,?,?,?)',
                        (uid, username, name, role, hash_password(password)))
            credentials['users'].append({'id': uid, 'username': username, 'password': password, 'role': role})
        con.executemany('INSERT INTO assignments VALUES (?,?)', [('caregiver-a', 'patient-a'), ('clinician-a', 'patient-a')])
        con.execute('INSERT INTO devices (id, patient_id, credential_hash, is_fixture) VALUES (?,?,?,1)',
                    ('fixture-001', 'patient-a', token_hash(credentials['device']['token'])))
        with output.open('x', encoding='utf-8') as file:
            json.dump(credentials, file, indent=2)
    print(f'Demo initialized. Local credentials: {output.resolve()}')


def provision_device(db, device_id, patient_id, output):
    TypeAdapter(Identifier).validate_python(device_id)
    if output.exists():
        raise SystemExit('Choose a new output path; existing credentials will not be overwritten.')
    output.parent.mkdir(parents=True, exist_ok=True)
    token = new_token()
    with db.connect() as con:
        patient = con.execute("SELECT 1 FROM users WHERE id = ? AND role = 'patient' AND active = 1", (patient_id,)).fetchone()
        if not patient:
            raise SystemExit('An active patient assignment is required.')
        if con.execute('SELECT 1 FROM devices WHERE id = ?', (device_id,)).fetchone():
            raise SystemExit('Device already exists; this command does not rotate credentials.')
        con.execute('INSERT INTO devices (id, patient_id, credential_hash, is_fixture) VALUES (?,?,?,0)',
                    (device_id, patient_id, token_hash(token)))
        with output.open('x', encoding='utf-8') as file:
            json.dump({'device_id': device_id, 'token': token, 'data_source': 'hardware'}, file, indent=2)
    print(f'Hardware device provisioned. Local credentials: {output.resolve()}')


def main():
    parser = argparse.ArgumentParser(description='Local ReFocus provisioning')
    sub = parser.add_subparsers(dest='command', required=True)
    seed = sub.add_parser('seed-demo')
    seed.add_argument('--output', type=Path, default=ROOT / '.local' / 'demo-credentials.json')
    device = sub.add_parser('provision-device')
    device.add_argument('--device-id', required=True)
    device.add_argument('--patient-id', required=True)
    device.add_argument('--output', type=Path, required=True)
    backup = sub.add_parser('backup')
    backup.add_argument('--output', type=Path, required=True)
    args = parser.parse_args()
    db = Database(Settings.from_env().database_path)
    if args.command == 'backup' and not db.path.exists():
        raise SystemExit('No database exists at the configured path; nothing to back up.')
    db.initialize()
    if args.command == 'seed-demo':
        seed_demo(db, args.output)
    elif args.command == 'provision-device':
        provision_device(db, args.device_id, args.patient_id, args.output)
    else:
        args.output.parent.mkdir(parents=True, exist_ok=True)
        if args.output.resolve() == db.path.resolve():
            raise SystemExit('Backup destination cannot be the active database.')
        try:
            args.output.touch(exist_ok=False)
        except FileExistsError:
            raise SystemExit('Backup already exists; choose a new output path.')
        with db.connect() as source, sqlite3.connect(args.output) as destination:
            source.backup(destination)
        print(f'Consistent SQLite backup saved: {args.output.resolve()}')


if __name__ == '__main__':
    main()
