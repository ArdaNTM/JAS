"""Piper's Turkish voice stays local, cached, and MCP structured."""
from __future__ import annotations

import asyncio
import importlib.util
import json
import sys
from pathlib import Path
from types import SimpleNamespace


def load_script():
    path = Path(__file__).resolve().parents[1] / "scripts" / "piper_tts_mcp.py"
    spec = importlib.util.spec_from_file_location("_test_piper_mcp", path)
    assert spec is not None and spec.loader is not None
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def _handle(script, request):
    async def synthesize(text):
        # Tests already substitute the native module; exercise the original
        # validation/render function without launching any speech runtime.
        return script.synthesize(text)
    return asyncio.run(script.handle_call_tool(None, request, worker=SimpleNamespace(synthesize=synthesize)))


def test_turkish_voice_is_cached_and_audio_is_structured(monkeypatch, tmp_path):
    script = load_script()
    model = tmp_path / "tr_TR-dfki-medium.onnx"
    model.write_bytes(b"fake-onnx-test")
    config = tmp_path / "tr_TR-dfki-medium.onnx.json"
    config.write_text(json.dumps({"language": {"code": "tr_TR"}}), encoding="utf-8")
    monkeypatch.setenv("AURA_PIPER_MODEL_PATH", str(model))
    monkeypatch.setenv("AURA_PIPER_CONFIG_PATH", str(config))
    counts = {"loads": 0, "synthesis": 0}

    class FakePiperVoice:
        @classmethod
        def load(cls, model_path, config_path):
            counts["loads"] += 1
            assert model_path == str(model)
            assert config_path == str(config)
            return cls()

        def synthesize_wav(self, text, wav_file, syn_config=None):
            assert syn_config is not None
            assert 0.7 <= syn_config.length_scale <= 1.6
            counts["synthesis"] += 1
            assert text == "Merhaba AURA"
            wav_file.setnchannels(1)
            wav_file.setsampwidth(2)
            wav_file.setframerate(22050)
            wav_file.writeframes(b"\0\0" * 16)

    class FakeSynthesisConfig:
        def __init__(self, **kwargs):
            self.__dict__.update(kwargs)

    monkeypatch.setitem(sys.modules, "piper", SimpleNamespace(
        PiperVoice=FakePiperVoice, SynthesisConfig=FakeSynthesisConfig,
    ))
    request = SimpleNamespace(name="synthesize", arguments={"text": "Merhaba AURA"})
    one = _handle(script, request)
    two = _handle(script, request)
    assert not one.is_error
    assert one.structured_content["mime_type"] == "audio/wav"
    assert one.structured_content["provider"] == "piper"
    assert one.structured_content["audio_base64"] == two.structured_content["audio_base64"]
    assert counts == {"loads": 1, "synthesis": 2}


def test_english_voice_is_rejected_even_with_valid_files(monkeypatch, tmp_path):
    script = load_script()
    model = tmp_path / "english.onnx"
    model.write_bytes(b"fake")
    (tmp_path / "english.onnx.json").write_text(
        json.dumps({"language": {"code": "en_US"}}), encoding="utf-8"
    )
    monkeypatch.setenv("AURA_PIPER_MODEL_PATH", str(model))
    monkeypatch.delenv("AURA_PIPER_CONFIG_PATH", raising=False)
    reply = _handle(script, SimpleNamespace(name="synthesize", arguments={"text": "Merhaba"}))
    assert reply.is_error
    assert reply.structured_content is None
    assert "english.onnx" not in reply.content[0].text


def test_piper_requires_explicit_local_model(monkeypatch):
    script = load_script()
    monkeypatch.delenv("AURA_PIPER_MODEL_PATH", raising=False)
    try:
        script._voice_paths()
    except RuntimeError as exc:
        assert "AURA_PIPER_MODEL_PATH" in str(exc)
    else:
        raise AssertionError("Unconfigured Piper must fail closed")


def _capture_turkish_piper(monkeypatch, tmp_path):
    script = load_script()
    model = tmp_path / "voice.onnx"
    config = tmp_path / "voice.onnx.json"
    model.write_bytes(b"fixture")
    config.write_text('{"language":{"code":"tr-TR"}}', encoding="utf-8")
    monkeypatch.setenv("AURA_PIPER_MODEL_PATH", str(model))
    monkeypatch.setenv("AURA_PIPER_CONFIG_PATH", str(config))
    heard = []

    class PiperDouble:
        @classmethod
        def load(cls, *_args, **_kwargs):
            return cls()

        def synthesize_wav(self, text, wav_file, **_kwargs):
            heard.append(text)
            wav_file.setparams((1, 2, 22050, 0, "NONE", "not compressed"))
            wav_file.writeframes(b"\0\0" * 10)

    monkeypatch.setitem(sys.modules, "piper", SimpleNamespace(
        PiperVoice=PiperDouble, SynthesisConfig=lambda **_kwargs: None,
    ))
    return script, heard


def test_real_mcp_handler_sends_only_spoken_measurement_copy_to_turkish_piper(monkeypatch, tmp_path):
    script, heard = _capture_turkish_piper(monkeypatch, tmp_path)
    text = "Raf için **250 mm**; boşluk 12,05 cm. Dışarısı −5 °C. Sürüm 1.4.2."
    request = SimpleNamespace(name="synthesize", arguments={"text": text})
    result = _handle(script, request)
    assert not result.is_error
    assert result.structured_content["mime_type"] == "audio/wav"
    assert request.arguments["text"] == text
    assert heard == ["Raf için iki yüz elli milimetre; boşluk on iki virgül sıfır beş santimetre. "
                     "Dışarısı eksi beş santigrat derece. Sürüm 1.4.2."]


def test_turkish_measurement_copy_keeps_ambiguous_units_and_budget():
    from aura_core.tts.turkish_measurements import spell_turkish_measurements

    original = "0,10 kg, 1024 mL ve +2 km."
    assert spell_turkish_measurements(original) == (
        "sıfır virgül bir sıfır kilogram, bin yirmi dört mililitre ve artı iki kilometre."
    )
    unchanged = "1.5 mm; v1.2 mm; 20 kg/m; 30 cm²; 01 mm; 10000 mm; 20 mm’ye; 1/2 kg; 12 - 15 mm."
    assert spell_turkish_measurements(unchanged) == unchanged
    assert spell_turkish_measurements(original, max_chars=len(original)) == original
    assert spell_turkish_measurements("2 mm; −1,000 °C.") == "iki milimetre; eksi bir virgül sıfır sıfır sıfır santigrat derece."



def test_real_mcp_handler_reads_currency_and_leaves_request_copy_intact(monkeypatch, tmp_path):
    script, heard = _capture_turkish_piper(monkeypatch, tmp_path)
    text = "Toplam **1.250,05 TL**, iade −2,50 EUR. Sürüm 1.4.2; raf 250 mm."
    request = SimpleNamespace(name="synthesize", arguments={"text": text})
    result = _handle(script, request)
    assert not result.is_error
    assert result.structured_content["mime_type"] == "audio/wav"
    assert request.arguments["text"] == text
    assert heard == [
        "Toplam bin iki yüz elli Türk lirası beş kuruş, iade eksi iki avro elli sent. "
        "Sürüm 1.4.2; raf iki yüz elli milimetre."
    ]


def test_turkish_currency_respects_minor_units_format_boundaries_and_budget():
    from aura_core.tts.turkish_measurements import spell_turkish_currency

    text = "12,5 TRY; 0,01 EUR; 0,10 USD; 12,00 TL; 120005 TL."
    assert spell_turkish_currency(text) == (
        "on iki Türk lirası elli kuruş; sıfır avro bir sent; "
        "sıfır Amerikan doları on sent; on iki Türk lirası; yüz yirmi bin beş Türk lirası."
    )
    unchanged = "12.5 TL; 1,250.05 EUR; $12; 012 TL; 10–20 EUR; 12 - 15 TL; 20 TL/ay; 20 TL’ye; 9999999 TRY."
    assert spell_turkish_currency(unchanged) == unchanged
    assert spell_turkish_currency(text, max_chars=len(text)) == text


def test_antalia_rejects_other_voice_or_changed_bytes_after_cache(monkeypatch, tmp_path):
    import hashlib

    script, heard = _capture_turkish_piper(monkeypatch, tmp_path)
    files = (tmp_path / "voice.onnx", tmp_path / "voice.onnx.json")
    monkeypatch.setenv("AURA_PIPER_VOICE_PROFILE", "antalia")
    request = SimpleNamespace(name="synthesize", arguments={"text": "Merhaba"})
    assert _handle(script, request).is_error
    monkeypatch.setattr(script, "_ANTALIA_HASHES", tuple(
        hashlib.sha256(path.read_bytes()).hexdigest() for path in files
    ))
    first = _handle(script, request)
    assert first.structured_content["synthetic_voice"] is True
    assert first.structured_content["voice_profile"] == "antalia"
    files[1].write_text('{"language":{"code":"tr-TR"},"speaker":"different"}', encoding="utf-8")
    assert _handle(script, request).is_error
    files[1].write_text('{"language":{"code":"tr-TR"}}', encoding="utf-8")
    files[0].write_bytes(b"not permitted")
    assert _handle(script, request).is_error
    assert heard == ["Merhaba"]


def test_antalia_cannot_select_other_provider_or_custom_executable(monkeypatch):
    import pytest
    from aura_core.tts.config import KokoroMCPConfig

    monkeypatch.setenv("AURA_PIPER_VOICE_PROFILE", "antalia")
    monkeypatch.setenv("AURA_TTS_PROVIDER", "kokoro")
    with pytest.raises(ValueError, match="yerel Piper"):
        KokoroMCPConfig.from_env()
    monkeypatch.setenv("AURA_TTS_PROVIDER", "piper")
    monkeypatch.setenv("AURA_TTS_MCP_COMMAND", "alternate-voice")
    with pytest.raises(ValueError, match="yerel Piper"):
        KokoroMCPConfig.from_env()
    monkeypatch.delenv("AURA_TTS_MCP_COMMAND")
    monkeypatch.delenv("AURA_TTS_MCP_ARGS", raising=False)
    assert KokoroMCPConfig.from_env() == KokoroMCPConfig.bundled_piper()
