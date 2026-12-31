// Fabrique un HTML autonome (styles, polices et images intégrés) pour l'export et l'impression.
import { backend } from "./backend";
import { escapeHtml, renderDocument } from "./editor/render";
import { renderMermaid } from "./editor/widgets";
import { localPath } from "./paths";
import documentCss from "./styles/document.css?raw";
import katexCss from "katex/dist/katex.min.css?raw";

const fonts = import.meta.glob<string>("/node_modules/katex/dist/fonts/*.woff2", { query: "?url", import: "default", exhaustive: true });

async function fontUrl(url: string): Promise<string> {
  const blob = new Blob([await (await fetch(url)).arrayBuffer()], { type: "font/woff2" });
  return new Promise((ok, ko) => {
    const r = new FileReader();
    r.onload = () => ok(r.result as string);
    r.onerror = () => ko(r.error);
    r.readAsDataURL(blob);
  });
}

const literata = import.meta.glob<string>("/node_modules/@fontsource-variable/literata/files/literata-latin*-wght-*.woff2", { query: "?url", import: "default" });

/** Avec la police à empattements, le document exporté emporte Literata pour garder l'aspect de l'éditeur. */
async function bodyCss(html: string): Promise<string> {
  if (document.documentElement.dataset.font !== "serif") return "";
  let css = "";
  for (const [path, load] of Object.entries(literata)) {
    const ext = path.includes("latin-ext"), italic = path.includes("italic");
    if (ext && !/[\u0100-\u0151\u0154-\u024F\u1E00-\u1EFF]/.test(html)) continue;
    css += `@font-face { font-family: "Literata"; font-style: ${italic ? "italic" : "normal"}; font-weight: 200 900; src: url(${await fontUrl(await load())}) format("woff2");${ext ? " unicode-range: U+0100-0151, U+0154-024F, U+1E00-1EFF;" : ""} }\n`;
  }
  return `${css}:root { --body: "Literata", "Noto Serif", "DejaVu Serif", Georgia, serif; }`;
}

async function mathCss(html: string): Promise<string> {
  if (!html.includes('class="katex')) return "";
  let css = katexCss.replace(/,\s*url\([^)]*\.(?:woff|ttf)\)\s*format\([^)]*\)/g, "");
  for (const [path, load] of Object.entries(fonts)) {
    const name = path.slice(path.lastIndexOf("/") + 1);
    if (css.includes(name)) css = css.replaceAll(new RegExp(`url\\([^)]*${name.replace(".", "\\.")}\\)`, "g"), `url(${await fontUrl(await load())})`);
  }
  return css;
}

export async function exportHtml(src: string, title: string, documentPath: string | null): Promise<string> {
  const body = await renderDocument(src, {
    mermaid: (code) => renderMermaid(code, false),
    async image(href) {
      const path = localPath(href, documentPath);
      if (!path) return href;
      return backend.imageData(path).catch(() => href);
    },
  });
  return `<!DOCTYPE html>
<html lang="${document.documentElement.lang}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(title)}</title>
<style>
${documentCss}
${await bodyCss(body)}
${await mathCss(body)}
</style>
</head>
<body>
<main>
${body}
</main>
</body>
</html>
`;
}
