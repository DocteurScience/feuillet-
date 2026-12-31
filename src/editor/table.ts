// Lecture et modification du code source d'un tableau GFM, sans dépendance à l'interface.
export type Align = "left" | "center" | "right" | null;
export interface Cell { from: number; to: number; text: string }
export interface Table { rows: Cell[][]; align: Align[] }

/** Découpe une ligne sur les « | » non échappés. Les positions sont relatives au tableau. */
function splitRow(line: string, offset: number): Cell[] {
  const bars: number[] = [];
  for (let i = 0; i < line.length; i++) {
    if (line[i] === "\\") i++;
    else if (line[i] === "|") bars.push(i);
  }
  const start = line.search(/\S/), end = line.trimEnd().length;
  const edges = [...bars];
  if (edges[0] !== start) edges.unshift(start - 1);
  if (edges[edges.length - 1] !== end - 1 || edges.length === 1) edges.push(end);
  const cells: Cell[] = [];
  for (let i = 0; i < edges.length - 1; i++) {
    let from = edges[i] + 1, to = edges[i + 1];
    const raw = line.slice(from, to);
    if (raw.trim()) {
      from += raw.length - raw.trimStart().length;
      to -= raw.length - raw.trimEnd().length;
    } else {
      // Cellule vide : on garde un espace de chaque côté s'il y en a.
      from = to = from + Math.min(1, raw.length);
    }
    cells.push({ from: offset + from, to: offset + to, text: line.slice(from, to) });
  }
  return cells;
}

export function parseTable(src: string): Table | null {
  const lines = src.split("\n");
  if (lines.length < 2) return null;
  let offset = 0;
  const all = lines.map((l) => {
    const cells = splitRow(l, offset);
    offset += l.length + 1;
    return cells;
  });
  const align = all[1].map((c): Align => {
    const l = c.text.startsWith(":"), r = c.text.endsWith(":");
    return l && r ? "center" : r ? "right" : l ? "left" : null;
  });
  return { rows: [all[0], ...all.slice(2)], align };
}

/** Prépare le texte saisi dans une cellule : une seule ligne, « | » échappés. */
export function escapeCell(text: string): string {
  return text.trim().replace(/\r?\n/g, "<br>").replace(/\\[\s\S]|\|/g, (m) => (m === "|" ? "\\|" : m)).replace(/(^|[^\\])((?:\\\\)*)\\$/, "$1$2\\\\");
}

export function gridOf(t: Table): string[][] {
  return t.rows.map((r) => t.align.map((_, i) => r[i]?.text ?? ""));
}

const width = (s: string) => [...s].length;

export function serialize(grid: string[][], align: Align[]): string {
  const w = align.map((_, i) => Math.max(3, ...grid.map((r) => width(r[i] ?? ""))));
  const pad = (s: string, i: number) => {
    const gap = w[i] - width(s);
    if (align[i] === "right") return " ".repeat(gap) + s;
    if (align[i] === "center") return " ".repeat(gap >> 1) + s + " ".repeat(gap - (gap >> 1));
    return s + " ".repeat(gap);
  };
  const row = (r: string[]) => "| " + align.map((_, i) => pad(r[i] ?? "", i)).join(" | ") + " |";
  const rule = "| " + align.map((a, i) => {
    const l = a === "left" || a === "center" ? ":" : "", r = a === "right" || a === "center" ? ":" : "";
    return l + "-".repeat(w[i] - l.length - r.length) + r;
  }).join(" | ") + " |";
  return [row(grid[0]), rule, ...grid.slice(1).map(row)].join("\n");
}

export type TableOp = "rowAbove" | "rowBelow" | "rowDelete" | "colLeft" | "colRight" | "colDelete" | "alignLeft" | "alignCenter" | "alignRight";

/** Applique une opération ; renvoie null quand le tableau entier doit disparaître. */
export function applyOp(t: Table, op: TableOp, row: number, col: number): { src: string; row: number; col: number } | null {
  let grid = gridOf(t);
  let align = [...t.align];
  const addRow = (at: number) => grid.splice(at, 0, align.map(() => ""));
  const addCol = (at: number) => { grid.forEach((r) => r.splice(at, 0, "")); align.splice(at, 0, null); };
  switch (op) {
    case "rowAbove": row = Math.max(1, row); addRow(row); break;
    case "rowBelow": addRow(++row); break;
    case "rowDelete":
      if (grid.length === 1) return null;
      grid.splice(row, 1); row = Math.min(row, grid.length - 1); break;
    case "colLeft": addCol(col); break;
    case "colRight": addCol(++col); break;
    case "colDelete":
      if (align.length === 1) return null;
      grid.forEach((r) => r.splice(col, 1)); align.splice(col, 1); col = Math.min(col, align.length - 1); break;
    case "alignLeft": align[col] = "left"; break;
    case "alignCenter": align[col] = "center"; break;
    case "alignRight": align[col] = "right"; break;
  }
  return { src: serialize(grid, align), row, col };
}
