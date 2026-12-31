// Titres du document : plan, table des matières et ancres internes.
import type { EditorState } from "@codemirror/state";
import { ensureSyntaxTree, syntaxTree } from "@codemirror/language";

export interface Heading { level: number; text: string; pos: number; slug: string }

export function slugger() {
  const seen = new Map<string, number>();
  return (text: string) => {
    const base = text.trim().toLowerCase().replace(/[^\p{L}\p{N}\s_-]/gu, "").replace(/\s+/g, "-");
    const n = seen.get(base) ?? 0;
    seen.set(base, n + 1);
    return n ? `${base}-${n}` : base;
  };
}

const plain = (s: string) => s
  .replace(/!\[([^\]]*)\]\([^)]*\)/g, "$1").replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
  .replace(/\\([^\w\s])/g, "$1").replace(/(\*\*|__|~~|==|`)/g, "").replace(/(^|\s)[*_](\S(?:.*?\S)?)[*_](?=\s|$|[.,;:!?])/g, "$1$2").trim();

export function headings(state: EditorState): Heading[] {
  const out: Heading[] = [];
  const slug = slugger();
  const tree = ensureSyntaxTree(state, state.doc.length, 50) ?? syntaxTree(state);
  tree.iterate({
    enter(n) {
      const m = /^(?:ATX|Setext)Heading(\d)$/.exec(n.name);
      if (m) {
        const raw = state.sliceDoc(n.from, n.to);
        const text = plain(n.name[0] === "A" ? raw.replace(/^#+\s*/, "").replace(/\s+#+\s*$/, "") : raw.replace(/\n[^\n]*$/, ""));
        out.push({ level: +m[1], text, pos: n.from, slug: slug(text) });
        return false;
      }
      return n.name === "Document" || n.name === "Blockquote";
    },
  });
  return out;
}

export function countWords(text: string) {
  const words = text.match(/[\p{L}\p{N}]+(?:['’\-][\p{L}\p{N}]+)*/gu)?.length ?? 0;
  return { words, chars: [...text.replace(/\n/g, "")].length, lines: text ? text.split("\n").length : 0, minutes: Math.ceil(words / 230) };
}
