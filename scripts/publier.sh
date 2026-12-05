#!/usr/bin/env bash
# Publie Sablio sur https://sablio.manastria.fr/ (hébergement Infomaniak).
#
#   scripts/publier.sh --essai   # montre ce qui serait envoyé ou supprimé
#   scripts/publier.sh           # publie
#
# Il faut rclone avec le partage « infomaniak-web » (SFTP). Les tests passent
# d'abord ; le site est assemblé dans dist/web (sans les fichiers d'Electron),
# puis synchronisé. Les fichiers d'Infomaniak (.user.ini, page de maintenance)
# restent en place.
set -euo pipefail
cd "$(dirname "$0")/.."

# Sablio est un dossier du site manastria.fr, que le .htaccess de la racine sert
# sous le nom sablio.manastria.fr (voir ../sio-accueil). Ne rien viser plus large.
DISTANT="infomaniak-web:sites/manastria.fr/sablio"
SORTIE="dist/web"

npm test --silent

[ -f src/vendor/sqlite/sqlite3.wasm ] || { echo "SQLite manque : lancez npm install." >&2; exit 1; }

rm -rf "$SORTIE"
mkdir -p "$SORTIE"
# Tout src/ sauf le processus principal, le pont d’Electron, le client
# École Directe (inutilisable depuis le navigateur) et l’icône Windows.
tar -C src --exclude=./main.js --exclude=./main-ecole-directe.js --exclude=./preload.js --exclude=./ecole-directe.js --exclude=./icones/sablio.ico -cf - . | tar -C "$SORTIE" -xf -
cp web/.htaccess "$SORTIE/.htaccess"
cp web/robots.txt "$SORTIE/robots.txt"
# Plan du site pour les moteurs de recherche : l'application et le guide,
# datés par le dernier commit qui les touche.
date_page() { git log -1 --format=%cs -- "$@"; }
cat > "$SORTIE/sitemap.xml" <<XML
<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
  <url><loc>https://sablio.manastria.fr/</loc><lastmod>$(date_page src/index.html src/app src/style.css)</lastmod></url>
  <url><loc>https://sablio.manastria.fr/guide/</loc><lastmod>$(date_page src/guide)</lastmod></url>
</urlset>
XML

OPTIONS=(--exclude "/.user.ini" --exclude "/.infomaniak-maintenance.html" --checksum --verbose)
if [ "${1:-}" = "--essai" ]; then
  rclone sync "$SORTIE" "$DISTANT" "${OPTIONS[@]}" --dry-run
else
  rclone sync "$SORTIE" "$DISTANT" "${OPTIONS[@]}"
  echo "Publié sur https://sablio.manastria.fr/"
  # Le tag « web » suit ce qui est en ligne (voir npm run etat). Seulement si
  # ce qui a été envoyé est commité : sinon il mentirait.
  if [ -z "$(git status --porcelain -- src web)" ]; then
    git tag -f -a web -m "Site publié le $(date '+%d/%m/%Y %H:%M')" HEAD >/dev/null
    echo "Tag « web » déplacé sur $(git log -1 --format='%h %s'). Pour GitHub : git push -f origin web"
  else
    echo "Attention : src/ ou web/ contient des modifications non commitées ; tag « web » laissé en place." >&2
  fi
fi
