import { closeBrackets, closeBracketsKeymap, completionKeymap } from "@codemirror/autocomplete";
import { defaultKeymap, history, historyKeymap, indentLess, indentMore } from "@codemirror/commands";
import { deleteMarkupBackward, insertNewlineContinueMarkup, markdown, markdownLanguage } from "@codemirror/lang-markdown";
import { bracketMatching, ensureSyntaxTree, indentUnit, syntaxHighlighting, syntaxTree } from "@codemirror/language";
import { languages } from "@codemirror/language-data";
import { highlightSelectionMatches, search, searchKeymap } from "@codemirror/search";
import { Compartment, EditorState, Prec, type Extension } from "@codemirror/state";
import { Decoration, drawSelection, dropCursor, EditorView, hoverTooltip, keymap, ViewPlugin, type DecorationSet, type ViewUpdate } from "@codemirror/view";
import { classHighlighter } from "@lezer/highlight";
import { blockPreview, enterBlock } from "./blocks";
import { completion } from "./complete";
import { host, pointerDown, refresh, sourceMode, type EditorHost } from "./context";
import { indentItem } from "./format";
import { inlinePreview, pointerHandlers } from "./inline";
import { pasteHandler, type SaveImage } from "./paste";
import { renderInline } from "./render";
import { feuilletSyntax } from "./syntax";

const modes = { source: new Compartment(), focus: new Compartment(), typewriter: new Compartment(), spell: new Compartment(), phrases: new Compartment() };

const activeBlock = ViewPlugin.fromClass(class {
  decorations: DecorationSet;
  constructor(view: EditorView) { this.decorations = this.build(view); }
  update(u: ViewUpdate) { if (u.docChanged || u.selectionSet) this.decorations = this.build(u.view); }
  build(view: EditorView) {
    const { doc, selection } = view.state;
    let a = doc.lineAt(selection.main.from).number, b = doc.lineAt(selection.main.to).number;
    if (doc.line(a).text.trim()) {
      while (a > 1 && doc.line(a - 1).text.trim()) a--;
      while (b < doc.lines && doc.line(b + 1).text.trim()) b++;
    }
    // Un très long bloc n'a pas besoin d'être marqué au-delà de l'écran.
    const out = [];
    for (let i = a; i <= Math.min(b, a + 2000); i++) out.push(Decoration.line({ class: "md-active" }).range(doc.line(i).from));
    return Decoration.set(out);
  }
}, { decorations: (p) => p.decorations });

const focusExt: Extension = [activeBlock, EditorView.editorAttributes.of({ class: "focus-mode" })];
const typewriterExt: Extension = [
  EditorView.editorAttributes.of({ class: "typewriter-mode" }),
  EditorView.updateListener.of((u) => {
    if (!(u.docChanged || u.selectionSet) || u.state.field(pointerDown) || u.transactions.some((t) => t.isUserEvent("select.pointer"))) return;
    requestAnimationFrame(() => u.view.dispatch({ effects: EditorView.scrollIntoView(u.view.state.selection.main.head, { y: "center" }) }));
  }),
];

/** Contenu d'une note au survol de son appel. */
const footnoteTip = hoverTooltip((view, pos) => {
  let n = syntaxTree(view.state).resolveInner(pos, 0);
  if (n.name !== "FootnoteRef" || n.parent?.name === "FootnoteDefinition" || view.state.facet(sourceMode)) return null;
  const id = view.state.sliceDoc(n.from, n.to);
  const text = view.state.doc.toString().split("\n").find((l) => l.startsWith(`${id}:`))?.slice(id.length + 1).trim();
  if (!text) return null;
  return { pos: n.from, end: n.to, above: true, create() {
    const dom = document.createElement("div");
    dom.className = "md-tip";
    dom.innerHTML = renderInline(text);
    return { dom };
  } };
});

export interface EditorOptions {
  parent: HTMLElement;
  host: EditorHost;
  saveImage: SaveImage;
  phrases: Record<string, string>;
  onUpdate(u: ViewUpdate): void;
}

export function createEditor(o: EditorOptions) {
  const extensions: Extension = [
    host.of(o.host), pointerDown,
    modes.source.of(sourceMode.of(false)), modes.focus.of([]), modes.typewriter.of([]),
    modes.spell.of([]), modes.phrases.of(EditorState.phrases.of(o.phrases)),
    history(), drawSelection(), dropCursor(), bracketMatching(), closeBrackets(),
    EditorState.allowMultipleSelections.of(true), indentUnit.of("  "),
    EditorView.lineWrapping, highlightSelectionMatches(), search({ top: true }), completion, footnoteTip,
    markdown({ base: markdownLanguage, codeLanguages: languages, extensions: feuilletSyntax, addKeymap: false, pasteURLAsLink: false }),
    markdownLanguage.data.of({ closeBrackets: { brackets: ["(", "[", "{", '"', "`", "*", "_", "$"] } }),
    syntaxHighlighting(classHighlighter),
    inlinePreview, blockPreview, pointerHandlers, pasteHandler(o.saveImage),
    Prec.high(keymap.of([
      { key: "Enter", run: insertNewlineContinueMarkup },
      { key: "Backspace", run: deleteMarkupBackward },
      { key: "ArrowDown", run: (v) => enterBlock(v, 1) },
      { key: "ArrowUp", run: (v) => enterBlock(v, -1) },
    ])),
    keymap.of([
      ...closeBracketsKeymap, ...completionKeymap,
      { key: "Tab", run: (v) => indentItem(1)(v) || (v.state.selection.main.empty ? (v.dispatch(v.state.replaceSelection("\t"), { userEvent: "input" }), true) : indentMore(v)), shift: (v) => indentItem(-1)(v) || indentLess(v) },
      ...searchKeymap.filter((k) => /^(Mod-f|F3|Mod-g|Escape)$/.test(k.key ?? "")),
      ...defaultKeymap.filter((k) => !/^(Mod-\/|Alt-A|Mod-Enter|Shift-Mod-k|Mod-\[|Mod-\]|Mod-i|Ctrl-m)$/.test(k.key ?? "")),
      ...historyKeymap,
    ]),
    EditorView.updateListener.of(o.onUpdate),
  ];

  const make = (doc: string) => {
    const state = EditorState.create({ doc, extensions });
    // Analyse immédiate du début, pour un premier affichage déjà mis en forme.
    ensureSyntaxTree(state, Math.min(doc.length, 200_000), 150);
    return state;
  };
  const view = new EditorView({ parent: o.parent, state: make("") });
  const current = { source: false, focus: false, typewriter: false, spell: true, phrases: o.phrases };
  const apply = () => view.dispatch({
    effects: [
      modes.source.reconfigure([sourceMode.of(current.source), EditorView.editorAttributes.of({ class: current.source ? "source-mode" : "preview-mode" })]),
      modes.focus.reconfigure(current.focus ? focusExt : []),
      modes.typewriter.reconfigure(current.typewriter ? typewriterExt : []),
      modes.spell.reconfigure(EditorView.contentAttributes.of({ spellcheck: String(current.spell), autocorrect: "off", autocapitalize: "off" })),
      modes.phrases.reconfigure(EditorState.phrases.of(current.phrases)),
    ],
  });
  apply();
  return {
    view,
    /** Charge un autre document (l'historique d'annulation repart de zéro). */
    load(doc: string) { view.setState(make(doc)); apply(); view.scrollDOM.scrollTop = 0; },
    set(changes: Partial<typeof current>) { Object.assign(current, changes); apply(); },
    refresh() { view.dispatch({ effects: refresh.of(null) }); },
  };
}
export type Editor = ReturnType<typeof createEditor>;
