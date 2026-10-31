import argparse
import json

import httpx

from .config import ROOT


def main():
    parser = argparse.ArgumentParser(description='Send explicitly identified fixtures to a running local API')
    parser.add_argument('--base-url', default='http://127.0.0.1:8000')
    parser.add_argument('--credentials', default=str(ROOT / '.local' / 'demo-credentials.json'))
    args = parser.parse_args()
    credentials = json.loads(open(args.credentials, encoding='utf-8').read())['device']
    if credentials['data_source'] != 'fixture':
        raise SystemExit('This utility requires a fixture device credential.')
    with httpx.Client(base_url=args.base_url, timeout=5, headers={'Authorization': 'Bearer ' + credentials['token']}) as client:
        for name, endpoint in [('heartbeat.v1.json', '/api/v1/device/heartbeat'), ('check.v1.json', '/api/v1/device/checks')]:
            payload = json.loads((ROOT / 'packages' / 'contracts' / 'fixtures' / name).read_text(encoding='utf-8'))
            payload['device_id'] = credentials['device_id']
            result = client.post(endpoint, json=payload)
            result.raise_for_status()
            print(f'{endpoint}: {result.status_code} ({result.json().get("status", "heartbeat accepted")})')


if __name__ == '__main__':
    main()
