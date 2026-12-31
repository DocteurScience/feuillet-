// Panneau latéral : plan du document et dossier ouvert.
import { backend, type Entry } from "../backend";
import type { Heading } from "../editor/outline";
import { errorText, t } from "../i18n";
import { basename, dirname } from "../paths";
import { ask, el, prompt, toast } from "./dialogs";
import { contextMenu } from "./menu";

const ROW = 28;

export interface SidebarHost {
  openFile(path: string): void;
  goTo(h: Heading): void;
  renamed(from: string, to: string): void;
  pickFolder(): void;
  select(tab: "files" | "outline"): void;
}

export class Sidebar {
  private expanded = new Set<string>();
  private folder: string | null = null;
  private active: string | null = null;
  private outline = el("nav", { class: "outline" });
  private files = el("div", { class: "files" });
  private tabs: Record<"files" | "outline", HTMLButtonElement>;
  private generation = 0;
  private heads: Heading[] = [];
  private current = -1;
  private scrollLater: number | null = null;

  constructor(readonly root: HTMLElement, private host: SidebarHost) {
    this.tabs = { files: el("button", { type: "button" }), outline: el("button", { type: "button" }) };
    this.tabs.files.onclick = () => host.select("files");
    this.tabs.outline.onclick = () => host.select("outline");
    root.append(el("div", { class: "tabs" }, this.tabs.files, this.tabs.outline), this.files, this.outline);
    this.files.oncontextmenu = (e) => { e.preventDefault(); if (this.folder) this.menu(e, { name: "", path: this.folder, dir: true }, true); };
    this.outline.onscroll = () => this.drawOutline();
    this.translate();
  }
  translate() {
    this.tabs.files.textContent = t("view.files");
    this.tabs.outline.textContent = t("view.outline");
  }
  select(tab: "files" | "outline") {
    for (const k of ["files", "outline"] as const) this.tabs[k].classList.toggle("active", k === tab);
    this.files.hidden = tab !== "files";
    this.outline.hidden = tab !== "outline";
  }

  setOutline(heads: Heading[], pos: number) {
    const before = this.current;
    this.heads = heads;
    this.current = -1;
    heads.forEach((h, i) => { if (h.pos <= pos) this.current = i; });
    if (this.current !== before && this.current >= 0) {
      // Le titre courant reste visible dans le plan.
      const y = this.current * ROW, box = this.outline;
      if (y < box.scrollTop) box.scrollTop = y;
      else if (y + ROW > box.scrollTop + box.clientHeight) this.scrollLater = y + ROW - box.clientHeight + 8;
    }
    this.drawOutline();
  }
  /** N'affiche que les lignes visibles : un plan de plusieurs milliers de titres reste léger. */
  private drawOutline() {
    const { heads, outline } = this;
    if (!heads.length) { outline.replaceChildren(el("p", { class: "empty" }, t("outline.empty"))); return; }
    const top = heads.reduce((m, h) => Math.min(m, h.level), 6);
    const list = el("div", { class: "rows" });
    list.style.height = `${heads.length * ROW}px`;
    if (!outline.querySelector(".rows")) outline.replaceChildren(list);
    if (this.scrollLater !== null) { outline.scrollTop = this.scrollLater; this.scrollLater = null; }
    const first = Math.max(0, Math.floor(outline.scrollTop / ROW) - 5);
    const last = Math.min(heads.length, first + Math.ceil((outline.clientHeight || 600) / ROW) + 10);
    for (let i = first; i < last; i++) {
      const h = heads[i];
      const b = el("button", { type: "button", class: i === this.current ? "current" : "", title: h.text }, h.text || "…");
      b.style.top = `${i * ROW}px`;
      b.style.paddingInlineStart = `${12 + (h.level - top) * 14}px`;
      b.onclick = () => this.host.goTo(h);
      list.append(b);
    }
    outline.replaceChildren(list);
  }

  setActive(path: string | null) {
    if (path === this.active) return;
    this.active = path;
    if (path && this.folder && path.startsWith(`${this.folder}/`))
      for (let d = dirname(path); d.length > this.folder.length; d = dirname(d)) this.expanded.add(d);
    void this.refresh();
  }
  setFolder(path: string | null) {
    if (path === this.folder) return;
    this.folder = path;
    this.expanded.clear();
    void this.refresh();
  }

  async refresh() {
    const turn = ++this.generation;
    if (!this.folder) {
      const b = el("button", { type: "button", class: "open-folder" }, t("file.openFolder"));
      b.onclick = () => this.host.pickFolder();
      this.files.replaceChildren(el("p", { class: "empty" }, t("files.none")), b);
      return;
    }
    try {
      const tree = await this.level(this.folder, 0);
      if (turn !== this.generation) return;
      this.files.replaceChildren(el("div", { class: "root", title: this.folder }, basename(this.folder) || "/"), ...(tree.length ? tree : [el("p", { class: "empty" }, t("files.empty"))]));
    } catch (e) {
      if (turn === this.generation) this.files.replaceChildren(el("p", { class: "empty" }, errorText(e)));
    }
  }
  private async level(dir: string, depth: number): Promise<HTMLElement[]> {
    const out: HTMLElement[] = [];
    for (const e of await backend.list(dir)) {
      const open = e.dir && this.expanded.has(e.path);
      const b = el("button", { type: "button", class: `${e.dir ? "dir" : "file"}${e.path === this.active ? " current" : ""}`, title: e.name },
        el("span", { class: "twist" }, e.dir ? (open ? "▾" : "▸") : ""), el("span", { class: "name" }, e.name));
      b.style.paddingInlineStart = `${8 + depth * 14}px`;
      b.onclick = () => {
        if (!e.dir) return this.host.openFile(e.path);
        if (open) this.expanded.delete(e.path); else this.expanded.add(e.path);
        void this.refresh();
      };
      b.oncontextmenu = (ev) => { ev.preventDefault(); ev.stopPropagation(); this.menu(ev, e); };
      out.push(b);
      if (open) out.push(...await this.level(e.path, depth + 1).catch(() => []));
    }
    return out;
  }

  private menu(ev: MouseEvent, e: Entry, isRoot = false) {
    const parent = e.dir ? e.path : dirname(e.path);
    const attempt = async (f: () => Promise<void>) => { try { await f(); } catch (err) { toast(errorText(err)); } await this.refresh(); };
    const create = (dir: boolean) => attempt(async () => {
      const name = await prompt(t(dir ? "files.newFolder" : "files.new"), t("files.name"));
      if (!name) return;
      const path = await backend.create(parent, name, dir);
      if (e.dir) this.expanded.add(e.path);
      if (!dir) this.host.openFile(path);
    });
    contextMenu(ev.clientX, ev.clientY, [
      { label: t("files.new"), run: () => create(false) },
      { label: t("files.newFolder"), run: () => create(true) },
      ...(isRoot ? [] : [
        "-" as const,
        ...(e.dir ? [] : [{ label: t("files.newWindow"), run: () => void backend.newWindow({ path: e.path }) }]),
        { label: t("files.rename"), run: () => attempt(async () => {
          const name = await prompt(t("files.rename"), t("files.name"), e.name);
          if (name && name !== e.name) this.host.renamed(e.path, await backend.rename(e.path, name));
        }) },
        { label: t("delete"), run: () => attempt(async () => {
          if (await ask(t("files.trash", e.name), [], [{ label: t("cancel"), value: false }, { label: t("delete"), value: true, danger: true }])) await backend.trash(e.path);
        }) },
      ]),
    ]);
  }
}
