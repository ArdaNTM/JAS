import documentSource from "../../../core/tools/story-motion-editor/index.html?raw";
import scriptSource from "../../../core/tools/story-motion-editor/motion.js?raw";
import styleSource from "../../../core/tools/story-motion-editor/motion.css?raw";

const normalize = (source: string) => source.replace(/\r\n?/g, "\n");

function replaceOne(content: string, marker: string, replacement: string) {
  const pos = content.indexOf(marker);
  if (pos < 0 || content.indexOf(marker, pos + marker.length) >= 0) {
    throw new Error("Hareket masasının yerel dosyaları eşleşmedi.");
  }
  return content.slice(0, pos) + replacement + content.slice(pos + marker.length);
}

async function hash(source: string) {
  const bytes = await globalThis.crypto.subtle.digest("SHA-256", new TextEncoder().encode(source));
  return `'sha256-${btoa(String.fromCharCode(...new Uint8Array(bytes)))}'`;
}

/** Compile only first-party source. File inputs are never interpolated into this document. */
export async function makeLocalStoryMotionEditorDocument() {
  if (!globalThis.crypto?.subtle) throw new Error("Hareket masasını güvenli bir AURA oturumunda aç.");
  const script = normalize(scriptSource), style = normalize(styleSource);
  if (/<\/script\b/i.test(script) || /<\/style\b/i.test(style)) {
    throw new Error("Hareket masasının kaynak biçimi geçersiz.");
  }
  const [scriptHash, styleHash] = await Promise.all([hash(script), hash(style)]);
  const document = normalize(documentSource);
  const marker = document.match(/<meta http-equiv="Content-Security-Policy" content="[^"]+">/);
  if (!marker) throw new Error("Hareket masasının güvenlik ayarı bulunamadı.");
  const policy = `default-src 'none'; script-src ${scriptHash}; style-src ${styleHash}; connect-src 'none'; form-action 'none'; base-uri 'none'`;
  let result = replaceOne(document, marker[0], `<meta http-equiv="Content-Security-Policy" content="${policy}">`);
  result = replaceOne(result, '<link rel="stylesheet" href="motion.css">', `<style>${style}</style>`);
  result = replaceOne(result, '<script src="motion.js" defer></script>', "");
  return replaceOne(result, "</body>", `<script>${script}</script></body>`);
}
