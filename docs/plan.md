# Plan de implementación (BORRADOR)

Fuentes: `REQUIREMENTS.MD`, `docs/standards.md`, `prisma/schema.prisma`,
estado actual de `apps/*`. Todo lo no decidido está en **§7 PENDIENTE**: el
usuario decide, aquí solo hay opciones. Implementación siempre con `ponytail`
(mínimo código que funcione) y TDD en dinero, stock y periodos.

## 0. Estado actual (verificado en el repo, 2026-11-17)

- **F0 hecho**: Prisma 7 con `prisma.config.ts`, migraciones `init` y
  `add_user`, seed de los 12 productos, Postgres 17 en Docker, Vitest.
- **F1 hecho**: contrato aprobado (`packages/contract`, P16) más `INTERNO` (P21).
- **F2 hecho** (`apps/api`, Express 5): auth completo (`/auth/*`,
  `requireAuth` global, `bun run auth:reset`), CRUD de clientes y productos
  (con ajuste de stock y último precio), órdenes con stock (`/orders`: listar,
  ver, crear, editar con diff, cancelar) y estado de cuenta
  (`GET /customers/:id/statement`, con `rangeFor` en `statement/range.ts`). 189 tests en
  verde (unitarios + integración contra Postgres).
- **F3 hecho** (`apps/web`, 18 tests en verde con `bun run test:web`): tokens
  CSS y tema claro/oscuro, `ThemeToggle`, capa `api/` con TanStack Query,
  skeletons, `useCanEdit()` y login/primer uso. Sin PWA (F6) ni pantallas (F4).
- **F4 hecho** (`apps/web`, 62 tests en verde): clientes, productos/inventario (crear, editar, ajuste de stock), órdenes (listar con filtros, detalle, crear, editar, cancelar con confirmación en línea) y `/cuenta` (`PATCH /auth/account`). Flujo completo en PC; Móvil solo lectura (las rutas de edición redirigen a `/ordenes`). Rutas en P43. Sin PDF/WhatsApp (F5) ni PWA (F6).
- **F5 hecho** (`apps/web`, 94 tests de web en verde; la API no cambió): `/clientes/:id/estado-de-cuenta` (vista previa + selector de periodo; descargar PDF con pdfmake y botón de WhatsApp solo en PC), enlace "Estado de cuenta" en cada cliente (también en Móvil). Decisiones en P10, P13, P47 y P48. Sin PWA (F6).
- Cómo correr tests: Docker arriba (`bun run db:up`), crear una vez la BD de
  pruebas `docker compose exec db createdb -U donpancho donpancho_test` y
  `bun run test`. Los tests nunca tocan la BD de desarrollo.
- `.env` (no versionado) necesita `DATABASE_URL`, `JWT_SECRET` y `SETUP_CODE`;
  la API no arranca sin los dos primeros.

## 1. Orden de trabajo

| Fase | Contenido | Sale con |
|---|---|---|
| F0 Fundaciones | Prisma (config + migración inicial + seed), `.env`, mecanismo de tipos compartidos, runner de tests, BD de pruebas | `bun run db:migrate` y un test de ejemplo en verde |
| F1 Contrato | Rutas, entradas, salidas y errores (§3) como tipos/esquemas, **antes** de código | Contrato revisado por el usuario |
| F2 API | auth → clientes → productos → órdenes con stock → ajuste de stock | Tests de integración contra Postgres |
| F3 Web base | tokens CSS, tema claro/oscuro, fuente, capa TanStack Query, skeletons, modo PC/Móvil (`canEdit`), login | Test de "Móvil sin controles de edición" |
| F4 Web pantallas | clientes, productos/inventario, órdenes (con borrador al crear cliente desde la orden) | Flujo completo en PC; lectura en Móvil |
| F5 Estado de cuenta | periodos CDMX, PDF, botón WhatsApp | PDF por cliente y periodo |
| F6 Cierre | PWA instalable, deploy Render, procedimiento de backup semanal | App en la nube |

F2 y F3 pueden ir en paralelo (agentes) **solo después de F1** y solo si tocan
archivos distintos (`apps/api` vs `apps/web`).

## 2. F0 Fundaciones

1. Prisma: `prisma.config.ts` + `url` desde `DATABASE_URL`; migración
   inicial. Prisma está en 7.10.1: la forma de configurar `datasource`,
   generator y driver en esa versión **no verificada**; leer la doc oficial
   antes de tocar (no de memoria).
2. Seed: los 12 productos de `REQUIREMENTS.MD` §4 con stock 0.
3. Variables de entorno (api): `DATABASE_URL`, `JWT_SECRET`, `SETUP_CODE`.
   Nunca en el repo (`.env` ya ignorado). El usuario y su hash **ya no** son
   variables de entorno (P17): viven en la tabla `User` (§3.1).
4. Tipos compartidos (`packages/contract`, zod) y Vitest + Postgres en Docker: ver §7 (P1, P2).
5. Ajuste de schema pendiente de OK del usuario: el comentario de
   `Customer.phone` dice "para wa.me; formato por definir", pero ya está
   decidido: 10 dígitos sin código de país, WhatsApp Web, `+52` al armar el
   enlace. Solo cambia el comentario y la validación (10 dígitos).

## 3. F1 Contrato de la API (propuesta)

Reglas transversales:

- `Decimal` viaja como **string** (`"12.500"`), nunca `number` (evita errores
  de flotante en dinero y kg). Total de línea = `kg × unitPrice`, calculado
  **en el servidor** con aritmética decimal.
- Rutas públicas: `GET /auth/status`, `POST /auth/setup`, `POST /auth/login`.
  Todas las demás exigen `Authorization: Bearer`.
- Errores con forma única `{ code, message, details? }`.
- Fechas en ISO UTC; los periodos se calculan en CDMX (§5).
- Soft delete solo en **clientes** (P37: los productos no se borran): listados excluyen `deletedAt != null`.

| Método y ruta | Entrada | Salida |
|---|---|---|
| `GET /auth/status` | — | `{ configured: boolean }` (el front decide: pantalla de primer uso o login) |
| `POST /auth/setup` | `{ setupCode, user, password }` | `{ token }` / 403 `CODIGO_INVALIDO` / 409 `YA_CONFIGURADO` |
| `POST /auth/login` | `{ user, password }` | `{ token }` / 401 |
| `PATCH /auth/account` | `{ currentPassword, user?, newPassword? }` (al menos uno) | `{ token }` / 403 `CONTRASENA_INCORRECTA` si `currentPassword` falla (P40) |
| `GET /customers` | `?q` | `Customer[]` |
| `POST /customers` | `{ name, phone }` (phone: 10 dígitos) | `Customer` |
| `PATCH /customers/:id` | parcial | `Customer` |
| `DELETE /customers/:id` | — | 204 (soft delete) |
| `GET /products` | `?category` | `Product[]` |
| `POST /products` | `{ name, category, price }` | `Product` |
| `PATCH /products/:id` | `{ name?, category?, price? }` | `Product` |
| `POST /products/:id/stock-adjust` | `{ deltaKg, note? }` | `Product` (+ `StockMovement` `AJUSTE_MANUAL`) |
| `GET /products/:id/last-price` | — | `{ unitPrice, orderId, createdAt } \| null` |
| `GET /orders` | `?customerId&status&from&to` | `Order[]` con total |
| `GET /orders/:id` | — | `Order` con `items` y total |
| `POST /orders` | `{ customerId, concept, items[{productId,kg,unitPrice}], confirmOverstock? }` | `Order` |
| `PUT /orders/:id` | igual que POST | `Order` / 409 `ORDEN_CANCELADA` |
| `POST /orders/:id/cancel` | — | `Order` (status `CANCELADA`) |
| `GET /customers/:id/statement` | `?period=week\|fortnight\|month\|year` | `{ range, orders[], total }` |

### 3.1 Auth: usuario en BD (P17, P18)

- Modelo `User { id Int @id @default(1), username @unique, passwordHash,
  createdAt, updatedAt }`. `id` fijo en 1: la BD garantiza **un solo usuario**
  aunque dos `POST /auth/setup` lleguen a la vez (el segundo falla y responde
  409). Requiere migración nueva al empezar F2.
- `setup` compara `setupCode` con `SETUP_CODE` en tiempo constante. Con
  usuario ya creado, responde 409 siempre (no revela si el código era bueno).
- Hash `scrypt` de Node (P3), con sal por usuario, guardado en `passwordHash`.
- Reseteo (olvidó la contraseña): script del desarrollador
  (`bun run auth:reset`) que borra la fila `User`; el siguiente arranque vuelve
  a mostrar el primer uso. Corre contra la BD de Render con su URL externa.
- `PATCH /auth/account` devuelve un token nuevo y los anteriores dejan de
  valer (P20). `User` lleva `tokenVersion Int @default(0)`; el JWT incluye la
  versión y el middleware la compara con la BD. El script de reseteo borra la
  fila, así que todo token previo falla (el usuario ya no existe).

Stock insuficiente (decidido: advertir y preguntar): si algún producto
quedaría bajo 0 y no viene `confirmOverstock: true`, responde
**409** `{ code: "STOCK_INSUFICIENTE", details: [{ productId, requestedKg, availableKg }] }`.
El front muestra la advertencia y reenvía con `confirmOverstock: true` si el
usuario acepta. El stock puede quedar negativo (así lo dice el schema).

## 4. F2 Lógica de órdenes y stock (TDD)

Todo en **una transacción** (`$transaction`): orden + items + `StockMovement` +
actualización de `Product.stockKg`.

- Crear: por cada item, `StockMovement(reason ORDEN, deltaKg = -kg)`.
- Editar: diff por producto (nuevo − anterior); un movimiento
  `ORDEN_EDITADA` solo por producto con diferencia ≠ 0.
- Cancelar (final, sin reactivación): movimientos `ORDEN_CANCELADA` con `+kg` por item;
  `status = CANCELADA`. Cancelar dos veces no vuelve a sumar.
- Tests primero: total de orden, diff de edición, cancelación idempotente,
  409 con y sin `confirmOverstock`, soft delete no rompe órdenes viejas.

## 5. F5 Periodos (TDD)

Función pura `rangeFor(period, now)` en zona `America/Mexico_City`:
semana lunes–domingo; quincena 1–15 / 16–fin de mes; mes y año calendario;
"hoy" = día en que se pulsa exportar. Tests con fechas en bordes (cambio de
mes, año bisiesto, domingo 23:59 CDMX vs UTC).

## 6. F3/F4 Web

- **Tokens** (`--color-*`, `--space-*`, `--font-family: Geist Mono`,
  `--duration-*`) por `data-theme`; script de arranque en `<head>` con
  `try/catch`; un solo `ThemeToggle` (sol/luna, `aria-label` dinámico).
- **Datos**: un módulo `api/` con hooks TanStack Query (`useCustomers`,
  `useOrders`, mutaciones). Cero `fetch` en componentes. Token en
  `localStorage`; `NO_AUTENTICADO` en rutas protegidas → logout (no en `/auth/login`).
- **Skeletons**: cada pantalla con su skeleton de mismo padding/márgenes; sin
  spinners.
- **Modo PC/Móvil**: un único `useCanEdit()`; los componentes de edición no se
  renderizan si es `false`. Test: render de cada pantalla en Móvil sin
  `button` de editar/borrar/guardar.
- **Orden con cliente nuevo**: borrador de la orden se conserva al ir a crear
  cliente y se restaura con el cliente vinculado (`sessionStorage`, §7 P6).
- Estados `hover`/`:active`/focus/after en todo accionable; formularios con
  `label`.

## 7. Decisiones y pendientes

### Decidido (usuario, 2026-11-17)

| # | Decisión | Detalle |
|---|---|---|
| P1 | Tipos compartidos | Paquete `packages/contract` con esquemas `zod`; la API valida con ellos y la web infiere tipos |
| P2 | Tests | Vitest; integración de API contra Postgres en **Docker local** (Docker 28.5.1 instalado) |
| P3 | Hash de contraseña | `scrypt` de Node (sin dependencia) |
| P4 | Límite de intentos en login | **Ninguno** (riesgo asumido, ver §8) |
| P6 | Borrador de orden | `sessionStorage` (sobrevive a recargas) |
| P7 | Orden cancelada | **Final**: no se reactiva ni se edita; `PUT` sobre `CANCELADA` → 409 `ORDEN_CANCELADA` |
| P8 | Dinero | Total de **línea** = `kg × unitPrice` **truncado** a 2 decimales (sin redondear); total de orden = suma de líneas ya truncadas |
| P9 | Duraciones | Delegado al desarrollador: `--duration-fast: 100ms` (hover/`:active`/focus), `--duration-base: 180ms` (tema, paneles), curva `ease-out`; sin retrasos (`delay`) |
| P9 | Linter, hooks, CI | Linter **sí** (`oxlint`, también en api, se corre a mano); **sin hooks y sin CI** |
| P11 | Prisma 7 | Generator `prisma-client` con `output = ../apps/api/src/generated/prisma` (fuera de git); `prisma.config.ts` con `datasource.url` y `dotenv`; cliente con `@prisma/adapter-pg`. Fuente: prisma.io/docs (2026-11-17). Sin verificar: `url` en `schema.prisma`, versión exacta 7.10.1 (se comprueba en la primera migración) |
| P14 | Acento | `rgb(178 56 50)` solo para detalles de UI y hover de botones; texto negro (claro) / blanco (oscuro) |
| P15 | Filtro de fechas | `GET /orders?from&to` y `range` del estado de cuenta filtran por `createdAt`; `from` **incluido**, `to` **excluido** (el front manda el inicio del día siguiente, CDMX→UTC) |
| P16 | Contrato F1 | Aprobado 2026-11-17: `packages/contract/src/index.ts`. Añadidos: códigos `VALIDACION` (400) y `NO_ENCONTRADO` (404); `customerName`/`productName` en `order`; `GET /orders` sin `items`; estado de cuenta con `customer` y solo `ACTIVA`; kg/precios > 0; `PATCH` vacío → 400 |
| P17 | Creación del usuario | El dueño crea su usuario y contraseña en pantalla de primer uso, con código `SETUP_CODE` (env). Reemplaza "usuario y hash en variables de entorno" (REQUIREMENTS.MD actualizado) |
| P18 | Cambio y recuperación | Cambio de usuario/contraseña desde la app (`PATCH /auth/account`, pide la actual); olvido → script del desarrollador que borra el usuario y reabre el primer uso |
| P19 | Política de contraseña | Largo mínimo **4 caracteres** (usuario, 2026-11-17). Se aplica en `setup` y en `newPassword`; el login no revalida el largo. Riesgo en §8 |
| P20 | Tokens tras cambiar contraseña o resetear | Se **invalidan**: el token lleva una versión del usuario y el servidor la compara con la BD en cada petición (una lectura por petición). Cambiar contraseña/usuario o resetear incrementa la versión; el token nuevo se devuelve solo al dispositivo que cambió. Reemplaza lo decidido antes ("solo cambiar `JWT_SECRET`") para el caso de contraseña; `JWT_SECRET` sigue invalidando todo. Tras la revisión (2026-11-17): `setup` inicia `tokenVersion` en un entero aleatorio (< 2^30), porque con 0 fijo un token anterior revalidaba al borrar y recrear la cuenta (`auth:reset`) |
| P21 | Error 500 | Delegado al desarrollador (2026-11-17): `INTERNO` (500) en `errorCode`, respuesta `{ code, message }` sin detalles. Antes el 500 no cumplía `apiError` |
| P22 | JWT | HS256 con `node:crypto`, sin dependencia (elegido por el usuario, 2026-11-17). Header fijo (rechaza `alg: none`), payload `{ v }` con la versión, sin expiración |
| P30 | Escala y dígitos de entrada | Decidido por el usuario (2026-11-17, opción a): kg ≤ 7 enteros y 3 decimales; precios ≤ 8 enteros y 2 decimales; más → 400 `VALIDACION` (antes se redondeaba en silencio o daba 500). Aplica a `price`, `deltaKg` y, en órdenes, `kg` y `unitPrice` (`packages/contract`). La salida no cambia |
| P5 | PDF | Se genera en el **navegador** (razones abajo) |
| P12 | Último precio | Último `unitPrice` del producto en **cualquier** orden (no por cliente). Usa el índice `[productId, orderId]`. Ignora órdenes `CANCELADA` (decidido) |
| P37 | Borrar productos | Decidido por el usuario (2026-11-17): **no existe**. Se quitó `DELETE /products/:id`, la columna `Product.deletedAt` (migración `drop_product_deleted_at`) y la lógica de productos borrados en `/products` y `/orders`. Un producto mal creado se corrige con `PATCH`. Reemplaza el soft delete de productos de §3 y P16 |
| P31 | Respuestas de órdenes | Confirmado por el usuario (2026-11-17): `POST /orders` 201; `PUT` y `cancel` 200 con la orden. `GET /orders` ordena por `createdAt` desc, luego id desc |
| P33 | `STOCK_INSUFICIENTE.details` | Confirmado por el usuario (2026-11-17): `requestedKg` = kg **netos** que saldrían (en crear, la suma de líneas del producto; en editar, solo el aumento); `availableKg` = stock antes del cambio. Solo cuenta un producto cuyo cambio es una salida y queda < 0; stock ya negativo sin salir más no pide confirmación |
| P34 | Editar orden | Confirmado por el usuario (2026-11-17): reemplaza las líneas (ids de línea nuevos); `PUT` puede cambiar el cliente. Movimientos: crear y cancelar uno por línea; editar uno por producto con diferencia ≠ 0 |

| P43 | Rutas y navegación (F4) | Decidido por el usuario (2026-11-19, opción A): ruta de layout protegida (`AppShell`) con barra de `NavLink` (Órdenes, Clientes, Productos, Cuenta solo en PC). Rutas: `/ordenes`, `/ordenes/nueva`, `/ordenes/:id`, `/ordenes/:id/editar`, `/clientes`, `/clientes/nuevo`, `/clientes/:id/editar`, `/productos`, `/cuenta`. `/` es el selector PC/Móvil y luego va a `/ordenes`. Formularios en rutas propias, sin modales. Rutas de edición bajo `EditOnly` (redirigen en Móvil). Añadidas por el desarrollador para productos (mismo criterio que clientes): `/productos/nuevo`, `/productos/:id/editar`, `/productos/:id/stock` |
| P44 | `PATCH /auth/account` en la web | Decidido por el usuario (2026-11-19, opción A): pantalla `/cuenta` al final de F4, solo PC. `CONTRASENA_INCORRECTA` en el campo, sin logout (P40) |
| P45 | `GET /orders` sin paginar | Decidido por el usuario (2026-11-19, opción A): la web siempre manda `from` = inicio del mes actual CDMX (editable) y filtros de cliente, estado y `hasta` (`to` = inicio del día siguiente). Sin cambios en API. Una orden fuera del rango solo sale al ampliar fechas. La conversión día CDMX→UTC usa `wall`/`instant`, movidos de la API a `packages/contract/src/cdmx.ts` para compartirlos |
| P46 | Pantallas de F4 | Decidido por el usuario (2026-11-19): productos se crean y editan en la web (`PATCH`, P37); al elegir producto en la orden el precio se rellena con el último precio (P12), si no hay, con el del producto, y al enfocar el campo se selecciona todo el monto; borrar cliente y cancelar orden piden confirmación en la misma fila (sin modal ni `window.confirm`); el borrador (P6) solo aplica a orden nueva; el formulario no muestra totales (los calcula el servidor, P8). Detalle de implementación: el cliente creado con `?desdeOrden=1` se escribe en el borrador y se vuelve a `/ordenes/nueva` (en lugar de `?clienteId=N`) |
| P13 | Biblioteca de PDF | Decidido por el usuario (2026-11-19): **pdfmake 0.3.14** (MIT; `@types/pdfmake` 0.3.3), cargado con `import()` dinámico del build de navegador `pdfmake/build/pdfmake` (chunk aparte, ~289 KB gzip; el bundle principal no crece). Alternativas medidas (bundle minificado gzip): jsPDF 4.2.1 + autotable ~259 KB, pdf-lib ~512 KB (último release 2021, sin tablas). Fuente: Geist Mono Regular/Bold TTF del paquete oficial `geist` (OFL; copiados en `apps/web/src/assets/fonts/` con su licencia), verificados con los glifos `áéíóúñÁÉÍÓÚÑü¿¡$—·`. Fuentes y logo se bajan por URL (fetch de pdfmake) al exportar. Logo: `src/logo-pdf.png` reducido a 1200 px de ancho en `apps/web/src/assets/logo-pdf.png` (114 KB; el original de 542 KB no se toca) |
| P10 | Enlace de WhatsApp y teléfono inválido | Decidido por el usuario (2026-11-19): `https://wa.me/52<10 dígitos>` en pestaña nueva (`noopener noreferrer`); doc oficial (faq.whatsapp.com): `wa.me/<número>` en formato internacional, sin ceros, paréntesis ni guiones. Teléfono que no sean 10 dígitos → botón deshabilitado con aviso "Teléfono inválido: corrígelo en Clientes.". **No verificado**: qué hace WhatsApp con un número sin cuenta o inválido (el doc no lo dice) y si los móviles de México necesitan `521` en lugar de `52` (probar con un número real) |
| P47 | Pantalla del estado de cuenta | Decidido por el usuario (2026-11-19): ruta de **lectura** `/clientes/:id/estado-de-cuenta` (fuera de `EditOnly`), con selector de periodo (Semana, Quincena, Mes, Año; por defecto **Mes**, elegido por el desarrollador) y vista previa con los montos de la API. "Descargar PDF" y "Enviar por WhatsApp" solo se renderizan con `useCanEdit()` (PC). Entrada: enlace "Estado de cuenta" en cada fila de clientes, también en Móvil |
| P48 | Nombre y formatos del PDF | Decidido por el usuario (2026-11-19): archivo `Estado-<cliente sin acentos>-<inicio del periodo YYYY-MM-DD>-<semana\|quincena\|mes\|anio>.pdf` (p. ej. `Estado-Ana-Perez-2026-11-01-mes.pdf`; se tomó la forma de la descripción, no el atajo `2026-11` del ejemplo, para que semana y mes del mismo mes no choquen). Fechas `19 nov 2026` (es-MX, CDMX); periodo "Del 16 al 30 nov 2026" (si cruza de mes, ambos extremos completos; `range.to` es exclusivo, se muestra el día anterior). Montos con `$` y separador de miles (`$1,234.50`) agrupando los dígitos del string de la API, sin pasar por `number` (P8). Contenido del PDF decidido por el desarrollador, sin pedirlo: logo, nombre, dirección y teléfono del negocio, cliente, periodo, una tabla por orden (producto, kg, precio/kg, importe) con su total, total del periodo, "Página x de y", sin leyenda legal. Letter, márgenes 40 pt |
| P42 | Breakpoint PC/Móvil | Decidido por el usuario (2026-11-17): `BREAKPOINT_PX = 1024` en `apps/web/src/mode.ts`. Criterio: iPhone Pro Max mide 430–440 px en vertical y ~956 girado (yesviz.com, sizzy.co; el 16 Pro Max tiene una fuente discordante; no se verificaron los Pro sin Max); PC más común 1920×1080, chicas 1280×720 (Statcounter, resolución de pantalla, no de ventana). Una ventana de PC bajo 1024 px cae en Móvil (límite ya aceptado en §3.4) |
| P41 | Web (F3) | Decidido por el usuario (2026-11-17): router `react-router` 8.5.1 modo declarativo; tests de componentes con Vitest + jsdom + `@testing-library/react`; en dev Vite reenvía `/api/*` a `localhost:3000` quitando el prefijo (la web usa rutas relativas; el origen en producción se decide en F6); modo PC/Móvil: tras el login un solo botón visible por ancho, guardado en `sessionStorage` |

### Propuesto por el desarrollador, sin confirmar por el usuario

No están en `REQUIREMENTS.MD`; se implementaron lo más simple posible. El
usuario los confirma o cambia.

| # | Propuesta | Dónde |
|---|---|---|
| P23 | `GET /customers?q`: coincide en nombre (sin mayúsculas) **o** teléfono; orden por nombre ascendente | `apps/api/src/customers/routes.ts` |
| P24 | `POST /customers` responde **201** (el plan solo fijaba 204 para `DELETE`) | idem |
| P25 | `PATCH`/`DELETE` sobre cliente borrado o inexistente → 404 `NO_ENCONTRADO`; id no entero o fuera de rango de Int4 → 400 `VALIDACION` | idem, `errors.ts` |
| P26 | Login con usuario inexistente igual paga el costo de scrypt (hash de relleno) para no filtrar por tiempo si el usuario existe | `apps/api/src/auth/routes.ts` |
| P27 | `GET /products`: orden por categoría (orden del enum: Res carne, Res vísceras, Puerco, Pollo, Embutidos) y luego nombre | `apps/api/src/products/routes.ts` |
| P28 | `POST /products` responde **201**; `stock-adjust` responde 200 con el producto; `last-price` de producto inexistente → 404, de producto sin órdenes activas → 200 `null`. "Último" = línea de la orden con mayor id (equivale a la más reciente) | idem |
| P29 | `stock-adjust` es un solo `UPDATE` con `increment` atómico y `StockMovement` anidado (escritura anidada atómica, doc Prisma 7); no hace falta `$transaction` | idem |

Órdenes (`apps/api/src/orders/`); Prisma 7 verificado en prisma.io/docs/orm/v7 (`$transaction(async (tx) => …)`, rollback si el callback lanza, `maxWait` 2000 ms, `timeout` 5000 ms, P2034 en conflicto de escritura; no documenta `SELECT … FOR UPDATE`):

| # | Propuesta | Dónde |
|---|---|---|
| P32 | Cliente o producto inexistente/borrado (cliente) en el cuerpo → 404 `NO_ENCONTRADO` (con `details.productIds` si son productos). Ya no hay productos borrados (P37), así que no hay caso especial al editar | idem |
| P35 | Cancelar una orden ya cancelada → 200 con la orden, sin tocar stock (idempotente, §4) | idem |
| P36 | Sin carreras sin `SELECT FOR UPDATE` ni `Serializable`: el `UPDATE … increment` bloquea la fila y devuelve el stock resultante (se chequea ahí), productos en orden de id (sin deadlocks), y `updateMany` condicionado a `ACTIVA` serializa editar/cancelar. Probado con peticiones paralelas. Opciones por defecto de la transacción (`maxWait` 2000 / `timeout` 5000 ms), sin reintentos | idem |

Estado de cuenta (`apps/api/src/statement/`):

| # | Propuesta | Dónde |
|---|---|---|
| P38 | Periodo = calendario completo (zona `America/Mexico_City`, base de zonas del runtime, no −6 fijo) que contiene el día de la petición, según `REQUIREMENTS.MD` ("el que contiene el día en que se presiona exportar"); `from` incluido, `to` excluido = inicio del periodo siguiente. El reloj es el del servidor (`AppDeps.now` solo en tests). Órdenes `ACTIVA` en orden cronológico; `total` = suma de totales de orden (P8). Cliente borrado o inexistente → 404 (como P25); `period` ausente o inválido → 400 | `statement/` |

Correcciones de la revisión de código (2026-11-17):

| # | Propuesta | Dónde |
|---|---|---|
| P39 | Errores 4xx de los middlewares (cuerpo > 100 kb → 413, charset no soportado → 415, JSON inválido) se responden **400 `VALIDACION`**, no 500; el contrato solo tiene ese código para 400. `parseId` solo acepta enteros canónicos (`/^[1-9]\d*$/`). `PUT /orders/:id` valida el cliente solo si cambia (un cliente borrado después no impide corregir sus órdenes) | `errors.ts`, `orders/routes.ts` |
| P40 | `PATCH /auth/account` con `currentPassword` errónea → **403 `CONTRASENA_INCORRECTA`** (código nuevo en el contrato). Decidido por el usuario (2026-11-17) entre código nuevo, 400 `VALIDACION` con `details` y resolverlo en la web. Con 401 `NO_AUTENTICADO` la web cerraría la sesión; ahora hace logout solo con `NO_AUTENTICADO` y muestra el error en el campo con el nuevo. El login incorrecto sigue siendo 401 | `auth/routes.ts`, contrato |

Hallazgos de la revisión **sin resolver** (requieren decisión o son de fases posteriores):

- `GET /orders` sin paginar: la web lo mitiga con ventana de fechas por defecto (P45); la API sigue sin límite.
- F5 → F6: los TTF y el logo del PDF se piden por URL en el momento de exportar (no están en el bundle JS); la PWA (F6) debe precachearlos si el PDF ha de funcionar sin conexión (no decidido).
- F5: `statement.customer.phone` ya se valida con `/^\d{10}$/` al parsear la respuesta (`@don-pancho/contract`), así que un teléfono viejo inválido haría fallar toda la pantalla antes de llegar al botón deshabilitado de P10; la rama del botón es defensiva. Decidir si el esquema de salida debe ser más permisivo.
- Despliegue (F6): `build` no corre `prisma generate` (el cliente está en `.gitignore`) y `tsc` emite los tests en `dist`; versión de Node de Render sin verificar.

### PENDIENTE

| # | Decisión | Opciones | Consecuencia |
|---|---|---|---|
| — | Sin pendientes abiertos de F5 | | |

### P5: por qué el PDF se genera en el navegador

- La exportación solo ocurre en PC (el móvil es solo lectura), así que el
  navegador siempre es el de la computadora de la carnicería.
- La API (Render Starter, 512 MB) no carga con generación de PDF ni con una
  dependencia pesada; sigue siendo CRUD.
- La precisión no se pierde: la API entrega el estado de cuenta ya calculado
  (`GET /customers/:id/statement`, con totales por línea y total) y el
  navegador solo lo dibuja; no recalcula.
- El PDF se descarga a mano para adjuntarlo en WhatsApp Web de todos modos
  (decidido), así que no hay valor en tenerlo guardado en el servidor.
- Contra: el resultado depende de la biblioteca elegida y de embeber la
  fuente (Geist Mono) y `src/logo-pdf.png`; si luego se quiere enviar PDFs
  desde el servidor (p. ej. automático), habrá que moverlo.

## 8. Riesgos

- Sin límite de intentos en login (decidido, P4) **y** contraseña mínima de 4
  caracteres (P19): la fuerza bruta es viable contra un servicio público. La
  mitigación que se había previsto (contraseña larga) ya no aplica por sí sola;
  la única defensa real es que el dueño elija una contraseña larga por su cuenta.
- Primer uso: quien tenga `SETUP_CODE` y llegue antes que el dueño reclama la
  cuenta. Mitigación: dar el código solo al dueño y crear la cuenta justo
  después del deploy. Con `SETUP_CODE` filtrado y sin usuario creado, la
  cuenta queda abierta.
- Un solo usuario y token sin expiración: el secreto JWT es la única
  palanca de invalidación (ya decidido; se documenta, no se cambia).
- Móvil solo lectura es solo UI (decidido): la API acepta escrituras desde
  cualquier cliente con token.
- Backups manuales semanales dependen de una persona; procedimiento sin
  probar hasta tener la BD real.
