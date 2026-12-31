import { EditorView, WidgetType } from "@codemirror/view";
import { host, isDark } from "./context";
import { renderMath } from "./render";
import { headings } from "./outline";

export class TextWidget extends WidgetType {
  constructor(readonly text: string, readonly cls: string) { super(); }
  eq(o: TextWidget) { return o.text === this.text && o.cls === this.cls; }
  toDOM() {
    const el = document.createElement("span");
    el.className = this.cls;
    el.textContent = this.text;
    return el;
  }
  ignoreEvent() { return false; }
}

export class RuleWidget extends WidgetType {
  eq() { return true; }
  toDOM() {
    const el = document.createElement("span");
    el.className = "md-hr";
    return el;
  }
  ignoreEvent() { return false; }
}

export class CheckboxWidget extends WidgetType {
  constructor(readonly checked: boolean) { super(); }
  eq(o: CheckboxWidget) { return o.checked === this.checked; }
  toDOM(view: EditorView) {
    const el = document.createElement("input");
    el.type = "checkbox";
    el.className = "md-task";
    el.checked = this.checked;
    el.addEventListener("mousedown", (e) => {
      e.preventDefault();
      const pos = view.posAtDOM(el);
      const m = /^(\s*[-+*]\s+|\s*\d+[.)]\s+)?\[([ xX])\]/.exec(view.state.sliceDoc(pos, pos + 40));
      if (!m) return;
      const at = pos + m[0].length - 2;
      view.dispatch({ changes: { from: at, to: at + 1, insert: m[2] === " " ? "x" : " " }, userEvent: "input" });
    });
    el.addEventListener("click", (e) => e.preventDefault());
    return el;
  }
}

export class ImageWidget extends WidgetType {
  constructor(readonly src: string, readonly alt: string, readonly title: string) { super(); }
  eq(o: ImageWidget) { return o.src === this.src && o.alt === this.alt && o.title === this.title; }
  toDOM(view: EditorView) {
    const wrap = document.createElement("span");
    wrap.className = "md-image";
    const h = view.state.facet(host);
    const fail = () => {
      wrap.classList.add("broken");
      wrap.textContent = `${h.t("image.missing")} : ${this.alt || this.src}`;
    };
    if (!this.src) { fail(); return wrap; }
    const img = document.createElement("img");
    img.alt = this.alt;
    if (this.title) img.title = this.title;
    img.draggable = false;
    img.onload = () => view.requestMeasure();
    img.onerror = () => { fail(); view.requestMeasure(); };
    img.src = h.imageUrl(this.src);
    wrap.append(img);
    return wrap;
  }
  ignoreEvent() { return false; }
}

export class MathWidget extends WidgetType {
  constructor(readonly tex: string, readonly display: boolean) { super(); }
  eq(o: MathWidget) { return o.tex === this.tex && o.display === this.display; }
  toDOM() {
    const el = document.createElement(this.display ? "div" : "span");
    el.className = this.display ? "md-block md-math-block" : "md-math";
    el.innerHTML = renderMath(this.tex, this.display);
    return el;
  }
  ignoreEvent() { return false; }
}

let mermaidLoad: Promise<typeof import("mermaid").default> | null = null;
let mermaidSeq = 0;
let mermaidQueue: Promise<unknown> = Promise.resolve();

/** Rend un diagramme ; les rendus passent l'un après l'autre car Mermaid partage son état. */
export function renderMermaid(code: string, dark = isDark()): Promise<string> {
  const job = mermaidQueue.then(async () => {
    const mermaid = await (mermaidLoad ??= import("mermaid").then((m) => m.default));
    const [fill, border, line, text, back] = dark ? ["#2b4672", "#2b4672", "#a2a8b5", "#d8e5ff", "#1c1f25"] : ["#d3e2ff", "#d3e2ff", "#5a606c", "#0b3478", "#ffffff"];
    const themeVariables = { darkMode: dark, background: back, primaryColor: fill, primaryBorderColor: border, primaryTextColor: text, lineColor: line, textColor: text, edgeLabelBackground: back };
    mermaid.initialize({ startOnLoad: false, securityLevel: "strict", theme: "base", themeVariables, suppressErrorRendering: true, fontFamily: "sans-serif" });
    return (await mermaid.render(`mermaid-${++mermaidSeq}`, code)).svg;
  });
  mermaidQueue = job.catch(() => {});
  return job;
}

export class MermaidWidget extends WidgetType {
  constructor(readonly code: string, readonly dark: boolean) { super(); }
  eq(o: MermaidWidget) { return o.code === this.code && o.dark === this.dark; }
  get estimatedHeight() { return 200; }
  toDOM(view: EditorView) {
    const el = document.createElement("div");
    el.className = "md-block md-diagram";
    renderMermaid(this.code, this.dark).then(
      (svg) => { el.innerHTML = svg; },
      (e) => { el.classList.add("error"); el.textContent = String(e?.message ?? e); },
    ).finally(() => view.requestMeasure());
    return el;
  }
  ignoreEvent() { return false; }
}

export class TocWidget extends WidgetType {
  readonly key: string;
  constructor(readonly items: ReturnType<typeof headings>, readonly empty: string) {
    super();
    this.key = items.map((h) => `${h.level}${h.text}`).join("\n");
  }
  eq(o: TocWidget) { return o.key === this.key; }
  toDOM(view: EditorView) {
    const el = document.createElement("div");
    el.className = "md-block md-toc";
    if (!this.items.length) el.textContent = this.empty;
    this.items.forEach((h, i) => {
      const a = document.createElement("a");
      a.className = `l${h.level}`;
      a.textContent = h.text;
      a.addEventListener("mousedown", (e) => {
        e.preventDefault();
        e.stopPropagation();
        const target = headings(view.state)[i];
        if (target) goTo(view, target.pos);
      });
      el.append(a);
    });
    return el;
  }
  ignoreEvent() { return false; }
}

export class CodeInfoWidget extends WidgetType {
  constructor(readonly lang: string, readonly from: number, readonly to: number) { super(); }
  eq(o: CodeInfoWidget) { return o.lang === this.lang && o.from === this.from && o.to === this.to; }
  toDOM(view: EditorView) {
    const el = document.createElement("span");
    el.className = "md-code-info";
    const copy = document.createElement("button");
    const label = view.state.facet(host).t("copy");
    copy.textContent = label;
    copy.addEventListener("mousedown", (e) => {
      e.preventDefault();
      e.stopPropagation();
      void navigator.clipboard.writeText(view.state.sliceDoc(this.from, this.to)).then(() => {
        copy.textContent = "✓";
        setTimeout(() => (copy.textContent = label), 1200);
      });
    });
    const name = document.createElement("span");
    name.textContent = this.lang;
    el.append(name, copy);
    return el;
  }
  ignoreEvent() { return false; }
}

export function goTo(view: EditorView, pos: number) {
  view.dispatch({ selection: { anchor: pos }, effects: EditorView.scrollIntoView(pos, { y: "start", yMargin: 24 }) });
  view.focus();
}
