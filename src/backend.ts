// Appels vers la partie Rust (src-tauri/src). C'est le seul fichier qui la connaît.
import { invoke } from "@tauri-apps/api/core";
import type { Settings } from "./settings";

export interface Format { bom: boolean; crlf: boolean }
export interface Doc { path: string; text: string; format: Format; mtime: number }
export interface Entry { name: string; path: string; dir: boolean }
export interface Draft { path: string | null; text: string; format: Format }

const markdown = ["md", "markdown", "mdown", "mkd", "mkdn", "txt"];
const images = ["png", "jpg", "jpeg", "gif", "webp", "svg", "avif", "bmp"];
type Filter = [string, string[]];

export const backend = {
  startup: () => invoke<{ path: string | null; folder: string | null; draft: Draft | null }>("startup"),
  startupDone: () => invoke<void>("startup_done"),
  newWindow: (o: { path?: string; folder?: string } = {}) => invoke<void>("new_window", o),
  read: (path: string) => invoke<Doc>("read_document", { path }),
  write: (path: string, text: string, format: Format, expected: number | null) => invoke<number>("write_document", { path, text, format, expected }),
  modified: (path: string) => invoke<number>("modified", { path }),
  list: (path: string) => invoke<Entry[]>("list_dir", { path }),
  create: (parent: string, name: string, dir: boolean) => invoke<string>("create_entry", { parent, name, dir }),
  rename: (path: string, name: string) => invoke<string>("rename_entry", { path, name }),
  trash: (path: string) => invoke<void>("trash_entry", { path }),
  saveImage: (document: string, name: string, data: string) => invoke<string>("save_image", { document, name, data }),
  imageData: (path: string) => invoke<string>("image_data", { path }),
  loadSettings: () => invoke<Partial<Settings>>("load_settings"),
  saveSettings: (settings: Settings) => invoke<void>("save_settings", { settings }),
  customCss: () => invoke<string>("custom_css"),
  saveDraft: (draft: Draft) => invoke<void>("save_draft", { draft }),
  clearDraft: () => invoke<void>("clear_draft"),
  openExternal: (target: string) => invoke<void>("open_external", { target }),
  print: (html: string, pdf: string | null) => invoke<void>("print_html", { html, pdf }),
  pick: (mode: "open" | "folder" | "save" | "image", title: string, suggested?: string | null, filter?: Filter) =>
    invoke<string | null>("pick", { mode, title, suggested: suggested ?? null, filter: filter ?? null }),
  filters: { markdown, images },
};
