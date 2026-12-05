import { confirmedPhotoNotes, reviewedProductText, type ProductDraftFields } from "./localProductDraft.ts";

// 1280×1280 RGBA, PNG overhead and base64 expansion fit within this bound.
const MAX_PNG_DATA_URL = 10 * 1024 * 1024;
const PNG_DATA_URL = /^data:image\/png;base64,iVBORw0KGgo[A-Za-z0-9+/]*={0,2}$/;

function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, character => {
    switch (character) {
      case "&": return "&amp;";
      case "<": return "&lt;";
      case ">": return "&gt;";
      case '"': return "&quot;";
      default: return "&#39;";
    }
  });
}

/** Standalone static review document. The PNG is freshly encoded from local canvas pixels. */
export function localProductPresentation(fields: ProductDraftFields, pngDataUrl: string, notes: readonly string[] = []): string {
  const { title, details, condition } = reviewedProductText(fields);
  if (!title || pngDataUrl.length > MAX_PNG_DATA_URL || !PNG_DATA_URL.test(pngDataUrl)) return "";
  const block = (heading: string, value: string) => value
    ? `<section><h2>${heading}</h2><p>${escapeHtml(value)}</p></section>` : "";
  const confirmed = confirmedPhotoNotes(notes);
  const observations = confirmed.length
    ? `<section><h2>Fotoğraf gözlemleri (elle doğrulandı)</h2><ul>${confirmed.map(note => `<li><bdi>${escapeHtml(note)}</bdi></li>`).join("")}</ul></section>`
    : "";
  return `<!doctype html>
<html lang="tr">
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(title)} · Ürün sunumu taslağı</title>
<style>
*{box-sizing:border-box}
body{margin:0;padding:24px;color:#18323a;background:#edf5f4;font:1rem/1.5 system-ui,sans-serif}
article{margin:auto;max-width:62rem;background:white;padding:clamp(1rem,4vw,3rem);border:1px solid #a7c7c4;border-radius:1rem}
header{margin-bottom:1.5rem;border-bottom:1px solid #a7c7c4}
header p{font-size:.875rem;letter-spacing:.08em;color:#3b625e}
h1,h2,p,li{overflow-wrap:anywhere}
h1{font-size:clamp(1.6rem,5vw,3rem);margin:.35em 0;line-height:1.12}
h2{font-size:1.1rem;margin:0}
section p{margin-top:.25rem}
.layout{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));align-items:start;gap:2rem}
.photo{margin:0;padding:.6rem;background:#edf5f4;border-radius:.75rem}
img{display:block;width:100%;height:auto;max-height:23rem;object-fit:contain}
footer{margin-top:1.5rem;color:#3b625e;font-size:.875rem}
@media(max-width:620px){.layout{grid-template-columns:1fr}}
@media print{body{background:white;padding:0}article{padding:0;border:0}.layout{grid-template-columns:repeat(2,minmax(0,1fr));gap:1rem}.photo{break-inside:avoid}img{max-height:16rem}}
</style>
</head>
<body><main><article>
<header><p>ÜRÜN SUNUMU · İNCELEME TASLAĞI</p><h1>${escapeHtml(title)}</h1></header>
<div class="layout"><figure class="photo"><img alt="Seçilen orijinal fotoğraf" src="${pngDataUrl}"></figure>
<div>${block("Ürün bilgileri", details)}${block("Ürün durumu", condition)}${observations}</div></div>
<footer>Bu taslak seçilen fotoğrafı ve elle girilen bilgileri içerir. Satış ilanı değildir.</footer>
</article></main></body>
</html>`;
}
