from concurrent.futures import ThreadPoolExecutor

from fastapi import FastAPI
from fastapi.testclient import TestClient

from aura_core.evolution.local_motion_pilot_api import configured_local_motion_store, create_local_motion_pilot_router
from aura_core.evolution.local_visual_preferences import LocalVisualPreferenceStore

_PATH = "/api/evolution/local-motion"
_ORIGIN = "http://127.0.0.1:5173"
_TOKEN = "t" * 40


def make_client(store=None, *, principal="local_owner", peer="127.0.0.1", token=_TOKEN):
    app = FastAPI()
    app.state.http_bearer_token = _TOKEN
    app.state.http_principal_id = principal
    app.include_router(create_local_motion_pilot_router(store, allowed_ui_origin=_ORIGIN))
    headers = {"origin": _ORIGIN}
    if token is not None:
        headers["authorization"] = "Bearer " + token
    return TestClient(app, headers=headers, client=(peer, 27800))


def command(client, action, revision):
    return client.post(_PATH, json={"action": action, "expected_revision": revision})


def assert_state(response, mode, opted_in, revision, *, available=True):
    assert response.status_code == 200, response.text
    assert response.headers["cache-control"] == "no-store"
    assert response.json() == {
        "available": available, "motion_mode": mode, "opted_in": opted_in, "revision": revision,
    }


def test_default_and_remote_pilot_are_unavailable(tmp_path):
    defaults = {"local_storage": True, "principal_id": "local_owner", "state_dir": str(tmp_path)}
    assert configured_local_motion_store(opted_in=False, **defaults) is None
    assert configured_local_motion_store(opted_in=True, **{**defaults, "local_storage": False}) is None
    assert configured_local_motion_store(opted_in=True, **{**defaults, "principal_id": "guest"}) is None
    assert configured_local_motion_store(opted_in=True, **{**defaults, "state_dir": "relative"}) is None
    with make_client() as client:
        assert_state(client.get(_PATH), "system", False, 0, available=False)
        assert command(client, "opt_in", 0).status_code == 404
    assert not list(tmp_path.iterdir())


def test_motion_pilot_requires_local_owner_and_same_origin(tmp_path):
    store = LocalVisualPreferenceStore(tmp_path, allow_auto_apply=True)
    for options, status in (
        ({"token": None}, 401),
        ({"token": "wrong"}, 401),
        ({"principal": "guest"}, 403),
        ({"peer": "192.0.2.1"}, 403),
    ):
        with make_client(store, **options) as client:
            assert client.get(_PATH).status_code == status
            assert command(client, "opt_in", 0).status_code == status
    with make_client(store) as client:
        for headers in ({"origin": "http://example.test"}, {"sec-fetch-site": "cross-site"}):
            assert client.post(_PATH, headers=headers, json={"action": "opt_in", "expected_revision": 0}).status_code == 403
        assert client.post(_PATH, json={"action": "reconcile", "expected_revision": 0, "recipe": "install"}).status_code == 422
        assert command(client, "download", 0).status_code == 422
        assert command(client, "opt_in", True).status_code == 422
    assert not list(tmp_path.iterdir())


def test_reconcile_requires_explicit_opt_in_and_pause_reset_are_persistent(tmp_path):
    store = LocalVisualPreferenceStore(tmp_path, allow_auto_apply=True)
    with make_client(store) as client:
        assert_state(client.get(_PATH), "system", False, 0)
        assert_state(command(client, "reconcile", 0), "system", False, 0)
        assert not list(tmp_path.iterdir())
        assert_state(command(client, "opt_in", 0), "system", True, 1)
        assert_state(client.get(_PATH), "system", True, 1)  # GET never applies.
        assert_state(command(client, "reconcile", 1), "reduce", True, 2)
        assert_state(command(client, "reconcile", 2), "reduce", True, 2)
        assert_state(command(client, "pause", 2), "reduce", False, 3)
        assert command(client, "reconcile", 2).status_code == 409
        assert_state(command(client, "reconcile", 3), "reduce", False, 3)
    with make_client(LocalVisualPreferenceStore(tmp_path, allow_auto_apply=True)) as reopened:
        assert_state(reopened.get(_PATH), "reduce", False, 3)
        assert_state(command(reopened, "reset", 3), "system", False, 4)
        assert_state(command(reopened, "reconcile", 4), "system", False, 4)
    assert store.motion_pilot_status("other").opted_in is False
    assert store.motion_pilot_status("other").revision == 0


def test_a_stale_automatic_apply_cannot_override_a_newer_pause(tmp_path):
    store = LocalVisualPreferenceStore(tmp_path, allow_auto_apply=True)
    with make_client(store) as client:
        assert_state(command(client, "opt_in", 0), "system", True, 1)
        with ThreadPoolExecutor(max_workers=2) as pool:
            pause = pool.submit(command, client, "pause", 1)
            apply = pool.submit(command, client, "reconcile", 1)
            assert sorted([pause.result().status_code, apply.result().status_code]) == [200, 409]
        latest = client.get(_PATH).json()
        if latest["opted_in"]:  # Reconciliation won that revision; Owner retries pause.
            assert command(client, "pause", latest["revision"]).status_code == 200
        assert client.get(_PATH).json()["opted_in"] is False
        assert command(client, "reconcile", 1).status_code == 409
