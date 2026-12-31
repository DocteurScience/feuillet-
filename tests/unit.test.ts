import { markdown, markdownLanguage } from "@codemirror/lang-markdown";
import { ensureSyntaxTree } from "@codemirror/language";
import { EditorState } from "@codemirror/state";
import { describe, expect, it } from "vitest";
import { countWords, headings, slugger } from "../src/editor/outline";
import { feuilletSyntax } from "../src/editor/syntax";
import { applyOp, escapeCell, parseTable, serialize, gridOf } from "../src/editor/table";
import { matches, parse } from "../src/keys";
import { localPath, relative, resolve } from "../src/paths";
import { merge } from "../src/settings";

const state = (doc: string) => EditorState.create({ doc, extensions: markdown({ base: markdownLanguage, extensions: feuilletSyntax }) });
function nodes(doc: string): string[] {
  const s = state(doc), out: string[] = [];
  ensureSyntaxTree(s, doc.length, 1000)!.iterate({ enter: (n) => { if (!/Mark$|^(Document|Paragraph)$/.test(n.name)) out.push(`${n.name}:${doc.slice(n.from, n.to)}`); } });
  return out;
}

describe("grammaire", () => {
  it("reconnaît les formules sans confondre avec les prix", () => {
    expect(nodes("a $x^2$ b")).toEqual(["InlineMath:$x^2$"]);
    expect(nodes("coûte $5 ou $10")).toEqual([]);
    expect(nodes("de 5$ à 10$")).toEqual([]);
    expect(nodes("$$\na\n$$\nfin")).toEqual(["BlockMath:$$\na\n$$"]);
    expect(nodes("$$ a $$")).toEqual(["BlockMath:$$ a $$"]);
    expect(nodes("`$a$`")).toEqual(["InlineCode:`$a$`"]);
  });
  it("surlignage, notes et en-tête", () => {
    expect(nodes("==oui== a == b")).toEqual(["Highlight:==oui=="]);
    expect(nodes("x[^1]\n\n[^1]: note")).toEqual(["FootnoteRef:[^1]", "FootnoteDefinition:[^1]: note", "FootnoteRef:[^1]"]);
    expect(nodes("---\ntitre: a\n---\n")[0]).toBe("FrontMatter:---\ntitre: a\n---");
    expect(nodes("---\n\ntexte")).toEqual(["HorizontalRule:---"]);
  });
});

describe("tableaux", () => {
  const src = "| a | b\\|c |\n|:--|---:|\n| 1 ||\nx | y";
  it("lit les cellules et leurs positions", () => {
    const t = parseTable(src)!;
    expect(gridOf(t)).toEqual([["a", "b\\|c"], ["1", ""], ["x", "y"]]);
    expect(t.align).toEqual(["left", "right"]);
    for (const c of t.rows.flat()) expect(src.slice(c.from, c.to)).toBe(c.text);
  });
  it("une cellule vide reste modifiable en place", () => {
    const one = "| a |   |\n|---|---|";
    const c = parseTable(one)!.rows[0][1];
    const edited = one.slice(0, c.from) + "z" + one.slice(c.to);
    expect(gridOf(parseTable(edited)!)).toEqual([["a", "z"]]);
  });
  it("réécrit sans perte et applique les opérations", () => {
    const t = parseTable(src)!;
    expect(gridOf(parseTable(serialize(gridOf(t), t.align))!)).toEqual(gridOf(t));
    expect(gridOf(parseTable(applyOp(t, "colRight", 0, 0)!.src)!)[0]).toEqual(["a", "", "b\\|c"]);
    expect(gridOf(parseTable(applyOp(t, "rowBelow", 0, 0)!.src)!)).toHaveLength(4);
    expect(gridOf(parseTable(applyOp(t, "rowDelete", 1, 0)!.src)!)).toEqual([["a", "b\\|c"], ["x", "y"]]);
  });
  it("échappe les barres une seule fois", () => {
    expect(escapeCell("a|b")).toBe("a\\|b");
    expect(escapeCell("a\\|b")).toBe("a\\|b");
    expect(escapeCell("fin\\")).toBe("fin\\\\");
    expect(escapeCell("a\nb")).toBe("a<br>b");
  });
});

describe("plan et compteur", () => {
  it("titres, ancres et doublons", () => {
    const h = headings(state("# Été **à** Paris #\n\n```\n# non\n```\n\nSous\n---\n\n## Sous"));
    expect(h.map((x) => [x.level, x.text, x.slug])).toEqual([[1, "Été à Paris", "été-à-paris"], [2, "Sous", "sous"], [2, "Sous", "sous-1"]]);
    const s = slugger();
    expect([s("A b!"), s("A b")]).toEqual(["a-b", "a-b-1"]);
  });
  it("compte les mots français", () => {
    expect(countWords("L'été, c'est aujourd'hui — vraiment 3 fois.").words).toBe(6);
  });
});

describe("raccourcis", () => {
  const ev = (o: object) => ({ key: "", code: "", ctrlKey: false, metaKey: false, shiftKey: false, altKey: false, ...o });
  it("fonctionne en AZERTY", () => {
    expect(matches(parse("Ctrl+1"), ev({ ctrlKey: true, key: "&", code: "Digit1" }))).toBe(true);
    expect(matches(parse("Ctrl+6"), ev({ ctrlKey: true, key: "-", code: "Digit6" }))).toBe(true);
    expect(matches(parse("Ctrl+Minus"), ev({ ctrlKey: true, key: "-", code: "Digit6" }))).toBe(false);
    expect(matches(parse("Ctrl+/"), ev({ ctrlKey: true, shiftKey: true, key: "/", code: "Period" }))).toBe(true);
    expect(matches(parse("Ctrl+Z"), ev({ ctrlKey: true, key: "z", code: "KeyW" }))).toBe(true);
    expect(matches(parse("Ctrl+B"), ev({ ctrlKey: true, altKey: true, key: "b", code: "KeyB" }))).toBe(false);
  });
});

describe("chemins et réglages", () => {
  it("résout les chemins", () => {
    expect(resolve("/a/b", "../c d.png")).toBe("/a/c d.png");
    expect(localPath("img%20é.png", "/d/n.md")).toBe("/d/img é.png");
    expect(localPath("https://x.fr/a.png", "/d/n.md")).toBeNull();
    expect(relative("/a/b", "/a/c/i.png")).toBe("../c/i.png");
    expect(relative("/a/b", "/z/i.png")).toBe("/z/i.png");
  });
  it("ignore des réglages abîmés", () => {
    const s = merge({ theme: "rose", fontSize: 900, recent: ["/a", 3], width: "x" } as never);
    expect([s.theme, s.fontSize, s.recent, s.width]).toEqual(["system", 32, ["/a"], 720]);
  });
});
