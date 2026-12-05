import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createServer } from "vite";

test("the real Turkish drawer exposes a native placement choice without mounting when closed", async () => {
  const vite = await createServer({ server: { middlewareMode: true, ws: false }, appType: "custom" });
  try {
    const { default: Drawer } = await vite.ssrLoadModule("/src/components/SystemDrawer.tsx");
    const { default: Side } = await vite.ssrLoadModule("/src/components/DrawerPlacementControl.tsx");
    const noop = () => {};
    const props = { startSection: "documents", onClose: noop, sections: { documents: "Yerel belge görünümü" } };
    assert.equal(renderToStaticMarkup(createElement(Drawer, { ...props, open: false })), "");
    const opened = renderToStaticMarkup(createElement(Drawer, { ...props, open: true }));
    assert.match(opened, /^<dialog[^>]+data-placement="right"[^>]+aria-labelledby="aura-drawer-heading"/);
    assert.match(opened, /<legend>Panel konumu<\/legend>/);
    assert.match(opened, /aria-describedby="aura-drawer-placement-help"/);
    assert.match(opened, /name="aura-drawer-placement"\/> Sol kenar/);
    assert.match(opened, /name="aura-drawer-placement" checked=""\/> Sağ kenar/);
    assert.match(opened, /id="aura-drawer-tab-documents"[^>]+aria-selected="true"/);
    assert.match(opened, /Dar pencerede panel tam genişlikte açılır/);
    const left = renderToStaticMarkup(createElement(Side, { placement: "left", onChoose: noop }));
    assert.match(left, /name="aura-drawer-placement" checked=""\/> Sol kenar/);
    assert.match(left, /name="aura-drawer-placement"\/> Sağ kenar/);
  } finally {
    await vite.close();
  }
});

test("placement moves the existing modal while responsive rules leave all content reachable", () => {
  const read = path => readFileSync(new URL("../src/" + path, import.meta.url), "utf8");
  const source = read("components/SystemDrawer.tsx");
  assert.match(source, /<DrawerPlacementControl placement={placement} onChoose={setPlacement}/);
  assert.match(source, /if \(!node.open\) node.showModal\(\)[\s\S]+?}, \[open\]\)/);
  assert.match(source, /<dialog ref={dialog} className="astral-drawer" data-placement={placement}/);
  const css = read("astral-hud.css");
  assert.match(css, /\.astral-drawer\[open\]\[data-placement="left"\] \{ inset:0 auto 0 0; margin:0 auto 0 0/);
  assert.match(css, /@media \(max-width:560px\)[\s\S]+?width:100%; margin:0/);
  assert.match(css, /@media \(max-height:620px\)[\s\S]+?\.astral-drawer\[open\] \{ overflow:auto; \}/);
});
