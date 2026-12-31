#!/usr/bin/env bash
# Installe l'application déjà compilée sous le préfixe donné (partagé par le Flatpak et le Snap).
set -eu
prefix=$1
id=io.github.DocteurScience.Feuillet
install -Dm755 src-tauri/target/release/feuillet "$prefix/bin/feuillet"
install -Dm644 "data/$id.desktop" "$prefix/share/applications/$id.desktop"
install -Dm644 "data/$id.metainfo.xml" "$prefix/share/metainfo/$id.metainfo.xml"
install -Dm644 "data/$id.svg" "$prefix/share/icons/hicolor/scalable/apps/$id.svg"
for size in 256 512; do
  install -Dm644 "data/$id-$size.png" "$prefix/share/icons/hicolor/${size}x$size/apps/$id.png"
done
