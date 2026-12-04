from email.message import EmailMessage

from fastapi import FastAPI
from fastapi.testclient import TestClient
import pytest

from aura_core.application.email_file_api import router, _review

URL = "/api/mail/selected-file-review"
TOKEN = "fixture-token-" * 4
HEADERS = {"Authorization": "Bearer " + TOKEN, "Content-Type": "application/octet-stream", "X-Aura-Selected-Email": "1"}


def fixture_message():
    msg = EmailMessage()
    msg["From"] = "sender@example.test"
    msg["To"] = "recipient@example.test"
    msg["Subject"] = "Toplantı bilgisi"
    msg.set_content("Merhaba,\nToplantı 14:30'da.\n\nLütfen katılımı doğrula.\n> Eski mesaj\nTeşekkürler.\n")
    return msg


@pytest.fixture
def app():
    app = FastAPI()
    app.include_router(router)
    app.state.http_bearer_token = TOKEN
    app.state.http_principal_id = "local_owner"
    return app


def test_endpoint_contains_only_cited_plain_text_and_never_opens_attachment(app):
    msg = fixture_message()
    msg.add_alternative("<img src='https://invalid.test'>", subtype="html")
    msg.add_attachment(b"secret bytes", maintype="application", subtype="octet-stream", filename="../must-not-open")
    nested = fixture_message()
    nested.set_content("Forwarded hidden contents")
    msg.add_attachment(nested)
    result = TestClient(app, client=("127.0.0.1", 50000)).post(URL, headers=HEADERS, content=msg.as_bytes())
    assert result.status_code == 200
    assert result.headers["cache-control"] == "private, no-store"
    assert result.json() == {
        "subject": "Toplantı bilgisi",
        "lines": [{"line": 2, "text": "Toplantı 14:30'da."}, {"line": 4, "text": "Lütfen katılımı doğrula."}],
        "has_plain_text": True,
        "html_omitted": True,
        "attachments_omitted": True,
    }


def test_gate_rejects_unconfirmed_remote_and_oversized_reads(app, monkeypatch):
    def unexpected(_):
        pytest.fail("unapproved request parsed email")

    monkeypatch.setattr("aura_core.application.email_file_api._review", unexpected)
    local = TestClient(app, client=("::1", 50000))
    remote = TestClient(app, client=("192.0.2.1", 50000))
    assert local.post(URL).status_code == 401
    assert remote.post(URL, headers=HEADERS).status_code == 403
    assert local.post(URL, headers={k: v for k, v in HEADERS.items() if not k.startswith("X-")}).status_code == 409
    assert local.post(URL, headers={**HEADERS, "Content-Type": "application/json"}).status_code == 415
    assert local.post(URL, headers=HEADERS, content=iter([b"A" * 100_000, b"B" * 40_000])).status_code == 413


def test_extracts_only_bounded_candidate_lines_in_source_order():
    msg = fixture_message()
    msg.set_content("\n".join(["i" * 300, "bilgi", "kayıt", "not", "dönüş", "Lütfen 11:00'den önce yanıtla.", "> alıntı"]))
    value = _review(msg.as_bytes())
    assert [row["line"] for row in value["lines"]] == [1, 2, 3, 4, 6]
    assert len(value["lines"][0]["text"]) == 281


def test_html_only_content_is_not_rendered_or_summarized():
    msg = fixture_message()
    msg.set_content("<img src='https://invalid.test'>", subtype="html")
    value = _review(msg.as_bytes())
    assert value["html_omitted"]
    assert not value["has_plain_text"]
    assert value["lines"] == []
