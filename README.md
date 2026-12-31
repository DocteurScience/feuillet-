# Feuillet

Éditeur Markdown pour Linux, dans l'esprit de [Typora](https://typora.io) : le texte est mis en forme à l'endroit même où on l'écrit. Écrit en Rust avec [Tauri](https://tauri.app) ; la zone d'écriture repose sur [CodeMirror 6](https://codemirror.net).

Le fichier reste la source de vérité : Feuillet n'en modifie que les caractères que tu modifies, et conserve les fins de ligne.

## Installer

Les paquets sont produits par GitHub Actions (onglet *Actions*, workflows *Snap* et *Flatpak*).

```sh
flatpak install --user Feuillet-0.1.0.flatpak
sudo snap install --dangerous Feuillet-0.1.0.snap
```

## Développer

Il faut Node 22, Rust et les bibliothèques de WebKitGTK. Sur Ubuntu ou Debian :

```sh
sudo apt install libwebkit2gtk-4.1-dev libgtk-3-dev build-essential pkg-config
npm ci
npm start
```

| Commande | Effet |
| --- | --- |
| `npm start` | lance l'application avec rechargement automatique |
| `npm test` | essais unitaires de l'interface |
| `cd src-tauri && cargo test` | essais de la partie Rust |
| `npm run test:e2e` | essais sur l'application réelle (voir l'en-tête de `tests/e2e/run.mjs`) |

L'organisation du code est décrite dans [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## Personnaliser

Un fichier `custom.css` placé dans le dossier de réglages est chargé au démarrage. Les variables à redéfinir sont dans `src/styles/themes.css`. Le dossier est `~/.config/io.github.DocteurScience.Feuillet`, ou `~/.var/app/io.github.DocteurScience.Feuillet/config/io.github.DocteurScience.Feuillet` avec Flatpak.

## Licence

GPL-3.0 ou ultérieure.
