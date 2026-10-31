import json

from .config import ROOT
from .main import create_app
from .models import CommandAck, DeviceCheck, Heartbeat, RemoteCommand
from .device_logs import DeviceLogBatch


def main():
    destination = ROOT / 'packages' / 'contracts'
    destination.mkdir(parents=True, exist_ok=True)
    artifacts = {
        'device-check.v1.schema.json': DeviceCheck.model_json_schema(),
        'heartbeat.v1.schema.json': Heartbeat.model_json_schema(),
        'command-ack.v1.schema.json': CommandAck.model_json_schema(),
        'remote-command.v1.schema.json': RemoteCommand.model_json_schema(),
        'device-logs.v1.schema.json': DeviceLogBatch.model_json_schema(),
        'openapi.json': create_app().openapi(),
    }
    for name, contents in artifacts.items():
        (destination / name).write_text(json.dumps(contents, indent=2, sort_keys=True) + '\n', encoding='utf-8')
    print(f'Exported {len(artifacts)} contracts to {destination}')


if __name__ == '__main__':
    main()
