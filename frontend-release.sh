#!/bin/bash
# ============================================================
#  Publicación consistente del frontend (ZolImportados)
#
#  Uso (en el VPS, desde cualquier carpeta):
#    bash frontend-release.sh             → compila y publica
#    bash frontend-release.sh --rollback  → vuelve a la versión anterior
#
#  Qué evita:
#   - Servir un dist/ a medio compilar (antes `vite build` vaciaba dist/
#     en el lugar mientras Nginx lo servía).
#   - Que pestañas abiertas pidan un JS que ya no existe: se conservan los
#     assets de las publicaciones de los últimos KEEP_DAYS días.
#
#  No toca Nginx, PM2, la base de datos ni uploads.
# ============================================================
set -euo pipefail

FRONT="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/frontend"
LIVE="$FRONT/dist"
NEXT="$FRONT/dist-next"
PREV="$FRONT/dist-prev"
KEEP_DAYS="${KEEP_DAYS:-7}"

if [ "${1:-}" = "--rollback" ]; then
  [ -d "$PREV" ] || { echo "✗ No existe $PREV: no hay versión anterior para restaurar"; exit 1; }
  rm -rf "$FRONT/dist-rollback-tmp"
  mv "$LIVE" "$FRONT/dist-rollback-tmp"
  mv "$PREV" "$LIVE"
  mv "$FRONT/dist-rollback-tmp" "$PREV"
  echo "✓ Restaurada la versión anterior: $(cat "$LIVE/version.json" 2>/dev/null | grep '"version"' || echo 'sin version.json')"
  echo "  (Repetir --rollback vuelve a la versión que se acaba de quitar)"
  exit 0
fi

cd "$FRONT"

# 1. Versión = commit desplegado (+ id de build lo agrega vite.config.js)
COMMIT="$(git rev-parse --short HEAD 2>/dev/null || echo nogit)"
export APP_VERSION="${APP_VERSION:-$COMMIT-$(date -u +%Y%m%d%H%M%S)}"
echo "   Versión: $APP_VERSION"

# 2. Compilar FUERA de la carpeta servida
rm -rf "$NEXT"
npx vite build --outDir "$NEXT" --emptyOutDir

# 3. Verificar lo generado antes de publicar
[ -s "$NEXT/index.html" ]   || { echo "✗ Falta index.html"; exit 1; }
[ -s "$NEXT/version.json" ] || { echo "✗ Falta version.json"; exit 1; }
grep -q "\"$APP_VERSION\"" "$NEXT/version.json" || { echo "✗ version.json no coincide"; exit 1; }
for ref in $(grep -oE '/assets/[^"]+' "$NEXT/index.html" | sort -u); do
  [ -s "$NEXT$ref" ] || { echo "✗ index.html referencia $ref y no existe"; exit 1; }
done
echo "   ✓ Build verificado"

# 4. Conservar assets recientes de la versión publicada (pestañas abiertas)
if [ -d "$LIVE/assets" ]; then
  find "$LIVE/assets" -type f -mtime "-$KEEP_DAYS" -exec cp -pn {} "$NEXT/assets/" \;
fi

# 5. Publicar: dos renombres en el mismo disco (instantáneos)
rm -rf "$PREV"
[ -d "$LIVE" ] && mv "$LIVE" "$PREV"
mv "$NEXT" "$LIVE"
echo "   ✓ Publicado $APP_VERSION (anterior guardada en dist-prev)"
