#!/usr/bin/env bash
# Lance l'application installée et vérifie que l'interface a bien ouvert un document.
#   tools/smoke.sh capture.png flatpak run io.github.DocteurScience.Feuillet
# À exécuter dans une session graphique (xvfb-run suffit). Demande xdotool et imagemagick.
set -eu
shot=$1; shift
doc="$HOME/essai-feuillet.md"
printf '# Essai\n\nDu **gras** et $x^2$.\n\n| a | b |\n|---|---|\n| 1 | 2 |\n' > "$doc"
"$@" "$doc" & pid=$!
trap 'kill $pid 2>/dev/null || true' EXIT
for _ in $(seq 60); do
  # Le titre est posé par l'interface une fois le fichier lu.
  if xdotool search --name 'essai-feuillet.md — Feuillet' >/dev/null 2>&1; then
    sleep 4
    import -window root "$shot"
    # Copie réduite dans le journal, lisible sans télécharger l'artefact.
    echo "CAPTURE $(convert "$shot" -resize 50% -colors 32 png8:- | base64 -w0)"
    # Une page restée blanche n'a que quelques couleurs.
    colors=$(identify -format %k "$shot")
    echo "Fenêtre ouverte avec le document ($colors couleurs)."
    [ "$colors" -gt 60 ] || { echo "L'interface n'est pas affichée."; exit 1; }
    exit 0
  fi
  kill -0 $pid 2>/dev/null || { echo "L'application s'est arrêtée."; exit 1; }
  sleep 1
done
import -window root "$shot" || true
echo "Le document n'est pas apparu."
exit 1
