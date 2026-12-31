import { redo, selectAll, undo } from "@codemirror/commands";
import { findNext, findPrevious, openSearchPanel } from "@codemirror/search";
import type { EditorView, ViewUpdate } from "@codemirror/view";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import pkg from "../package.json";
import { backend, type Format } from "./backend";
import { createEditor } from "./editor";
import * as fmt from "./editor/format";
import { countWords, headings, type Heading } from "./editor/outline";
import { renderDocument } from "./editor/render";
import { goTo } from "./editor/widgets";
import { errorText, phrases, setLanguage, t, type Lang } from "./i18n";
import { label, matches, parse, type Shortcut } from "./keys";
import { basename, dirname, isUrl, localPath, relative, resolve } from "./paths";
import sampleEn from "./sample.en.md?raw";
import sampleFr from "./sample.fr.md?raw";
import { defaults, merge, type Settings } from "./settings";
import { alertBox, ask, el, toast } from "./ui/dialogs";
import { MenuBar, type Entry } from "./ui/menu";
import { Sidebar } from "./ui/sidebar";
import "@fontsource-variable/hanken-grotesk/wght.css";
import "@fontsource-variable/hanken-grotesk/wght-italic.css";
import "@fontsource-variable/jetbrains-mono/wght.css";
import "@fontsource-variable/jetbrains-mono/wght-italic.css";
import "@fontsource-variable/literata/wght.css";
import "@fontsource-variable/literata/wght-italic.css";
import "katex/dist/katex.min.css";
import "./styles/themes.css";
import "./styles/app.css";
import "./styles/editor.css";

const $ = (id: string) => document.getElementById(id)!;
const win = getCurrentWindow();

// ───────────── État du document ─────────────
const doc = { path: null as string | null, saved: "", format: { bom: false, crlf: false } as Format, mtime: null as number | null, dirty: false };
let settings: Settings = { ...defaults };
let lang: Lang = "fr";
let source = false;

const editor = createEditor({
  parent: $("editor"),
  host: { imageUrl, openLink: (h) => void openLink(h), t },
  saveImage: pasteImage,
  phrases: {},
  onUpdate,
});
const view: EditorView = editor.view;
const text = () => view.state.doc.toString();
const name = () => (doc.path ? basename(doc.path) : t("untitled"));

function setDirty(dirty: boolean) {
  doc.dirty = dirty;
  const title = `${dirty ? "• " : ""}${name()} — Feuillet`;
  if (document.title !== title) { document.title = title; void win.setTitle(title); }
}

async function guard<T>(job: () => Promise<T>): Promise<T | undefined> {
  try { return await job(); } catch (e) { console.error(e); toast(errorText(e), 7000); return undefined; }
}

let slowTimer = 0, draftTimer = 0;
function onUpdate(u: ViewUpdate) {
  if (u.docChanged) {
    // La comparaison des longueurs évite de relire tout le texte à chaque frappe.
    setDirty(u.state.doc.length !== doc.saved.length || u.state.doc.toString() !== doc.saved);
    clearTimeout(draftTimer);
    draftTimer = window.setTimeout(keepSafe, 1500);
  }
  if (u.docChanged || u.selectionSet) {
    clearTimeout(slowTimer);
    slowTimer = window.setTimeout(refreshPanels, 120);
  }
}

/** Enregistrement automatique, ou brouillon de secours tant que rien n'est enregistré. */
async function keepSafe() {
  if (busy || !doc.dirty) { if (!doc.dirty) await backend.clearDraft(); return; }
  if (settings.autosave && doc.path) { await save(); return; }
  await backend.saveDraft({ path: doc.path, text: text(), format: doc.format }).catch(console.error);
}

// ───────────── Ouvrir et enregistrer ─────────────
let busy = false;

function load(content: string, path: string | null, format: Format, mtime: number | null) {
  doc.path = path; doc.saved = content; doc.format = format; doc.mtime = mtime;
  editor.load(content);
  setDirty(false);
  sidebar.setActive(path);
  refreshPanels();
}

function remember(path: string) {
  settings.recent = [path, ...settings.recent.filter((p) => p !== path)].slice(0, 15);
  persist();
}

async function openHere(path: string): Promise<boolean> {
  const d = await guard(() => backend.read(path));
  if (!d) return false;
  load(d.text, d.path, d.format, d.mtime);
  remember(d.path);
  await backend.clearDraft();
  return true;
}

/** Ouvre dans cette fenêtre, après avoir proposé d'enregistrer le document en cours. */
async function openFile(path: string, anchor?: string) {
  if (path !== doc.path) {
    if (!(await mayDiscard())) return;
    if (!(await openHere(path))) return;
  }
  if (anchor) jump(anchor);
  view.focus();
}

async function save(as = false): Promise<boolean> {
  if (busy) return false;
  let path = doc.path;
  if (as || !path) {
    const first = headings(view.state)[0]?.text.replace(/[/\\:*?"<>|]/g, "").trim().slice(0, 60);
    const suggested = path ?? `${settings.folder ?? ""}/${first || t("untitled")}.md`;
    path = (await guard(() => backend.pick("save", t("file.saveAs"), suggested, ["Markdown", backend.filters.markdown]))) ?? null;
    if (!path) return false;
    if (!/\.[^/.]+$/.test(path)) path += ".md";
  }
  busy = true;
  const content = text();
  const same = path === doc.path;
  try {
    let mtime: number;
    try {
      mtime = await backend.write(path, content, doc.format, same ? doc.mtime : null);
    } catch (e) {
      if (String(e) !== "conflict") throw e;
      const keep = await conflict();
      if (keep === null) return false;
      if (!keep) { await reload(); return true; }
      mtime = await backend.write(path, content, doc.format, null);
    }
    const oldPath = doc.path;
    Object.assign(doc, { path, saved: content, mtime });
    setDirty(text() !== content);
    if (!doc.dirty) await backend.clearDraft();
    if (oldPath !== path) { remember(path); sidebar.setActive(path); void sidebar.refresh(); editor.refresh(); }
    return true;
  } catch (e) {
    toast(errorText(e), 7000);
    return false;
  } finally { busy = false; }
}

const conflict = () => ask(t("ask.conflict", name()), [t("ask.conflictBody")], [
  { label: t("cancel"), value: null }, { label: t("ask.reload"), value: false }, { label: t("ask.overwrite"), value: true, primary: true },
]);

async function reload() {
  const d = await backend.read(doc.path!);
  const { head } = view.state.selection.main, top = view.scrollDOM.scrollTop;
  load(d.text, d.path, d.format, d.mtime);
  view.dispatch({ selection: { anchor: Math.min(head, view.state.doc.length) } });
  view.scrollDOM.scrollTop = top;
  await backend.clearDraft();
}

/** Au retour dans la fenêtre : le fichier a-t-il changé ailleurs ? */
async function checkDisk() {
  void sidebar.refresh();
  if (!doc.path || busy || doc.mtime === null || document.querySelector("dialog")) return;
  const now = await backend.modified(doc.path);
  if (Math.abs(now - doc.mtime) <= 1) return;
  if (!now) { doc.mtime = null; doc.saved = "\0"; setDirty(true); toast(t("note.deleted")); void keepSafe(); return; }
  await guard(async () => {
    if (!doc.dirty) { await reload(); toast(t("note.reloaded")); return; }
    const keep = await conflict();
    if (keep === false) await reload();
    else if (keep) doc.mtime = now;
  });
}

async function mayDiscard(): Promise<boolean> {
  if (!doc.dirty) return true;
  // Un document vide jamais enregistré ne mérite pas de question.
  if (!doc.path && !text().trim()) return true;
  const answer = await ask(t("ask.unsaved", name()), [t("ask.unsavedBody")], [
    { label: t("ask.dont"), value: "no", danger: true }, { label: t("cancel"), value: "cancel" }, { label: t("file.save"), value: "yes", primary: true },
  ]);
  return answer === "no" || (answer === "yes" && (await save()) && !doc.dirty);
}

async function closeWindow() {
  if (!(await mayDiscard())) return;
  clearTimeout(draftTimer);
  await backend.clearDraft().catch(() => {});
  await win.destroy();
}

async function newDocument() {
  if (!(await mayDiscard())) return;
  load("", null, { bom: false, crlf: false }, null);
  await backend.clearDraft();
  view.focus();
}

async function pickFile() {
  const p = await guard(() => backend.pick("open", t("file.open"), doc.path ?? settings.folder, ["Markdown", backend.filters.markdown]));
  if (p) await openFile(p);
}
async function pickFolder() {
  const p = await guard(() => backend.pick("folder", t("file.openFolder"), settings.folder));
  if (p) setFolder(p);
}
function setFolder(folder: string) {
  change({ folder, sidebar: true, sidebarTab: "files" });
}

// ───────────── Images et liens ─────────────
function imageUrl(src: string): string {
  const path = localPath(src, doc.path);
  if (path) return `docimg://localhost${path.split("/").map(encodeURIComponent).join("/")}`;
  return src.startsWith("//") ? `https:${src}` : src;
}

async function openLink(href: string) {
  if (!href) return;
  if (href.startsWith("#")) return jump(href.slice(1));
  if (isUrl(href) && !href.startsWith("file:")) { await guard(() => backend.openExternal(href)); return; }
  const path = localPath(href, doc.path);
  if (!path) return;
  if (/\.(md|markdown|mdown|mkd|mkdn)$/i.test(path)) await openFile(path, href.split("#")[1]);
  else await guard(() => backend.openExternal(path));
}

function jump(anchor: string) {
  let wanted = anchor;
  try { wanted = decodeURIComponent(anchor); } catch { /* ancre telle quelle */ }
  const h = headings(view.state).find((x) => x.slug === wanted.toLowerCase());
  if (h) goTo(view, h.pos);
}

async function needPath(): Promise<string | null> {
  if (doc.path) return doc.path;
  const ok = await ask(t("fmt.image"), [t("image.saveFirst")], [{ label: t("cancel"), value: false }, { label: t("file.save"), value: true, primary: true }]);
  return ok && (await save()) ? doc.path : null;
}

async function pasteImage(file: Blob, given: string): Promise<string | null> {
  const path = await needPath();
  if (!path) return null;
  const ext = given.includes(".") ? given.split(".").pop() : file.type.split("/")[1]?.replace("jpeg", "jpg").replace("svg+xml", "svg") ?? "png";
  const generic = !given || /^image\.\w+$/.test(given);
  const d = new Date(), pad = (n: number) => String(n).padStart(2, "0");
  const target = generic ? `image-${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}.${ext}` : given;
  const bytes = new Uint8Array(await file.arrayBuffer());
  let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  const rel = await guard(() => backend.saveImage(path, target, btoa(bin)));
  return rel ? fmt.imageMarkdown(rel) : null;
}

function insertImages(paths: string[], at?: number) {
  const md = paths.map((p) => fmt.imageMarkdown(doc.path ? relative(dirname(doc.path), p) : p, basename(p).replace(/\.[^.]+$/, ""))).join("\n\n");
  const pos = at ?? view.state.selection.main.from;
  view.dispatch({ changes: { from: pos, to: at === undefined ? view.state.selection.main.to : pos, insert: md }, selection: { anchor: pos + md.length }, userEvent: "input" });
  view.focus();
}

async function insertImage() {
  const p = await guard(() => backend.pick("image", t("fmt.image"), doc.path ? dirname(doc.path) : null, ["Images", backend.filters.images]));
  if (p) insertImages([p]);
}

// ───────────── Export ─────────────
async function exportAs(kind: "pdf" | "html" | "print") {
  const { exportHtml } = await import("./export");
  const stem = name().replace(/\.[^.]+$/, "");
  let target: string | null = null;
  if (kind !== "print") {
    target = (await guard(() => backend.pick("save", t(kind === "pdf" ? "file.exportPdf" : "file.exportHtml"), resolve("/", `${doc.path ? dirname(doc.path) : settings.folder ?? ""}/${stem}.${kind}`), [kind.toUpperCase(), [kind]]))) ?? null;
    if (!target) return;
    if (!target.toLowerCase().endsWith(`.${kind}`)) target += `.${kind}`;
    toast(t("note.exporting"), 60_000);
  }
  await guard(() => runExport(exportHtml, kind, stem, target));
}
async function runExport(exportHtml: typeof import("./export").exportHtml, kind: "pdf" | "html" | "print", title: string, target: string | null) {
  const html = await exportHtml(text(), title, doc.path);
  if (kind === "html") await backend.write(target!, html, { bom: false, crlf: false }, null);
  else await backend.print(html, target);
  if (target) toast(t("note.exported", target));
}

async function copyHtml() {
  const { from, to } = view.state.selection.main;
  const html = await renderDocument(from === to ? text() : view.state.sliceDoc(from, to));
  await navigator.clipboard.write([new ClipboardItem({ "text/html": new Blob([html], { type: "text/html" }), "text/plain": new Blob([html], { type: "text/plain" }) })]);
  toast(t("note.copied"));
}

// ───────────── Commandes, menus et raccourcis ─────────────
interface Command { id: string; keys?: string; run(): unknown; checked?(): boolean }
const edit = (c: (v: EditorView) => boolean) => () => { c(view); view.focus(); };
const flip = (k: "statusbar" | "focus" | "typewriter") => ({ run: () => change({ [k]: !settings[k] }), checked: () => settings[k] });
const tab = (k: "outline" | "files") => ({ run: () => change(settings.sidebar && settings.sidebarTab === k ? { sidebar: false } : { sidebar: true, sidebarTab: k }), checked: () => settings.sidebar && settings.sidebarTab === k });
const zoom = (by: number) => () => change({ fontSize: by ? settings.fontSize + by : defaults.fontSize });
/** Dans une cellule de tableau, la mise en forme s'applique au texte de la cellule. */
const wrap = (open: string, close = open) => () => {
  const cell = document.activeElement?.closest<HTMLElement>(".md-table [data-row]");
  if (cell) document.execCommand("insertText", false, open + getSelection()!.toString() + close);
  else { fmt.toggleWrap(open, close)(view); view.focus(); }
};

const commands: Command[] = [
  { id: "file.new", keys: "Ctrl+N", run: newDocument },
  { id: "file.newWindow", keys: "Ctrl+Shift+N", run: () => guard(() => backend.newWindow()) },
  { id: "file.open", keys: "Ctrl+O", run: pickFile },
  { id: "file.openFolder", keys: "Ctrl+Shift+O", run: pickFolder },
  { id: "file.save", keys: "Ctrl+S", run: () => save() },
  { id: "file.saveAs", keys: "Ctrl+Shift+S", run: () => save(true) },
  { id: "file.exportPdf", run: () => exportAs("pdf") },
  { id: "file.exportHtml", run: () => exportAs("html") },
  { id: "file.print", keys: "Ctrl+P", run: () => exportAs("print") },
  { id: "file.settings", keys: "Ctrl+,", run: openSettings },
  { id: "file.close", keys: "Ctrl+W", run: closeWindow },
  { id: "edit.undo", keys: "Ctrl+Z", run: edit(undo) },
  { id: "edit.redo", keys: "Ctrl+Y", run: edit(redo) },
  { id: "edit.cut", keys: "Ctrl+X", run: () => document.execCommand("cut") },
  { id: "edit.copy", keys: "Ctrl+C", run: () => document.execCommand("copy") },
  { id: "edit.copyHtml", keys: "Ctrl+Shift+C", run: () => guard(copyHtml) },
  { id: "edit.selectAll", keys: "Ctrl+A", run: edit(selectAll) },
  { id: "edit.find", keys: "Ctrl+F", run: () => openSearchPanel(view) },
  { id: "edit.findNext", keys: "F3", run: edit(findNext) },
  { id: "edit.findPrev", keys: "Shift+F3", run: edit(findPrevious) },
  ...[1, 2, 3, 4, 5, 6].map((n) => ({ id: `par.h${n}`, keys: `Ctrl+${n}`, run: edit(fmt.setHeading(n)) })),
  { id: "par.text", keys: "Ctrl+0", run: edit(fmt.setHeading(0)) },
  { id: "par.up", run: edit(fmt.shiftHeading(1)) },
  { id: "par.down", run: edit(fmt.shiftHeading(-1)) },
  { id: "par.table", keys: "Ctrl+T", run: askTable },
  { id: "par.code", keys: "Ctrl+Shift+K", run: edit(fmt.wrapBlock("```", "```")) },
  { id: "par.math", keys: "Ctrl+Shift+M", run: edit(fmt.wrapBlock("$$", "$$")) },
  { id: "par.mermaid", run: edit(fmt.wrapBlock("```mermaid", "```")) },
  { id: "par.quote", keys: "Ctrl+Shift+Q", run: edit(fmt.toggleQuote) },
  { id: "par.ordered", keys: "Ctrl+Shift+[", run: edit(fmt.toggleList("ordered")) },
  { id: "par.bullet", keys: "Ctrl+Shift+]", run: edit(fmt.toggleList("bullet")) },
  { id: "par.task", keys: "Ctrl+Shift+X", run: edit(fmt.toggleList("task")) },
  { id: "par.footnote", run: edit(fmt.insertFootnote) },
  { id: "par.rule", run: edit(fmt.insertRule) },
  { id: "par.toc", run: edit(fmt.insertToc) },
  { id: "fmt.bold", keys: "Ctrl+B", run: wrap("**") },
  { id: "fmt.italic", keys: "Ctrl+I", run: wrap("*") },
  { id: "fmt.underline", keys: "Ctrl+U", run: wrap("<u>", "</u>") },
  { id: "fmt.strike", keys: "Alt+Shift+5", run: wrap("~~") },
  { id: "fmt.highlight", keys: "Ctrl+Shift+H", run: wrap("==") },
  { id: "fmt.code", keys: "Ctrl+Shift+`", run: wrap("`") },
  { id: "fmt.math", run: wrap("$") },
  { id: "fmt.link", keys: "Ctrl+K", run: edit(fmt.insertLink) },
  { id: "fmt.image", keys: "Ctrl+Shift+I", run: insertImage },
  { id: "fmt.clear", keys: "Ctrl+\\", run: edit(fmt.clearFormat) },
  { id: "view.sidebar", keys: "Ctrl+Shift+L", run: () => change({ sidebar: !settings.sidebar }), checked: () => settings.sidebar },
  { id: "view.outline", keys: "Ctrl+Shift+1", ...tab("outline") },
  { id: "view.files", keys: "Ctrl+Shift+3", ...tab("files") },
  { id: "view.source", keys: "Ctrl+/", run: () => { source = !source; editor.set({ source }); view.focus(); }, checked: () => source },
  { id: "view.focus", keys: "F8", ...flip("focus") },
  { id: "view.typewriter", keys: "F9", ...flip("typewriter") },
  { id: "view.statusbar", ...flip("statusbar") },
  { id: "view.fullscreen", keys: "F11", run: async () => win.setFullscreen(!(await win.isFullscreen())) },
  { id: "view.zoomIn", keys: "Ctrl+Plus", run: zoom(1) },
  { id: "view.zoomOut", keys: "Ctrl+Minus", run: zoom(-1) },
  { id: "view.zoomReset", keys: "Ctrl+Shift+9", run: zoom(0) },
  { id: "help.shortcuts", keys: "F1", run: showShortcuts },
  { id: "help.sample", run: async () => { if (await mayDiscard()) { load(lang === "fr" ? sampleFr : sampleEn, null, { bom: false, crlf: false }, null); await backend.clearDraft(); } } },
  { id: "help.about", run: () => alertBox("Feuillet", t("about.body", pkg.version)) },
];
const byId = new Map(commands.map((c) => [c.id, c]));
// Couper, copier et tout sélectionner gardent leur comportement natif dans les champs et les cellules.
const native = new Set(["edit.cut", "edit.copy", "edit.selectAll", "edit.undo", "edit.redo", "edit.findNext", "edit.findPrev"]);
const shortcuts: [Shortcut, Command][] = commands.filter((c) => c.keys && !native.has(c.id)).map((c) => [parse(c.keys!), c]);

window.addEventListener("keydown", (e) => {
  if (e.isComposing || document.querySelector("dialog")) return;
  if (e.key === "F5" || (e.ctrlKey && !e.shiftKey && e.key.toLowerCase() === "r")) { e.preventDefault(); return; }
  const hit = shortcuts.find(([s]) => matches(s, e));
  if (!hit) return;
  e.preventDefault();
  e.stopPropagation();
  void hit[1].run();
}, true);

const item = (id: string): Entry => {
  if (id === "-") return "-";
  const c = byId.get(id)!;
  return { label: t(id), hint: c.keys ? label(c.keys, lang) : "", checked: c.checked?.(), run: () => void c.run() };
};
const layout: [string, string[]][] = [
  ["menu.file", ["file.new", "file.newWindow", "-", "file.open", "file.openFolder", "RECENT", "-", "file.save", "file.saveAs", "-", "file.exportPdf", "file.exportHtml", "file.print", "-", "file.settings", "-", "file.close"]],
  ["menu.edit", ["edit.undo", "edit.redo", "-", "edit.cut", "edit.copy", "edit.copyHtml", "edit.selectAll", "-", "edit.find", "edit.findNext", "edit.findPrev"]],
  ["menu.paragraph", ["par.h1", "par.h2", "par.h3", "par.h4", "par.h5", "par.h6", "par.text", "-", "par.up", "par.down", "-", "par.table", "par.code", "par.math", "par.mermaid", "-", "par.quote", "par.ordered", "par.bullet", "par.task", "-", "par.footnote", "par.rule", "par.toc"]],
  ["menu.format", ["fmt.bold", "fmt.italic", "fmt.underline", "fmt.strike", "fmt.highlight", "fmt.code", "fmt.math", "-", "fmt.link", "fmt.image", "-", "fmt.clear"]],
  ["menu.view", ["view.sidebar", "view.outline", "view.files", "-", "view.source", "view.focus", "view.typewriter", "-", "view.statusbar", "view.fullscreen", "-", "view.zoomIn", "view.zoomOut", "view.zoomReset"]],
  ["menu.help", ["help.shortcuts", "help.sample", "-", "help.about"]],
];
const menubar = new MenuBar($("menubar"), () => layout.map(([title, ids]) => ({
  label: t(title),
  entries: ids.map((id): Entry => id !== "RECENT" ? item(id) : {
    label: t("file.recent"), disabled: !settings.recent.length,
    items: [...settings.recent.map((p) => ({ label: basename(p), hint: basename(dirname(p)), run: () => void openFile(p) })), { label: t("file.recentClear"), run: () => change({ recent: [] }) }],
  }),
})));

async function askTable() {
  const rows = el("input", { type: "number", min: "2", max: "100", value: "3" }), cols = el("input", { type: "number", min: "1", max: "30", value: "3" });
  const ok = await ask(t("par.table").replace("…", ""), [el("label", {}, t("table.rows"), rows), el("label", {}, t("table.cols"), cols)], [{ label: t("cancel"), value: false }, { label: t("insert"), value: true, primary: true }]);
  view.focus();
  if (ok) fmt.insertTable(view, Math.min(100, Math.max(2, +rows.value || 3)), Math.min(30, Math.max(1, +cols.value || 3)));
}

function showShortcuts() {
  const list = el("div", { class: "shortcuts" }, ...commands.filter((c) => c.keys).map((c) => el("div", {}, el("span", {}, t(c.id)), el("kbd", {}, label(c.keys!, lang)))));
  void alertBox(t("help.shortcuts"), list);
}

async function openSettings() {
  const select = (key: "language" | "theme" | "font", options: [string, string][]) => {
    const s = el("select", {}, ...options.map(([value, text]) => el("option", { value, selected: settings[key] === value }, text)));
    s.onchange = () => change({ [key]: s.value });
    return el("label", {}, t(`set.${key}`), s);
  };
  const range = (key: "fontSize" | "width", min: number, max: number, step: number) => {
    const s = el("input", { type: "range", min: String(min), max: String(max), step: String(step), value: String(settings[key]) });
    s.oninput = () => change({ [key]: +s.value });
    return el("label", {}, t(`set.${key}`), s);
  };
  const check = (key: "spellcheck" | "autosave") => {
    const s = el("input", { type: "checkbox", checked: settings[key] });
    s.onchange = () => change({ [key]: s.checked });
    return el("label", { class: "check" }, s, t(`set.${key}`));
  };
  await alertBox(t("file.settings").replace("…", ""),
    select("language", [["system", t("set.system")], ["fr", "Français"], ["en", "English"]]),
    select("theme", [["system", t("set.system")], ["paper", t("set.paper")], ["sepia", t("set.sepia")], ["night", t("set.night")]]),
    select("font", [["sans", t("set.sans")], ["serif", t("set.serif")], ["mono", t("set.mono")]]),
    range("fontSize", 11, 32, 1), range("width", 480, 1600, 20), check("spellcheck"), check("autosave"));
  view.focus();
}

// ───────────── Panneaux ─────────────
const sidebar = new Sidebar($("sidebar"), {
  openFile: (p) => void openFile(p),
  goTo: (h: Heading) => goTo(view, h.pos),
  pickFolder: () => void pickFolder(),
  select: (sidebarTab) => change({ sidebarTab }),
  renamed(from, to) {
    if (doc.path === from) doc.path = to;
    else if (doc.path?.startsWith(`${from}/`)) doc.path = to + doc.path.slice(from.length);
    else return;
    setDirty(doc.dirty);
    sidebar.setActive(doc.path);
  },
});

function refreshPanels() {
  if (settings.sidebar && settings.sidebarTab === "outline") sidebar.setOutline(headings(view.state), view.state.selection.main.head);
  if (settings.statusbar) {
    const all = countWords(text());
    const { from, to } = view.state.selection.main;
    const n = (x: number) => x.toLocaleString(lang);
    $("statusbar").replaceChildren(
      el("span", {}, from === to ? "" : t("status.selected", n(countWords(view.state.sliceDoc(from, to)).words))),
      el("span", { title: t("status.detail", n(all.chars), n(all.lines), n(all.minutes)) }, t("status.words", n(all.words))),
    );
  }
}

// ───────────── Réglages ─────────────
const dark = matchMedia("(prefers-color-scheme: dark)");
function apply() {
  const next = setLanguage(settings.language);
  const theme = settings.theme === "system" ? (dark.matches ? "night" : "paper") : settings.theme;
  const root = document.documentElement;
  const changed = root.dataset.theme !== theme;
  root.dataset.theme = theme;
  root.dataset.scheme = theme === "night" ? "dark" : "light";
  root.dataset.font = settings.font;
  root.style.setProperty("--font-size", `${settings.fontSize}px`);
  root.style.setProperty("--text-width", `${settings.width}px`);
  $("sidebar").hidden = !settings.sidebar;
  $("statusbar").hidden = !settings.statusbar;
  sidebar.select(settings.sidebarTab);
  sidebar.setFolder(settings.folder);
  editor.set({ focus: settings.focus, typewriter: settings.typewriter, spell: settings.spellcheck, phrases: { ...phrases() } });
  if (next !== lang || !menubar.root.dataset.ready) { lang = next; menubar.root.dataset.ready = "1"; menubar.render(); sidebar.translate(); setDirty(doc.dirty); }
  if (changed) editor.refresh();
  refreshPanels();
}
let persistTimer = 0;
function persist() {
  clearTimeout(persistTimer);
  persistTimer = window.setTimeout(() => { persistTimer = 0; void backend.saveSettings(settings).catch(console.error); }, 250);
}
function change(part: Partial<Settings>) {
  settings = merge({ ...settings, ...part });
  apply();
  persist();
}
dark.addEventListener("change", apply);

// ───────────── Démarrage ─────────────
async function boot() {
  settings = merge(await backend.loadSettings().catch(() => ({})));
  apply();
  document.head.append(el("style", {}, await backend.customCss().catch(() => "")));
  const start = await backend.startup();
  if (start.folder) setFolder(start.folder);
  if (start.draft) {
    const d = start.draft;
    let saved = "", mtime: number | null = null;
    if (d.path) try { const f = await backend.read(d.path); saved = f.text; mtime = f.mtime; } catch { /* fichier disparu */ }
    load(saved, d.path, d.format, mtime);
    view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: d.text } });
    await backend.saveDraft({ path: d.path, text: d.text, format: d.format });
    toast(t("note.recovered"), 8000);
  } else if (start.path) {
    if (!(await openHere(start.path)) && !(await backend.modified(start.path))) {
      // Chemin qui n'existe pas encore (feuillet nouveau.md) : il sera créé à l'enregistrement.
      load("", start.path, { bom: false, crlf: false }, null);
    }
  } else load("", null, { bom: false, crlf: false }, null);
  await backend.startupDone();
  await win.show();
  view.focus();
}

void win.onCloseRequested((e) => { e.preventDefault(); if (!document.querySelector("dialog")) void closeWindow(); });
void listen<Settings>("settings", (e) => {
  // Une autre fenêtre a changé les réglages.
  // Une modification locale en attente l'emporte ; dossier, panneau et modes restent propres à chaque fenêtre.
  if (persistTimer) return;
  const { folder, sidebar, sidebarTab, focus, typewriter } = settings;
  const next = merge({ ...e.payload, folder, sidebar, sidebarTab, focus, typewriter });
  if (JSON.stringify(next) === JSON.stringify(settings)) return;
  settings = next;
  apply();
});
void listen<{ paths: string[]; position: { x: number; y: number } }>("tauri://drag-drop", ({ payload }) => {
  const images = payload.paths.filter((p) => new RegExp(`\\.(${backend.filters.images.join("|")})$`, "i").test(p));
  const docs = payload.paths.filter((p) => new RegExp(`\\.(${backend.filters.markdown.join("|")})$`, "i").test(p));
  if (images.length) insertImages(images, view.posAtCoords({ x: payload.position.x / devicePixelRatio, y: payload.position.y / devicePixelRatio }) ?? undefined);
  else if (docs.length) { void openFile(docs[0]); for (const p of docs.slice(1)) void backend.newWindow({ path: p }); }
});
window.addEventListener("focus", () => void checkDisk());
// Un clic sous le texte place le curseur à la fin.
$("editor").addEventListener("mousedown", (e) => {
  if (e.target !== view.scrollDOM) return;
  e.preventDefault();
  view.dispatch({ selection: { anchor: view.state.doc.length } });
  view.focus();
});

if (import.meta.env.MODE === "e2e") Object.assign(window, { feuillet: { view, editor, doc, commands: byId, openFile, save, change, load, export: async (k: "pdf" | "html", title: string, target: string) => runExport((await import("./export")).exportHtml, k, title, target) } });

void boot().catch((e) => { console.error(e); void win.show(); toast(errorText(e), 10_000); });
