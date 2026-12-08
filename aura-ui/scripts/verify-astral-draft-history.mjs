import assert from "node:assert/strict";
const origin = new URL(process.env.AURA_PREVIEW_URL || "http://127.0.0.1:4173");
if (origin.protocol !== "http:" || origin.hostname !== "127.0.0.1") throw Error("Run only against the loopback production preview.");
const { chromium } = await import(process.env.AURA_BROWSER_MODULE || "playwright-core");
const runtime = process.env.AURA_TEST_CHROMIUM_MODULE ? (await import(process.env.AURA_TEST_CHROMIUM_MODULE)).default : null;
const executablePath = process.env.AURA_BROWSER_EXECUTABLE || await runtime?.executablePath();

for (const [width, height, touch] of [[390, 760, true], [568, 320, false]]) {
  const browser = await chromium.launch({ executablePath, args: runtime?.args });
  try {
    const page = await browser.newPage({ viewport: { width, height }, hasTouch: touch, permissions: ["clipboard-read", "clipboard-write"] });
    await page.emulateMedia({ reducedMotion: "reduce", forcedColors: touch ? "none" : "active" });
    const violations = [];
    const submissions = [];
    page.on("pageerror", error => violations.push(error.message));
    await page.route("**/*", route => {
      const request = route.request(), url = new URL(request.url());
      if (url.origin !== origin.origin) { violations.push(url.origin); return route.abort(); }
      if (!url.pathname.startsWith("/api/")) return route.continue();
      if (url.pathname === "/api/health") return route.fulfill({ json: { status: "healthy", components: {} } });
      if (url.pathname.endsWith("/contract")) return route.fulfill({ json: { contract_version: 1 } });
      if (url.pathname === "/api/assistant/respond/stream" && request.method() === "POST") {
        submissions.push(request.postDataJSON());
        return route.fulfill({ contentType: "application/x-ndjson", body: '{"delta":"Yerel deneme tamamlandı."}\n{"done":true}\n' });
      }
      if (request.method() !== "GET") violations.push(request.method() + " " + url.pathname);
      return route.fulfill({ status: 503, json: {} });
    });
    await page.addInitScript(() => {
      navigator.mediaDevices.getUserMedia = () => { throw Error("Unexpected native device request"); };
      window.hiddenUndoInputs = 0;
      window.nativeHistoryRequests = [];
      document.addEventListener("beforeinput", event => {
        if (/^history/u.test(event.inputType)) {
          window.nativeHistoryRequests.push([event.inputType, event.target.getAttribute("aria-label"), event.isTrusted]);
        }
      }, true);
      document.addEventListener("input", event => {
        if (event.target.closest?.(".astral-command-editor[hidden]") && /^history/u.test(event.inputType)) window.hiddenUndoInputs++;
      }, true);
    });
    await page.goto(origin.href, { waitUntil: "domcontentloaded" });
    const click = locator => touch ? locator.tap() : locator.click();
    const opener = page.getByRole("button", { name: "Yazı panelini aç", exact: true });
    const panel = page.locator("#aura-text-panel");
    const editors = panel.locator("textarea");
    const chat = editors.nth(0), task = editors.nth(1);
    const history = panel.getByRole("group", { name: "Bu taslağın düzenleme geçmişi", exact: true });
    const undo = history.getByRole("button", { name: "Geri al", exact: true });
    const redo = history.getByRole("button", { name: "Yinele", exact: true });
    const chatMode = () => click(panel.getByRole("button", { name: "Sohbet", exact: true }));
    const taskMode = () => click(panel.getByRole("button", { name: "Görev / 3B", exact: true }));
    const switchHistory = async (target, key) => {
      await target.focus();
      await page.keyboard.press(key);
      assert.equal(await target.evaluate(el => document.activeElement === el), true);
    };
    const paste = async (target, value) => {
      await page.evaluate(value => navigator.clipboard.writeText(value), value);
      await target.focus();
      await page.keyboard.press("Control+v");
    };
    const type = async (target, value) => { await target.focus(); await page.keyboard.insertText(value); };
    const chatPrefix = "Sohbet bağlantısı: [değiştir]";
    const selected = [19, 29, "backward"];
    const chatLink = "https://example.invalid/chat?son=evet";
    const chatEdited = chatPrefix.slice(0, selected[0]) + chatLink + chatPrefix.slice(selected[1]);
    const taskPrefix = "Raf için şu 3B taslak: [ekle]";
    const taskSelection = [taskPrefix.indexOf("["), taskPrefix.length, "backward"];
    const taskLink = "\nhttps://example.invalid/task?ölçü=200";
    const taskEdited = taskPrefix.slice(0, taskSelection[0]) + taskLink;

    await click(page.getByRole("button", { name: "Ayarlar ve araçlar", exact: true }));
    await click(page.getByRole("button", { name: "Sesli sohbet", exact: true }));
    const settings = page.getByRole("dialog");
    const speech = settings.getByRole("button", { name: "Yanıt sesi", exact: true });
    if (await speech.getAttribute("aria-pressed") === "true") await click(speech);
    assert.equal(await speech.getAttribute("aria-pressed"), "false");
    await click(settings.getByRole("button", { name: "Kapat", exact: true }));
    assert.equal(await history.count(), 0, "no controls on the quiet home");
    await click(opener);
    await type(chat, chatPrefix);
    await chat.evaluate((node, selection) => node.setSelectionRange(...selection), selected);
    await paste(chat, chatLink);
    assert.equal(await chat.inputValue(), chatEdited);
    if (touch) assert.ok((await undo.boundingBox()).height >= 44, "touch targets remain distinct");
    await taskMode();
    assert.equal(await history.count(), 0, "inactive Chat's controls must not be in the accessibility tree");
    await type(task, taskPrefix);
    await task.evaluate((node, selection) => node.setSelectionRange(...selection), taskSelection);
    await paste(task, taskLink);
    assert.equal(await task.inputValue(), taskEdited);

    await chatMode();
    assert.equal(await history.count(), 1);
    await switchHistory(chat, "Control+z");
    assert.equal(await chat.inputValue(), chatPrefix, "native key targets Chat despite most recent native edit in Task");
    assert.equal(await task.inputValue(), taskEdited);
    assert.deepEqual(await chat.evaluate(el => [el.selectionStart, el.selectionEnd, el.selectionDirection]), selected);
    await switchHistory(chat, "Meta+Shift+z");
    assert.equal(await chat.inputValue(), chatEdited);
    assert.deepEqual(await chat.evaluate(el => [el.selectionStart, el.selectionEnd]), [selected[0] + chatLink.length, selected[0] + chatLink.length]);

    await taskMode();
    await click(undo);
    assert.equal(await task.inputValue(), taskPrefix);
    assert.deepEqual(await task.evaluate(el => [el.selectionStart, el.selectionEnd, el.selectionDirection]), taskSelection);
    assert.equal(await chat.inputValue(), chatEdited);
    await click(redo);
    assert.equal(await task.inputValue(), taskEdited);
    assert.equal(await task.evaluate(el => document.activeElement === el), true);

    // Send a real browser edit command (as a context menu would) using a
    // different physical key. Last native edit was in Task; focus is in Chat.
    await task.evaluate(node => node.setSelectionRange(node.value.length, node.value.length));
    await type(task, "!");
    const nativeTask = taskEdited + "!";
    await chatMode();
    await chat.focus();
    const browserCommands = await page.context().newCDPSession(page);
    await browserCommands.send("Input.dispatchKeyEvent", {
      type: "rawKeyDown", key: "F24", code: "F24", windowsVirtualKeyCode: 135, commands: ["Undo"],
    });
    await browserCommands.detach();
    assert.deepEqual(await page.evaluate(() => window.nativeHistoryRequests.at(-1)), ["historyUndo", "AURA görev taslağı", true]);
    assert.equal(await chat.inputValue(), chatPrefix);
    assert.equal(await task.inputValue(), nativeTask);
    await switchHistory(chat, "Control+y");
    assert.equal(await chat.inputValue(), chatEdited);
    assert.equal(await page.evaluate(() => window.hiddenUndoInputs), 0);

    // Real Chromium IME pre-edit and commit: nothing is submitted prematurely
    // and the entire composition is one undo step.
    const ime = await page.context().newCDPSession(page);
    await chat.focus();
    await chat.evaluate(node => node.setSelectionRange(node.value.length, node.value.length));
    await ime.send("Input.imeSetComposition", { text: " Türk", selectionStart: 5, selectionEnd: 5 });
    await chat.evaluate(node => node.dispatchEvent(new KeyboardEvent("keydown", {
      key: "Enter", code: "Enter", isComposing: true, bubbles: true, cancelable: true,
    })));
    assert.equal(await panel.isVisible(), true);
    assert.deepEqual(submissions, []);
    await ime.send("Input.insertText", { text: " Türkçe" });
    await ime.detach();
    assert.equal(await chat.inputValue(), chatEdited + " Türkçe");
    await switchHistory(chat, "Control+z");
    assert.equal(await chat.inputValue(), chatEdited);
    await switchHistory(chat, "Control+Shift+z");
    assert.equal(await chat.inputValue(), chatEdited + " Türkçe");

    await page.keyboard.press("Escape");
    assert.equal(await history.count(), 0);
    await click(opener);
    assert.equal(await chat.inputValue(), chatEdited + " Türkçe");
    await switchHistory(chat, "Control+z");
    assert.equal(await chat.inputValue(), chatEdited, "hiding the panel does not discard its active-draft history");
    await chat.focus();
    await page.keyboard.press("Enter");
    await page.waitForFunction(() => document.querySelector('#aura-text-panel textarea').value === "");
    assert.equal(submissions.length, 1);
    assert.ok(JSON.stringify(submissions[0]).includes(chatLink));
    assert.equal(await history.count(), 0, "accepted submission is a new baseline, not undoable");
    assert.equal(await task.inputValue(), nativeTask);
    await taskMode();
    await click(page.getByText("Görev ve 3B örnekleri", { exact: true }));
    const replacement = "Küçük modern mavi ev tasarla";
    await click(page.getByRole("button", { name: replacement, exact: true }));
    await click(panel.getByRole("button", { name: "Taslağı öneriyle değiştir", exact: true }));
    assert.equal(await task.inputValue(), replacement);
    await switchHistory(task, "Control+z");
    assert.equal(await task.inputValue(), replacement, "explicit draft replacement retires the previous writing history");
    assert.equal(await history.count(), 0);
    assert.equal(submissions.length, 1, "no history action submitted a task or another chat");
    assert.deepEqual(violations, []);
    console.log(`PASS ${width}×${height}: independent native paste, keyboard/touch history, backward selection, Turkish IME, no hidden mutation`);
  } finally { await browser.close(); }
}
