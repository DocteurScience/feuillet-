// Barre de menus et menus contextuels, au clavier comme à la souris.
import { el } from "./dialogs";

export interface Item { label: string; hint?: string; checked?: boolean; disabled?: boolean; run?: () => void; items?: Item[] }
export type Entry = Item | "-";

function build(entries: Entry[], close: () => void): HTMLElement {
  const menu = el("div", { class: "menu" });
  menu.setAttribute("role", "menu");
  for (const e of entries) {
    if (e === "-") { menu.append(el("hr")); continue; }
    const b = el("button", { type: "button", disabled: !!e.disabled }, el("span", { class: "check" }, e.checked ? "✓" : ""), el("span", { class: "label" }, e.label), el("span", { class: "hint" }, e.items ? "›" : e.hint ?? ""));
    b.setAttribute("role", "menuitem");
    b.onmousedown = (ev) => ev.preventDefault();
    if (e.items) {
      const sub = build(e.items as Entry[], close);
      const wrap = el("div", { class: "sub" }, b, sub);
      b.onclick = () => wrap.classList.toggle("open");
      menu.append(wrap);
    } else {
      b.onclick = () => { close(); e.run?.(); };
      menu.append(b);
    }
  }
  menu.addEventListener("mouseover", (ev) => (ev.target as HTMLElement).closest<HTMLElement>("button")?.focus({ preventScroll: true }));
  return menu;
}

function navigate(menu: HTMLElement, e: KeyboardEvent): boolean {
  const scope = (document.activeElement?.closest(".menu") as HTMLElement | null) ?? menu;
  const items = [...scope.querySelectorAll<HTMLElement>(":scope > button:not(:disabled), :scope > .sub > button")];
  const i = items.indexOf(document.activeElement as HTMLElement);
  if (e.key === "ArrowDown") items[(i + 1) % items.length]?.focus();
  else if (e.key === "ArrowUp") items[(i - 1 + items.length) % items.length]?.focus();
  else if (e.key === "ArrowRight" && items[i]?.parentElement?.classList.contains("sub")) {
    items[i].parentElement!.classList.add("open");
    items[i].parentElement!.querySelector<HTMLElement>(".menu button")?.focus();
  } else if (e.key === "ArrowLeft" && scope.parentElement?.classList.contains("sub")) {
    scope.parentElement.classList.remove("open");
    scope.parentElement.querySelector<HTMLElement>("button")?.focus();
  } else return false;
  e.preventDefault();
  return true;
}

export function contextMenu(x: number, y: number, entries: Entry[]) {
  const back = document.activeElement as HTMLElement | null;
  const close = () => { menu.remove(); window.removeEventListener("mousedown", outside, true); window.removeEventListener("keydown", key, true); window.removeEventListener("blur", close); };
  const outside = (e: MouseEvent) => { if (!menu.contains(e.target as Node)) close(); };
  const key = (e: KeyboardEvent) => {
    if (e.key === "Escape") { close(); back?.focus(); e.preventDefault(); e.stopPropagation(); } else if (navigate(menu, e)) e.stopPropagation();
  };
  const menu = build(entries, close);
  menu.classList.add("context");
  document.body.append(menu);
  menu.style.left = `${Math.min(x, innerWidth - menu.offsetWidth - 8)}px`;
  menu.style.top = `${Math.max(8, Math.min(y, innerHeight - menu.offsetHeight - 8))}px`;
  window.addEventListener("mousedown", outside, true);
  window.addEventListener("keydown", key, true);
  window.addEventListener("blur", close);
  menu.querySelector<HTMLElement>("button")?.focus();
}

export class MenuBar {
  private open = -1;
  private back: HTMLElement | null = null;
  private altOnly = false;
  constructor(readonly root: HTMLElement, private menus: () => { label: string; entries: Entry[] }[]) {
    root.setAttribute("role", "menubar");
    this.render();
    window.addEventListener("mousedown", (e) => { if (this.open >= 0 && !root.contains(e.target as Node)) this.show(-1); }, true);
    window.addEventListener("blur", () => { this.altOnly = false; this.show(-1); });
    // Alt seul ouvre le premier menu, comme dans les autres logiciels.
    window.addEventListener("keydown", (e) => { this.altOnly = e.key === "Alt" && !e.ctrlKey && !e.shiftKey; }, true);
    window.addEventListener("keyup", (e) => {
      if (e.key !== "Alt" || !this.altOnly) return;
      this.altOnly = false;
      e.preventDefault();
      this.show(this.open < 0 ? 0 : -1, true);
    }, true);
    window.addEventListener("keydown", (e) => {
      if (this.open < 0) return;
      const n = root.children.length;
      if (e.key === "Escape") this.show(-1, true);
      else if (navigate(root.children[this.open].querySelector(".menu")!, e)) { e.stopPropagation(); return; }
      else if (e.key === "ArrowRight") this.show((this.open + 1) % n, true);
      else if (e.key === "ArrowLeft") this.show((this.open + n - 1) % n, true);
      else return;
      e.preventDefault();
      e.stopPropagation();
    }, true);
  }
  render() {
    this.open = -1;
    this.root.replaceChildren(...this.menus().map(({ label }, i) => {
      const b = el("button", { type: "button", class: "top" }, label);
      b.onmousedown = (e) => { e.preventDefault(); this.show(this.open === i ? -1 : i); };
      b.onmouseenter = () => { if (this.open >= 0 && this.open !== i) this.show(i); };
      return el("div", { class: "top-wrap" }, b);
    }));
  }
  private show(i: number, focus = false) {
    if (this.open < 0 && i >= 0) this.back = document.activeElement as HTMLElement;
    for (const w of this.root.children) { w.classList.remove("open"); w.querySelector(":scope > .menu")?.remove(); }
    const was = this.open;
    this.open = i;
    if (i < 0) { if (was >= 0) this.back?.focus(); return; }
    const wrap = this.root.children[i];
    wrap.classList.add("open");
    wrap.append(build(this.menus()[i].entries, () => this.show(-1)));
    if (focus) wrap.querySelector<HTMLElement>(".menu button:not(:disabled)")?.focus();
  }
}
