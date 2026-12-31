// Raccourcis indépendants de la disposition du clavier.
// Les lettres suivent le caractère (AZERTY compris) ; chiffres et crochets suivent la touche physique,
// car sur un clavier français « 1 » ou « [ » demandent Maj ou AltGr.
export interface Shortcut { ctrl: boolean; shift: boolean; alt: boolean; key: string }

export function parse(s: string): Shortcut {
  const parts = s.split("+").filter(Boolean);
  return { ctrl: parts.includes("Ctrl"), shift: parts.includes("Shift"), alt: parts.includes("Alt"), key: parts[parts.length - 1] };
}

type KeyEvent = Pick<KeyboardEvent, "key" | "code" | "ctrlKey" | "metaKey" | "shiftKey" | "altKey">;
export function matches(sc: Shortcut, e: KeyEvent): boolean {
  if ((e.ctrlKey || e.metaKey) !== sc.ctrl || e.altKey !== sc.alt) return false;
  const k = sc.key;
  // Symboles : Maj peut être nécessaire pour les obtenir, on ne la regarde pas.
  if (k === "/") return e.key === "/" || e.code === "NumpadDivide";
  if (k === "Plus") return e.key === "+" || (e.key === "=" && !e.shiftKey);
  if (k === "Minus") return e.key === "-" && !e.code.startsWith("Digit");
  if (e.shiftKey !== sc.shift) return false;
  if (/^\d$/.test(k)) return e.code === `Digit${k}` || (e.code === `Numpad${k}` && !sc.shift);
  if (k === "[") return e.code === "BracketLeft";
  if (k === "]") return e.code === "BracketRight";
  if (k === "`") return e.code === "Backquote";
  return e.key.toLowerCase() === k.toLowerCase();
}

export function label(s: string, lang: string): string {
  const names: Record<string, string> = lang === "fr" ? { Shift: "Maj", Delete: "Suppr", Plus: "+", Minus: "-" } : { Plus: "+", Minus: "-" };
  return s.split("+").map((p) => names[p] ?? p).join("+");
}
