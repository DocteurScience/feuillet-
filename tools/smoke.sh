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
    sleep 3
    import -window root "$shot"
    echo "Fenêtre ouverte avec le document."
    exit 0
  fi
  kill -0 $pid 2>/dev/null || { echo "L'application s'est arrêtée."; exit 1; }
  sleep 1
done
import -window root "$shot" || true
echo "Le document n'est pas apparu."
exit 1
