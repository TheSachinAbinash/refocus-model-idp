"""Provision a fresh isolated workflow QA database without changing demo records."""
import hashlib
import json
from pathlib import Path
import sqlite3
from uuid import uuid4

from refocus_api.cli import seed_demo
from refocus_api.database import Database


ROOT = Path(__file__).resolve().parents[1]


def snapshot(path):
    if not path.exists():
        return {'exists': False}
    with sqlite3.connect(path.resolve().as_uri() + '?mode=ro', uri=True) as con:
        result = {}
        for name, in con.execute("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name"):
            rows = con.execute('SELECT * FROM "' + name.replace('"', '""') + '" ORDER BY rowid').fetchall()
            result[name] = {
                'rows': len(rows),
                'digest': hashlib.sha256(json.dumps(rows, ensure_ascii=False, separators=(',', ':')).encode()).hexdigest(),
            }
        return result


def main():
    run = ROOT / '.local' / 'qa' / ('workflow-' + uuid4().hex[:12])
    run.mkdir(parents=True, exist_ok=False)
    (run / 'demo-before.json').write_text(json.dumps(snapshot(ROOT / '.local/refocus.sqlite3'), indent=2), encoding='utf-8')
    database = Database(run / 'qa.sqlite3')
    database.initialize()
    seed_demo(database, run / 'credentials.json')
    with database.connect() as con:
        for user, name in [('patient-a', 'QA Workflow Patient A'), ('patient-b', 'QA Unassigned Patient B'),
                           ('clinician-a', 'QA Workflow Clinician'), ('caregiver-a', 'QA Workflow Caregiver')]:
            con.execute('UPDATE users SET name=? WHERE id=?', (name, user))
    metadata = {
        'run_directory': str(run), 'database': str(database.path),
        'credentials': str(run / 'credentials.json'), 'api_port': 8001,
        'scope': 'isolated fixture validation; no physical-board evidence',
    }
    (ROOT / '.local/qa/workflow-current.json').write_text(json.dumps(metadata, indent=2), encoding='utf-8')
    print('Isolated workflow QA ready: ' + str(run))
    print('Existing demo data fingerprinted read-only; no credentials printed.')


if __name__ == '__main__':
    main()
