// Collage : texte riche converti en Markdown, images copiées à côté du document.
import { EditorView } from "@codemirror/view";
import { syntaxTree } from "@codemirror/language";
import TurndownService from "turndown";
import { gfm } from "turndown-plugin-gfm";
import DOMPurify from "dompurify";
import { sourceMode } from "./context";

let service: TurndownService | null = null;
export function htmlToMarkdown(html: string): string {
  if (!service) {
    service = new TurndownService({ headingStyle: "atx", codeBlockStyle: "fenced", bulletListMarker: "-", emDelimiter: "*", hr: "---" });
    service.use(gfm);
    service.remove(["style", "script", "title", "meta" as never]);
    // « -   texte » par défaut : on préfère « - texte ».
    service.addRule("item", {
      filter: "li",
      replacement(content, node) {
        const parent = node.parentNode as HTMLElement;
        const start = parent.nodeName === "OL" ? Number(parent.getAttribute("start") || 1) + [...parent.children].indexOf(node as Element) : 0;
        const prefix = start ? `${start}. ` : "- ";
        const body = content.replace(/^\n+/, "").replace(/\n+$/, "\n").replace(/\n(?=.)/g, "\n" + " ".repeat(prefix.length));
        return prefix + body.trimEnd() + (node.nextSibling ? "\n" : "");
      },
    });
  }
  const clean = DOMPurify.sanitize(html, { USE_PROFILES: { html: true } });
  return service.turndown(clean).trim();
}

export type SaveImage = (file: Blob, name: string) => Promise<string | null>;

export const pasteHandler = (saveImage: SaveImage) => {
  let plain = false;
  return EditorView.domEventHandlers({
    keydown(e) { plain = e.ctrlKey && e.shiftKey && e.key.toLowerCase() === "v"; return false; },
    paste(e, view) {
      // Les cellules de tableau gèrent leur propre collage, en texte simple.
      if ((e.target as HTMLElement).closest?.(".md-table")) return false;
      const data = e.clipboardData;
      if (!data) return false;
      const asText = plain;
      plain = false;
      const image = [...data.files].find((f) => f.type.startsWith("image/"));
      if (image && !data.getData("text/plain")) {
        e.preventDefault();
        void saveImage(image, image.name).then((md) => { if (md) view.dispatch(view.state.replaceSelection(md)); });
        return true;
      }
      const text = data.getData("text/plain"), html = data.getData("text/html");
      const { from, to } = view.state.selection.main;
      if (from !== to && /^https?:\/\/\S+$/.test(text.trim())) {
        const label = view.state.sliceDoc(from, to);
        if (!/[\n[\]]/.test(label)) {
          e.preventDefault();
          view.dispatch(view.state.replaceSelection(`[${label}](${text.trim()})`), { userEvent: "input.paste" });
          return true;
        }
      }
      if (asText || !html || view.state.facet(sourceMode) || /vscode|ProseMirror-raw|data-feuillet/.test(html) || data.types.includes("vscode-editor-data")) return false;
      for (let n = syntaxTree(view.state).resolveInner(from, -1) as import("@lezer/common").SyntaxNode | null; n; n = n.parent)
        if (/^(FencedCode|CodeBlock|InlineCode|BlockMath|FrontMatter)$/.test(n.name)) return false;
      const md = htmlToMarkdown(html);
      if (!md) return false;
      e.preventDefault();
      view.dispatch(view.state.replaceSelection(md), { userEvent: "input.paste", scrollIntoView: true });
      return true;
    },
  });
};
