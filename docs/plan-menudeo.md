# Plan: perfil de menudeo, saldo inicial y notas de orden

Fuente: `update.md` + respuestas del usuario (2026-12-02 y 2026-12-03).

## 1. Decidido (usuario, 2026-12-02)

| # | Decisión |
|---|---|
| P61 | Segundo perfil (usuario propio). Hace **las mismas funciones que el actual, pero solo sobre menudeo**. Solo comparten **clientes** y **saldo inicial**. Precisa a `update.md` ("todo lo del actual, más menudeo"). |
| P62 | Menudeo se vende con **órdenes ligadas a un cliente**. No se mezclan: cada perfil maneja solo su stock. |
| P63 | Ningún perfil ve productos, órdenes ni deuda de órdenes del otro. |
| P64 | La cuenta de menudeo se crea con un **segundo código de activación** (variable nueva en Render). |
| P65 | Stock de menudeo independiente, solo **ajuste manual**. Sin traspasos. |
| P66 | **Saldo inicial**: uno por cliente, compartido, con monto y fecha, editable y abonable. Se muestra **siempre dentro de "Saldo anterior"**, nunca en "Total del periodo". |
| P67 | El abono general paga **primero el saldo inicial**, luego las órdenes de la más antigua a la más nueva. |
| P68 | **Bloquear el borrado** de un cliente que debe en órdenes del otro perfil (aviso sin montos). |
| P69 | **Notas de orden**: texto sin monto, varias por orden, con fecha y hora, solo se agregan (no se editan ni borran). Desde PC y celular, ambos perfiles. Salen en el estado de cuenta y el PDF. |
| P70 | Menudeo **no** usa productos por pieza, Animales ni Registrar llegada: todo por kg. Precisa a P61. |
| P71 | Los 10 productos de menudeo se **precargan** con stock 0 desde el seed. |
| P72 | Saldo inicial: ≥ 0 (sin saldo a favor); no puede quedar bajo lo ya abonado; fecha no futura; editar sobrescribe sin historial. |
| P73 | Notas: solo en órdenes activas; máximo 500 caracteres. |
| P74 | Se marca **"Menudeo"** en la barra superior y en el PDF de ese perfil. |

Cambia reglas anteriores de `REQUIREMENTS.MD`: "un solo login, sin más roles"
(§1), "móvil solo lectura" (§1, §3.4; excepción: agregar notas) y "el saldo
anterior no se captura a mano" (§6). Abonos y todo lo demás siguen solo en PC.

Catálogo de menudeo (`update.md`, $ por kg):

| Categoría | Productos |
|---|---|
| Res | Bistec 200, Molida 200, Cocido 130, Hueso 20, Menudo 80, Tripas 90 |
| Puerco | Bistec de puerco 100, Maciza 100, Freír 80, Espinazo 60 |

## 2. Entrega (decidido por el usuario, 2026-12-03)

**Una sola entrega** con saldo inicial, notas y perfil de menudeo: una rama, un
export y un merge. Donde abajo dice "Entrega 1" y "Entrega 2" son solo partes
de la misma.

## 3. Riesgos que conviene saber

- El saldo inicial es compartido (P66): **sale en los dos estados de cuenta** del
  cliente. Si recibe ambos y los suma, lo cuenta dos veces. Un abono general en
  menudeo lo paga primero (P67), aunque el dinero se cobre en menudeo.
- Los números de orden son una sola secuencia: cada perfil verá huecos (#12,
  #14). No muestra datos, pero delata que hay órdenes en el otro.
- La separación entre perfiles **la impone la API** (a diferencia del modo
  Móvil, que es solo interfaz). Un filtro olvidado en una ruta filtra datos.
- La pantalla de activación es pública: el código de menudeo debe ser largo y
  aleatorio (no hay límite de intentos).
- Una vez que existan productos de menudeo, **volver a una versión anterior del
  código no es seguro** (no conoce las categorías nuevas).

## 4. Datos (Prisma) — todo aditivo, sin migraciones destructivas

Entrega 1:
- `Order.openingAmount Decimal? @db.Decimal(10,2)`: con valor, la fila **es el
  saldo inicial** (sin líneas, sin stock; `createdAt` = su fecha). Así reutiliza
  abonos, anulación, reparto y saldos sin tocar `Payment`. Uno por cliente: se
  garantiza bloqueando la fila del cliente (`FOR UPDATE`) al guardar.
- `OrderNote { id, orderId, text, createdAt }`.

Entrega 2:
- `enum Profile { PRINCIPAL MENUDEO }`.
- `User.profile Profile @unique @default(PRINCIPAL)` (el dueño actual es id 1;
  menudeo, id 2).
- `Order.profile Profile @default(PRINCIPAL)` (las órdenes existentes quedan en
  PRINCIPAL). El saldo inicial es visible para ambos sin importar esta columna.
- `Category` + `MENUDEO_RES`, `MENUDEO_PUERCO` (etiquetas "Res" y "Puerco"). El
  perfil de un producto sale de su categoría; no hay columna aparte.
- `prisma/seed.mts`: inserta los 10 productos de menudeo solo si no hay ninguno
  de esas categorías (corre en cada deploy; los productos no se borran).

## 5. Contrato y API (primero `packages/contract`)

### Entrega 1

| Ruta | Detalle |
|---|---|
| `PUT /customers/:id/opening-balance` | `{ amount, date }`. Crea o actualiza. 400 fecha futura; 409 `TOTAL_MENOR_A_ABONADO`. Monto 0 deja el saldo en cero (la fila se conserva por sus abonos anulados). |
| `POST /orders/:id/notes` | `{ text }` recortado, de 1 a 500 caracteres. Orden cancelada: 409 `ORDEN_CANCELADA`. Devuelve la orden. |
| `GET /customers/:id/statement` | + `openingBalance` (monto, fecha, abonado, pendiente, abonos) o `null`; cada abono indica si es de saldo inicial; las órdenes traen `notes`. |
| `order` | + `notes[]` (`orderSummary` las omite). |

Reglas:
- `toOrder` y `pendingByCustomer`: total = `openingAmount` si existe; si no,
  suma de líneas.
- Saldo anterior: incluye **siempre** el saldo inicial, menos sus abonos
  vigentes anteriores al periodo. Se mantiene: saldo anterior + total del
  periodo − abonos vigentes del periodo = saldo pendiente total.
- El saldo inicial no aparece en la lista de órdenes; ver, editar y cancelar
  como orden responden 404. Abonar y anular sus abonos sí funcionan.
- Abono general: saldo inicial primero; `allocate()` no cambia.

### Entrega 2

Auth:
- Variable `SETUP_CODE_MENUDEO`. El código recibido en `/auth/setup` decide qué
  perfil se crea; solo se aceptan códigos de perfiles que faltan. Sin ninguno
  disponible: 409 antes de mirar el código (como hoy).
- `GET /auth/status` → `{ configured, canSetup }`. `GET /auth/me` → `{ profile }`.
- El token pasa a llevar id de usuario y versión. Un token actual sin id vale
  como id 1: **el dueño no pierde su sesión**.
- `PATCH /auth/account` actualiza al usuario autenticado (hoy fija id 1).
- Usuario repetido (al crear o renombrar): 400 con mensaje, no 500 ni
  `YA_CONFIGURADO`.
- `prisma/auth-reset.mts`: hoy borra **todos** los usuarios; pasa a exigir
  `--perfil=principal|menudeo`.

Separación (un solo helper de filtro, usado por todas las rutas):

| Ruta | Regla |
|---|---|
| `GET /products` | Solo categorías del perfil. |
| `POST /products` | Categoría de otro perfil: 400. |
| `PATCH /products/:id`, `stock-adjust`, `last-price` | Producto ajeno: 404. La categoría **no puede cruzar** de perfil. |
| `GET /orders`, `GET /orders/:id` | Solo órdenes del perfil. |
| `POST` / `PUT /orders` | La orden toma el perfil del usuario; producto ajeno: 404. |
| `cancel`, `payments`, `void`, `notes` | Orden ajena: 404, también en la rama que hoy responde `ORDEN_CANCELADA` (`lockActive`). |
| `GET /customers` | Saldo pendiente = órdenes del perfil + saldo inicial. |
| `DELETE /customers/:id` | 409 `SALDO_EN_OTRO_PERFIL` si debe en órdenes ajenas. Bloquea la fila del cliente; crear orden la toma en modo compartido. |
| `statement`, abono general | Órdenes, abonos, saldo anterior y saldo: perfil + saldo inicial. |
| `/animals` | Menudeo: 404. Productos de menudeo no aceptan `countsPieces`. |

## 6. Web

Entrega 1:
- Estado de cuenta, bloque "Saldo inicial": monto, fecha y sus abonos. Solo PC:
  formulario para capturar/editar y anular abonos (con motivo).
- Abonos del periodo: "Abono a saldo inicial" en vez de "orden #N".
- Detalle de orden: sección "Notas" (lista + campo con `label` + "Agregar
  nota"), **en PC y Móvil**.
- Estado de cuenta y PDF (`lib/statementPdf.ts`): notas debajo de cada orden del
  periodo.

Entrega 2:
- Login: con cuenta existente y `canSetup`, botón "Tengo un código de
  activación" que muestra el formulario de primer uso.
- `useMe()` (TanStack Query): categorías del formulario de producto; en menudeo
  sin casilla "por pieza" ni enlaces de animales/llegada, y con la marca
  "Menudeo" en la barra superior y el PDF.
- `logout()` también borra el borrador de orden (hoy pasaría de un perfil a otro
  en la misma pestaña).

En ambas: solo tokens CSS, skeletons con el mismo espaciado, estados
hover/foco/`:active`, claro y oscuro, TypeScript sin `any`.

## 7. Pasos y tests (TDD en dinero, stock y periodos)

Cada entrega, en su rama:

1. Consolidar en `REQUIREMENTS.MD` §7 lo confirmado; en `docs/standards.md`
   anotar la excepción de notas en Móvil.
2. Contrato + migración.
3. Tests de API en rojo, luego implementación.
4. Web + tests de componentes y fixtures.
5. Revisión del diff, verificación y merge cuando lo pidas.

Tests mínimos, entrega 1:
- Saldo inicial dentro, antes y después del periodo: siempre en saldo anterior;
  la ecuación de saldos cuadra, también con abonos y anulaciones.
- Abono general paga primero el saldo inicial aunque sea de fecha posterior.
- Bajar el monto bajo lo abonado: 409. Dos guardados simultáneos: una sola fila.
- No aparece en órdenes; no se edita ni cancela.
- Notas: agregar, vacía rechazada, salen en estado de cuenta y PDF.
- Móvil: "Agregar nota" es el **único** control nuevo permitido (ajustar
  `editControls` en `apps/web/src/test/utils.tsx` solo para ese botón).

Tests mínimos, entrega 2:
- Matriz de aislamiento: **cada ruta** probada con el perfil ajeno, en ambos
  sentidos.
- Setup con cada código, código equivocado, perfil ya creado; token viejo sigue
  válido; cambiar credenciales de un perfil no cierra la sesión del otro.
- Borrado de cliente bloqueado/permitido; saldo inicial visible y abonable por
  ambos.
- Login, formulario de producto y navegación según perfil.
- Se ajustan: tests de auth y token, `test/harness.ts`, fixtures web.

## 8. Antes de mergear a `master` (cada entrega)

1. `bun run db:up`, `bun run test`, `bun run test:web`, `bun run typecheck`,
   `bun run lint`.
2. Hay migración: **export manual en Render el mismo día**, antes del merge.
3. Resumirte qué cambia; migración **no destructiva**.
4. Solo entrega 2: agregar `SETUP_CODE_MENUDEO` en `render.yaml`
   (`sync: false`), `.env.example`, `docs/deploy.md` y a mano en el dashboard de
   Render. **No verificado**: si el Blueprint pide variables `sync: false`
   nuevas en un servicio ya creado.
5. Después del deploy (entrega 2): crear la cuenta de menudeo de inmediato.
6. Probar en el teléfono real agregar una nota y descargar el PDF (la descarga
   en iPhone/PWA sigue **no verificada**).

## 9. Fuera de alcance

Traspasos entre stocks, venta de mostrador, abonos desde el celular, editar o
borrar notas, administración de usuarios desde la app, más de dos perfiles.
