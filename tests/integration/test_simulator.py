import json

from fastapi.testclient import TestClient
import httpx
import pytest

from conftest import device_headers
from refocus_api.models import DeviceCheck
from refocus_api.simulate_device import FixtureDevice, make_result


@pytest.mark.parametrize('scenario', ['baseline','speech_only','unavailable_audio','uncertain'])
def test_simulated_scenarios_follow_device_contract(scenario):
    result = DeviceCheck.model_validate(make_result('cmd-fixture', 'fixture-boot', scenario))
    assert result.command_id == 'cmd-fixture' and result.firmware_version.startswith('fixture-')
    if scenario == 'speech_only':
        assert result.vision.observation == 'not_detected' and result.audio.observation == 'detected'


def test_simulator_retries_identical_pending_result_after_restart(tmp_path):
    calls = []
    failed = [True]
    def server(request):
        if request.url.path.endswith('/heartbeat'):
            return httpx.Response(200, json={'data_source':'fixture'})
        if request.url.path.endswith('/next'):
            return httpx.Response(200, json={'command_id':'cmd-test','type':'check','modalities':['vision','audio'],'expires_in_ms':30000})
        if request.url.path.endswith('/ack'):
            return httpx.Response(200, json={'status':'accepted'})
        calls.append(json.loads(request.content))
        if failed[0]:
            failed[0] = False
            raise httpx.ConnectError('simulated disconnect', request=request)
        return httpx.Response(200, json={'status':'duplicate'})
    path = tmp_path / 'state.json'
    with httpx.Client(base_url='http://fixture', transport=httpx.MockTransport(server)) as client:
        credential = {'device_id':'fixture-001','data_source':'fixture'}
        first = FixtureDevice(client, credential, path)
        with pytest.raises(httpx.ConnectError):
            first.cycle()
        restarted = FixtureDevice(client, credential, path)
        assert restarted.cycle() == 'fixture_completed'
    assert calls[0] == calls[1]
    assert json.loads(path.read_text())['pending'] is None


def test_simulator_refuses_hardware_credentials(tmp_path):
    with pytest.raises(ValueError):
        FixtureDevice(None, {'data_source':'hardware','device_id':'hardware-001'}, tmp_path/'state.json')
