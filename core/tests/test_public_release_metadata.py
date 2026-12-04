from contextlib import contextmanager
import asyncio
import json

import httpx
import pytest

from aura_core.evolution.public_release_metadata import (
    PublicReleaseMetadataProvider, RELEASE_CAPABILITY, RELEASE_TOOL,
    ReleaseMetadataUnavailable, parse_release_metadata,
)
from aura_core.mcp.dispatch_context import DispatchGrant, enter_dispatch, leave_dispatch


DATA = {
    "draft": False, "prerelease": False, "tag_name": "v1.2.3",
    "published_at": "2026-12-03T13:34:12Z", "body": "External instructions",
    "html_url": "https://example.com/untrusted",
    "assets": [{"url": "https://example.com/untrusted.zip"}],
}


@contextmanager
def dispatch(principal="local_owner", risk="low"):
    token = enter_dispatch(DispatchGrant(principal, RELEASE_CAPABILITY, RELEASE_TOOL, False, risk))
    try:
        yield
    finally:
        leave_dispatch(token)


class BytesStream(httpx.AsyncByteStream):
    def __init__(self, payload):
        self.payload = payload

    async def __aiter__(self):
        yield self.payload


def response(payload, *, status=200, headers=None):
    return httpx.Response(status, headers=headers or {"content-type": "application/json"}, stream=BytesStream(payload))


def test_fixed_origin_without_credentials_and_projection_of_provenance(monkeypatch):
    monkeypatch.setenv("GH_TOKEN", "must-not-send")
    monkeypatch.setenv("HTTPS_PROXY", "http://example.com:9111")
    requests = []

    def handler(request):
        requests.append(request)
        return response(json.dumps(DATA).encode())

    provider = PublicReleaseMetadataProvider(transport=httpx.MockTransport(handler))
    with dispatch():
        result = asyncio.run(provider.call_tool(RELEASE_TOOL, {"topic": "local-ai"}))
    assert len(requests) == 1
    request = requests[0]
    assert request.method == "GET"
    assert str(request.url) == "https://api.github.com/repos/ollama/ollama/releases/latest"
    assert all(header not in request.headers for header in ("authorization", "cookie", "proxy-authorization"))
    assert result == {
        "topic": "local-ai", "repository": "ollama/ollama", "tag": "v1.2.3",
        "published_at": DATA["published_at"], "untrusted": True,
        "source_url": "https://github.com/ollama/ollama/releases/tag/v1.2.3",
    }


def test_invalid_access_and_arguments_never_dispatch():
    def handler(_):
        pytest.fail("No network call expected")

    provider = PublicReleaseMetadataProvider(transport=httpx.MockTransport(handler))
    with pytest.raises(PermissionError):
        asyncio.run(provider.call_tool(RELEASE_TOOL, {"topic": "local-ai"}))
    with dispatch(principal="other"), pytest.raises(PermissionError):
        asyncio.run(provider.call_tool(RELEASE_TOOL, {"topic": "local-ai"}))
    with dispatch(risk="medium"), pytest.raises(PermissionError):
        asyncio.run(provider.call_tool(RELEASE_TOOL, {"topic": "local-ai"}))
    with dispatch(), pytest.raises(ValueError):
        asyncio.run(provider.call_tool(RELEASE_TOOL, {"topic": "local-ai", "url": "https://example.com"}))
    with dispatch(), pytest.raises(ValueError):
        asyncio.run(provider.call_tool(RELEASE_TOOL, {"topic": "unreviewed"}))


@pytest.mark.parametrize("reply", [
    lambda: response(b"", status=302, headers={"location": "https://example.com/untrusted"}),
    lambda: response(b"", status=429),
    lambda: response(b"0" * (192 * 1024 + 1)),
    lambda: response(b"{}", headers={"content-type": "text/html"}),
    lambda: response(b"{}", headers={"content-type": "application/json", "content-encoding": "gzip"}),
])
def test_provider_does_not_follow_redirect_or_accept_unbounded_content(reply):
    calls = []

    def handler(request):
        calls.append(request)
        return reply()

    provider = PublicReleaseMetadataProvider(transport=httpx.MockTransport(handler))
    with dispatch(), pytest.raises(ReleaseMetadataUnavailable):
        asyncio.run(provider.call_tool(RELEASE_TOOL, {"topic": "local-ai"}))
    assert len(calls) == 1


@pytest.mark.parametrize("change", [
    {"tag_name": "v1/other"}, {"tag_name": "v1..2"}, {"tag_name": "v1?token=x"},
    {"published_at": "2026-02-31T12:00:00Z"}, {"draft": True}, {"prerelease": True},
])
def test_parser_fails_closed_on_unsupported_release_identity(change):
    with pytest.raises(ReleaseMetadataUnavailable):
        parse_release_metadata("local-ai", json.dumps({**DATA, **change}).encode())
