import { t } from "../i18n";

export function el<K extends keyof HTMLElementTagNameMap>(tag: K, props: Partial<HTMLElementTagNameMap[K]> & { class?: string } = {}, ...children: (Node | string)[]): HTMLElementTagNameMap[K] {
  const { class: cls, ...rest } = props;
  const node = Object.assign(document.createElement(tag), rest);
  if (cls) node.className = cls;
  node.append(...children);
  return node;
}

export interface Choice<T> { label: string; value: T; primary?: boolean; danger?: boolean }

/** Boîte de dialogue ; Échap renvoie null. `content` peut contenir des champs. */
export function ask<T>(title: string, content: (Node | string)[], choices: Choice<T>[]): Promise<T | null> {
  return new Promise((resolve) => {
    let result: T | null = null;
    const dialog = el("dialog", { class: "dialog" });
    const buttons = choices.map((c) => {
      const b = el("button", { type: c.primary ? "submit" : "button", class: c.primary ? "primary" : c.danger ? "danger" : "" }, c.label);
      if (!c.primary) b.onclick = () => { result = c.value; dialog.close(); };
      return b;
    });
    const form = el("form", {}, el("h2", {}, title), ...content.map((c) => (typeof c === "string" ? el("p", {}, c) : c)), el("div", { class: "buttons" }, ...buttons));
    form.onsubmit = (e) => { e.preventDefault(); result = choices.find((c) => c.primary)?.value ?? null; dialog.close(); };
    dialog.append(form);
    dialog.onclose = () => { dialog.remove(); resolve(result); };
    document.body.append(dialog);
    dialog.showModal();
    (dialog.querySelector<HTMLElement>("input,select") ?? buttons[choices.findIndex((c) => c.primary)])?.focus();
    dialog.querySelector("input")?.select();
  });
}

export async function prompt(title: string, label: string, value = ""): Promise<string | null> {
  const input = el("input", { type: "text", value });
  const ok = await ask(title, [el("label", {}, label, input)], [{ label: t("cancel"), value: false }, { label: t("ok"), value: true, primary: true }]);
  return ok && input.value.trim() ? input.value.trim() : null;
}

export const alertBox = (title: string, ...content: (Node | string)[]) => ask(title, content, [{ label: t("close"), value: true, primary: true }]);

export function toast(text: string, ms = 4000) {
  document.querySelector(".toast")?.remove();
  const node = el("div", { class: "toast" }, text);
  node.setAttribute("role", "status");
  document.body.append(node);
  setTimeout(() => node.remove(), ms);
}
