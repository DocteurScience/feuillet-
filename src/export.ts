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
