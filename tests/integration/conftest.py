import json
from pathlib import Path

from fastapi.testclient import TestClient
import pytest

from refocus_api.config import Settings
from refocus_api.main import create_app
from refocus_api.security import hash_password, token_hash


ROOT = Path(__file__).resolve().parents[2]


@pytest.fixture(scope='session')
def password_hash():
    return hash_password('test-password-only')


@pytest.fixture
def system(tmp_path, password_hash):
    now = [1_800_000_000.0]
    settings = Settings(database_path=tmp_path / 'test.sqlite3', session_ttl_seconds=60)
    app = create_app(settings, clock=lambda: now[0])
    with TestClient(app) as client:
        with app.state.database.connect() as con:
            for uid, role in [('patient-a', 'patient'), ('patient-b', 'patient'), ('caregiver-a', 'caregiver'), ('clinician-a', 'clinician')]:
                con.execute('INSERT INTO users (id,username,name,role,password_hash) VALUES (?,?,?,?,?)',
                            (uid, uid, 'Test ' + uid, role, password_hash))
            con.executemany('INSERT INTO assignments VALUES (?,?)', [('caregiver-a', 'patient-a'), ('clinician-a', 'patient-a')])
            for did, pid, fixture in [('fixture-001', 'patient-a', 1), ('hardware-001', 'patient-a', 0), ('fixture-002', 'patient-b', 1)]:
                con.execute('INSERT INTO devices (id,patient_id,credential_hash,is_fixture) VALUES (?,?,?,?)',
                            (did, pid, token_hash(did + '-credential'), fixture))
        yield {'client': client, 'database': app.state.database, 'settings': settings, 'now': now}


@pytest.fixture
def check():
    return json.loads((ROOT / 'packages/contracts/fixtures/check.v1.json').read_text(encoding='utf-8'))


@pytest.fixture
def heartbeat():
    return json.loads((ROOT / 'packages/contracts/fixtures/heartbeat.v1.json').read_text(encoding='utf-8'))


def device_headers(device='fixture-001'):
    return {'Authorization': 'Bearer ' + device + '-credential'}


def login_headers(client, username='patient-a'):
    response = client.post('/api/v1/auth/login', json={'username': username, 'password': 'test-password-only'})
    assert response.status_code == 200
    return {'Authorization': 'Bearer ' + response.json()['access_token']}
