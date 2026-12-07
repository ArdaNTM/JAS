import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import ts from "typescript";
import * as parser from "../src/calendar/localCalendarPreview.ts";
import * as briefing from "../src/calendar/localDayBriefing.ts";
import { DRAFT_TIME_ZONES } from "../src/automation/localScheduleDraft.ts";
const { previewLocalCalendar } = parser;
const { localDayBriefing, localDateBriefing } = briefing;

const utc = (id, from, to) => [
  "BEGIN:VEVENT", "UID:" + id, "SUMMARY:" + id, "DTSTART:" + from, "DTEND:" + to, "END:VEVENT",
];
const allDay = (id, from, to) => [
  "BEGIN:VEVENT", "UID:" + id, "SUMMARY:" + id, "DTSTART;VALUE=DATE:" + from, "DTEND;VALUE=DATE:" + to, "END:VEVENT",
];
const calendar = (...events) => previewLocalCalendar(new TextEncoder().encode(
  ["BEGIN:VCALENDAR", "VERSION:2.0", ...events.flat(), "END:VCALENDAR"].join("\r\n"),
));

test("same source crosses local midnight, clips the interval, and cites only same-day collisions", () => {
  const { events } = calendar(
    utc("prior", "20261203T210000Z", "20261203T230000Z"),
    utc("ongoing", "20261203T220000Z", "20261204T010000Z"),
    utc("during-day", "20261204T000000Z", "20261204T003000Z"),
    allDay("inclusive", "20261203", "20261205"),
    allDay("ended", "20261203", "20261204"),
  );
  const summary = localDayBriefing(events, Date.parse("2026-12-03T23:15:00Z"), "Europe/Berlin");
  assert.equal(summary.date, "2026-12-04");
  assert.equal(summary.dayStart, "2026-12-03T23:00:00Z");
  assert.deepEqual(summary.allDay.map(e => e.title), ["inclusive"]);
  assert.deepEqual(summary.timed.map(e => [e.title, e.line, e.startedEarlier]), [
    ["ongoing", 9, true], ["during-day", 15, false],
  ]);
  assert.equal(summary.conflicts.total, 1);
  assert.deepEqual(summary.conflicts.pairs.map(x => [x.first.line, x.second.line]), [[9, 15]]);
});

test("Berlin DST days have 23 and 25 hours; a single covered date is not a UTC date", () => {
  for (const [d, hours] of [["2026-03-29", 23], ["2026-10-25", 25]]) {
    const summary = localDayBriefing([], Date.parse(d + "T12:00:00Z"), "Europe/Berlin");
    assert.equal(Date.parse(summary.dayEnd) - Date.parse(summary.dayStart), hours * 3_600_000);
  }
  const brief = localDayBriefing([], Date.parse("2026-12-03T21:15:00Z"), "Europe/Istanbul");
  assert.equal(brief.date, "2026-12-04");
  assert.throws(() => localDayBriefing([], NaN, "UTC"));
  assert.throws(() => localDayBriefing([], Date.now(), "America/New_York"));
});

test("event display limit does not obscure the exact totals", () => {
  const { events } = calendar(...Array.from({ length: 31 }, (_, i) =>
    utc("item" + i, "20261204T100000Z", "20261204T110000Z")));
  const result = localDayBriefing(events, Date.parse("2026-12-04T00:00:00Z"), "UTC");
  assert.equal(result.timedCount, 31);
  assert.equal(result.timed.length, 30);
  assert.equal(result.conflicts.total, 465);
  assert.equal(result.conflicts.pairs.length, 30);
});

test("uses only the explicitly opened source and requires its own click", () => {
  const ui = readFileSync(new URL("../src/components/LocalCalendarPreview.tsx", import.meta.url), "utf8");
  assert.match(ui, /onClick=\{\(\) => showDayBriefing\(date\)\}/);
  assert.match(ui, /localDayBriefing\(result.events, Date.now\(\), zone\)/);
  assert.doesNotMatch(ui, /fetch\(|localStorage|ipcRenderer/);
});

test("selected civil date handles repeated time and counts overlapped minutes once", () => {
  const { events } = calendar(
    utc("A", "20261025T003000Z", "20261025T013000Z"),
    utc("B", "20261025T011500Z", "20261025T021500Z"),
    allDay("All", "20261025", "20261026"),
    utc("Wrong day", "20261024T120000Z", "20261024T130000Z"),
  );
  const summary = localDateBriefing(events, "2026-10-25", "Europe/Berlin");
  assert.equal(summary.date, "2026-10-25");
  assert.equal(summary.dayStart, "2026-10-24T22:00:00Z");
  assert.equal(summary.dayEnd, "2026-10-25T23:00:00Z");
  assert.equal(summary.occupiedSeconds, 6300);
  assert.equal(summary.conflicts.total, 1);
  assert.equal(summary.allDayCount, 1);
  assert.deepEqual(summary.gaps, [
    { start: "2026-10-24T22:00:00Z", end: "2026-10-25T00:30:00Z", durationSeconds: 9000 },
    { start: "2026-10-25T02:15:00Z", end: "2026-10-25T23:00:00Z", durationSeconds: 74700 },
  ]);
  assert.equal(localDateBriefing([], "2026-03-29", "Europe/Berlin").gaps[0].durationSeconds, 23 * 3600);
  for (const date of ["2026-02-29", "2026-04-31", "2026-1-01", "2099-01-01", "2000-00-01", "1999-12-31"]) {
    assert.throws(() => localDateBriefing([], date, "UTC"));
  }
});

test("touching and nested meetings merge; short gaps do not count but long gap totals survive truncation", () => {
  const { events } = calendar(
    utc("a", "20261204T000000Z", "20261204T010000Z"),
    utc("b", "20261204T001000Z", "20261204T002000Z"),
    utc("c", "20261204T010000Z", "20261204T012000Z"),
    utc("d", "20261204T014900Z", "20261204T015000Z"),
  );
  const { occupiedSeconds, gaps } = localDateBriefing(events, "2026-12-04", "UTC");
  assert.equal(occupiedSeconds, 4860);
  assert.deepEqual(gaps.map(gap => gap.start), ["2026-12-04T01:50:00Z"]);
  const source = calendar(...Array.from({ length: 22 }, (_, i) => {
    const hour = String(i).padStart(2, "0");
    return utc("hour" + i, "20261204T" + hour + "4000Z", "20261204T" + hour + "4500Z");
  }));
  const limited = localDateBriefing(source.events, "2026-12-04", "UTC");
  assert.equal(limited.occupiedSeconds, 22 * 5 * 60);
  assert.equal(limited.gapCount, 23);
  assert.equal(limited.gaps.length, 20);
});

function mountCalendar() {
  const source = readFileSync(new URL("../src/components/LocalCalendarPreview.tsx", import.meta.url), "utf8");
  const { outputText } = ts.transpileModule(source, { compilerOptions: {
    target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX,
  } });
  const state = [], refs = [], mod = { exports: {} };
  let s, r;
  const jsx = (type, props) => ({ type, props });
  new Function("require", "module", "exports", outputText)(id => ({
    "react/jsx-runtime": { jsx, jsxs: jsx, Fragment: Symbol("Fragment") },
    react: {
      useEffect() {},
      useRef(initial) { return refs[r++] ??= { current: initial }; },
      useState(initial) { const i = s++; if (!(i in state)) state[i] = typeof initial === "function" ? initial() : initial;
        return [state[i], value => { state[i] = typeof value === "function" ? value(state[i]) : value; }]; },
    },
    "../automation/localScheduleDraft": { DRAFT_TIME_ZONES },
    "../calendar/localCalendarPreview": parser,
    "../calendar/localDayBriefing": briefing,
    "../calendar/localCalendarDraft": {},
    "./LocalCalendarDraftEditor": { default: () => null },
  })[id], mod, mod.exports);
  return () => { s = r = 0; return mod.exports.default(); };
}
const content = n => Array.isArray(n) ? n.map(content).join("") : n?.props
  ? content(n.props.children) : (typeof n === "number" || typeof n === "string") ? String(n) : "";
function all(n, predicate) {
  return Array.isArray(n) ? n.flatMap(e => all(e, predicate)) : n?.props
    ? [...(predicate(n) ? [n] : []), ...all(n.props.children, predicate)] : [];
}
const file = (...events) => new File([
  ["BEGIN:VCALENDAR", "VERSION:2.0", ...events.flat(), "END:VCALENDAR"].join("\r\n"),
], "yerel.ics");
const flush = () => new Promise(resolve => setImmediate(resolve));

test("production panel only computes selected date after opening the ICS and explicit click; stale scope cannot repopulate it", async () => {
  const render = mountCalendar();
  const node = (type, match = () => true) => all(render(), n => n.type === type && match(n))[0];
  const button = title => node("button", n => content(n) === title);
  const type = (kind, value) => node("input", n => n.props.type === kind).props.onChange({ currentTarget: { value } });
  const source = (files) => node("input", n => n.props.type === "file").props.onChange({ currentTarget: { files } });
  const summary = () => node("section", n => n.props["aria-label"] === "Yerel günlük takvim özeti");
  source([file(
    utc("Önceki tarihten", "20261024T210000Z", "20261024T223000Z"),
    utc("İlk görüşme", "20261025T003000Z", "20261025T013000Z"),
    utc("İkinci görüşme", "20261025T011500Z", "20261025T021500Z"),
    allDay("Tüm gün kaydı", "20261025", "20261026"),
  )]);
  assert.equal(node("input", n => n.props.type === "date"), undefined);
  const staleOpen = button("Takvimi yerelde aç").props.onClick;
  staleOpen();
  await flush();
  node("select").props.onChange({ currentTarget: { value: "Europe/Berlin" } });
  assert.equal(button("Seçilen günün özetini göster").props.disabled, true);
  type("date", "2026-10-25");
  assert.equal(summary(), undefined);
  button("Seçilen günün özetini göster").props.onClick();
  const rendered = content(summary());
  assert.match(rendered, /2026-10-25 · Europe\/Berlin/u);
  assert.match(rendered, /3 saatli etkinlik · 1 tüm gün · 1 saat çakışması/u);
  assert.match(rendered, /Dosyadaki net etkinlik süresi: 2 saat 15 dakika/u);
  assert.match(rendered, /canlı müsaitlik değildir/u);
  const retired = button("Seçilen günün özetini göster").props.onClick;
  type("date", "2026-10-26");
  retired();
  assert.equal(summary(), undefined);
  button("Seçilen günün özetini göster").props.onClick();
  assert.match(content(summary()), /Bu tarih için okunabilir etkinlik bulunamadı/u);
  const oldSource = button("Seçilen günün özetini göster").props.onClick;
  source([file(utc("Yeni kaynak", "20261025T002000Z", "20261025T003000Z"))]);
  oldSource();
  staleOpen();
  await flush();
  assert.equal(node("input", n => n.props.type === "date"), undefined);
  assert.equal(summary(), undefined);
  button("Takvimi yerelde aç").props.onClick();
  await flush();
  assert.equal(button("Seçilen günün özetini göster").props.disabled, true);
  type("date", "2026-10-25");
  button("Seçilen günün özetini göster").props.onClick();
  assert.match(content(summary()), /Yeni kaynak/u);
  assert.doesNotMatch(content(summary()), /İlk görüşme/u);
});
