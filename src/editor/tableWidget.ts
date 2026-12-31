// Tableau modifiable directement dans le document. Chaque frappe est reportée dans le code source.
import { redo, undo } from "@codemirror/commands";
import { Transaction } from "@codemirror/state";
import { EditorView, WidgetType } from "@codemirror/view";
import { host } from "./context";
import { renderInline } from "./render";
import { applyOp, escapeCell, gridOf, parseTable, serialize, type Table, type TableOp } from "./table";

interface TableDOM extends HTMLElement { table: Table; src: string; pending?: { row: number; col: number } }
const ops: [TableOp, string][] = [
  ["rowAbove", "⤒"], ["rowBelow", "⤓"], ["colLeft", "⇤"], ["colRight", "⇥"],
  ["alignLeft", "⯇"], ["alignCenter", "≡"], ["alignRight", "⯈"], ["rowDelete", "−↔"], ["colDelete", "−↕"],
];

const cellAt = (root: HTMLElement, row: number, col: number) =>
  root.querySelector<HTMLElement>(`[data-row="${row}"][data-col="${col}"]`);
const posOf = (cell: HTMLElement) => ({ row: +cell.dataset.row!, col: +cell.dataset.col! });

function caretToEnd(el: HTMLElement) {
  const sel = getSelection()!;
  sel.selectAllChildren(el);
  sel.collapseToEnd();
}

export function focusCell(cell: HTMLElement | null) {
  cell?.focus();
  if (cell) caretToEnd(cell);
}

/** Texte brut d'une cellule en cours d'édition. */
const editText = (raw: string) => raw.replace(/\\\|/g, "|").replace(/<br\s*\/?>/gi, "\n");

export class TableWidget extends WidgetType {
  constructor(readonly src: string) { super(); }
  eq(o: TableWidget) { return o.src === this.src; }
  get estimatedHeight() { return this.src.split("\n").length * 38; }
  ignoreEvent() { return true; }

  toDOM(view: EditorView) {
    const root = document.createElement("div") as unknown as TableDOM;
    root.className = "md-block md-table";
    this.fill(root, view);
    return root;
  }

  updateDOM(dom: HTMLElement, view: EditorView) {
    const root = dom as TableDOM;
    if (!root.table) return false;
    const next = parseTable(this.src)!;
    const same = next.rows.length === root.table.rows.length && next.align.join() === root.table.align.join();
    if (!same) {
      // Annulation d'un ajout de ligne, par exemple : on garde la main sur une cellule voisine.
      const active = document.activeElement as HTMLElement;
      if (!root.pending && root.contains(active) && active.dataset.row) {
        const { row, col } = posOf(active);
        root.pending = { row: Math.min(row, next.rows.length - 1), col: Math.min(col, next.align.length - 1) };
      }
      this.fill(root, view);
      return true;
    }
    root.table = next;
    root.src = this.src;
    const grid = gridOf(next);
    for (const cell of root.querySelectorAll<HTMLElement>("[data-row]")) {
      const { row, col } = posOf(cell);
      const raw = grid[row][col];
      if (cell.dataset.raw === raw) continue;
      cell.dataset.raw = raw;
      if (cell !== document.activeElement) cell.innerHTML = renderInline(raw);
      else if (escapeCell(cell.innerText) !== raw) { cell.textContent = editText(raw); caretToEnd(cell); }
    }
    return true;
  }

  private fill(root: TableDOM, view: EditorView) {
    const t = parseTable(this.src)!;
    root.table = t;
    root.src = this.src;
    const label = view.state.facet(host).t;
    const bar = document.createElement("div");
    bar.className = "md-table-bar";
    for (const [op, icon] of ops) {
      const b = document.createElement("button");
      b.type = "button";
      b.textContent = icon;
      b.title = label(`table.${op}`);
      b.dataset.op = op;
      b.addEventListener("mousedown", (e) => {
        e.preventDefault();
        const cell = root.querySelector<HTMLElement>("[data-row]:focus");
        if (cell) runOp(view, root, op, posOf(cell));
      });
      bar.append(b);
    }
    const table = document.createElement("table");
    gridOf(t).forEach((r, row) => {
      const tr = table.insertRow();
      r.forEach((raw, col) => {
        const cell = document.createElement(row ? "td" : "th");
        cell.contentEditable = "plaintext-only";
        cell.spellcheck = true;
        cell.dataset.row = String(row);
        cell.dataset.col = String(col);
        cell.dataset.raw = raw;
        if (t.align[col]) cell.style.textAlign = t.align[col]!;
        cell.innerHTML = renderInline(raw);
        cell.addEventListener("focus", () => {
          const text = editText(cell.dataset.raw!);
          if (cell.innerText !== text) { cell.textContent = text; caretToEnd(cell); }
        });
        cell.addEventListener("blur", () => { cell.innerHTML = renderInline(cell.dataset.raw!); });
        cell.addEventListener("input", (e) => { if (!(e as InputEvent).isComposing) commit(view, root, cell); });
        cell.addEventListener("compositionend", () => commit(view, root, cell));
        cell.addEventListener("keydown", (e) => onKey(view, root, cell, e));
        tr.append(cell);
      });
    });
    const scroll = document.createElement("div");
    scroll.className = "md-table-scroll";
    scroll.append(table);
    root.replaceChildren(bar, scroll);
    if (root.pending) {
      const { row, col } = root.pending;
      delete root.pending;
      queueMicrotask(() => focusCell(cellAt(root, row, col)));
    }
  }
}

function commit(view: EditorView, root: TableDOM, cell: HTMLElement) {
  const { row, col } = posOf(cell);
  const text = escapeCell(cell.innerText.replace(/\n$/, ""));
  if (text === cell.dataset.raw) return;
  const base = view.posAtDOM(root);
  if (view.state.sliceDoc(base, base + root.src.length) !== root.src) return;
  const target = root.table.rows[row]?.[col];
  cell.dataset.raw = text;
  const annotations = Transaction.userEvent.of("input.type");
  if (target) {
    // On ne touche qu'à cette cellule : le reste du tableau garde sa présentation.
    // et seuls les caractères modifiés comptent, pour que l'annulation les regroupe.
    const old = target.text;
    let a = 0, b = 0;
    while (a < Math.min(old.length, text.length) && old[a] === text[a]) a++;
    while (b < Math.min(old.length, text.length) - a && old[old.length - 1 - b] === text[text.length - 1 - b]) b++;
    view.dispatch({ changes: { from: base + target.from + a, to: base + target.to - b, insert: text.slice(a, text.length - b) }, annotations });
  } else {
    const grid = gridOf(root.table);
    grid[row][col] = text;
    view.dispatch({ changes: { from: base, to: base + root.src.length, insert: serialize(grid, root.table.align) }, annotations });
  }
}

function runOp(view: EditorView, root: TableDOM, op: TableOp, at: { row: number; col: number }) {
  const base = view.posAtDOM(root);
  const res = applyOp(root.table, op, at.row, at.col);
  if (!res) return leave(view, root, 0, true);
  root.pending = { row: res.row, col: res.col };
  view.dispatch({ changes: { from: base, to: base + root.src.length, insert: res.src }, userEvent: "input" });
  // Alignement seul : le tableau peut être inchangé, on garde la main sur la cellule.
  if (root.pending) { delete root.pending; focusCell(cellAt(root, res.row, res.col)); }
}

/** Quitte le tableau vers le haut (-1) ou le bas (1) ; `remove` le supprime. */
function leave(view: EditorView, root: TableDOM, dir: -1 | 0 | 1, remove = false) {
  const base = view.posAtDOM(root), end = base + root.src.length;
  if (remove) view.dispatch({ changes: { from: base, to: end }, selection: { anchor: base }, userEvent: "delete" });
  else if (dir < 0) {
    if (base === 0) view.dispatch({ changes: { from: 0, insert: "\n" }, selection: { anchor: 0 } });
    else view.dispatch({ selection: { anchor: base - 1 }, scrollIntoView: true });
  } else {
    const { doc } = view.state;
    if (end >= doc.length) view.dispatch({ changes: { from: end, insert: "\n\n" }, selection: { anchor: end + 2 }, scrollIntoView: true });
    else view.dispatch({ selection: { anchor: end + 1 }, scrollIntoView: true });
  }
  view.focus();
}

function onKey(view: EditorView, root: TableDOM, cell: HTMLElement, e: KeyboardEvent) {
  if (e.isComposing) return;
  const { row, col } = posOf(cell);
  const rows = root.table.rows.length, cols = root.table.align.length;
  const stop = () => { e.preventDefault(); e.stopPropagation(); };
  const ctrl = e.ctrlKey || e.metaKey;
  if (ctrl && e.key.toLowerCase() === "z") { stop(); (e.shiftKey ? redo : undo)(view); return; }
  if (ctrl && e.key.toLowerCase() === "y") { stop(); redo(view); return; }
  if (ctrl && e.key === "Enter") { stop(); runOp(view, root, "rowBelow", { row, col }); return; }
  if (ctrl) return;
  switch (e.key) {
    case "Tab": {
      stop();
      const i = row * cols + col + (e.shiftKey ? -1 : 1);
      if (i < 0) return leave(view, root, -1);
      if (i >= rows * cols) return runOp(view, root, "rowBelow", { row, col: 0 });
      focusCell(cellAt(root, Math.floor(i / cols), i % cols));
      return;
    }
    case "Enter":
      if (e.shiftKey) { stop(); document.execCommand("insertText", false, "\n"); return; }
      stop();
      if (row + 1 < rows) focusCell(cellAt(root, row + 1, col));
      else leave(view, root, 1);
      return;
    case "ArrowDown": stop(); if (row + 1 < rows) focusCell(cellAt(root, row + 1, col)); else leave(view, root, 1); return;
    case "ArrowUp": stop(); if (row > 0) focusCell(cellAt(root, row - 1, col)); else leave(view, root, -1); return;
    case "ArrowRight": case "ArrowLeft": {
      const sel = getSelection()!;
      if (!sel.isCollapsed || e.shiftKey) return;
      const r = document.createRange();
      r.selectNodeContents(cell);
      const right = e.key === "ArrowRight";
      if (right) r.setStart(sel.focusNode!, sel.focusOffset); else r.setEnd(sel.focusNode!, sel.focusOffset);
      if (r.toString()) return;
      const next = row * cols + col + (right ? 1 : -1);
      if (next < 0 || next >= rows * cols) return;
      stop();
      const c = cellAt(root, Math.floor(next / cols), next % cols)!;
      c.focus();
      if (right) getSelection()!.collapse(c, 0); else caretToEnd(c);
      return;
    }
    case "Escape": stop(); leave(view, root, 1); return;
  }
}
