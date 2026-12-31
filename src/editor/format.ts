// Commandes de mise en forme appliquées au code source.
import { ensureSyntaxTree, syntaxTree } from "@codemirror/language";
import { EditorSelection, type ChangeSpec, type EditorState } from "@codemirror/state";
import type { Command, EditorView } from "@codemirror/view";
import type { SyntaxNode } from "@lezer/common";
import { serialize } from "./table";
import { focusCell } from "./tableWidget";

const nodeFor: Record<string, string> = { "**": "StrongEmphasis", "*": "Emphasis", "~~": "Strikethrough", "`": "InlineCode", "==": "Highlight", "$": "InlineMath" };

function ancestor(state: EditorState, pos: number, side: -1 | 1, name: string): SyntaxNode | null {
  for (let n: SyntaxNode | null = syntaxTree(state).resolveInner(pos, side); n; n = n.parent) if (n.name === name) return n;
  return null;
}

/** Ajoute ou retire des délimiteurs autour de la sélection (ou du mot sous le curseur). */
export const toggleWrap = (open: string, close = open): Command => (view) => {
  const { state } = view;
  const tr = state.changeByRange((range) => {
    const name = nodeFor[open];
    const node = name && (ancestor(state, range.from, 1, name) ?? ancestor(state, range.from, -1, name));
    if (node && node.to >= range.to) {
      return {
        changes: [{ from: node.from, to: node.from + open.length }, { from: node.to - close.length, to: node.to }],
        range: EditorSelection.range(Math.max(node.from, range.anchor - open.length), Math.max(node.from, range.head - open.length)),
      };
    }
    let { from, to } = range;
    if (range.empty) {
      const word = state.wordAt(from);
      if (word && word.from < from && word.to > from) ({ from, to } = word);
    }
    // Les espaces en bordure empêcheraient le Markdown d'être reconnu.
    const text = state.sliceDoc(from, to);
    if (text.trim()) {
      from += text.length - text.trimStart().length;
      to -= text.length - text.trimEnd().length;
    }
    if (state.sliceDoc(from - open.length, from) === open && state.sliceDoc(to, to + close.length) === close && !name)
      return { changes: [{ from: from - open.length, to: from }, { from: to, to: to + close.length }], range: EditorSelection.range(from - open.length, to - open.length) };
    const shift = open.length;
    return {
      changes: [{ from, insert: open }, { from: to, insert: close }],
      range: range.empty ? EditorSelection.cursor(range.head + shift) : EditorSelection.range(from + shift, to + shift),
    };
  });
  view.dispatch(tr, { userEvent: "input", scrollIntoView: true });
  return true;
};

function eachLine(view: EditorView, edit: (text: string, index: number) => string): boolean {
  const { state } = view;
  const changes: ChangeSpec[] = [];
  const seen = new Set<number>();
  let index = 0;
  for (const r of state.selection.ranges)
    for (let pos = r.from; pos <= r.to;) {
      const line = state.doc.lineAt(pos);
      if (!seen.has(line.from)) {
        seen.add(line.from);
        const blank = !line.text.trim() && r.from !== r.to;
        const next = blank ? line.text : edit(line.text, index++);
        if (next !== line.text) {
          // On ne remplace que le début qui change, pour garder le curseur en place.
          let end = 0;
          while (end < Math.min(next.length, line.text.length) && next[next.length - 1 - end] === line.text[line.text.length - 1 - end]) end++;
          changes.push({ from: line.from, to: line.to - end, insert: next.slice(0, next.length - end) });
        }
      }
      pos = line.to + 1;
    }
  if (changes.length) {
    const set = state.changes(changes);
    view.dispatch({ changes: set, selection: state.selection.map(set, 1), userEvent: "input", scrollIntoView: true });
  }
  return true;
}

export const setHeading = (level: number): Command => (view) =>
  eachLine(view, (text) => {
    const m = /^(#{1,6})\s+/.exec(text);
    const rest = m ? text.slice(m[0].length) : text;
    return !level || m?.[1].length === level ? rest : `${"#".repeat(level)} ${rest}`;
  });

/** Change le niveau du titre d'un cran (+1 : titre plus important). */
export const shiftHeading = (by: number): Command => (view) => {
  const cur = /^(#{1,6})\s/.exec(view.state.doc.lineAt(view.state.selection.main.head).text)?.[1].length ?? 7;
  const next = cur - by;
  return next < 1 ? true : next > 6 ? setHeading(0)(view) : cur === next ? true : setHeading(next)(view);
};

const listRe = /^(\s*)(?:[-+*]\s+\[[ xX]\]\s+|[-+*]\s+|\d+[.)]\s+)/;
export const toggleList = (kind: "bullet" | "ordered" | "task"): Command => (view) => {
  const is = { bullet: /^\s*[-+*]\s+(?!\[[ xX]\]\s)/, ordered: /^\s*\d+[.)]\s+/, task: /^\s*[-+*]\s+\[[ xX]\]\s+/ }[kind];
  const { state } = view;
  const { from, to } = state.selection.main;
  const lines: string[] = [];
  for (let i = state.doc.lineAt(from).number; i <= state.doc.lineAt(to).number; i++) lines.push(state.doc.line(i).text);
  const filled = lines.filter((l) => l.trim());
  const off = filled.length > 0 && filled.every((l) => is.test(l));
  return eachLine(view, (text, i) => {
    const m = listRe.exec(text);
    const indent = m?.[1] ?? /^\s*/.exec(text)![0];
    const rest = text.slice(m ? m[0].length : indent.length);
    return off ? indent + rest : indent + { bullet: "- ", ordered: `${i + 1}. `, task: "- [ ] " }[kind] + rest;
  });
};

export const toggleQuote: Command = (view) => {
  const on = /^\s*>/.test(view.state.doc.lineAt(view.state.selection.main.from).text);
  return eachLine(view, (t) => (on ? t.replace(/^(\s*)>\s?/, "$1") : `> ${t}`));
};

/** Insère un bloc isolé par des lignes vides ; `cursor` est relatif au bloc. */
function insertBlock(view: EditorView, text: string, from: number, to = from) {
  const { state } = view;
  const { doc } = state;
  const a = doc.lineAt(from), b = doc.lineAt(to);
  const before = a.number > 1 && doc.line(a.number - 1).text.trim() ? "\n" : "";
  const after = b.number < doc.lines ? (doc.line(b.number + 1).text.trim() ? "\n" : "") : "\n";
  view.dispatch({ changes: { from: a.from, to: b.to, insert: before + text + after }, userEvent: "input" });
  return a.from + before.length;
}

export const wrapBlock = (open: string, close: string): Command => (view) => {
  const { from, to } = view.state.selection.main;
  const a = view.state.doc.lineAt(from), b = view.state.doc.lineAt(to);
  const body = view.state.sliceDoc(a.from, b.to);
  const at = insertBlock(view, `${open}\n${body}\n${close}`, from, to);
  view.dispatch({ selection: { anchor: at + open.length + 1 + body.length }, scrollIntoView: true });
  return true;
};

/** Première ligne vide où poser un bloc, sans couper le paragraphe courant. */
function blankSpot(view: EditorView): number {
  const line = view.state.doc.lineAt(view.state.selection.main.head);
  if (!line.text.trim()) return line.from;
  view.dispatch({ changes: { from: line.to, insert: "\n\n" }, userEvent: "input" });
  return line.to + 2;
}

export function insertTable(view: EditorView, rows: number, cols: number) {
  const grid = Array.from({ length: rows }, () => Array<string>(cols).fill(""));
  const at = insertBlock(view, serialize(grid, Array(cols).fill(null)), blankSpot(view));
  // Curseur sur la ligne vide qui suit, puis première cellule.
  const end = view.state.doc.lineAt(at).number + rows;
  view.dispatch({ selection: { anchor: view.state.doc.line(Math.min(view.state.doc.lines, end + 1)).from } });
  const focusFirst = (tries: number) => {
    for (const el of view.contentDOM.querySelectorAll<HTMLElement>(".md-table"))
      if (view.posAtDOM(el) === at) return focusCell(el.querySelector<HTMLElement>("[data-row]"));
    if (tries) requestAnimationFrame(() => focusFirst(tries - 1));
  };
  focusFirst(10);
}

export const insertRule: Command = (view) => {
  const at = insertBlock(view, "---\n", blankSpot(view));
  view.dispatch({ selection: { anchor: Math.min(view.state.doc.length, at + 4) }, scrollIntoView: true });
  return true;
};

export const insertToc: Command = (view) => {
  const at = insertBlock(view, "[TOC]\n", blankSpot(view));
  view.dispatch({ selection: { anchor: Math.min(view.state.doc.length, at + 6) }, scrollIntoView: true });
  return true;
};

export const insertLink: Command = (view) => {
  const { state } = view;
  const { from, to } = state.selection.main;
  const text = state.sliceDoc(from, to);
  const isUrl = /^(https?:\/\/|www\.)\S+$/.test(text);
  view.dispatch({
    changes: { from, to, insert: isUrl ? `[](${text})` : `[${text}]()` },
    selection: { anchor: isUrl || !text ? from + 1 : from + text.length + 3 },
    userEvent: "input", scrollIntoView: true,
  });
  return true;
};

export function imageMarkdown(path: string, alt = ""): string {
  return `![${alt.replace(/([[\]])/g, "\\$1")}](${/[\s()<>]/.test(path) ? `<${path.replace(/([<>])/g, "\\$1")}>` : path})`;
}

export const insertFootnote: Command = (view) => {
  const { state } = view;
  let n = 1;
  const text = state.doc.toString();
  while (text.includes(`[^${n}]`)) n++;
  const pos = state.selection.main.to;
  const gap = text.endsWith("\n\n") || !text ? "" : text.endsWith("\n") ? "\n" : "\n\n";
  const def = `${gap}[^${n}]: `;
  view.dispatch({
    changes: [{ from: pos, insert: `[^${n}]` }, { from: state.doc.length, insert: def }],
    selection: { anchor: state.doc.length + `[^${n}]`.length + def.length },
    userEvent: "input", scrollIntoView: true,
  });
  return true;
};

/** Retire gras, italique, etc. sur la sélection. */
export const clearFormat: Command = (view) => {
  const { state } = view;
  const { from, to } = state.selection.main;
  const changes: ChangeSpec[] = [];
  syntaxTree(state).iterate({
    from, to,
    enter(n) {
      if (/^(Emphasis|Strikethrough|Highlight|Subscript|Superscript)Mark$/.test(n.name) || (n.name === "CodeMark" && n.node.parent?.name === "InlineCode")) changes.push({ from: n.from, to: n.to });
    },
  });
  if (changes.length) view.dispatch({ changes, userEvent: "delete" });
  return true;
};

function listItem(state: EditorState, pos: number): SyntaxNode | null {
  const line = state.doc.lineAt(pos);
  const at = line.from + /^\s*/.exec(line.text)![0].length;
  const item = ancestor(state, at, 1, "ListItem");
  return item && state.doc.lineAt(item.from).from === line.from ? item : null;
}

/** Recompte les listes numérotées autour de `pos` ; une liste créée par le décalage repart de 1. */
function renumber(state: EditorState, pos: number, from: number) {
  ensureSyntaxTree(state, Math.min(state.doc.length, pos + 20_000), 100);
  let top: SyntaxNode | null = null;
  for (let n: SyntaxNode | null = syntaxTree(state).resolveInner(pos, 1); n; n = n.parent) if (/List$/.test(n.name)) top = n;
  const changes: ChangeSpec[] = [];
  top?.cursor().iterate((n) => {
    if (n.name !== "OrderedList") return;
    const items = n.node.getChildren("ListItem");
    const number = (i: SyntaxNode) => Number(/^\d+/.exec(state.sliceDoc(i.from, i.from + 10))![0]);
    let next = items[0].from >= from && items[0].from <= pos ? 1 : number(items[0]);
    for (const i of items) {
      const old = number(i);
      if (old !== next) changes.push({ from: i.from, to: i.from + String(old).length, insert: String(next) });
      next++;
    }
  });
  return state.changes(changes);
}

/** Tab / Maj+Tab dans une liste : décale l'élément et ses enfants. */
export const indentItem = (dir: 1 | -1): Command => (view) => {
  const { state } = view;
  const item = listItem(state, state.selection.main.head);
  if (!item) return false;
  const start = state.doc.lineAt(item.from), end = state.doc.lineAt(item.to);
  const column = (n: SyntaxNode) => n.from - state.doc.lineAt(n.from).from;
  const here = column(item);
  let by: number;
  if (dir > 0) {
    const prev = item.prevSibling;
    if (prev?.name !== "ListItem") return true;
    const m = prev.getChild("ListMark")!;
    by = column(prev) + (m.to - m.from) + 1 - here;
  } else {
    const parent = item.parent?.parent;
    if (parent?.name !== "ListItem") return true;
    by = column(parent) - here;
  }
  const changes: ChangeSpec[] = [];
  for (let i = start.number; i <= end.number; i++) {
    const l = state.doc.line(i);
    if (by > 0) { if (l.text.trim()) changes.push({ from: l.from, insert: " ".repeat(by) }); }
    else changes.push({ from: l.from, to: l.from + Math.min(-by, /^\s*/.exec(l.text)![0].length) });
  }
  const moved = state.changes(changes);
  view.dispatch({ changes: moved.compose(renumber(state.update({ changes: moved }).state, moved.mapPos(item.from, 1), item.from)), userEvent: dir > 0 ? "input.indent" : "delete.dedent" });
  return true;
};
