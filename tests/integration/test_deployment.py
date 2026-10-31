from dataclasses import replace
import sqlite3
import sys
import pytest

from fastapi.testclient import TestClient

from refocus_api.main import create_app
from refocus_api.cli import main as cli


def test_web_and_api_are_served_together_without_hiding_api_routes(system, tmp_path):
    directory = tmp_path / 'web'
    directory.mkdir()
    (directory/'index.html').write_text('<h1>ReFocus built client</h1>')
    settings = replace(system['settings'], web_directory=directory)
    with TestClient(create_app(settings)) as client:
        assert 'ReFocus built client' in client.get('/').text
        assert client.get('/health').json()['version'] == '0.3.0'
        assert client.get('/api/v1/patients').status_code == 401
        assert client.get('/docs').status_code == 200


def test_backup_is_consistent_and_refuses_existing_destinations(system, tmp_path, monkeypatch):
    destination = tmp_path / 'backup.sqlite3'
    monkeypatch.setenv('REFOCUS_DATABASE_PATH', str(system['settings'].database_path))
    monkeypatch.setattr(sys, 'argv', ['refocus', 'backup', '--output', str(destination)])
    cli()
    with sqlite3.connect(destination) as con:
        assert con.execute('PRAGMA integrity_check').fetchone()[0] == 'ok'
        assert con.execute('SELECT count(*) FROM users').fetchone()[0] == 4
        assert con.execute('SELECT count(*) FROM devices').fetchone()[0] == 3
    original = destination.read_bytes()
    with pytest.raises(SystemExit):
        cli()
    assert destination.read_bytes() == original


def test_backup_refuses_missing_source_database(tmp_path, monkeypatch):
    missing = tmp_path / 'missing.sqlite3'
    monkeypatch.setenv('REFOCUS_DATABASE_PATH', str(missing))
    monkeypatch.setattr(sys, 'argv', ['refocus', 'backup', '--output', str(tmp_path/'out.sqlite3')])
    with pytest.raises(SystemExit):
        cli()
    assert not missing.exists()
