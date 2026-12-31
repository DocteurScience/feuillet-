// Textes de l'interface. Ajouter une langue : une colonne de plus.
const table: Record<string, [fr: string, en: string]> = {
  "menu.file": ["Fichier", "File"], "menu.edit": ["Édition", "Edit"], "menu.paragraph": ["Paragraphe", "Paragraph"],
  "menu.format": ["Format", "Format"], "menu.view": ["Affichage", "View"], "menu.help": ["Aide", "Help"],
  "file.new": ["Nouveau", "New"], "file.newWindow": ["Nouvelle fenêtre", "New Window"], "file.open": ["Ouvrir…", "Open…"],
  "file.openFolder": ["Ouvrir un dossier…", "Open Folder…"], "file.recent": ["Récents", "Open Recent"], "file.recentClear": ["Effacer la liste", "Clear List"],
  "file.save": ["Enregistrer", "Save"], "file.saveAs": ["Enregistrer sous…", "Save As…"],
  "file.exportPdf": ["Exporter en PDF…", "Export as PDF…"], "file.exportHtml": ["Exporter en HTML…", "Export as HTML…"],
  "file.print": ["Imprimer…", "Print…"], "file.settings": ["Préférences…", "Preferences…"], "file.close": ["Fermer", "Close"],
  "edit.undo": ["Annuler", "Undo"], "edit.redo": ["Rétablir", "Redo"], "edit.cut": ["Couper", "Cut"], "edit.copy": ["Copier", "Copy"],
  "edit.copyHtml": ["Copier en HTML", "Copy as HTML"], "edit.selectAll": ["Tout sélectionner", "Select All"],
  "edit.find": ["Rechercher et remplacer…", "Find and Replace…"], "edit.findNext": ["Occurrence suivante", "Find Next"], "edit.findPrev": ["Occurrence précédente", "Find Previous"],
  "par.h1": ["Titre 1", "Heading 1"], "par.h2": ["Titre 2", "Heading 2"], "par.h3": ["Titre 3", "Heading 3"], "par.h4": ["Titre 4", "Heading 4"],
  "par.h5": ["Titre 5", "Heading 5"], "par.h6": ["Titre 6", "Heading 6"], "par.text": ["Paragraphe", "Paragraph"],
  "par.up": ["Augmenter le niveau de titre", "Increase Heading Level"], "par.down": ["Diminuer le niveau de titre", "Decrease Heading Level"],
  "par.table": ["Tableau…", "Table…"], "par.code": ["Bloc de code", "Code Block"], "par.math": ["Bloc de formule", "Math Block"], "par.mermaid": ["Diagramme Mermaid", "Mermaid Diagram"],
  "par.quote": ["Citation", "Quote"], "par.ordered": ["Liste numérotée", "Ordered List"], "par.bullet": ["Liste à puces", "Bullet List"], "par.task": ["Liste de tâches", "Task List"],
  "par.footnote": ["Note de bas de page", "Footnote"], "par.rule": ["Trait horizontal", "Horizontal Rule"], "par.toc": ["Table des matières", "Table of Contents"],
  "fmt.bold": ["Gras", "Bold"], "fmt.italic": ["Italique", "Italic"], "fmt.underline": ["Souligné", "Underline"], "fmt.strike": ["Barré", "Strikethrough"],
  "fmt.highlight": ["Surligné", "Highlight"], "fmt.code": ["Code", "Code"], "fmt.math": ["Formule", "Inline Math"], "fmt.link": ["Lien", "Link"], "fmt.image": ["Image…", "Image…"],
  "fmt.clear": ["Effacer la mise en forme", "Clear Format"],
  "view.sidebar": ["Panneau latéral", "Sidebar"], "view.outline": ["Plan", "Outline"], "view.files": ["Fichiers", "Files"],
  "view.source": ["Mode code source", "Source Code Mode"], "view.focus": ["Mode concentration", "Focus Mode"], "view.typewriter": ["Mode machine à écrire", "Typewriter Mode"],
  "view.statusbar": ["Barre d'état", "Status Bar"], "view.fullscreen": ["Plein écran", "Full Screen"], "view.zoomIn": ["Agrandir le texte", "Zoom In"], "view.zoomOut": ["Réduire le texte", "Zoom Out"], "view.zoomReset": ["Taille normale", "Actual Size"],
  "help.shortcuts": ["Raccourcis clavier", "Keyboard Shortcuts"], "help.sample": ["Exemple de document", "Sample Document"], "help.about": ["À propos de Feuillet", "About Feuillet"],
  "untitled": ["Sans titre", "Untitled"], "copy": ["Copier", "Copy"], "ok": ["OK", "OK"], "cancel": ["Annuler", "Cancel"], "close": ["Fermer", "Close"], "insert": ["Insérer", "Insert"], "delete": ["Mettre à la corbeille", "Move to Trash"],
  "image.missing": ["Image introuvable", "Image not found"], "image.saveFirst": ["Enregistre d'abord le document : l'image sera placée dans un dossier « assets » à côté de lui.", "Save the document first: the image goes into an “assets” folder next to it."],
  "toc.empty": ["La table des matières apparaîtra ici.", "The table of contents will appear here."],
  "outline.empty": ["Aucun titre pour l'instant.", "No headings yet."], "files.empty": ["Aucun fichier Markdown ici.", "No Markdown files here."], "files.none": ["Aucun dossier ouvert.", "No folder open."],
  "files.new": ["Nouveau fichier", "New File"], "files.newFolder": ["Nouveau dossier", "New Folder"], "files.rename": ["Renommer", "Rename"], "files.newWindow": ["Ouvrir dans une nouvelle fenêtre", "Open in New Window"], "files.name": ["Nom", "Name"],
  "files.trash": ["Mettre « {0} » à la corbeille ?", "Move “{0}” to the trash?"],
  "status.words": ["{0} mots", "{0} words"], "status.selected": ["{0} mots sélectionnés", "{0} words selected"], "status.detail": ["{0} caractères · {1} lignes · {2} min de lecture", "{0} characters · {1} lines · {2} min read"],
  "ask.unsaved": ["Enregistrer les modifications de « {0} » ?", "Save changes to “{0}”?"], "ask.unsavedBody": ["Sinon, elles seront perdues.", "Otherwise they will be lost."], "ask.dont": ["Ne pas enregistrer", "Don't Save"],
  "ask.conflict": ["« {0} » a été modifié par un autre programme.", "“{0}” was changed by another program."], "ask.conflictBody": ["Quelle version garder ?", "Which version do you want to keep?"], "ask.reload": ["Recharger depuis le disque", "Reload From Disk"], "ask.overwrite": ["Garder la mienne", "Keep Mine"],
  "note.recovered": ["Document récupéré après un arrêt inattendu. Pense à l'enregistrer.", "Document recovered after an unexpected stop. Remember to save it."],
  "note.exported": ["Exporté : {0}", "Exported: {0}"], "note.exporting": ["Export en cours…", "Exporting…"], "note.reloaded": ["Document rechargé : il a changé sur le disque.", "Document reloaded: it changed on disk."], "note.deleted": ["Le fichier n'existe plus sur le disque.", "The file no longer exists on disk."], "note.copied": ["HTML copié.", "HTML copied."],
  "error": ["Une erreur est survenue", "Something went wrong"], "error.encoding": ["Ce fichier n'est pas en UTF-8. Il n'a pas été ouvert, pour ne pas l'abîmer.", "This file is not UTF-8. It was not opened, to avoid damaging it."],
  "error.toolarge": ["Ce fichier est trop volumineux (plus de 50 Mo).", "This file is too large (over 50 MB)."], "error.notfile": ["Ce n'est pas un fichier.", "This is not a file."], "error.badname": ["Ce nom n'est pas valable.", "This name is not valid."], "error.exists": ["Ce nom est déjà pris.", "This name is already taken."],
  "error.notfound": ["Fichier introuvable.", "File not found."], "error.executable": ["Ce lien mène à un programme : il n'a pas été ouvert.", "This link points to a program: it was not opened."], "error.notimage": ["Ce fichier n'est pas une image reconnue.", "This file is not a supported image."],
  "table.rows": ["Lignes", "Rows"], "table.cols": ["Colonnes", "Columns"],
  "table.rowAbove": ["Ligne au-dessus", "Row Above"], "table.rowBelow": ["Ligne au-dessous", "Row Below"], "table.rowDelete": ["Supprimer la ligne", "Delete Row"], "table.colLeft": ["Colonne à gauche", "Column Left"], "table.colRight": ["Colonne à droite", "Column Right"], "table.colDelete": ["Supprimer la colonne", "Delete Column"],
  "table.alignLeft": ["Aligner à gauche", "Align Left"], "table.alignCenter": ["Centrer", "Align Center"], "table.alignRight": ["Aligner à droite", "Align Right"],
  "set.language": ["Langue", "Language"], "set.system": ["Comme le système", "Same as system"], "set.theme": ["Thème", "Theme"], "set.paper": ["Papier", "Paper"], "set.sepia": ["Sépia", "Sepia"], "set.night": ["Nuit", "Night"],
  "set.font": ["Police", "Font"], "set.serif": ["Avec empattements", "Serif"], "set.sans": ["Sans empattements", "Sans serif"], "set.mono": ["Chasse fixe", "Monospace"], "set.fontSize": ["Taille du texte", "Text Size"], "set.width": ["Largeur du texte", "Text Width"],
  "set.spellcheck": ["Vérifier l'orthographe", "Check spelling"], "set.autosave": ["Enregistrer automatiquement", "Save automatically"],
  "about.body": ["Éditeur Markdown pour Linux. Version {0}.", "Markdown editor for Linux. Version {0}."],
};

let column = 0;
export type Lang = "fr" | "en";
export function setLanguage(choice: "system" | Lang): Lang {
  const lang: Lang = choice === "system" ? (navigator.language.toLowerCase().startsWith("fr") ? "fr" : "en") : choice;
  column = lang === "fr" ? 0 : 1;
  document.documentElement.lang = lang;
  return lang;
}
export function t(key: string, ...args: (string | number)[]): string {
  const s = table[key]?.[column] ?? key;
  return s.replace(/\{(\d)\}/g, (_, i) => String(args[+i] ?? ""));
}
export const errorText = (e: unknown) => {
  const key = `error.${String(e)}`;
  return table[key] ? t(key) : `${t("error")} : ${e instanceof Error ? e.message : String(e)}`;
};

/** Libellés du panneau de recherche de CodeMirror. */
export const phrases = (): Record<string, string> => column ? {} : {
  Find: "Rechercher", Replace: "Remplacer par", next: "suivant", previous: "précédent", all: "tout", "match case": "casse", regexp: "expression", "by word": "mot entier",
  replace: "remplacer", "replace all": "tout remplacer", close: "fermer", "current match": "occurrence actuelle", "replaced $ matches": "$ remplacements", "replaced match on line $": "remplacé ligne $", "on line": "ligne",
};
