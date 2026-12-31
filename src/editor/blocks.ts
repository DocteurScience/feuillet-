// Blocs rendus en entier : tableaux, formules, diagrammes, table des matières.
import { syntaxTree } from "@codemirror/language";
import { StateField, type EditorState, type Range } from "@codemirror/state";
import type { Tree } from "@lezer/common";
import { Decoration, EditorView, type DecorationSet } from "@codemirror/view";
import { host, isDark, pointerDown, refresh, sourceMode, touches } from "./context";
import { headings } from "./outline";
import { focusCell, TableWidget } from "./tableWidget";
import { parseTable } from "./table";
import { MathWidget, MermaidWidget, TocWidget } from "./widgets";

interface Block { name: string; from: number; to: number }
const cache = new WeakMap<Tree, Block[]>();
const wanted = new Set(["Table", "BlockMath", "FencedCode", "Paragraph"]);

/** Blocs de premier niveau susceptibles d'être rendus, relevés une fois par analyse. */
function candidates(tree: Tree): Block[] {
  let list = cache.get(tree);
  if (!list) {
    list = [];
    const out = list;
    tree.iterate({
      enter({ name, from, to }) {
        if (name === "Document") return true;
        if (wanted.has(name) && (name !== "Paragraph" || to - from < 8)) out.push({ name, from, to });
        return false;
      },
    });
    cache.set(tree, list);
  }
  return list;
}

function build(state: EditorState): DecorationSet {
  if (state.facet(sourceMode)) return Decoration.none;
  const deco: Range<Decoration>[] = [];
  const { doc } = state;
  const tree = syntaxTree(state);
  for (const n of candidates(tree)) {
    const from = doc.lineAt(n.from).from, to = doc.lineAt(n.to).to;
    if (n.name === "Table") {
      const src = state.sliceDoc(from, to);
      // Une sélection à l'intérieur (recherche, annulation) montre le code source.
      const inside = state.selection.ranges.some((r) => r.from < to && r.to > from);
      if (!inside && parseTable(src)) deco.push(Decoration.replace({ widget: new TableWidget(src), block: true }).range(from, to));
      continue;
    }
    let widget = null;
    if (n.name === "BlockMath") {
      widget = new MathWidget(state.sliceDoc(n.from, n.to).replace(/^\$\$|\$\$\s*$/g, "").trim(), true);
    } else if (n.name === "FencedCode") {
      if (!/^(`{3,}|~{3,})\s*mermaid/i.test(state.sliceDoc(n.from, Math.min(n.to, n.from + 30)))) continue;
      const node = tree.resolveInner(n.from, 1).parent!;
      const info = node.getChild("CodeInfo"), code = node.getChildren("CodeText");
      if (!info || !code.length || node.getChildren("CodeMark").length < 2 || state.sliceDoc(info.from, info.to).toLowerCase() !== "mermaid") continue;
      widget = new MermaidWidget(state.sliceDoc(code[0].from, code[code.length - 1].to), isDark());
    } else if (n.name === "Paragraph" && /^\[toc\]$/i.test(state.sliceDoc(n.from, n.to).trim())) {
      widget = new TocWidget(headings(state), state.facet(host).t("toc.empty"));
    }
    if (!widget) continue;
    // Curseur dans le bloc : code source, avec l'aperçu juste dessous.
    if (touches(state, from, to)) deco.push(Decoration.widget({ widget, block: true, side: 1 }).range(to));
    else deco.push(Decoration.replace({ widget, block: true }).range(from, to));
  }
  return Decoration.set(deco, true);
}

export const blockPreview = StateField.define<DecorationSet>({
  create: build,
  update(value, tr) {
    const released = tr.startState.field(pointerDown) && !tr.state.field(pointerDown);
    if (tr.state.field(pointerDown) && !tr.docChanged) return value;
    if (tr.docChanged || tr.selection || released
      || syntaxTree(tr.startState) !== syntaxTree(tr.state)
      || tr.startState.facet(sourceMode) !== tr.state.facet(sourceMode)
      || tr.effects.some((e) => e.is(refresh))) return build(tr.state);
    return value;
  },
  provide: (f) => EditorView.decorations.from(f),
});

/** Bas / Haut : entre dans un bloc rendu au lieu de sauter par-dessus. */
export function enterBlock(view: EditorView, dir: 1 | -1): boolean {
  const { state } = view;
  const sel = state.selection.main;
  if (!sel.empty || state.facet(sourceMode)) return false;
  // Reste-t-il des lignes affichées dans le paragraphe courant ?
  const line = state.doc.lineAt(sel.head);
  const moved = view.moveVertically(sel, dir > 0);
  if (moved.head >= line.from && moved.head <= line.to && moved.head !== sel.head
    && Math.abs((view.coordsAtPos(moved.head)?.top ?? 0) - (view.coordsAtPos(sel.head)?.top ?? 0)) > 4) return false;
  const next = dir > 0 ? line.number + 1 : line.number - 1;
  if (next < 1 || next > state.doc.lines) return false;
  const target = state.doc.line(next);
  let hit: { from: number; to: number; table: boolean } | null = null;
  state.field(blockPreview).between(target.from, target.to, (from, to, d) => {
    if (to > from && from <= target.from && to >= target.to) hit = { from, to, table: d.spec.widget instanceof TableWidget };
  });
  if (!hit) return false;
  const { from, to, table } = hit as { from: number; to: number; table: boolean };
  if (table) {
    for (const el of view.contentDOM.querySelectorAll<HTMLElement>(".md-table")) {
      if (view.posAtDOM(el) !== from) continue;
      const rows = el.querySelectorAll("tr");
      focusCell(rows[dir > 0 ? 0 : rows.length - 1].querySelector<HTMLElement>("[data-row]"));
      return true;
    }
    return false;
  }
  view.dispatch({ selection: { anchor: dir > 0 ? from : to }, scrollIntoView: true });
  return true;
}
