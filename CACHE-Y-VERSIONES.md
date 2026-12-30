# Caché, versiones y actualizaciones del frontend

## Por qué algunos navegadores mostraban versiones viejas

La config de Nginx activa en el VPS (copia en `zolimportados.com.conf`, raíz del repo) **no envía `Cache-Control`** para `index.html`.
Sin esa cabecera, cada navegador aplica *caché heurística*: reutiliza el HTML sin consultar al servidor durante ~10 % del tiempo transcurrido desde su `Last-Modified`.
Como ese tiempo depende de cuándo visitó cada usuario y de su navegador, unos ven la versión nueva y otros no.

Comprobado con Chrome y Edge contra un servidor con esas mismas cabeceras: al volver a una página ya visitada mostraron el HTML anterior **sin hacer ninguna petición**.
Con la config nueva, los dos revalidan y reciben el HTML nuevo.

No tiene relación con las cookies: la sesión (JWT en localStorage + cookie httpOnly) no interviene en qué HTML se muestra.

Hay también dos problemas secundarios:

- `vite build` vaciaba `dist/` mientras Nginx lo servía, así que durante el build el sitio podía devolver archivos faltantes.
- Al borrarse los JS anteriores, las pestañas abiertas podían fallar al navegar.

## Política de caché

| Recurso | Cabecera | Motivo |
|---|---|---|
| `index.html` y rutas SPA | `no-cache, must-revalidate` | Siempre se revalida. Si no cambió, recibe 304 sin cuerpo. |
| `/version.json` | `no-store` | Sirve para detectar versiones; nunca se cachea. |
| `/assets/*` (Vite, nombre con hash) | `public, max-age=31536000, immutable` | Si el contenido cambia, cambia el nombre. |
| Otros archivos de `public/` (`vite.svg`) | `no-cache` | No llevan hash. |
| Imágenes subidas (`api…/uploads`) | Sin cambios (6 meses) | El nombre lleva `Date.now()`: una imagen nueva siempre tiene otra URL. |
| API | Sin cambios | Express no envía `Last-Modified`, así que no hay caché heurística. |

## Versionado y detección

- `vite.config.js` genera la versión: `APP_VERSION`, o el hash del commit más la fecha del build. La versión se escribe en:
  - el bundle;
  - `<meta name="app-version">`;
  - `dist/version.json`.
- `src/version/useVersionCheck.js` compara la versión cargada con `/version.json` en estos momentos:
  - al abrir;
  - al volver a la pestaña;
  - al recuperar la conexión;
  - cada `VITE_VERSION_CHECK_MINUTES` minutos (5 por defecto).

  Solo corre en producción.
- `src/version/UpdatePrompt.jsx` muestra el aviso "Nueva versión disponible" con dos botones: *Actualizar* y *Más tarde*.
- `src/version/pendingWork.js` detecta el trabajo sin guardar:
  - campos editados;
  - archivos elegidos;
  - escrituras en curso por axios;
  - `usePendingWork(cond)` para casos especiales.

  Con trabajo pendiente nunca hay recarga automática, y *Actualizar* pide confirmación.
- La recarga automática solo ocurre con la pestaña oculta y sin trabajo pendiente. Como máximo hay una por versión, para evitar bucles.
- La actualización **no** borra cookies, localStorage ni sessionStorage: se mantienen la sesión, el carrito y el tema.

## Aplicar en el VPS (manual, requiere autorización)

```bash
# 0. Identificar el archivo real de este sitio (no tocar otros)
sudo nginx -T 2>/dev/null | grep -n "server_name zolimportados.com"
CONF=/etc/nginx/sites-available/zolimportados.com   # ajustar según lo anterior

# 1. Backup
sudo cp "$CONF" "$CONF.bak-$(date +%Y%m%d%H%M)"

# 2. Código nuevo
cd /var/www/proyectos-mysql/GoyitoWeb && git pull origin main

# 3. Publicar el frontend de forma consistente (también lo hace deploy.sh)
cd frontend && npm ci && cd .. && bash frontend-release.sh
curl -s https://zolimportados.com/version.json      # versión publicada (todavía con la config vieja)

# 4. Nginx: copiar la config de este sitio, validar y recargar (sin reiniciar)
sudo cp nginx/zolimportados.com.conf "$CONF"
sudo nginx -t && sudo systemctl reload nginx

# 5. Backend (solo si cambió server.js)
pm2 restart zolimportados-api

# 6. Verificar
curl -sI https://zolimportados.com/          | grep -i cache-control   # no-cache, must-revalidate
curl -sI https://zolimportados.com/tienda    | grep -i cache-control   # no-cache, must-revalidate
curl -sI https://zolimportados.com/version.json | grep -i cache-control # no-store
curl -sI "https://zolimportados.com$(curl -s https://zolimportados.com/ | grep -oE '/assets/index-[^"]+\.js')" | grep -iE "HTTP|cache-control"  # 200 + immutable
curl -sI https://zolimportados.com/assets/no-existe.js | head -1         # 404
```

> Los usuarios que ya tengan el HTML viejo en caché heurística lo van a seguir viendo hasta que venza, en general horas o pocos días.
> No hay forma de invalidarlo desde el servidor.
> A partir de esa carga, el aviso de versión y `no-cache` evitan que vuelva a pasar.

## Reversión

```bash
# Frontend: volver a la publicación anterior (dist-prev)
bash /var/www/proyectos-mysql/GoyitoWeb/frontend-release.sh --rollback

# Nginx: restaurar el backup
sudo cp "$CONF.bak-AAAAMMDDHHMM" "$CONF" && sudo nginx -t && sudo systemctl reload nginx

# Código: volver al commit anterior y republicar
git checkout <commit-anterior> && bash frontend-release.sh
```
