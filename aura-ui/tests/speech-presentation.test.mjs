import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import test from "node:test";
import { normalizeSpeechText, speechChunks } from "../src/voice/speechPresentation.ts";

test("Turkish headings and bullet lists retain pauses but prose wrapping does not", () => {
  const source = "# Hazırlık\r\n- Önce modeli seç\r\n- Sonra **dosyayı** aç!\r\n\r\nDilersen sonraki\r\nsayfaya geç.";
  assert.equal(normalizeSpeechText(source), "Hazırlık. Önce modeli seç. Sonra dosyayı aç! Dilersen sonraki sayfaya geç.");
  assert.match(source, /\*\*dosyayı\*\*/);
});

test("Speech excludes links and code, including an incomplete code fence", () => {
  assert.equal(normalizeSpeechText("Kaynak [yerel belge](https://ornek.test).\nhttps://ornek.test/\nSatır.\n```code\ngizli"),
    "Kaynak yerel belge. Satır.");
  assert.equal(normalizeSpeechText("Sürüm 1.4.2 ve 12,5 mm.\n\nDr. Ayşe sordu: “Hazır mı?”"),
    "Sürüm 1.4.2 ve 12,5 mm. Dr. Ayşe sordu: “Hazır mı?”");
});

test("bounded speech preserves the tail and avoids treating Turkish abbreviations as full clauses", () => {
  const raw = "Önce seçenekleri kontrol et. Sonra Dr. Ayşe gelince onayını alıp kapıyı kapat.";
  const parts = speechChunks(raw, 45);
  assert.equal(parts[0], "Önce seçenekleri kontrol et.");
  assert.equal(parts.join(" "), raw);
  assert.ok(parts.every(part => part.length <= 45));
  const quoted = "Hazır mısın? Sonra \"Başladık!\" diyeceğiz ve tüm adımları kaydedeceğiz.";
  assert.equal(speechChunks(quoted, 31)[0], 'Hazır mısın? Sonra "Başladık!"');
  assert.deepEqual(speechChunks("😀".repeat(215)), []);
  const long = "𐐷".repeat(215);
  const chunks = speechChunks(long, 419);
  assert.equal(chunks.join(""), long);
  assert.ok(chunks.every(part => !/[\ud800-\udbff]$/.test(part) && !/^[\udc00-\udfff]/.test(part)));
});

test("actual bridge and replay share the helper only for synthesis, leaving visible deltas untouched", () => {
  const read = path => readFileSync(new URL(path, import.meta.url), "utf8");
  const bridge = read("../src/AuraJarvisBridge.tsx");
  const replay = read("../src/voice/useSpeechReplay.ts");
  assert.match(bridge, /onDelta\?\.\(delta, replyIdentity\)/);
  assert.match(bridge, /speechChunks\(reply\.slice\(consumed\), 420\)/);
  assert.match(replay, /speechReplayPlan\(raw, segment, scope\)/);
  assert.match(read("../src/voice/speechReplaySegments.ts"), /from "\.\/speechPresentation\.ts"/);
});

test("acoustic first answer reads only one explicitly closed plain bold sentence", async () => {
  const { firstStreamSpeech } = await import("../src/voice/replySpeechSelection.mjs");
  const raw = "  **Yardımcı olabilirim.**  Sonraki cümle.";
  const selected = firstStreamSpeech(raw, true, true);
  assert.equal(selected?.text, "Yardımcı olabilirim.");
  assert.equal(raw.slice(selected?.consumed), "Sonraki cümle.");
  assert.equal(firstStreamSpeech(raw, true), null, "review and ordinary speech are unchanged");
  assert.deepEqual(firstStreamSpeech("**Evet.** ", true, true), { text: "Evet.", consumed: 10 });
  assert.equal(firstStreamSpeech("**Evet.** ", false, true), null, "existing brief-answer gate still applies");

  for (const unsafe of [
    "**Yardımcı olabilirim.",
    "**Yardımcı olabilirim.**",
    "**Yardımcı olabilirim.*** ",
    "** Yardımcı olabilirim.** ",
    "**Yardımcı olabilirim. ** ",
    "**Yardımcı olabilirim.**ve daha fazlası",
    "**Yardımcı olabilirim. İki cümle var.** ",
    "**Çıkış noktası Dr.** ",
    "**Sonuç 3.** ",
    "**Bu https://ornek.test adresi.** ",
    "**[Belgeyi oku.](https://ornek.test)** ",
    "**Bu satırda `kod` var.** ",
    "**Bu satırda _başka biçim_ var.** ",
    "**Bu satırda <etiket> var.** ",
    "**Birinci satır\nikinci satır.** ",
  ]) {
    assert.equal(firstStreamSpeech(unsafe, true, true), null, unsafe);
  }
  assert.equal(firstStreamSpeech("**Hazır mısın?** ", true, true)?.text, "Hazır mısın?");
});


test("acoustic closed first sentence accepts blank paragraphs but not indented code", async () => {
  const { firstStreamSpeech } = await import("../src/voice/replySpeechSelection.mjs");
  const sentence = "**Kısa yanıt hazır.**";
  for (const [prefix, separator] of [
    ["", "\n"], ["\n\n", " "], ["\r\n \t\n  ", "\r\n"], ["", "\r\n"],
  ]) {
    const raw = prefix + sentence + separator + "Devamı burada.";
    const selected = firstStreamSpeech(raw, true, true);
    assert.deepEqual(selected, { text: "Kısa yanıt hazır.", consumed: prefix.length + sentence.length + separator.length });
    assert.equal(raw.slice(selected.consumed), "Devamı burada.");
    assert.equal(firstStreamSpeech(raw, true), null, "standard presentation still falls back");
    assert.equal(firstStreamSpeech(prefix + sentence + "\r", true, true), null, "do not consume a split CRLF");
  }
  for (const raw of [
    `    ${sentence} `, `\t${sentence} `, `\n    ${sentence}\n`, `başlık\n${sentence}\n`,
    "\n**İlk satır.\nİkinci satır.**\n", "\n**Yarım\n",
  ]) {
    assert.equal(firstStreamSpeech(raw, true, true), null, raw);
  }
});

test("committed acoustic reply can synthesize one safe initial sentence without changing its speech content", async () => {
  const { completedAcousticSpeech, firstStreamSpeech } = await import("../src/voice/replySpeechSelection.mjs");
  const first = "Memnuniyetle yardımcı olurum.";
  const rest = "İkinci açıklamayı da birlikte gözden geçirebiliriz.";
  const content = `*${first}* ${rest}`;
  assert.equal(firstStreamSpeech(content + " ", true, true), null, "inline formatting still waits for commitment");
  assert.deepEqual(completedAcousticSpeech(content), [first, rest]);
  assert.deepEqual(speechChunks(content, 420), [`${first} ${rest}`]);
  assert.deepEqual(completedAcousticSpeech(`_Bitmeden durmayalım._ ${rest}`), ["Bitmeden durmayalım.", rest]);
  assert.deepEqual(completedAcousticSpeech(`Dr. Ayşe hazır. ${rest}`), ["Dr. Ayşe hazır.", rest]);
  for (const raw of [
    `# Yalnızca başlık\n${rest}`,
    `- Yalnızca liste\n${rest}`,
    `    *${first}* ${rest}`,
    `"${first}" diye söylendi. ${rest}`,
    `"${first} ${rest}"`,
    `(${first} ${rest})`,
    `[Yalnızca bağlantıya bak.](https://ornek.test) ${rest}`,
    `***${first}*** ${rest}`,
    `Evet...${rest}`,
    first,
  ]) assert.deepEqual(completedAcousticSpeech(raw), speechChunks(raw, 420), raw);
  const long = `*${first}* ${rest.repeat(16)}`;
  const prepared = completedAcousticSpeech(long);
  assert.equal(prepared[0], first);
  assert.equal(prepared.join(" ").replace(/\s/g, ""), normalizeSpeechText(long).replace(/\s/g, ""));
  assert.ok(prepared.every(part => part.length <= 420));
});

test("only fully closed, exact standalone Turkish voice paragraphs unblock the independently meaningful first clip", async () => {
  const { firstStreamSpeech } = await import("../src/voice/replySpeechSelection.mjs");
  for (const word of ["Evet", "EVET", "Hayır", "HAYIR", "Bilmiyorum", "BİLMİYORUM", "Emin değilim", "Hazırım", "Anladım", "Merhaba", "Selam", "GÜNAYDIN", "İyi akşamlar", "İYİ GECELER", "Teşekkür ederim", "Rica ederim"]) {
    for (const boundary of ["\n\n", "\r\n\r\n", "\n \t\r\n"]) {
      for (const wrapper of ["", "**"]) {
        const first = wrapper + word + wrapper + boundary;
        const full = first + "Bu sonradan gelen açıklama.";
        const projected = firstStreamSpeech(full, true, true);
        assert.deepEqual(projected, { text: word, consumed: first.length });
        assert.equal(full.slice(projected.consumed), "Bu sonradan gelen açıklama.");
        assert.equal(firstStreamSpeech(first, true), null, "standard provider unchanged");
        assert.equal(firstStreamSpeech(first, false, true), null, "later acoustic clauses do not use this proof");
      }
    }
  }
  for (const raw of ["Hayır", "Hayır\n", "Hayır\r", "Hayır\r\n\r", "Hayır\nçünkü", "Hayır ama\n\n",
    "Evet mi\n\n", "Hazır\n\n", "    Hayır\n\n", "\tEvet\n\n", "- Hayır\n\n", "\"Hayır\"\n\n", "HA\nYIR\n\n",
    "Evet…\n\n", "evet://örnek\n\n", "Hayır\u200B\n\n",
    "Bilmiyorum\r\n\r", "**Bilmiyorum**\n", "**Bilmiyorum*\n\n", "**Bilmiyorum\n\n",
    "Bilmiyorum**\n\n", "*Bilmiyorum*\n\n", "***Bilmiyorum***\n\n", "Bilmiyorum\n ama",
    "Emin\ndeğilim\n\n", "Emin değilim ki\n\n", "Emin  değilim\n\n", "Kesinlikle\n\n",
    "Belki\n\n", "Bilmiyorum mu\n\n", "Bilmiyorum saniye\n\n", "    **Bilmiyorum**\n\n",
    "\t**Hayır**\n\n", "# Bilmiyorum\n\n", "> Bilmiyorum\n\n", "`Bilmiyorum`\n\n", "Merhaba sana\n\n", "Günaydın\r\n\r", "**İyi geceler*\n\n",
    "İyi  akşamlar\n\n", "Rica etmem\n\n", "Selamlar\n\n", "Merhaba 😊\n\n",
    "> Selam\n\n", "  - Günaydın\n\n", "    İyi geceler\n\n"]) {
    assert.equal(firstStreamSpeech(raw, true, true), null, raw);
  }
  assert.equal(firstStreamSpeech("  \n\n  HAYIR\n\n", true, true)?.text, "HAYIR");
});

test("terminal acoustic greetings split only with the same proved raw paragraph boundary", async () => {
  const { completedAcousticSpeech, firstStreamSpeech, speechChunks } = await import("../src/voice/replySpeechSelection.mjs");
  const continuation = "Dün açık bıraktığımız iki konudan önce hangisine dönelim?";
  for (const rawFirst of ["Merhaba\n\n", "**GÜNAYDIN**\r\n\r\n", "  İyi geceler\n \t\n", "\r\nRica ederim\r\n\r\n"]) {
    const raw = rawFirst + continuation;
    const projected = firstStreamSpeech(raw, true, true);
    assert.ok(projected);
    assert.deepEqual(completedAcousticSpeech(raw), [projected.text, continuation]);
    assert.deepEqual(completedAcousticSpeech(raw + " 😊"), [projected.text, continuation]);
    assert.deepEqual(completedAcousticSpeech(rawFirst), [projected.text]);
  }
  for (const raw of ["Merhaba\n", "**Günaydın**\r\n\r", "    Merhaba\n\n", "> Günaydın\n\n",
    "*Selam*\n\n", "Selam herkese\n\n", "Teşekkür  ederim\n\n", "Selam\n\n".padStart(333, " ")]) {
    const full = raw + continuation;
    assert.equal(firstStreamSpeech(full, true, true), null, full);
    assert.deepEqual(completedAcousticSpeech(full), speechChunks(full, 420), full);
  }
  const oversizedFirst = "Teşekkür ederim\n\n" + continuation;
  assert.deepEqual(completedAcousticSpeech(oversizedFirst, 8), speechChunks(oversizedFirst, 8));
});


test("only a witnessed peer asterisk bullet can release one plain Turkish acoustic sentence early", async () => {
  const { completedAcousticSpeech, firstStreamSpeech, speechChunks, normalizeSpeechText } = await import("../src/voice/replySpeechSelection.mjs");
  const sentence = "Önce dosyayı aç.";
  const tail = "Sonra taslağı incele.";
  for (const prefix of ["* " + sentence + "\n", "\r\n  *   " + sentence + "\r\n"]) {
    const peerIndent = prefix.startsWith("\r") ? "  " : "";
    const raw = prefix + peerIndent + "* " + tail;
    assert.deepEqual(firstStreamSpeech(raw, true, true), { text: sentence, consumed: prefix.length });
    assert.equal(firstStreamSpeech(raw, true, false), null);
    assert.equal(firstStreamSpeech(raw, false, true), null);
    assert.deepEqual(completedAcousticSpeech(raw), [sentence, tail]);
    assert.equal(completedAcousticSpeech(raw).join(" "), normalizeSpeechText(raw));
    assert.deepEqual(completedAcousticSpeech(raw, 8), speechChunks(raw, 8));
  }

  for (const raw of [
    "* " + sentence + "\n", "* " + sentence + "\n*", "* " + sentence + "\n* ",
    "* " + sentence + "\n  * " + tail, "* " + sentence + "\n" + tail,
    "* Önce dosyayı aç\n* " + tail, "* Önce dosyayı aç. Bir şey daha.\n* " + tail,
    "* **Önce dosyayı aç.**\n* " + tail, "* [Dosyayı aç.](https://example.com)\n* " + tail,
    "* Dr.\n* " + tail, "* Fiyat 1.\n* " + tail, "* \u0060" + sentence + "\u0060\n* " + tail,
    "    * " + sentence + "\n    * " + tail, "* " + sentence + "\n* * *",
    "* " + sentence + "\n*    " + tail, "* " + sentence + "\n\n* " + tail,
  ]) {
    assert.equal(firstStreamSpeech(raw, true, true), null, raw);
    assert.deepEqual(completedAcousticSpeech(raw), speechChunks(raw, 420), raw);
  }
});


test("matched bounded inline emphasis retains exact spoken Turkish with no unfinished Markdown", async () => {
  const { completedAcousticSpeech, firstStreamSpeech, speechChunks, normalizeSpeechText } = await import("../src/voice/replySpeechSelection.mjs");
  const tail = "İkisini de kısaca açıklayabilirim.";
  for (const [prefix, plain] of [
    ["Bugün **iki** seçeneğimiz var. ", "Bugün iki seçeneğimiz var."],
    ["\r\n  **Bugün** **iki** seçeneğimiz var.\r\n", "Bugün iki seçeneğimiz var."],
    ["Dr. **Ayşe** bugün **hazır**. ", "Dr. Ayşe bugün hazır."],
    ["Süreç **çok kısa** sürer. ", "Süreç çok kısa sürer."],
    ["Süreç **c\u0327ok kısa** sürer. ", "Süreç c\u0327ok kısa sürer."],
  ]) {
    const raw = prefix + tail;
    assert.deepEqual(firstStreamSpeech(raw, true, true), { text: plain, consumed: prefix.length }, raw);
    assert.equal(firstStreamSpeech(raw, true, false), null);
    assert.equal(firstStreamSpeech(raw, false, true), null);
    assert.deepEqual(completedAcousticSpeech(raw), [plain, tail]);
    assert.equal(completedAcousticSpeech(raw).join(" "), normalizeSpeechText(raw));
    assert.deepEqual(completedAcousticSpeech(raw, 8), speechChunks(raw, 8));
  }

  for (const prefix of [
    "Bugün **iki seçeneğimiz var. ", "Bugün **iki* seçeneğimiz var. ",
    "Bugün***iki*** seçeneğimiz var. ", "Bugün**iki** seçeneğimiz var. ",
    "Bugün **iki**seçeneğimiz var. ", "Bugün **iki,** seçeneğimiz var. ",
    "Bugün **[iki](https://example.com)** seçeneğimiz var. ",
    "Bugün **iki** \u0060seçeneğimiz\u0060 var. ", "Bugün **iki** **kısa** **seçeneğimiz** var. ",
    "    Bugün **iki** seçeneğimiz var. ", "Bugün **iki**\nseçeneğimiz var. ",
    "Bugün **iki** seçeneğimiz var.", "Bugün **iki** seçeneğimiz var.\u200b",
  ]) {
    const raw = prefix + tail;
    assert.equal(firstStreamSpeech(raw, true, true), null, raw);
    assert.deepEqual(completedAcousticSpeech(raw), speechChunks(raw, 420), raw);
  }
  assert.equal(firstStreamSpeech("Bugün **iki** seçeneğimiz var.\r", true, true), null);
});

test("short Turkish confirmations can begin only the negotiated acoustic reply", async () => {
  const { completedAcousticSpeech, firstStreamSpeech, finishVoiceAtLimit } = await import("../src/voice/replySpeechSelection.mjs");
  const tail = "Önce kısa bir örnekle başlayalım.";
  for (const phrase of ["Olur.", "Peki.", "Tabii!", "TABİİ.", "Selam!"]) {
    assert.equal(firstStreamSpeech(phrase, true, true), null, "wait for a delimiter while open");
    assert.equal(firstStreamSpeech(phrase + " ", true, false), null, "typed and legacy turns stay unchanged");
    assert.equal(firstStreamSpeech(phrase + " ", false, true), null, "subsequent chunks do not borrow the first-turn authority");
    assert.deepEqual(firstStreamSpeech(phrase + " " + tail, true, true), { text: phrase, consumed: phrase.length + 1 });
    assert.deepEqual(completedAcousticSpeech(phrase + " " + tail), [phrase, tail]);
    assert.deepEqual(finishVoiceAtLimit(phrase, 0, true), { completePrefix: phrase, segments: [phrase] });
    assert.deepEqual(finishVoiceAtLimit(phrase, 0, false), { completePrefix: "", segments: [] });
    assert.deepEqual(finishVoiceAtLimit(phrase + " Yarım kalan", 0, true), { completePrefix: phrase, segments: [phrase] });
  }
  for (const speculative of ["Peki?", "Olur...", "Tabii…", "Selam!!", "Olur.😊", "Peki.5", "Tabi.", "Bkz.", "Ara.", "4."]) {
    assert.equal(firstStreamSpeech(speculative + " ", true, true), null, speculative);
    assert.deepEqual(finishVoiceAtLimit(speculative, 0, true), { completePrefix: "", segments: [] });
  }
});
