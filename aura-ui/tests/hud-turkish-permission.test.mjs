import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import ts from "typescript";
import * as copy from "../src/components/hudTurkishCopy.ts";
import { createDesktopHudDrag } from "../src/spatial/desktopHudDrag.ts";

function compile(path, require, bindings = {}) {
  const { outputText } = ts.transpileModule(readFileSync(new URL(path, import.meta.url), "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
  });
  const result = { exports: {} };
  new Function("require", "module", "exports", ...Object.keys(bindings), outputText)
    (require, result, result.exports, ...Object.values(bindings));
  return result.exports;
}

const jsx = (type, props) => ({ type, props });
const jsxRuntime = { jsx, jsxs: jsx, Fragment: Symbol("Fragment") };
const show = node => Array.isArray(node) ? node.map(show).join("") :
  node?.props ? show(node.props.children) : (typeof node === "string" || typeof node === "number") ? String(node) : "";
function find(node, condition) {
  if (Array.isArray(node)) {
    for (const child of node) {
      const match = find(child, condition);
      if (match) return match;
    }
  } else if (node?.props) {
    if (condition(node)) return node;
    return find(node.props.children, condition);
  }
  return null;
}
const button = (tree, title) => find(tree, node => node.type === "button" && show(node) === title);
const flush = () => new Promise(resolve => setImmediate(resolve));

test("production HUD explains scope, keeps explicit consent, and never shows raw screen faults", async () => {
  const scene = { primary: true, interactive: true, displayId: 1, bounds: { x: -800, y: -100, width: 800, height: 600 },
    workArea: { x: -756, y: -100, width: 756, height: 549 }, displayRevision: 7, regions: [], panels: [
    { id: "vision", displayId: 1, x: 10, y: 10, kind: "vision · unverified", title: "Mavi ev", copy: "Model sonucu", media: null },
  ] };
  const state = [scene, true, "Mavi ev", "Nesne nedir?", false, "", {
    state: "STOPPED", scanned_candidates: 0, queued_packages: 1, active_count: 0,
    attestor_health: { state: "ERROR", last_error: "RAW_PRIVATE_ERROR" },
  }];
  const refs = [], calls = [], queue = [], panels = [], markers = [], dismissals = [];
  const moves = [], nudges = [];
  let nudgeResult = Promise.resolve("moved");
  let moveResult = Promise.resolve(true);
  let dismissResult = Promise.resolve(true), focused, overlayFocused = true;
  const body = {};
  const desktopDocument = { body, get activeElement() { return focused; }, hasFocus: () => overlayFocused };
  let markerAccepted = true;
  let now = 100, nextTimer = 0, scheduled = new Map(), watched, cleanup, timeoutUpdates = 0;
  const tick = time => {
    now = time;
    for (const [id, timer] of scheduled) {
      if (timer.at > now) continue;
      scheduled.delete(id);
      timer.fn();
      timeoutUpdates++;
    }
  };
  const dragWindow = new EventTarget(), dragCalls = [];
  let i = 0, j = 0, directive, dragMounted = false;
  const react = {
    lazy: () => () => null,
    useCallback: fn => fn,
    useLayoutEffect(work) { work(); },
    useEffect(work, dependencies) {
      // Mount the production drag helper once; don't open EventSource or the desktop bridge.
      if (dependencies.length === 0 && !dragMounted) { dragMounted = true; work(); return; }
      if (dependencies.length !== 2 || dependencies[0] === watched) return;
      cleanup?.();
      watched = dependencies[0];
      cleanup = work();
    },
    useState(initial) {
      const n = i++;
      if (!(n in state)) state[n] = initial;
      return [state[n], value => { state[n] = typeof value === "function" ? value(state[n]) : value; }];
    },
    useRef(initial) { return refs[j++] ??= { current: initial }; },
  };
  const aw = () => ({ available: true, state: "idle", message: "" });
  let wakeState = aw();
  const continuous = compile("../src/components/ContinuousListenControl.tsx", name => {
    assert.equal(name, "react/jsx-runtime"); return jsxRuntime;
  });
  const stubs = { default: () => null };
  const attestor = compile("../src/components/AstralAttestorHealth.tsx", name => {
    assert.equal(name, "react/jsx-runtime"); return jsxRuntime;
  });
  const modules = {
    react, "react/jsx-runtime": jsxRuntime, "./hud.css": {},
    "./components/OneWayRecordControl": stubs, "./components/ContinuousListenControl": continuous,
    "./voice/useAuraVoice": { useAuraVoice(fn) { directive = fn; return aw(); } },
    "./voice/useContinuousAuraVoice": { useContinuousAuraVoice: () => wakeState },
    "./components/DeferredHologram3D": stubs, "./components/DeferredSceneBoundary": stubs,
    "./components/creativeSceneKind": { classifyCreativeScene: () => null },
    "./spatial/desktopHudDrag": { createDesktopHudDrag },
    "./api/client": {}, "./components/AstralAttestorHealth": attestor, "./components/hudTurkishCopy": copy, "./spatial/desktopHudSceneSubscription": {},
  };
  const app = compile("../src/HudOverlay.tsx", name => {
    assert.ok(Object.hasOwn(modules, name), name); return modules[name];
  }, {
    Date: { now: () => now },
    document: desktopDocument,
    window: {
      addEventListener: dragWindow.addEventListener.bind(dragWindow),
      removeEventListener: dragWindow.removeEventListener.bind(dragWindow),
      crypto: { randomUUID: () => "00000000-0000-4000-8000-000000000001" },
      setTimeout(fn, delay) { scheduled.set(++nextTimer, { fn, at: now + delay }); return nextTimer; },
      clearTimeout(id) { scheduled.delete(id); },
      auraDesktop: {
      async hudDragStart(id, ticket) { dragCalls.push(["start", id, ticket]); return true; },
      async hudDragEnd(ticket, commit) { dragCalls.push(["end", ticket, commit]); return true; },
      async hudSetRegions(regions, revision) { assert.equal(revision, 7); markers.push(regions); return markerAccepted; },
      async hudPublishPanel(panel) { panels.push(panel); },
      hudDismissPanel(id) { dismissals.push(id); return dismissResult; },
      hudNudgePanel(id, direction) { nudges.push([id, direction]); return nudgeResult; },
      hudMovePanel(id, target) { moves.push([id, target]); return moveResult; } } },
    async fetch(path, options) {
      calls.push({ path, data: JSON.parse(options.body), credentials: options.credentials });
      const reply = await queue.shift();
      assert.ok(reply, path);
      return { status: reply.status ?? 200, ok: !reply.status, json: async () => {
        assert.ok(!reply.status, "raw error body is not needed for a user-facing message");
        return reply.data;
      } };
    },
  });
  const render = () => { i = j = 0; return app.default(); };
  let output = render();
  assert.match(show(output), /Model tahmini · Doğrulanmadı/);
  assert.match(show(output), /Doğrulayıcı: Tarama hatası/);
  assert.match(show(output), /90 saniye ve 3 ekran okumasıyla sınırlıdır/);
  assert.doesNotMatch(JSON.stringify(output), /RAW_PRIVATE_ERROR|TRUSTED SESSION|ATTESTOR|UNTRUSTED/);
  const renderedSkip = tree => {
    const node = find(tree, node => node.type === continuous.ContinuousRecognitionSkip);
    return node && continuous.ContinuousRecognitionSkip(node.props);
  };
  assert.equal(renderedSkip(output), null);
  let skipped = 0;
  wakeState = { ...aw(), active: true, skipPiece: { skip() { skipped++; } } };
  const pendingVoice = renderedSkip(render());
  assert.equal(show(pendingVoice), "Bu ses parçasını atla");
  pendingVoice.props.onClick();
  assert.equal(skipped, 1);
  assert.deepEqual(calls, [], "the control does not request permissions or screen access");
  state[0] = { ...scene, interactive: false };
  assert.equal(renderedSkip(render()), null);
  state[0] = { ...scene, primary: false };
  assert.equal(renderedSkip(render()), null);
  state[0] = scene;
  wakeState = aw();
  const jump = button(output, "En son panele git");
  assert.match(show(output), /Panel başlığındayken Esc ile denetimlere dön/);
  const marks = [];
  jump.props.ref.current = { focus() { marks.push("denetimler"); } };
  const firstHeading = find(output, node => node.type === "h2" && show(node) === "Mavi ev");
  firstHeading.props.ref({ focus() { marks.push("mavi ev"); } });
  assert.equal(firstHeading.props.tabIndex, -1);
  const firstArticle = find(output, node => node.type === "article");
  assert.equal(firstArticle.props["aria-labelledby"], firstHeading.props.id);
  assert.equal(firstArticle.props.style.maxWidth, 740);
  assert.equal(firstArticle.props.style.maxHeight, 431);
  const deckArea = find(output, node => node.type === "section" && node.props["aria-label"] === "AURA masaüstü denetimleri");
  assert.deepEqual(deckArea.props.style, { right: 8, bottom: 59, maxWidth: 740, maxHeight: 533 });
  jump.props.onClick();
  firstHeading.props.onKeyDown({ key: "Tab", preventDefault: () => assert.fail("ordinary Tab retained") });
  firstHeading.props.onKeyDown({ key: "Escape", stopPropagation() {}, preventDefault() { marks.push("Esc"); } });
  assert.deepEqual(marks, ["mavi ev", "Esc", "denetimler"]);
  state[0] = { ...scene, panels: [...scene.panels, { ...scene.panels[0], id: "latest", title: "Son panel" }] };
  const newer = render();
  const options = find(newer, node => node.type === "select");
  assert.match(show(newer), /Açık panel seç/);
  assert.match(show(options), /1. Mavi ev2. Son panel/);
  const newerHeading = find(newer, node => node.type === "h2" && show(node) === "Son panel");
  newerHeading.props.ref({ focus() { marks.push("son panel"); } });
  button(newer, "En son panele git").props.onClick();
  assert.equal(marks.at(-1), "son panel");
  options.props.onChange({ currentTarget: { value: "vision" } });
  const selected = render();
  const selectedButton = button(selected, "Seçilen panele git");
  assert.ok(selectedButton);
  selectedButton.props.onClick();
  assert.equal(marks.at(-1), "mavi ev");
  firstHeading.props.onKeyDown({ key: "Escape", stopPropagation() {}, preventDefault() { marks.push("Esc"); } });
  assert.equal(marks.at(-1), "denetimler");
  options.props.onChange({ currentTarget: { value: "foreign-panel" } });
  assert.equal(find(render(), node => node.type === "select").props.value, "vision");
  state[0] = { ...scene, panels: [state[0].panels[1]] };
  assert.equal(find(render(), node => node.type === "select"), null, "removed selection does not prevent navigation");
  button(render(), "En son panele git").props.onClick();
  assert.equal(marks.at(-1), "son panel");
  newerHeading.props.ref(null);
  firstHeading.props.ref(null);
  state[0] = { ...scene, interactive: false };
  assert.equal(button(render(), "En son panele git"), null);
  const passiveHeading = find(render(), node => node.type === "h2" && show(node) === "Mavi ev");
  assert.equal(passiveHeading.props.tabIndex, undefined);
  passiveHeading.props.onKeyDown({ key: "Escape", preventDefault: () => assert.fail("passive Escape retained") });
  state[0] = { ...scene, panels: [] };
  assert.equal(button(render(), "En son panele git"), null);
  state[0] = scene;
  assert.equal(calls.length, 0, "focus controls cannot perform a device call");
  const nudgeControls = render();
  assert.match(show(nudgeControls), /Bu ekranda konumu değiştir/);
  const positionGroup = find(nudgeControls, node => node.props["aria-label"] === "Mavi ev panelinin konumu");
  assert.equal(positionGroup.props.role, "group");
  const down = button(positionGroup, "Aşağı");
  const retainedFocus = {};
  focused = retainedFocus;
  let finishNudge;
  nudgeResult = new Promise(resolve => { finishNudge = resolve; });
  down.props.onClick();
  button(positionGroup, "Yukarı").props.onClick();
  assert.deepEqual(nudges, [["vision", "down"]], "same panel cannot queue overlapping moves");
  finishNudge("moved");
  await flush();
  assert.equal(focused, retainedFocus, "same-screen positioning does not pull keyboard focus");
  assert.match(show(render()), /Mavi ev panelinin konumu değişti/);
  nudgeResult = Promise.resolve("edge");
  button(positionGroup, "Sola").props.onClick();
  await flush();
  assert.match(show(render()), /Mavi ev paneli bu yönde ekranın çalışma alanı sınırında/);
  assert.deepEqual(nudges.at(-1), ["vision", "left"]);
  nudgeResult = Promise.resolve("unavailable");
  button(positionGroup, "Sağa").props.onClick();
  await flush();
  assert.match(show(render()), /Panelin konumu değiştirilemedi/);
  state[0] = { ...scene, interactive: false };
  assert.equal(button(render(), "Aşağı"), null);
  state[0] = scene;
  assert.equal(calls.length, 0, "positioning does not use Core or device services");
  const controls = render();
  const close = find(controls, node => node.type === "button" && node.props["aria-label"] === "Kapat Mavi ev");
  const deck = find(controls, node => node.type === "button" && node.props["aria-label"] === "Masaüstü denetimlerini kapat");
  const closingButton = { isConnected: true };
  const deckButton = { focus() { focused = this; } };
  deck.props.ref.current = deckButton;
  focused = closingButton;
  let finishDismissal;
  dismissResult = new Promise(resolve => { finishDismissal = resolve; });
  close.props.onClick({ currentTarget: closingButton, detail: 0 });
  close.props.onClick({ currentTarget: closingButton, detail: 0 });
  assert.deepEqual(dismissals, ["vision"], "double activation does not close twice");
  closingButton.isConnected = false; focused = body;
  finishDismissal(true);
  await flush();
  assert.equal(focused, deckButton);
  assert.match(show(render()), /Mavi ev paneli kapatıldı/);
  focused = body;
  overlayFocused = false;
  close.props.onClick({ currentTarget: closingButton, detail: 0 });
  await flush();
  assert.equal(focused, body, "a different window keeps focus");
  overlayFocused = true;
  close.props.onClick({ currentTarget: closingButton, detail: 1 });
  await flush();
  assert.equal(focused, body, "mouse dismissal does not pull focus to deck");
  dismissResult = Promise.resolve(false);
  close.props.onClick({ currentTarget: closingButton, detail: 0 });
  await flush();
  assert.equal(focused, body);
  assert.match(show(render()), /Panel kapatılamadı/);
  assert.equal(button(render(), "3 numaralı ekrana taşı"), null);
  const third = { id: -200363, number: 3, primary: false };
  const mainDisplay = { id: 880004, number: 2, primary: true };
  state[0] = { ...scene, otherDisplays: [third], panels: [{ ...scene.panels[0], kind: "hologram" }] };
  assert.equal(button(render(), "3 numaralı ekrana taşı"), null, "stateful Hologram is not reset by the explicit action");
  state[0] = { ...scene, otherDisplays: [mainDisplay, third] };
  const chooser = render();
  assert.match(show(chooser), /Başka ekrana taşı/);
  assert.ok(button(chooser, "2 numaralı ekrana taşı (ana ekran)"));
  assert.doesNotMatch(show(chooser), /880004|-200363/);
  const transfer = button(chooser, "3 numaralı ekrana taşı");
  focused = closingButton;
  transfer.props.onClick({ currentTarget: closingButton, detail: 0 });
  await flush();
  assert.deepEqual(moves, [["vision", -200363]]);
  assert.equal(focused, deckButton);
  assert.match(show(render()), /Mavi ev paneli 3 numaralı ekrana taşındı/);
  moveResult = Promise.resolve(false);
  transfer.props.onClick({ currentTarget: closingButton, detail: 1 });
  await flush();
  assert.match(show(render()), /Hedef ekranın bağlı olduğunu kontrol et/);
  state[0] = { ...scene, primary: false, otherDisplays: [mainDisplay] };
  const secondary = render();
  const identity = find(secondary, node => node.props["aria-label"] === "AURA masaüstü katmanı");
  const sourceHeading = { focus() { focused = this; } };
  identity.props.ref.current = sourceHeading;
  deck.props.ref.current = null; // No command deck on the secondary HUD.
  focused = closingButton;
  moveResult = Promise.resolve(true);
  button(secondary, "2 numaralı ekrana taşı (ana ekran)").props.onClick({ currentTarget: closingButton, detail: 0 });
  await flush();
  assert.equal(focused, sourceHeading, "secondary returns focus locally without foregrounding target window");
  assert.deepEqual(moves.at(-1), ["vision", 880004]);
  state[0] = { ...scene, otherDisplays: [third], interactive: false };
  assert.equal(button(render(), "3 numaralı ekrana taşı"), null);
  state[0] = scene;
  // Secondary navigation is local, with no search, screen-read or creation controls.
  const secondHeadingMarks = [];
  const secondPanel = { ...scene.panels[0], id: "local-two", title: "İkinci açık panel" };
  const foreignPanel = { ...scene.panels[0], id: "foreign", title: "Başka ekrandaki panel", displayId: 252 };
  state[0] = { ...scene, primary: false, panels: [scene.panels[0], foreignPanel, secondPanel] };
  find(render(), node => node.type === "select").props.onChange({ currentTarget: { value: "" } });
  const local = render();
  const navigator = find(local, node => node.type === "section" && node.props["aria-label"] === "Bu ekrandaki açık paneller");
  assert.ok(navigator);
  assert.deepEqual(navigator.props.style, { right: 8, bottom: 59, maxWidth: 740, maxHeight: 533 });
  assert.doesNotMatch(show(local), /AURA \/ Masaüstü denetimleri|3B hologram|Ekran hakkında soru|Başka ekrandaki panel/);
  const secondaryJump = button(navigator, "En son panele git");
  secondaryJump.props.ref.current = { focus() { secondHeadingMarks.push("yerel seçim"); } };
  const secondaryHeading = find(local, node => node.type === "h2" && show(node) === secondPanel.title);
  secondaryHeading.props.ref({ focus() { secondHeadingMarks.push(secondPanel.title); } });
  secondaryJump.props.onClick();
  secondaryHeading.props.onKeyDown({ key: "Escape", stopPropagation() {}, preventDefault() { secondHeadingMarks.push("Esc"); } });
  assert.deepEqual(secondHeadingMarks, [secondPanel.title, "Esc", "yerel seçim"]);
  // Run the real disclosure/header handlers on keyboard events, without Electron or devices.
  state[0] = { ...state[0], otherDisplays: [mainDisplay] };
  const chrome = render();
  const panelActions = find(chrome, node => node.type === "article" && show(node).includes(secondPanel.title));
  const historyBefore = [calls.length, nudges.length, moves.length, dismissals.length];
  const escaped = [];
  const keyEvent = (currentTarget, extra) => ({ key: "Escape", currentTarget,
    preventDefault() { escaped.push("prevent"); }, stopPropagation() { escaped.push("stop"); }, ...extra });
  assert.match(show(chrome), /Esc, açık panel seçeneklerini önce kapatır/);
  for (const summaryText of ["Bu ekranda konumu değiştir", "Başka ekrana taşı"]) {
    const details = find(panelActions, node => node.type === "details" && show(node).startsWith(summaryText));
    const disclosure = { open: true, querySelector(selector) {
      assert.equal(selector, "summary");
      return { focus() { escaped.push(summaryText); } };
    } };
    details.props.onKeyDown(keyEvent(disclosure, { key: "Tab" }));
    details.props.onKeyDown(keyEvent(disclosure, { defaultPrevented: true }));
    details.props.onKeyDown(keyEvent(disclosure, { repeat: true }));
    details.props.onKeyDown(keyEvent(disclosure, { altKey: true }));
    details.props.onKeyDown(keyEvent(disclosure, { nativeEvent: { isComposing: true } }));
    assert.equal(disclosure.open, true);
    assert.deepEqual(escaped, []);
    details.props.onKeyDown(keyEvent(disclosure));
    assert.equal(disclosure.open, false);
    assert.deepEqual(escaped.splice(0), ["prevent", "stop", summaryText]);
    details.props.onKeyDown(keyEvent(disclosure));
    assert.equal(secondHeadingMarks.at(-1), "yerel seçim");
    assert.deepEqual(escaped.splice(0), ["prevent", "stop"]);
  }
  find(panelActions, node => node.type === "header").props.onKeyDown(keyEvent(null));
  assert.equal(secondHeadingMarks.at(-1), "yerel seçim");
  assert.deepEqual(escaped, ["prevent", "stop"]);
  assert.equal(panelActions.props.onKeyDown, undefined, "embedded panel content keeps its own Escape semantics");
  assert.deepEqual([calls.length, nudges.length, moves.length, dismissals.length], historyBefore);
  escaped.length = 0;
  let capture = null;
  const header = find(panelActions, node => node.type === "header");
  header.props.onPointerDown({ button: 0, isPrimary: true, pointerId: 7, currentTarget: {
    setPointerCapture(id) { capture = id; }, hasPointerCapture(id) { return capture === id; },
    releasePointerCapture() { capture = null; },
  } });
  assert.equal(capture, 7);
  const ticket = dragCalls[0][2], jumpCount = secondHeadingMarks.length;
  header.props.onKeyDown(keyEvent(null, { repeat: true }));
  assert.equal(capture, 7);
  header.props.onKeyDown(keyEvent(null));
  assert.equal(capture, null);
  assert.deepEqual(dragCalls, [["start", secondPanel.id, ticket], ["end", ticket, false]]);
  assert.equal(secondHeadingMarks.length, jumpCount, "first Escape only cancels the scoped drag");
  assert.match(show(render()), /Panel sürüklemesi durduruldu\. Son konum korundu\./u);
  dragWindow.dispatchEvent(Object.assign(new Event("pointerup"), { pointerId: 7 }));
  assert.equal(dragCalls.length, 2, "late release cannot commit the cancelled ticket");
  header.props.onKeyDown(keyEvent(null));
  assert.equal(secondHeadingMarks.length, jumpCount + 1);
  assert.equal(secondHeadingMarks.at(-1), "yerel seçim");
  // The actual heading handler uses the existing display-scoped IPC, not drag or a screen-read.
  const headingTarget = { focus() { focused = this; } };
  const nudgeHeading = find(chrome, node => node.type === "h2" && show(node) === secondPanel.title);
  nudgeHeading.props.ref(headingTarget);
  headingTarget.focus();
  assert.equal(nudgeHeading.props["aria-keyshortcuts"], "ArrowLeft ArrowRight ArrowUp ArrowDown");
  const headingHelp = find(chrome, node => node.props.id === nudgeHeading.props["aria-describedby"]);
  assert.match(show(headingHelp), /yön tuşları paneli bu ekran içinde taşır/u);
  const inputHistory = [calls.length, nudges.length, dragCalls.length, moves.length, dismissals.length];
  const headingEvent = (key, extra) => keyEvent(headingTarget, { key, target: headingTarget, ...extra });
  escaped.length = 0;
  nudgeHeading.props.onKeyDown(headingEvent("ArrowLeft", { target: {} }));
  nudgeHeading.props.onKeyDown(headingEvent("ArrowLeft", { ctrlKey: true }));
  nudgeHeading.props.onKeyDown(headingEvent("ArrowLeft", { nativeEvent: { isComposing: true } }));
  nudgeHeading.props.onKeyDown(headingEvent("ArrowLeft", { defaultPrevented: true }));
  overlayFocused = false;
  nudgeHeading.props.onKeyDown(headingEvent("ArrowLeft"));
  overlayFocused = true;
  focused = body;
  nudgeHeading.props.onKeyDown(headingEvent("ArrowLeft"));
  headingTarget.focus();
  assert.deepEqual(escaped, []);
  assert.equal(nudges.length, inputHistory[1]);
  nudgeResult = new Promise(resolve => { finishNudge = resolve; });
  nudgeHeading.props.onKeyDown(headingEvent("ArrowLeft"));
  nudgeHeading.props.onKeyDown(headingEvent("ArrowDown", { repeat: true }));
  nudgeHeading.props.onKeyDown(headingEvent("ArrowRight"));
  assert.deepEqual(escaped.splice(0), ["prevent", "stop", "prevent", "stop", "prevent", "stop"]);
  assert.deepEqual(nudges.slice(inputHistory[1]), [[secondPanel.id, "left"]],
    "one explicit step; repeats and concurrent requests cannot accumulate");
  finishNudge("edge");
  await flush();
  assert.equal(focused, headingTarget);
  assert.match(show(render()), /İkinci açık panel paneli bu yönde ekranın çalışma alanı sınırında/u);
  nudgeResult = Promise.resolve("moved");
  for (const [key, direction] of [["ArrowRight", "right"], ["ArrowUp", "up"], ["ArrowDown", "down"]]) {
    nudgeHeading.props.onKeyDown(headingEvent(key));
    await flush();
    assert.deepEqual(nudges.at(-1), [secondPanel.id, direction]);
    assert.equal(focused, headingTarget);
  }
  nudgeHeading.props.ref(null);
  nudgeHeading.props.onKeyDown(headingEvent("ArrowLeft"));
  assert.deepEqual([calls.length, nudges.length, dragCalls.length, moves.length, dismissals.length],
    [inputHistory[0], inputHistory[1] + 4, ...inputHistory.slice(2)], "retired heading cannot move a panel");
  state[0] = { ...state[0], interactive: false };
  const passiveSecond = find(render(), node => node.type === "h2" && show(node) === secondPanel.title);
  assert.equal(passiveSecond.props["aria-keyshortcuts"], undefined);
  assert.equal(passiveSecond.props["aria-describedby"], undefined);
  passiveSecond.props.onKeyDown(headingEvent("ArrowLeft"));
  assert.equal(nudges.length, inputHistory[1] + 4);
  state[0] = { ...state[0], interactive: true };
  const secondaryPicker = find(navigator, node => node.type === "select");
  secondaryPicker.props.onChange({ currentTarget: { value: "foreign" } });
  assert.equal(find(render(), node => node.type === "select").props.value, "");
  const firstOnSecond = find(local, node => node.type === "h2" && show(node) === "Mavi ev");
  firstOnSecond.props.ref({ focus() { secondHeadingMarks.push("Mavi ev"); } });
  secondaryPicker.props.onChange({ currentTarget: { value: "vision" } });
  button(render(), "Seçilen panele git").props.onClick();
  assert.equal(secondHeadingMarks.at(-1), "Mavi ev");
  state[0] = { ...state[0], panels: [foreignPanel, secondPanel] };
  assert.ok(button(render(), "En son panele git"), "removing selected local panel falls back to remaining local panel");
  state[0] = { ...state[0], interactive: false };
  assert.equal(button(render(), "En son panele git"), null);
  state[0] = { ...state[0], interactive: true, panels: [foreignPanel] };
  assert.equal(find(render(), node => node.props["aria-label"] === "Bu ekrandaki açık paneller"), null);
  secondaryHeading.props.ref(null);
  firstOnSecond.props.ref(null);
  state[0] = scene;
  assert.equal(calls.length, 0);
  directive("Ekranı oku");
  assert.equal(calls.length, 0);
  assert.match(show(render()), /tek okumayı onayla veya süreli oturum aç/);

  queue.push({ status: 403 });
  button(render(), "Bu ekran okumasına onay ver").props.onClick();
  await flush();
  assert.deepEqual(calls.shift(), {
    path: "/api/hud/screen/read", data: { prompt: "Ekranı oku", confirmed: true }, credentials: "same-origin",
  });
  assert.match(show(find(render(), node => node.props.role === "alert")), /Ekran okunamadı. Bu işlem için izin verilemedi/);

  queue.push({ data: { token: "scoped-token", expires_in: 90, captures_remaining: 3 } });
  button(render(), "Süreli ekran okuma oturumu aç").props.onClick();
  await flush();
  assert.deepEqual(calls.shift().data, { confirmed: true });
  assert.match(show(render()), /3 okuma hakkı kaldı/);
  queue.push({ data: { description: "Sentetik ekran sonucu", regions: [], bounding_boxes_verified: false } });
  button(render(), "Oturum izniyle ekranı oku").props.onClick();
  await flush();
  assert.equal(calls.shift().data.trusted_session_token, "scoped-token");
  assert.match(show(render()), /2 okuma hakkı kaldı/);
  assert.equal(panels[0].title, "Yerel ekran incelemesi");
  assert.deepEqual(markers[0], []);

  queue.push({ data: { status: "revoked" } });
  button(render(), "Ekran okuma oturumunu kapat").props.onClick();
  await flush();
  assert.deepEqual(calls.shift(), {
    path: "/api/hud/session/revoke", data: { token: "scoped-token" }, credentials: "same-origin",
  });
  assert.ok(button(render(), "Bu ekran okumasına onay ver"));
  assert.match(show(render()), /Çekirdeği oturumun kapatıldığını doğruladı/);
  assert.equal(calls.length, 0);

  const lease = (token, captures_remaining = 3) => ({ data: { token, expires_in: 90, captures_remaining } });
  let delayed;
  queue.push(new Promise(resolve => { delayed = resolve; }));
  const start = button(render(), "Süreli ekran okuma oturumu aç").props.onClick;
  start(); start();
  assert.equal(calls.length, 1, "an older start response cannot race another request");
  assert.match(show(render()), /Oturum açılıyor/);
  tick(90_200);
  delayed(lease("late-token"));
  await flush();
  assert.match(show(render()), /oturumunun süresi doldu/);
  assert.ok(button(render(), "Bu ekran okumasına onay ver"));
  assert.equal(calls.shift().path, "/api/hud/session/start");

  queue.push(lease("first-clock-token"));
  button(render(), "Süreli ekran okuma oturumu aç").props.onClick();
  await flush();
  assert.equal(calls.shift().path, "/api/hud/session/start");
  const staleRead = button(render(), "Oturum izniyle ekranı oku").props.onClick;
  const staleClose = button(render(), "Ekran okuma oturumunu kapat").props.onClick;
  let oldFailure;
  queue.push(new Promise(resolve => { oldFailure = resolve; }));
  staleRead();
  assert.equal(calls.shift().data.trusted_session_token, "first-clock-token");
  const count = timeoutUpdates;
  tick(180_200);
  assert.equal(timeoutUpdates, count + 1, "lease expiry schedules a state refresh without external events");
  assert.match(show(render()), /oturumunun süresi doldu/);
  queue.push(lease("new-token", 1));
  button(render(), "Süreli ekran okuma oturumu aç").props.onClick();
  await flush();
  assert.equal(calls.shift().path, "/api/hud/session/start");
  oldFailure({ status: 403 });
  await flush();
  assert.match(show(render()), /1 okuma hakkı kaldı/);
  staleRead(); staleClose();
  await flush();
  assert.equal(calls.length, 0, "an old control must not read once or close the newer lease");
  queue.push({ data: { description: "Son okuma", regions: [], bounding_boxes_verified: false } });
  button(render(), "Oturum izniyle ekranı oku").props.onClick();
  await flush();
  assert.equal(calls.shift().data.trusted_session_token, "new-token");
  assert.match(show(render()), /Ekran okuma hakkı kalmadı/);
  assert.ok(button(render(), "Bu ekran okumasına onay ver"));

  queue.push(lease("close-failure"));
  button(render(), "Süreli ekran okuma oturumu aç").props.onClick();
  await flush();
  assert.equal(calls.shift().path, "/api/hud/session/start");
  const previouslyAuthorized = button(render(), "Oturum izniyle ekranı oku").props.onClick;
  let finishRevocation;
  queue.push(new Promise(resolve => { finishRevocation = resolve; }));
  button(render(), "Ekran okuma oturumunu kapat").props.onClick();
  assert.equal(calls.shift().data.token, "close-failure");
  assert.match(show(find(render(), node => node.props.role === "status" && /Çekirdeğinin yanıtı/.test(show(node)))), /yanıtı bekleniyor/);
  previouslyAuthorized(); directive("Ekranı oku");
  assert.equal(calls.length, 0, "locally closed permission cannot dispatch a capture");
  finishRevocation({ status: 503 });
  await flush();
  assert.match(show(render()), /Çekirdeğinde kapanıp kapanmadığı doğrulanamadı/);
  assert.ok(button(render(), "Bu ekran okumasına onay ver"));

  queue.push(lease("close-late"));
  button(render(), "Süreli ekran okuma oturumu aç").props.onClick();
  await flush();
  assert.equal(calls.shift().path, "/api/hud/session/start");
  queue.push(new Promise(resolve => { finishRevocation = resolve; }));
  button(render(), "Ekran okuma oturumunu kapat").props.onClick();
  assert.equal(calls.shift().data.token, "close-late");
  queue.push(lease("after-late-close", 1));
  button(render(), "Süreli ekran okuma oturumu aç").props.onClick();
  await flush();
  assert.equal(calls.shift().path, "/api/hud/session/start");
  finishRevocation({ data: { status: "revoked" } });
  await flush();
  assert.match(show(render()), /1 okuma hakkı kaldı/);
  assert.doesNotMatch(show(render()), /kapatıldığını doğruladı/);
  assert.equal(calls.length, 0);

  const region = index => ({ label: `  Nesne ${index} `, verified: false, source: "model_estimate",
    x: .1, y: .1, width: .2, height: .2 });
  const result = "Bütün ekranın ortak ve doğrulanmamış açıklaması.";
  const priorPanels = panels.length;
  queue.push({ data: { description: result, bounding_boxes_verified: false,
    regions: [{ ...region(0), label: 17 }, { ...region(0), verified: true },
      { ...region(0), width: 0 }, { ...region(0), x: .95 },
      ...Array.from({ length: 10 }, (_, index) => region(index + 1))] } });
  button(render(), "Oturum izniyle ekranı oku").props.onClick();
  await flush();
  assert.equal(calls.shift().data.trusted_session_token, "after-late-close");
  assert.deepEqual(markers.at(-1).map(marker => marker.label), Array.from({ length: 8 }, (_, index) => `Nesne ${index + 1}`));
  assert.equal(panels.length, priorPanels + 1, "one review does not spawn a panel per region");
  assert.deepEqual(panels.at(-1), { title: "Yerel ekran incelemesi · 8 bölge tahmini", copy: result, kind: "vision" });
  assert.match(show(render()), /Ekran okuma hakkı kalmadı/);
  assert.equal(calls.length, 0);

  markerAccepted = false;
  state[0] = { ...scene, regionsOutdated: true };
  queue.push({ data: { description: result, bounding_boxes_verified: false, regions: [region(1)] } });
  button(render(), "Bu ekran okumasına onay ver").props.onClick();
  await flush();
  assert.equal(calls.shift().path, "/api/hud/screen/read");
  assert.match(show(render()), /Ekran düzeni değişti. Önceki bölge işaretleri kaldırıldı/);
  assert.equal(panels.at(-1).title, "Yerel ekran incelemesi · Bölgeler işaretlenmedi");
});
