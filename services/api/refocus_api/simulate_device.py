"""Labelled fixture device; no camera/audio inference or hardware performance claims."""
import argparse
from copy import deepcopy
import json
from pathlib import Path
import time
from uuid import uuid4

import httpx

from .config import ROOT


def make_result(command_id, boot_id, scenario='baseline'):
    check = json.loads((ROOT / 'packages/contracts/fixtures/check.v1.json').read_text(encoding='utf-8'))
    check.update(command_id=command_id, origin='app', boot_id=boot_id, check_id='fixture-' + uuid4().hex)
    if scenario == 'speech_only':
        check['vision'].update(observation='not_detected', score=0.1)
        check['audio'].update(observation='detected', score=0.9)
    elif scenario == 'unavailable_audio':
        check['audio'].update(capture_status='unavailable', observation='unable_to_assess', score=None,
                              inference_ms=None, window_start_uptime_ms=None, window_end_uptime_ms=None,
                              model_version=None, preprocessing_version=None, error_code='fixture_microphone_missing')
    elif scenario == 'uncertain':
        check['vision'].update(observation='uncertain', score=0.5)
        check['audio'].update(observation='uncertain', score=0.5)
    return check


class FixtureDevice:
    def __init__(self, client, credential, state_path, scenario='baseline'):
        if credential.get('data_source') != 'fixture' or credential.get('device_id') != 'fixture-001':
            raise ValueError('Simulator requires the fixture-001 fixture credential')
        self.client, self.credential, self.state_path, self.scenario = client, credential, Path(state_path), scenario
        self.boot_id = 'fixture-sim-' + uuid4().hex
        self.started = time.monotonic()
        self.state = json.loads(self.state_path.read_text()) if self.state_path.exists() else {'pending': None, 'processed': []}
        self.last_heartbeat = -float('inf')

    def persist(self):
        self.state_path.parent.mkdir(parents=True, exist_ok=True)
        temporary = self.state_path.with_suffix('.tmp')
        temporary.write_text(json.dumps(self.state, indent=2) + '\n', encoding='utf-8')
        temporary.replace(self.state_path)

    def cycle(self):
        now = time.monotonic()
        if now - self.last_heartbeat >= 10:
            heartbeat = json.loads((ROOT / 'packages/contracts/fixtures/heartbeat.v1.json').read_text())
            heartbeat.update(boot_id=self.boot_id, uptime_ms=int((now-self.started)*1000), busy=self.state['pending'] is not None,
                             queued_results=int(self.state['pending'] is not None))
            result = self.client.post('/api/v1/device/heartbeat', json=heartbeat)
            result.raise_for_status()
            if result.json()['data_source'] != 'fixture':
                raise ValueError('Server does not identify this credential as a fixture; stopping')
            self.last_heartbeat = now
        pending = self.state['pending']
        if pending is None:
            response = self.client.get('/api/v1/device/commands/next')
            response.raise_for_status()
            if response.status_code == 204:
                return 'idle'
            command = response.json()
            if command['command_id'] in self.state['processed']:
                return 'already_processed'
            if command.get('type') != 'check' or command.get('modalities') != ['vision','audio'] or command.get('expires_in_ms', 0) <= 0:
                self.client.post(f'/api/v1/device/commands/{command["command_id"]}/ack',
                                 json={'schema_version':1,'boot_id':self.boot_id,'status':'rejected','reason_code':'unsupported_command'}).raise_for_status()
                return 'rejected'
            pending = {'command_id': command['command_id'], 'boot_id': self.boot_id, 'result': None}
            self.state['pending'] = pending
            self.persist()
        if pending['result'] is None:
            ack = self.client.post(f'/api/v1/device/commands/{pending["command_id"]}/ack',
                                   json={'schema_version':1,'boot_id':pending['boot_id'],'status':'accepted','reason_code':None})
            if ack.status_code == 409:
                self.state['pending'] = None
                self.persist()
                return 'no_longer_executable'
            ack.raise_for_status()
            if ack.json()['status'] == 'completed':
                self.state['pending'] = None
                self.persist()
                return 'already_completed'
            if ack.json()['status'] != 'accepted':
                raise ValueError('Device acceptance was not confirmed')
            pending['result'] = make_result(pending['command_id'], pending['boot_id'], self.scenario)
            self.persist()
        response = self.client.post('/api/v1/device/checks', json=pending['result'])
        response.raise_for_status()
        self.state['processed'] = (self.state['processed'] + [pending['command_id']])[-128:]
        self.state['pending'] = None
        self.persist()
        self.last_heartbeat = -float('inf')
        return 'fixture_completed'


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--base-url', default='http://127.0.0.1:8000')
    parser.add_argument('--credentials', type=Path, default=ROOT / '.local/demo-credentials.json')
    parser.add_argument('--state', type=Path, default=ROOT / '.local/fixture-device-state.json')
    parser.add_argument('--watch', action='store_true')
    parser.add_argument('--scenario', choices=['baseline','speech_only','unavailable_audio','uncertain'], default='baseline')
    args = parser.parse_args()
    credentials = json.loads(args.credentials.read_text(encoding='utf-8'))
    credential = credentials.get('device', credentials)
    print('FIXTURE ONLY: this simulator does not run inference or establish hardware performance.')
    with httpx.Client(base_url=args.base_url, timeout=10, headers={'Authorization':'Bearer '+credential['token']}) as client:
        device = FixtureDevice(client, credential, args.state, args.scenario)
        backoff = 1
        while True:
            try:
                outcome = device.cycle()
                if outcome != 'idle':
                    print(outcome)
                backoff = 1
            except httpx.HTTPStatusError as error:
                # Invalid credentials/contracts must be corrected rather than endlessly retried.
                print(f'Fixture API returned HTTP {error.response.status_code}; pending payload remains on disk.')
                if error.response.status_code < 500 and error.response.status_code != 429:
                    raise SystemExit(1)
                backoff = min(30, backoff * 2)
            except httpx.RequestError:
                print('Fixture connection unavailable; retaining the same pending command/result.')
                backoff = min(30, backoff * 2)
            if not args.watch:
                break
            time.sleep(backoff)


if __name__ == '__main__':
    main()
