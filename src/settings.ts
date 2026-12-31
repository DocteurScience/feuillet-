export type Theme = "system" | "paper" | "sepia" | "night";
export interface Settings {
  language: "system" | "fr" | "en";
  theme: Theme;
  font: "serif" | "sans" | "mono";
  fontSize: number;
  width: number;
  sidebar: boolean;
  sidebarTab: "files" | "outline";
  statusbar: boolean;
  focus: boolean;
  typewriter: boolean;
  spellcheck: boolean;
  autosave: boolean;
  folder: string | null;
  recent: string[];
}
export const defaults: Settings = {
  language: "system", theme: "system", font: "serif", fontSize: 17, width: 700,
  sidebar: false, sidebarTab: "outline", statusbar: true, focus: false, typewriter: false,
  spellcheck: true, autosave: false, folder: null, recent: [],
};

/** Ignore les valeurs inconnues ou abîmées du fichier de réglages. */
export function merge(saved: Partial<Settings>): Settings {
  const out: Settings = { ...defaults, recent: [] };
  const choices: Partial<Record<keyof Settings, string[]>> = {
    language: ["system", "fr", "en"], theme: ["system", "paper", "sepia", "night"], font: ["serif", "sans", "mono"], sidebarTab: ["files", "outline"],
  };
  for (const key of Object.keys(defaults) as (keyof Settings)[]) {
    const v = saved?.[key];
    if (key === "recent") { if (Array.isArray(v)) out.recent = v.filter((x) => typeof x === "string").slice(0, 15); }
    else if (key === "folder") { if (typeof v === "string") out.folder = v; }
    else if (typeof v === typeof defaults[key] && (choices[key]?.includes(v as string) ?? true)) (out as unknown as Record<string, unknown>)[key] = v;
  }
  out.fontSize = Math.min(32, Math.max(11, out.fontSize));
  out.width = Math.min(1600, Math.max(480, out.width));
  return out;
}
