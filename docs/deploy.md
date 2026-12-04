# Despliegue y backups (F6)

Todo lo de Render se hace a mano desde su dashboard (o con `render.yaml`): el
repo no toca servicios externos. Cada dato externo dice de dónde sale; lo que
no se pudo verificar está marcado **no verificado**.

## Arquitectura (P49)

Un solo servicio web de Render (Starter, `0.5c-512mb`) más Postgres (`0.1c-256mb`).
Express monta la API en `/api` y sirve la web compilada (`apps/web/dist`) desde
el mismo origen: no hay CORS ni proxy. En desarrollo Vite sigue reenviando
`/api/*` a `localhost:3000` (P41).

- Build: `bun install --frozen-lockfile && bun run build` (`prisma generate` +
  build de la web, que incluye el service worker).
- Antes de cada deploy: `bunx prisma migrate deploy && bunx prisma db seed` (el seed
  siembra los 12 productos de `REQUIREMENTS.MD` §4 y los 10 de menudeo de §7, cada grupo solo si no tiene
  ningún producto; pre-deploy de Render; si
  falla, el deploy falla y sigue la versión anterior; doc de Render, Deploys).
- Arranque: `node_modules/.bin/tsx apps/api/src/index.ts` (P50).
- Versiones: `.node-version` = 24.22.1 (default actual de Render según su doc),
  `.bun-version` = 1.3.13 (la del lockfile).
- Probado en una copia limpia del árbol con Node 24.22.1: build, `migrate deploy`
  en BD vacía, arranque y flujo de primer uso; tests de API (213) y web (98) en
  verde en Node 24.22.1. **No probado en Render.**

## Variables de entorno (en el dashboard, nunca en el repo)

| Variable | Origen |
|---|---|
| `DATABASE_URL` | `render.yaml`: `fromDatabase` (URL interna). **No verificado**: si la conexión interna del adaptador `pg` exige SSL. Si falla al primer arranque, es lo primero a revisar |
| `JWT_SECRET` | generada por Render (`generateValue`). Cambiarla cierra todas las sesiones |
| `SETUP_CODE` | la escribe el dueño del servicio al crearlo (`sync: false`) |
| `SETUP_CODE_MENUDEO` | código de activación de la cuenta de menudeo (`sync: false`); largo y aleatorio |
| `PORT` | la pone Render |

## Primer deploy (checklist)

Solo ejecuta quien administra Render (el desarrollador).

1. Región `oregon` y Postgres sin acceso externo (`ipAllowList: []`) ya están en `render.yaml` (P57, P58).
2. Crear el Blueprint desde `render.yaml`, enlazando la rama `master` (con `autoDeployTrigger: commit`
   cada push a esa rama despliega y corre las migraciones sobre la BD real, P60) (o crear a mano el Postgres 17 y el
   web service con los mismos valores). Escribir `SETUP_CODE`.
3. Esperar a que el deploy termine; `GET /api/health` responde `{"ok":true}`.
4. **Crear la cuenta de inmediato** (§8: quien tenga el código y llegue antes
   que el dueño reclama la cuenta; la URL `*.onrender.com` es pública): abrir la
   URL, pantalla de primer uso, código + usuario + contraseña larga. Confirmar
   con `GET /api/auth/status` → `{"configured":true}`.
5. Opcional: borrar `SETUP_CODE` del dashboard (con la cuenta creada, `setup`
   ya responde 409 siempre).
6. Confirmar que están los 12 productos (los sembró el pre-deploy) y que el dueño
   ajusta precios y stock iniciales desde la app (precios del seed = lista del
   dueño; varían).
7. Probar el WhatsApp con el teléfono real del dueño. Verificado (2026-11-19, con
   un celular real): `wa.me/52<10 dígitos>` abre el chat, no hace falta `521` (P10).
8. Instalar la PWA en la computadora de la carnicería (Chrome/Edge: ícono de
   instalar en la barra de direcciones) y abrirla sin conexión: debe abrir y
   mostrar "No se pudo conectar con el servidor" con Reintentar.

## Cuenta de menudeo (P61 a P74, `docs/plan-menudeo.md`)

1. En el dashboard de Render > servicio > Environment, **añadir a mano**
   `SETUP_CODE_MENUDEO` (p. ej. `openssl rand -hex 24`). Al actualizar un
   Blueprint ya creado, Render ignora las variables `sync: false` nuevas
   (render.com/docs/blueprint-spec, "Prompting for secret values", leído
   2026-12-03). El código es lo único que protege el alta: no hay límite de
   intentos.
2. Tras el deploy, **crear la cuenta de inmediato**: abrir la app sin sesión >
   "Tengo un código de activación" > código + usuario (distinto al del otro
   perfil) + contraseña larga.
3. Confirmar que están los 10 productos con stock 0 y que `GET /api/auth/status`
   responde `"canSetup":false`.
4. Una vez que existen productos de menudeo, **volver a una versión anterior del
   código no es seguro**: no conoce las categorías nuevas.

## PWA (P51 a P53)

- `vite-plugin-pwa` 2.0.0, `registerType: 'prompt'`: una versión nueva muestra
  el aviso "Hay una versión nueva de la app" con **Actualizar** / **Después**; no
  recarga sola.
- Precache: solo el shell (JS, CSS, HTML, woff2, íconos; 14 archivos, 494 KiB).
  No se precachean los TTF y el logo del PDF ni pdfmake.
- `/api/*` nunca sale de la caché del service worker. Sin conexión no hay datos
  nuevos: lo que nunca cargó muestra el error con Reintentar; lo ya cargado se
  conserva con un aviso (`networkMode: 'always'`, P87).
- El celular hace lo mismo que la PC (`docs/plan-movil.md`); no hay modo que elegir.
- Íconos: `icon-192.png` y `icon-512.png` los entregó el usuario (`src/192x192x.png`, `src/512x512.png`), con `purpose: any`
  (tienen esquinas redondeadas ya dibujadas y fondo gris claro fuera de ellas, así que no se declaran `maskable`).
- Express manda los archivos con hash (`/assets/*`) con `immutable` y el resto
  (`sw.js`, `index.html`, manifest) con revalidación.

## Backup semanal (decidido en `REQUIREMENTS.MD` §3.3)

Domingos 7:00 pm. Retención de 1 mes. La restauración la hace el desarrollador.
Los exports de Render caducan a los 7 días, así que se descarga el mismo día.

1. Dashboard de Render > la base de datos > **Recovery** > **Create export**
   (no se puede crear otro mientras uno está en curso).
2. Cuando termine, descargar el `.dir.tar.gz` (nombre con la fecha de creación,
   p. ej. `2026-11-22T19_00Z.dir.tar.gz`).
3. Subirlo al Google Drive privado. Borrar los de más de 1 mes (aprox. 5
   copias a la vez).
4. Alternativa si el export falla (requiere añadir tu IP al `ipAllowList` de la base, ver abajo): `pg_dump` desde la máquina (herramientas de
   Postgres **17**, la versión de la BD). Con Docker, sin instalar nada:

   ```bash
   docker run --rm -v "$PWD:/b" postgres:17 pg_dump \
     --dbname='<EXTERNAL_DATABASE_URL>' -n public --no-owner \
     --format=directory --jobs=4 --compress=0 -f /b/don-pancho.dump
   ```

Además, Render guarda recuperación a un punto en el tiempo de **3 días** en
workspace Hobby (doc de Render): sirve para un error reciente, no sustituye la
copia de 1 mes.

## Restauración (la hace el desarrollador)

**Solo sobre una base vacía** (o sabiendo que `--clean` borra los objetos
existentes). Para un error de datos reciente usar la recuperación a un punto en
el tiempo de Render, que crea una instancia nueva.

```bash
tar -zxvf 2026-11-22T19_00Z.dir.tar.gz        # crea una carpeta con el nombre de la base
docker run --rm -v "$PWD:/b" postgres:17 pg_restore \
  --dbname='<EXTERNAL_DATABASE_URL>' --verbose --clean --if-exists \
  --no-owner --no-privileges --format=directory /b/<carpeta-extraida>
```

Los comandos son los de la doc de Render (Postgres Recovery and Backups). Probado
**localmente** con `postgres:17` en Docker (la doc de Render no incluye las
herramientas): `pg_dump` en formato directorio y `pg_restore` a una base vacía y
con `--clean --if-exists`; los conteos de filas (productos, usuario, migraciones)
coinciden. Sin `--clean`, `pg_restore` reporta un único error inofensivo:
`schema "public" already exists`. **No probado con un export real de Render**
(la base real aún no existe): hacer una restauración de prueba a una base
temporal en el primer domingo.

## Si se olvida la contraseña

`bun run auth:reset -- --perfil=principal|menudeo --yes` con `DATABASE_URL` apuntando a la URL **externa** de la BD
(§3.1 del plan). La base no acepta conexiones externas (`ipAllowList: []`): antes,
añadir tu IP en el dashboard de Render (Info > Access Control) y quitarla después.
**No verificado**: el nombre exacto de esa sección del dashboard. Borra solo la cuenta de ese perfil. Después abrir la web y crearla de nuevo
con su código (`SETUP_CODE` o `SETUP_CODE_MENUDEO`; si la otra cuenta existe,
con el botón "Tengo un código de activación").
