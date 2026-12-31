# Organisation du code

**Rust (`src-tauri/src/`)** : tout ce qui touche au système.

- `lib.rs` : fenêtres, démarrage, protocole `docimg:` qui sert les images locales
- `files.rs` : lecture et écriture des documents, arborescence, images
- `state.rs` : réglages et brouillons de secours
- `desktop.rs` : sélecteurs de fichiers, liens, impression et PDF

**TypeScript (`src/`)** : l'interface.

- `main.ts` : état du document, commandes, menus, réglages
- `backend.ts` : le seul fichier qui appelle le Rust
- `editor/syntax.ts` : ajouts à la grammaire Markdown (formules, surlignage, notes, en-tête)
- `editor/inline.ts` : mise en forme au fil du texte, sur la partie visible
- `editor/blocks.ts` : blocs rendus en entier (tableaux, formules, diagrammes)
- `editor/table.ts`, `editor/tableWidget.ts` : tableaux
- `editor/format.ts` : commandes de mise en forme
- `editor/render.ts`, `export.ts` : Markdown vers HTML
- `ui/` : menus, panneau latéral, boîtes de dialogue

## Ajouter une fonction

1. Une commande : une ligne dans `commands` (`main.ts`), son libellé dans `i18n.ts`, sa place dans `layout`. Le raccourci et l'aide en découlent.
2. Une syntaxe : un analyseur dans `syntax.ts`, son affichage dans `inline.ts` ou `blocks.ts`, son export dans `render.ts`.
3. Un accès au système : une fonction `#[tauri::command]` en Rust, déclarée dans `lib.rs` et appelée depuis `backend.ts`.

## À savoir

- Les raccourcis à chiffre suivent la touche physique, pour marcher en AZERTY (`keys.ts`).
- Le HTML d'un document passe toujours par DOMPurify, et la CSP interdit tout script extérieur.
- Le PDF est produit dans une vue WebKit séparée, sans script.
- Le numéro de version est dans `package.json`, `src-tauri/Cargo.toml`, `snap/snapcraft.yaml` et la fiche `data/*.metainfo.xml`.
