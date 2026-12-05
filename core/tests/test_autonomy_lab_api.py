from __future__ import annotations

from fastapi.testclient import TestClient

from aura_core.application.api import create_api
from aura_core.config.backend import BackendConfig
from aura_core.config.runtime import RuntimeConfig


class StubTransport:
    def post_json(self, endpoint, payload, timeout):
        return {
            "model": "qwen3:4b-instruct-2507-q4_K_M",
            "message": {"role": "assistant", "content": "OK"},
            "done": True,
        }


def make_client() -> TestClient:
    app = create_api(
        RuntimeConfig(runtime="ollama", model="qwen3:4b-instruct-2507-q4_K_M", temperature=0.7, max_tokens=32),
        backend_config=BackendConfig(endpoint="http://127.0.0.1:11434", timeout=30.0),
        transport=StubTransport(),
    )
    app.state.http_bearer_token = "t" * 40
    app.state.http_principal_id = "local_owner"
    return TestClient(app, headers={"Authorization": "Bearer " + "t" * 40})


def test_autonomy_plan_validation_is_local_and_never_executes():
    response = make_client().post("/api/autonomy/plan/validate", json={
        "nodes": [
            {"task_id": "observe", "title": "Kanıtları topla", "kind": "observe"},
            {"task_id": "verify", "title": "Sonucu doğrula", "depends_on": ["observe"], "kind": "verify", "requires_approval": True},
        ],
    })
    assert response.status_code == 200
    payload = response.json()
    assert payload["valid"] is True
    assert payload["execution_started"] is False
    assert payload["nodes"][1]["requires_approval"] is True
    assert "MCPGateway" in payload["authorization_boundary"]


def test_autonomy_plan_validation_rejects_cycles():
    response = make_client().post("/api/autonomy/plan/validate", json={
        "nodes": [
            {"task_id": "a", "title": "A", "depends_on": ["b"]},
            {"task_id": "b", "title": "B", "depends_on": ["a"]},
        ],
    })
    assert response.status_code == 422


def test_autonomy_experiment_returns_pure_result_without_side_effects():
    response = make_client().post("/api/autonomy/experiment", json={
        "expression": "value * 2",
        "data": {"value": 21},
    })
    assert response.status_code == 200
    assert response.json()["result"] == 42
    assert response.json()["arbitrary_code_executed"] is False
    assert response.json()["mcp_tool_execution_performed"] is False
    assert response.json()["sandbox_code_executed"] is False
    assert response.json()["memory_mutated"] is False


def test_autonomy_experiment_rejects_arbitrary_code():
    response = make_client().post("/api/autonomy/experiment", json={
        "expression": "__import__('os').system('whoami')",
        "data": {},
    })
    assert response.status_code == 422


def test_offline_image_example_applies_recipe_without_changing_original():
    client = make_client()
    response = client.post("/api/evolution/offline-image-example")
    assert response.status_code == 200
    assert response.headers["cache-control"] == "no-store"
    payload = response.json()
    assert payload["recipe_id"] == "grayscale-rgb-v1"
    assert payload["original"][0] == [226, 73, 92]
    assert payload["processed"][0] == [121, 121, 121]
    assert len(payload["original"]) == len(payload["processed"]) == 6
    assert all(r == g == b for r, g, b in payload["processed"])
    assert payload["input_sha256"] != payload["output_sha256"]
    assert client.post("/api/evolution/offline-image-example").json() == payload


def test_offline_image_example_requires_authentication_and_local_owner():
    client = make_client()
    client.headers.clear()
    url = "/api/evolution/offline-image-example"
    assert client.post(url).status_code == 401
    client.app.state.http_principal_id = "guest"
    assert client.post(url, headers={"Authorization": "Bearer " + "t" * 40}).status_code == 403


def test_activation_readiness_defaults_disabled_without_grants():
    client = make_client()
    response = client.get("/api/evolution/activation-readiness")
    assert response.status_code == 200 and response.headers["cache-control"] == "no-store"
    assert response.json() == {
        "evidence_scope": "core_composition_v1",
        "items": [
            {"id": "iot", "status": "off",
             "configuration": {"requested": False, "adapter_present": False}},
            {"id": "face_review", "status": "off",
             "configuration": {"requested": False, "adapter_present": False,
                               "model_configuration_validated": False}},
            {"id": "self_patch_review", "status": "off",
             "configuration": {"requested": False, "review_area_configured": False}},
        ],
        "authorization_granted": False,
        "activation_performed": False,
    }


def test_activation_readiness_distinguishes_composition_from_permission():
    client = make_client()
    state = client.app.state
    state.jarvis_iot_requested = True
    state.jarvis_iot = {"private-device-identity": object()}
    state.jarvis_face_requested = True
    state.jarvis_face = object()  # A fallback gate is not proof of working face configuration.
    state.jarvis_face_configuration_validated = False
    state.self_patch_requested = True
    state.self_patch_review_configured = True
    response = client.get("/api/evolution/activation-readiness")
    assert response.status_code == 200
    assert [item["status"] for item in response.json()["items"]] == [
        "configured", "incomplete", "configured",
    ]
    assert [item["configuration"] for item in response.json()["items"]] == [
        {"requested": True, "adapter_present": True},
        {"requested": True, "adapter_present": True, "model_configuration_validated": False},
        {"requested": True, "review_area_configured": True},
    ]
    assert "private-device-identity" not in response.text
    assert response.json()["authorization_granted"] is False
    state.http_principal_id = "guest"
    assert client.get("/api/evolution/activation-readiness").status_code == 403
