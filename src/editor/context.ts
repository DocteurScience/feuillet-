// État partagé par les extensions de l'éditeur.
import { Facet, StateEffect, StateField, type EditorState } from "@codemirror/state";

export interface EditorHost {
  /** Adresse affichable d'une image (chemin relatif au document, absolu ou URL). */
  imageUrl(src: string): string;
  openLink(href: string): void;
  t(key: string): string;
}
export const host = Facet.define<EditorHost, EditorHost>({ combine: (v) => v[0] });

/** Mode code source : aucune mise en forme. */
export const sourceMode = Facet.define<boolean, boolean>({ combine: (v) => v[0] ?? false });

/** Vrai tant que le bouton de la souris est enfoncé : on fige l'affichage pour éviter les sauts. */
export const setPointerDown = StateEffect.define<boolean>();
export const pointerDown = StateField.define<boolean>({
  create: () => false,
  update(v, tr) {
    for (const e of tr.effects) if (e.is(setPointerDown)) v = e.value;
    return v;
  },
});

/** Force le recalcul des décorations (thème, dossier du document…). */
export const refresh = StateEffect.define<null>();

export const touches = (state: EditorState, from: number, to: number) =>
  state.selection.ranges.some((r) => r.from <= to && r.to >= from);

export const isDark = () => document.documentElement.dataset.scheme === "dark";
