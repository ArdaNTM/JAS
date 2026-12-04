from fastapi import FastAPI
from fastapi.testclient import TestClient
import pytest

from aura_core.application.composition import create_composed_app
from aura_core.application.disk_warning_api import router
from aura_core.application.system_telemetry import SystemTelemetry
from aura_core.config.backend import BackendConfig
from aura_core.config.runtime import RuntimeConfig
from aura_core.security.http_auth import load_http_auth_config


TOKEN = "disk-test-token-" * 4
AUTH = {"Authorization": "Bearer " + TOKEN}
URL = "/api/runtime/disk-warning"


@pytest.fixture
def app(monkeypatch, tmp_path):
    app = FastAPI()
    app.include_router(router)
    app.state.system_telemetry = SystemTelemetry(disk_path=tmp_path)
    app.state.http_bearer_token = TOKEN
    app.state.http_principal_id = "local_owner"
    monkeypatch.setattr(SystemTelemetry, "snapshot", lambda _: pytest.fail("HTTP poll must not collect broad telemetry"))
    return app


@pytest.mark.parametrize(("total", "free", "expected"), [
    (100, 10, "low"), (100, 0, "low"), (100, 11, "in_band"), (100, 15, "recovered"),
    (100, 100, "recovered"), (100, None, "unavailable"), (100, True, "unavailable"),
    (0, 0, "unavailable"), (100, 101, "unavailable"), (100, -1, "unavailable"),
])
def test_local_owner_sees_only_fixed_disk_pressure_band(app, monkeypatch, tmp_path, total, free, expected):
    def usage(path):
        assert path == tmp_path
        return total, -1, free

    monkeypatch.setattr("aura_core.application.system_telemetry.shutil.disk_usage", usage)
    client = TestClient(app, client=("127.0.0.1", 45000))
    response = client.get(URL, headers=AUTH, params={"path": "/not-an-input"})
    assert response.status_code == 200
    assert response.headers["cache-control"] == "no-store"
    assert response.json() == {"band": expected}


def test_missing_disk_and_existing_authorization_boundary(app, monkeypatch):
    probed = []
    def unavailable(path):
        probed.append(path)
        raise OSError("private path")

    monkeypatch.setattr("aura_core.application.system_telemetry.shutil.disk_usage", unavailable)
    local = TestClient(app, client=("::1", 45000))
    assert local.get(URL).status_code == 401
    remote = TestClient(app, client=("192.0.2.1", 45000))
    assert remote.get(URL, headers=AUTH).status_code == 403
    app.state.http_principal_id = "not_owner"
    assert local.get(URL, headers=AUTH).status_code == 403
    assert probed == []
    app.state.http_principal_id = "local_owner"
    assert local.get(URL, headers=AUTH).json() == {"band": "unavailable"}


def test_composed_app_reads_the_real_local_volume_without_psutil(monkeypatch, tmp_path):
    import sys
    monkeypatch.setitem(sys.modules, "psutil", None)
    monkeypatch.setenv("AURA_API_BEARER_TOKEN", TOKEN)
    monkeypatch.setenv("AURA_API_PRINCIPAL_ID", "local_owner")
    app = create_composed_app(
        config=RuntimeConfig(runtime="ollama", model="test", temperature=0, max_tokens=64),
        backend_config=BackendConfig(endpoint="http://127.0.0.1:11434", timeout=1),
    )
    app.state.http_bearer_token, app.state.http_principal_id = load_http_auth_config()
    app.state.system_telemetry = SystemTelemetry(disk_path=tmp_path)
    response = TestClient(app, client=("127.0.0.1", 45000)).get(URL, headers=AUTH)
    assert response.status_code == 200
    assert set(response.json()) == {"band"}
    assert response.json()["band"] in {"low", "in_band", "recovered"}
