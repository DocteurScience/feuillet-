// Extensions de la grammaire Markdown : ==surlignage==, $maths$, $$blocs$$, notes, en-tête YAML.
import type { MarkdownConfig, BlockContext, Line, Element } from "@lezer/markdown";
import { tags as t } from "@lezer/highlight";

const highlightDelim = { resolve: "Highlight", mark: "HighlightMark" };

function untilClosing(cx: BlockContext, line: Line, close: RegExp, name: string, mark: string, markLen: number): boolean {
  const from = cx.lineStart + line.pos;
  const marks: Element[] = [cx.elt(mark, from, from + markLen)];
  let to = cx.lineStart + line.text.length;
  while (cx.nextLine() && (line as unknown as { depth: number }).depth >= cx.depth) {
    for (const m of line.markers) marks.push(m);
    to = cx.lineStart + line.text.length;
    if (close.test(line.text)) {
      const end = cx.lineStart + line.text.trimEnd().length;
      marks.push(cx.elt(mark, end - markLen, end));
      cx.nextLine();
      break;
    }
  }
  cx.addElement(cx.elt(name, from, to, marks));
  return true;
}

export const feuilletSyntax: MarkdownConfig = {
  defineNodes: [
    { name: "Highlight" },
    { name: "HighlightMark", style: t.processingInstruction },
    { name: "InlineMath" },
    { name: "InlineMathMark", style: t.processingInstruction },
    { name: "BlockMath", block: true },
    { name: "BlockMathMark", style: t.processingInstruction },
    { name: "FrontMatter", block: true },
    { name: "FrontMatterMark", style: t.processingInstruction },
    { name: "FootnoteRef" },
    { name: "FootnoteDefinition", block: true },
  ],
  parseBlock: [
    {
      name: "FrontMatter",
      before: "HorizontalRule",
      parse(cx, line) {
        if (cx.lineStart !== 0 || !/^---\s*$/.test(line.text)) return false;
        // Sans « clé: » juste après, il s'agit d'un simple trait horizontal.
        if (!/^(#|[\w"'-][^:]*:(\s|$)|---\s*$)/.test(cx.peekLine())) return false;
        return untilClosing(cx, line, /^(---|\.\.\.)\s*$/, "FrontMatter", "FrontMatterMark", 3);
      },
    },
    {
      name: "BlockMath",
      before: "FencedCode",
      parse(cx, line) {
        const text = line.text.slice(line.pos).trimEnd();
        if (!text.startsWith("$$")) return false;
        const from = cx.lineStart + line.pos;
        if (text.length > 4 && text.endsWith("$$")) {
          const to = from + text.length;
          cx.addElement(cx.elt("BlockMath", from, to, [cx.elt("BlockMathMark", from, from + 2), cx.elt("BlockMathMark", to - 2, to)]));
          cx.nextLine();
          return true;
        }
        if (text.indexOf("$$", 2) > -1) return false;
        return untilClosing(cx, line, /\$\$\s*$/, "BlockMath", "BlockMathMark", 2);
      },
      endLeaf: (_cx, line) => line.text.slice(line.pos).trimEnd() === "$$",
    },
    {
      name: "FootnoteDefinition",
      before: "LinkReference",
      leaf(_cx, leaf) {
        if (!/^\[\^[^\]\s]+\]:/.test(leaf.content)) return null;
        return {
          nextLine: () => false,
          finish(cx, leaf) {
            cx.addLeafElement(leaf, cx.elt("FootnoteDefinition", leaf.start, leaf.start + leaf.content.length, cx.parser.parseInline(leaf.content, leaf.start)));
            return true;
          },
        };
      },
    },
  ],
  parseInline: [
    {
      name: "Highlight",
      after: "Emphasis",
      parse(cx, next, pos) {
        if (next !== 61 || cx.char(pos + 1) !== 61 || cx.char(pos + 2) === 61 || cx.char(pos - 1) === 61) return -1;
        const before = cx.slice(pos - 1, pos), after = cx.slice(pos + 2, pos + 3);
        return cx.addDelimiter(highlightDelim, pos, pos + 2, /\S/.test(after), /\S/.test(before));
      },
    },
    {
      name: "InlineMath",
      before: "Escape",
      parse(cx, next, pos) {
        if (next !== 36 || cx.char(pos + 1) === 36 || cx.char(pos - 1) === 92) return -1;
        const rest = cx.slice(pos + 1, cx.end);
        const m = /^(?!\s)((?:\\[\s\S]|[^\\$])+?)(?<!\s)\$(?!\d)/.exec(rest);
        if (!m) return -1;
        const to = pos + 1 + m[0].length;
        return cx.addElement(cx.elt("InlineMath", pos, to, [cx.elt("InlineMathMark", pos, pos + 1), cx.elt("InlineMathMark", to - 1, to)]));
      },
    },
    {
      name: "FootnoteRef",
      before: "Link",
      parse(cx, next, pos) {
        if (next !== 91 || cx.char(pos + 1) !== 94) return -1;
        const m = /^\[\^[^\]\s]+\]/.exec(cx.slice(pos, cx.end));
        return m ? cx.addElement(cx.elt("FootnoteRef", pos, pos + m[0].length)) : -1;
      },
    },
  ],
};
