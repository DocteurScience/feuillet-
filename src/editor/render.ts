// Rendu Markdown -> HTML : cellules de tableau, copie en HTML et export.
import MarkdownIt, { type MarkdownIt as Md } from "markdown-it";
import { full as emoji } from "markdown-it-emoji";
import footnote from "markdown-it-footnote";
import mark from "markdown-it-mark";
import sub from "markdown-it-sub";
import sup from "markdown-it-sup";
import taskLists from "markdown-it-task-lists";
import DOMPurify from "dompurify";
import katex from "katex";
import { highlightCode, classHighlighter } from "@lezer/highlight";
import { LanguageDescription } from "@codemirror/language";
import { languages } from "@codemirror/language-data";
import { slugger } from "./outline";

export const escapeHtml = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

export function renderMath(tex: string, display: boolean): string {
  return katex.renderToString(tex, { displayMode: display, throwOnError: false, trust: false, maxExpand: 500 });
}

function mathPlugin(md: Md) {
  md.inline.ruler.before("escape", "math", (state, silent) => {
    if (state.src[state.pos] !== "$" || state.src[state.pos + 1] === "$") return false;
    const m = /^\$(?!\s)((?:\\[\s\S]|[^\\$])+?)(?<!\s)\$(?!\d)/.exec(state.src.slice(state.pos));
    if (!m) return false;
    if (!silent) state.push("math_inline", "", 0).content = m[1];
    state.pos += m[0].length;
    return true;
  });
  md.block.ruler.before("fence", "math", (state, start, end, silent) => {
    const at = (l: number) => state.src.slice(state.bMarks[l] + state.tShift[l], state.eMarks[l]).trimEnd();
    const first = at(start);
    if (!first.startsWith("$$") || state.sCount[start] - state.blkIndent >= 4) return false;
    let next = start, content: string;
    if (first.length > 4 && first.endsWith("$$")) content = first.slice(2, -2);
    else {
      if (first.indexOf("$$", 2) > -1) return false;
      const lines = [first.slice(2)];
      while (++next < end) {
        const l = at(next);
        if (l.endsWith("$$")) { lines.push(l.slice(0, -2)); break; }
        lines.push(l);
      }
      content = lines.join("\n");
    }
    if (silent) return true;
    const tok = state.push("math_block", "", 0);
    tok.content = content;
    tok.map = [start, next + 1];
    state.line = next + 1;
    return true;
  }, { alt: ["paragraph", "blockquote", "list"] });
  md.renderer.rules.math_inline = (t, i) => renderMath(t[i].content, false);
  md.renderer.rules.math_block = (t, i) => renderMath(t[i].content, true);
}

function create(html: boolean) {
  const md = new MarkdownIt({ html, linkify: true })
    .use(emoji).use(footnote).use(mark).use(sub).use(sup).use(taskLists).use(mathPlugin);
  return md;
}
const inlineMd = create(false);
const docMd = create(true);

export function renderInline(src: string): string {
  const html = src.split(/<br\s*\/?>/i).map((s) => inlineMd.renderInline(s.replace(/\\\|/g, "|"))).join("<br>");
  return DOMPurify.sanitize(html, { USE_PROFILES: { html: true, mathMl: true } });
}

async function highlight(code: string, lang: string): Promise<string> {
  const desc = lang && LanguageDescription.matchLanguageName(languages, lang, true);
  if (!desc) return escapeHtml(code);
  try {
    const support = await desc.load();
    let out = "";
    highlightCode(code, support.language.parser.parse(code), classHighlighter,
      (text, cls) => { out += cls ? `<span class="${cls}">${escapeHtml(text)}</span>` : escapeHtml(text); },
      () => { out += "\n"; });
    return out;
  } catch {
    return escapeHtml(code);
  }
}

export interface RenderHooks {
  /** Transforme l'adresse d'une image (par ex. en données intégrées). */
  image?: (src: string) => Promise<string>;
  mermaid?: (code: string) => Promise<string>;
}

/** Rend un document complet en HTML nettoyé (aucun script ne survit). */
export async function renderDocument(src: string, hooks: RenderHooks = {}): Promise<string> {
  const body = src.replace(/^---\r?\n(?=[\s\S]*?:)[\s\S]*?\r?\n(?:---|\.\.\.)[ \t]*(?:\r?\n|$)/, "");
  const html = DOMPurify.sanitize(docMd.render(body), { USE_PROFILES: { html: true, mathMl: true, svg: true }, ADD_ATTR: ["target"], FORBID_TAGS: ["style", "form"] });
  const root = document.implementation.createHTMLDocument("").body;
  root.innerHTML = html;
  const slug = slugger();
  const heads = [...root.querySelectorAll<HTMLElement>("h1,h2,h3,h4,h5,h6")];
  for (const h of heads) h.id = slug(h.textContent ?? "");
  for (const p of root.querySelectorAll("p")) {
    if (!/^\[toc\]$/i.test(p.textContent!.trim())) continue;
    const nav = root.ownerDocument.createElement("nav");
    nav.className = "toc";
    nav.innerHTML = heads.map((h) => `<a class="l${h.tagName[1]}" href="#${escapeHtml(h.id)}">${escapeHtml(h.textContent!)}</a>`).join("");
    p.replaceWith(nav);
  }
  for (const code of root.querySelectorAll<HTMLElement>("pre > code")) {
    const lang = /language-(\S+)/.exec(code.className)?.[1] ?? "";
    const text = code.textContent ?? "";
    if (lang.toLowerCase() === "mermaid" && hooks.mermaid) {
      try {
        const fig = root.ownerDocument.createElement("figure");
        fig.className = "diagram";
        fig.innerHTML = await hooks.mermaid(text);
        code.parentElement!.replaceWith(fig);
        continue;
      } catch { /* diagramme invalide : on laisse le code */ }
    }
    code.innerHTML = await highlight(text, lang);
  }
  if (hooks.image)
    for (const img of root.querySelectorAll("img")) img.setAttribute("src", await hooks.image(img.getAttribute("src") ?? ""));
  return root.innerHTML;
}
