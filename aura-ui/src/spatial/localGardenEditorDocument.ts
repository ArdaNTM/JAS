import marked from "../../../core/tools/story-garden-editor/index.html?raw";
import plan from "../../../core/tools/story-garden-editor/plan.js?raw";
import handoff from "../../../core/tools/story-garden-editor/handoff.js?raw";
import geometry from "../../../core/tools/story-garden-editor/geometry.js?raw";
import viewer from "../../../core/tools/story-garden-editor/viewer.js?raw";
import editor from "../../../core/tools/story-garden-editor/editor.js?raw";
import styles from "../../../core/tools/story-garden-editor/garden.css?raw";

const normalize = (source: string) => source.replace(/\r\n?/g, "\n");

function replaceOne(content: string, marker: string, replacement: string) {
  const pos = content.indexOf(marker);
  if (pos < 0 || content.indexOf(marker, pos + marker.length) >= 0) {
    throw new Error("Bahçe düzenleyicisinin yerel dosyaları eşleşmedi.");
  }
  return content.slice(0, pos) + replacement + content.slice(pos + marker.length);
}

async function hash(source: string) {
  const sha = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(source));
  return `'sha256-${btoa(String.fromCharCode(...new Uint8Array(sha)))}'`;
}

/** Compile only trusted build inputs. User content never enters HTML/srcdoc. */
export async function makeLocalGardenEditorDocument() {
  if (!globalThis.crypto?.subtle) {
    throw new Error("Yerel düzenleyiciyi güvenli bir AURA oturumunda aç.");
  }
  const sources = [["plan.js", plan], ["handoff.js", handoff], ["geometry.js", geometry], ["viewer.js", viewer], ["editor.js", editor]]
    .map(([name, value]) => [name, normalize(value)] as const);
  const css = normalize(styles);
  if (sources.some(([, source]) => /<\/script\b/i.test(source)) || /<\/style\b/i.test(css)) {
    throw new Error("Yerel düzenleyicinin kaynak biçimi geçersiz.");
  }
  const [styleHash, ...scriptHashes] = await Promise.all([hash(css), ...sources.map(([, source]) => hash(source))]);
  const policy = [
    "default-src 'none'", `script-src ${scriptHashes.join(" ")}`, `style-src ${styleHash}`,
    "img-src blob:", "connect-src 'none'", "form-action 'none'", "base-uri 'none'",
  ].join("; ");
  let document = normalize(marked);
  const marker = document.match(/<meta http-equiv="Content-Security-Policy" content="[^"]+">/);
  if (!marker) throw new Error("Yerel düzenleyicinin güvenlik ayarı bulunamadı.");
  document = replaceOne(document, marker[0], `<meta http-equiv="Content-Security-Policy" content="${policy}">`);
  // The standalone tags are originally deferred. Inline scripts at the end of
  // body preserve that startup order without any URL/same-origin permissions.
  document = replaceOne(document, '<link rel="stylesheet" href="garden.css">', `<style>${css}</style>`);
  for (const [name] of sources) {
    document = replaceOne(document, `<script src="${name}" defer></script>`, "");
  }
  return replaceOne(document, "</body>", sources.map(([, source]) => `<script>${source}</script>`).join("\n") + "</body>");
}
