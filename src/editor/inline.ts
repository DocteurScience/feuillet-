// Mise en forme au fil du texte : les symboles Markdown disparaissent hors du curseur.
import { syntaxTree } from "@codemirror/language";
import type { Range } from "@codemirror/state";
import { Decoration, EditorView, ViewPlugin, type DecorationSet, type ViewUpdate } from "@codemirror/view";
import type { SyntaxNode } from "@lezer/common";
import emojis from "markdown-it-emoji/lib/data/full.mjs";
import { host, pointerDown, refresh, setPointerDown, sourceMode, touches } from "./context";
import { CheckboxWidget, CodeInfoWidget, ImageWidget, MathWidget, RuleWidget, TextWidget } from "./widgets";

const hide = Decoration.replace({});
const markCls: Record<string, string> = {
  StrongEmphasis: "md-strong", Emphasis: "md-em", Strikethrough: "md-strike", Highlight: "md-highlight",
  Subscript: "md-sub", Superscript: "md-sup", InlineCode: "md-code",
};
const delimiters = new Set(["EmphasisMark", "StrikethroughMark", "HighlightMark", "SubscriptMark", "SuperscriptMark", "CodeMark"]);
const bullets = ["•", "◦", "▪"];

function count(node: SyntaxNode, name: string): number {
  let n = 0;
  for (let p: SyntaxNode | null = node; p; p = p.parent) if (p.name === name) n++;
  return n;
}

export function unescapeMd(s: string) { return s.replace(/\\([!-/:-@[-`{-~])/g, "$1"); }

/** Texte, adresse et titre d'un lien ou d'une image, références comprises. */
export function linkParts(view: { state: EditorView["state"] }, node: SyntaxNode) {
  const { state } = view;
  const slice = (n: SyntaxNode | null) => (n ? state.sliceDoc(n.from, n.to) : "");
  const marks = node.getChildren("LinkMark");
  let href = slice(node.getChild("URL")).replace(/^<|>$/g, "");
  const title = slice(node.getChild("LinkTitle")).slice(1, -1);
  const text = marks.length > 1 ? state.sliceDoc(marks[0].to, marks[1].from) : slice(node);
  if (!href && node.name !== "Autolink") {
    const label = (slice(node.getChild("LinkLabel")).slice(1, -1) || text).toLowerCase();
    syntaxTree(state).iterate({
      enter(n) {
        if (href) return false;
        if (n.name === "LinkReference" && slice(n.node.getChild("LinkLabel")).slice(1, -1).toLowerCase() === label) href = slice(n.node.getChild("URL")).replace(/^<|>$/g, "");
        return n.name === "Document" || n.name === "Blockquote" || n.name.endsWith("List") || n.name === "ListItem";
      },
    });
  }
  return { href: unescapeMd(href), title, text, marks };
}

function build(view: EditorView): DecorationSet {
  const { state } = view;
  const deco: Range<Decoration>[] = [];
  const lineCls = new Map<number, Set<string>>();
  const lists = new Map<number, { depth: number; first: boolean; indent: number }>();
  const doc = state.doc;
  const addLine = (pos: number, cls: string) => {
    const set = lineCls.get(pos);
    if (set) set.add(cls);
    else lineCls.set(pos, new Set([cls]));
  };
  const conceal = (from: number, to: number) => { if (to > from) deco.push(hide.range(from, to)); };
  const mark = (cls: string, from: number, to: number, attributes?: Record<string, string>) => {
    if (to > from) deco.push(Decoration.mark({ class: cls, attributes }).range(from, to));
  };
  const lineTouched = (pos: number) => { const l = doc.lineAt(pos); return touches(state, l.from, l.to); };

  for (const range of view.visibleRanges) {
    const eachLine = (from: number, to: number, fn: (from: number, to: number) => void) => {
      let pos = doc.lineAt(Math.max(from, range.from)).from;
      const end = Math.min(to, range.to);
      while (pos <= end) {
        const l = doc.lineAt(pos);
        fn(l.from, l.to);
        pos = l.to + 1;
      }
    };
    syntaxTree(state).iterate({
      from: range.from, to: range.to,
      enter(ref) {
        const { name, from, to } = ref;
        const heading = /^(ATX|Setext)Heading(\d)$/.exec(name);
        if (heading) {
          eachLine(from, to, (l) => addLine(l, `md-h md-h${heading[2]}`));
          return;
        }
        if (markCls[name]) { mark(markCls[name], from, to); return; }
        if (delimiters.has(name)) {
          const p = ref.node.parent!;
          if (markCls[p.name] && !touches(state, p.from, p.to)) conceal(from, to);
          else if (markCls[p.name]) mark("md-syntax", from, to);
          return;
        }
        switch (name) {
          case "HeaderMark": {
            const setext = ref.node.parent!.name[0] === "S";
            const active = setext ? touches(state, ref.node.parent!.from, to) : lineTouched(from);
            if (setext) addLine(doc.lineAt(from).from, "md-setext");
            if (active) {
              // Le « ## » se place dans la marge : le titre ne bouge pas quand le curseur y entre.
              const hang = !setext && from === ref.node.parent!.from && doc.sliceString(to, to + 1) === " ";
              if (hang) mark("md-syntax md-hang", from, to + 1, { style: `--n:${to - from + 1}` });
              else mark("md-syntax", from, to);
            } else if (setext) conceal(from, to);
            else {
              const l = doc.lineAt(from);
              const opening = from === ref.node.parent!.from;
              let a = from, b = to;
              if (opening) while (b < l.to && /[ \t]/.test(doc.sliceString(b, b + 1))) b++;
              else while (a > l.from && /[ \t]/.test(doc.sliceString(a - 1, a))) a--;
              // « # » seul : on le laisse visible, sinon la ligne paraîtrait vide.
              if (!(opening && b >= l.to)) conceal(a, b);
            }
            return;
          }
          case "Escape":
            if (!touches(state, from, to)) conceal(from, from + 1);
            return;
          case "Emoji": {
            const char = emojis[state.sliceDoc(from + 1, to - 1)];
            if (char && !touches(state, from, to)) deco.push(Decoration.replace({ widget: new TextWidget(char, "md-emoji") }).range(from, to));
            return;
          }
          case "Link": {
            const { href, title, marks, text } = linkParts(view, ref.node);
            // [texte] sans définition n'est pas un lien.
            if (!href && !ref.node.getChild("URL")) return false;
            mark("md-link", from, to, { "data-href": href, title: title || href });
            if (marks.length > 1 && text && !touches(state, from, to)) {
              conceal(from, marks[0].to);
              conceal(marks[1].from, to);
            } else if (marks.length > 1) mark("md-syntax", marks[1].from, to);
            return;
          }
          case "Autolink": {
            const href = state.sliceDoc(from, to).replace(/^<|>$/g, "");
            mark("md-link", from, to, { "data-href": /^[a-z][a-z\d+.-]*:/i.test(href) ? href : `mailto:${href}` });
            if (!touches(state, from, to)) for (const m of ref.node.getChildren("LinkMark")) conceal(m.from, m.to);
            return false;
          }
          case "URL": {
            const parent = ref.node.parent!.name;
            if (parent === "Link" || parent === "Image" || parent === "LinkReference") return;
            const text = state.sliceDoc(from, to);
            mark("md-link", from, to, { "data-href": /^www\./i.test(text) ? `https://${text}` : /^[^:/]+@/.test(text) ? `mailto:${text}` : text });
            return;
          }
          case "Image": {
            const { href, title, text } = linkParts(view, ref.node);
            const widget = new ImageWidget(href, text, title);
            if (touches(state, from, to)) {
              mark("md-syntax", from, to);
              deco.push(Decoration.widget({ widget, side: 1 }).range(to));
            } else deco.push(Decoration.replace({ widget }).range(from, to));
            return false;
          }
          case "FootnoteRef":
            if (touches(state, from, to) || ref.node.parent?.name === "FootnoteDefinition") mark("md-syntax", from, to);
            else { mark("md-footnote", from, to); conceal(from, from + 2); conceal(to - 1, to); }
            return;
          case "InlineMath":
            if (touches(state, from, to)) mark("md-math-src", from, to);
            else deco.push(Decoration.replace({ widget: new MathWidget(state.sliceDoc(from + 1, to - 1), false) }).range(from, to));
            return;
          case "HorizontalRule": {
            const l = doc.lineAt(from);
            if (lineTouched(from)) mark("md-syntax", from, to);
            else deco.push(Decoration.replace({ widget: new RuleWidget() }).range(l.from, l.to));
            return;
          }
          case "Blockquote": {
            const depth = Math.min(3, count(ref.node, "Blockquote"));
            eachLine(from, to, (l) => addLine(l, `md-quote md-quote${depth}`));
            if (depth === 1) {
              if (from >= range.from) addLine(doc.lineAt(from).from, "md-quote-first");
              if (to <= range.to) addLine(doc.lineAt(to).from, "md-quote-last");
            }
            return;
          }
          case "QuoteMark":
            if (lineTouched(from)) mark("md-syntax", from, to);
            else conceal(from, doc.sliceString(to, to + 1) === " " ? to + 1 : to);
            return;
          case "ListItem": {
            const m = ref.node.getChild("ListMark");
            if (!m) return;
            const start = doc.lineAt(from).from;
            const depth = count(ref.node, "ListItem");
            const indent = m.to - start + 1;
            eachLine(from, to, (l) => lists.set(l, { depth, first: l === start, indent }));
            return;
          }
          case "ListMark": {
            const ordered = ref.node.parent!.parent?.name === "OrderedList";
            const space = /[ \t]/.test(doc.sliceString(to, to + 1)) ? 1 : 0;
            const task = ref.node.parent!.getChild("Task")?.getChild("TaskMarker");
            if (task && task.from <= to + 4 && !touches(state, from, task.to)) {
              const checked = /x/i.test(state.sliceDoc(task.from, task.to));
              deco.push(Decoration.replace({ widget: new CheckboxWidget(checked) }).range(from, Math.min(task.to + 1, doc.lineAt(to).to)));
              if (checked) mark("md-done", Math.min(task.to + 1, doc.lineAt(to).to), doc.lineAt(to).to);
            } else if (ordered) mark("md-marker", from, to + space);
            else if (!space || touches(state, from, to)) mark("md-marker md-syntax", from, to + space);
            else deco.push(Decoration.replace({ widget: new TextWidget(bullets[(count(ref.node, "BulletList") - 1) % 3], "md-marker md-bullet") }).range(from, to + space));
            return;
          }
          case "FencedCode": {
            const active = touches(state, from, to);
            const first = doc.lineAt(from), last = doc.lineAt(to);
            const marks = ref.node.getChildren("CodeMark");
            const closed = marks.length > 1;
            eachLine(from, to, (l) => addLine(l, "md-codeblock"));
            if (first.from >= range.from) addLine(first.from, "md-code-first");
            if (last.to <= range.to) addLine(last.from, "md-code-last");
            const info = ref.node.getChild("CodeInfo");
            const code = ref.node.getChildren("CodeText");
            if (active) for (const m of marks) mark("md-syntax", m.from, m.to);
            else {
              const widget = new CodeInfoWidget(info ? state.sliceDoc(info.from, info.to) : "", code[0]?.from ?? to, code[code.length - 1]?.to ?? to);
              deco.push(Decoration.replace({ widget }).range(from, first.to));
              addLine(first.from, "md-fence");
              if (closed) { conceal(marks[marks.length - 1].from, marks[marks.length - 1].to); addLine(last.from, "md-fence"); }
            }
            return;
          }
          case "CodeBlock": eachLine(from, to, (l) => addLine(l, "md-codeblock")); return;
          case "BlockMath": eachLine(from, to, (l) => addLine(l, "md-math-src")); return;
          case "FrontMatter": eachLine(from, to, (l) => addLine(l, "md-front")); return;
          case "Table": eachLine(from, to, (l) => addLine(l, "md-table-src")); return;
          case "HTMLBlock": case "CommentBlock": case "ProcessingInstructionBlock":
            eachLine(from, to, (l) => addLine(l, "md-html")); return;
          case "HTMLTag": case "Comment": mark("md-html", from, to); return;
          case "FootnoteDefinition": case "LinkReference": eachLine(from, to, (l) => addLine(l, "md-reference")); return;
        }
      },
    });
  }

  // Une ligne vide entre deux blocs est un simple interligne ; la dernière garde sa hauteur, on va y écrire.
  for (const { from, to } of view.visibleRanges) {
    for (let l = doc.lineAt(from); ; l = doc.line(l.number + 1)) {
      if (!l.text.trim() && !lineCls.has(l.from) && l.number > 1 && l.number < doc.lines && doc.line(l.number - 1).text.trim()) addLine(l.from, "md-gap");
      if (l.to >= to || l.number >= doc.lines) break;
    }
  }

  for (const [pos, { depth, first, indent }] of lists) {
    const line = doc.lineAt(pos);
    const ws = /^[ \t]*/.exec(line.text)![0];
    let n = ws.length;
    if (!first) {
      // Lignes suivantes d'un élément : on ne masque que l'indentation de la liste.
      let col = 0;
      n = 0;
      while (n < ws.length && col < indent) col += ws[n++] === "\t" ? 4 - (col % 4) : 1;
    }
    if (line.text.length > ws.length) conceal(pos, pos + n);
    deco.push(Decoration.line({ class: first ? "md-li md-li-first" : "md-li", attributes: { style: `--depth:${depth}` } }).range(pos));
  }
  for (const [pos, cls] of lineCls) deco.push(Decoration.line({ class: [...cls].join(" ") }).range(pos));
  return Decoration.set(deco, true);
}

export const inlinePreview = ViewPlugin.fromClass(class {
  decorations: DecorationSet;
  constructor(view: EditorView) {
    this.decorations = view.state.facet(sourceMode) ? Decoration.none : build(view);
  }
  update(u: ViewUpdate) {
    if (u.state.facet(sourceMode)) { this.decorations = Decoration.none; return; }
    const released = u.startState.field(pointerDown) && !u.state.field(pointerDown);
    const frozen = u.state.field(pointerDown) && !u.docChanged && !u.viewportChanged;
    if (frozen) return;
    if (u.docChanged || u.viewportChanged || u.selectionSet || released
      || syntaxTree(u.startState) !== syntaxTree(u.state)
      || u.startState.facet(sourceMode) !== u.state.facet(sourceMode)
      || u.transactions.some((tr) => tr.effects.some((e) => e.is(refresh))))
      this.decorations = build(u.view);
  }
}, { decorations: (p) => p.decorations });

/** Ctrl+clic ouvre un lien ; la souris enfoncée fige la mise en forme. */
export const pointerHandlers = EditorView.domEventHandlers({
  mousedown(e, view) {
    if (e.button !== 0) return false;
    const link = (e.target as HTMLElement).closest?.<HTMLElement>("[data-href]");
    if (link && (e.ctrlKey || e.metaKey)) {
      e.preventDefault();
      view.state.facet(host).openLink(link.dataset.href!);
      return true;
    }
    view.dispatch({ effects: setPointerDown.of(true) });
    const up = () => {
      window.removeEventListener("mouseup", up, true);
      window.removeEventListener("blur", up, true);
      // Après le traitement du relâchement par CodeMirror.
      setTimeout(() => view.dispatch({ effects: setPointerDown.of(false) }));
    };
    window.addEventListener("mouseup", up, true);
    window.addEventListener("blur", up, true);
    return false;
  },
});
