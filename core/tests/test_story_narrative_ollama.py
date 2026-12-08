"""Loopback Ollama contract harness; not a model-quality or neural inference test."""
from contextlib import contextmanager
import hashlib
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
from threading import Thread
import unittest

SCRIPTS = Path(__file__).resolve().parents[1] / "scripts"
ADAPTER = SCRIPTS / "story_narrative_ollama.py"
REVIEW = SCRIPTS / "story_narrative_review.py"
STORY = "Nehir Akın, kayıp ses kayıtlarını kıyı atölyesinde eski bir kayıt makinesiyle arar."
PLAN = {
    "title": "Kıyıdaki Kayıt", "premise": STORY,
    "characters": [{"id": "nehir-akin", "name": "Nehir Akın", "role": "Ses arşivcisi",
                    "goal": "Kayıp kayıtları bulmak", "location": "kiyi-atolyesi", "prop": "kamera",
                    "palette": "mavi", "height": 1.71, "shoulders": .23, "arms": .31}],
    "locations": [{"id": "kiyi-atolyesi", "label": "Kıyı Atölyesi", "kind": "workshop",
                   "hook": "Kayıtların izini sürme yeri."}],
}


@contextmanager
def local_server(*, cloud_disabled=True, show=None, change=None, redirect=False):
    captured = []

    class Handler(BaseHTTPRequestHandler):
        def log_message(self, *_):
            pass

        def do_GET(self):  # noqa: N802
            self.respond()

        def do_POST(self):  # noqa: N802
            self.respond()

        def respond(self):
            raw = self.rfile.read(int(self.headers.get("Content-Length", 0)))
            captured.append((self.path, json.loads(raw) if raw else None))
            if self.path == "/api/status":
                body = {"cloud": {"disabled": cloud_disabled}}
                if redirect:
                    self.send_response(307)
                    self.send_header("Location", "https://example.invalid/")
                    self.end_headers()
                    return
            elif self.path == "/api/show":
                body = {"capabilities": ["completion"]} if show is None else show
            else:
                body = {"model": "qwen3:4b", "done": True, "done_reason": "stop",
                        "message": {"role": "assistant", "content": json.dumps(PLAN, ensure_ascii=False)}}
                if change:
                    change(body)
            reply = json.dumps(body, ensure_ascii=False).encode()
            self.send_response(200)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(reply)))
            self.end_headers()
            self.wfile.write(reply)

    with ThreadingHTTPServer(("127.0.0.1", 0), Handler) as server:
        thread = Thread(target=server.serve_forever, kwargs={"poll_interval": .025}, daemon=True)
        thread.start()
        try:
            yield server.server_port, captured
        finally:
            server.shutdown()
            thread.join(timeout=3)


class TestNarrativeOllama(unittest.TestCase):
    def setUp(self):
        work = tempfile.TemporaryDirectory()
        self.addCleanup(work.cleanup)
        self.root = Path(work.name)
        self.story = self.root / "oyku.txt"
        self.plan = self.root / "plan.json"
        self.out = self.root / "models"
        self.story.write_text(STORY, encoding="utf-8")

    def adapter(self, port, model="qwen3:4b", expected=0):
        return self.cli(ADAPTER, "--oyku", self.story, "--plan", self.plan, "--model", model,
                        "--port", port, expected=expected)

    def cli(self, script, *args, expected=0):
        result = subprocess.run([sys.executable, str(script), *map(str, args)], capture_output=True,
                                encoding="utf-8", timeout=240, check=False)
        self.assertEqual(result.returncode, expected, result.stdout + result.stderr)
        return result.stdout + result.stderr

    def test_contract_uses_source_as_data_and_writes_only_a_draft(self):
        with local_server() as (port, seen):
            self.adapter(port)
        self.assertEqual([x[0] for x in seen], ["/api/status", "/api/show", "/api/chat"])
        body = seen[-1][1]
        self.assertEqual(body["messages"][1], {"role": "user", "content": STORY})
        self.assertNotIn("tools", body)
        self.assertFalse(body["stream"])
        self.assertFalse(body["format"]["additionalProperties"])
        self.assertEqual(json.loads(self.plan.read_bytes()), PLAN)
        self.assertFalse(self.out.exists())

    def test_preflight_sends_no_story_when_local_only_cannot_be_confirmed(self):
        for config in ({"cloud_disabled": False}, {"cloud_disabled": "true"}, {"redirect": True},
                       {"show": {"remote_model": "alias", "capabilities": ["completion"]}},
                       {"show": {"capabilities": ["embedding"]}}):
            with self.subTest(config=config), local_server(**config) as (port, seen):
                self.adapter(port, expected=1)
                self.assertNotIn(STORY, repr(seen))
                self.assertNotIn("/api/chat", [x[0] for x in seen])
                self.assertFalse(self.plan.exists())

    def test_model_tag_and_input_bounds_fail_before_network(self):
        with local_server() as (port, seen):
            self.adapter(port, model="qwen:4b-cloud", expected=1)
            self.adapter(port, model="https://example.org/model:4b", expected=1)
            self.story.write_text("a" * 8193, encoding="utf-8")
            self.adapter(port, expected=1)
        self.assertEqual(seen, [])
        self.assertFalse(self.plan.exists())

    def test_truncation_overflow_and_invalid_link_do_not_substitute_fixture(self):
        def bad_link(body):
            plan = json.loads(body["message"]["content"])
            plan["characters"][0]["location"] = "eksik"
            body["message"]["content"] = json.dumps(plan)

        for change in (lambda body: body.update(done_reason="length"),
                       lambda body: body.update(remote_host="https://example.invalid"),
                       lambda body: body["message"].update(content="{}" * 65536),
                       bad_link):
            with self.subTest(change=change), local_server(change=change) as (port, _):
                self.adapter(port, expected=1)
                self.assertFalse(self.plan.exists())

    @unittest.skipUnless(shutil.which("blender"), "Blender 4.x gerekli")
    def test_local_contract_draft_review_and_actual_blender_bake(self):
        with local_server() as (port, _):
            self.adapter(port)
        raw = self.plan.read_bytes()
        digest = hashlib.sha256(raw).hexdigest()
        self.assertIn(digest, self.cli(REVIEW, "goster", "--plan", self.plan))
        self.cli(REVIEW, "uret", "--plan", self.plan, "--onay", digest, "--cikti", self.out, "--ayrintili-mekan")
        manifest = json.loads((self.out / "manifest.json").read_bytes())
        self.assertEqual(manifest["brief_sha256"], digest)
        self.assertEqual(manifest["premise"], STORY)
        self.assertEqual(manifest["locations"][0]["cast_ids"], ["nehir-akin"])
        self.assertTrue((self.out / "karakter-nehir-akin.glb").read_bytes().startswith(b"glTF"))
        self.assertTrue((self.out / "mekan-kiyi-atolyesi.blend").is_file())
        glb = (self.out / "mekan-kiyi-atolyesi.glb").read_bytes()
        header_length = int.from_bytes(glb[12:16], "little")
        scene = json.loads(glb[20:20+header_length])
        self.assertGreaterEqual(len(scene["images"]), 6)
        self.assertTrue(all("bufferView" in image and "uri" not in image for image in scene["images"]))
        self.assertTrue(any(node.get("extras", {}).get("aura_detail_recipe") == "workshop" for node in scene["nodes"]))
