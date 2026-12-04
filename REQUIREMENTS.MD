# Requirements: Carniceria Don Pancho

Fuentes: `req.md`, `don-pancho-brainstorming.md`, `1.md`, mensajes del dueño
(vía el usuario). Solo contiene lo confirmado por el usuario o marcado
**PENDIENTE**. Las decisiones pendientes las toma el usuario; aquí solo se
presentan opciones.

## 1. Decidido

- App en PC: PWA instalable, también usada en móvil.
- BD relacional, en la nube (hosteada). Con persistencia: los cambios en PC se
  ven en el móvil. Sucursal con internet.
- Lenguaje/ecosistema: JavaScript/TypeScript.
- Un solo login. **ADMIN = ese único login** (dueño, en PC). Sin más roles.
- Uso: **PC solo para editar, móvil solo para ver** (SUPERADO 2026-12-03,
  sección 8: el celular hace lo mismo que la PC) (y descargar el PDF del
  estado de cuenta, sección 6). No es crítico que el
  móvil sea técnicamente a prueba de edición: se le explica al cliente cómo
  usarlo. (Mecanismo exacto: ver 3.4.)
- Prioridades del stack: **persistencia de datos**, **buen rendimiento**,
  **buena experiencia de usuario** con **skeleton loaders** que simulen el
  contenido cargando, con su mismo padding/márgenes.
- Historial de precios: cada línea de orden guarda su precio; al crear una
  orden se ofrece reutilizar el precio anterior del producto o ingresar uno
  nuevo. Los precios pueden variar.
- Cada orden lleva un **concepto**.
- Estado de cuenta: suma órdenes y **muestra abonos y saldo** (cambio
  2026-11-20, ver sección 5; antes "sin abonos ni saldo"). **No
  tiene validez legal ni fiscal**: es una nota para el cliente. Debe verse
  profesional: dirección del negocio, precios claros, información precisa.
- Periodos del PDF: **calendario** (el que contiene el día en que se presiona
  exportar). Semana inicia en **lunes**.
- Envío por WhatsApp: **sin costo, sin API de pago** (decidido 2026-11-17).
  Al generar el estado de cuenta de un cliente se muestra un botón **"Enviar
  por WhatsApp"** con el ícono SVG de WhatsApp. Al hacer clic redirige a
  **WhatsApp Web** (en la computadora de la carnicería) a la conversación del
  cliente, usando el teléfono ya registrado. El PDF se adjunta a mano en la
  conversación (un enlace no adjunta archivos). Ver 3.6b.
- Backups: **uno por semana** (reemplaza el esquema diario/5 pm). Retención:
  **1 mes**. Restauración: **la hace el usuario (desarrollador)**.
  Requeridos para estados de cuenta. Backup semanal: **domingos 7:00 pm**.
- Presupuesto: **tope de $25 USD/mes**.
- API: **Express**. Hosting: **Render, workspace Hobby ($0)** con API de pago
  (Starter $7/mes: <1 CPU, 512 MB RAM, 0.5c-512mb; sin apagado por
  inactividad según la doc de Render; el apagado aplica al plan Free) y
  Postgres de pago ($6/mes: <1 CPU, 256 MB RAM, 100 conexiones, 0.1c-256mb)
  = **$13/mes**. Precios dados por el usuario desde render.com/pricing
  (2026-11-15). No se usan pings keep-alive.
- Zona horaria: **CDMX** (America/Mexico_City). Horario laboral: **7:00 am a
  1:00 pm, todos los días** (decidido 2026-11-17).
- Frontend: **React + Vite** (PWA). Esto descarta la opción A (Next.js).
- Stack: **alternativa B** (React/Vite + API Node aparte + Postgres en la
  nube). Descarta A y C.

- Repo: **monorepo** (`apps/web`, `apps/api`, `prisma/`). Gestor de paquetes:
  **Bun solo para instalar/workspaces**; el código corre en Node.
- Front: **TanStack Query** para datos y estados de carga (skeletons).
- Auth: **un solo login** con sesión por **JWT** (decidido 2026-11-17).
  **Cambio 2026-11-17:** el dueño crea su propio usuario y contraseña en una
  pantalla de primer uso, protegida por un código de activación
  (`SETUP_CODE`, variable de entorno); el usuario y el hash `scrypt` viven en
  la BD, ya no en variables de entorno. Cambia usuario/contraseña desde la
  app (pide la contraseña actual); si la olvida, el desarrollador corre un
  script que borra el usuario y reabre el primer uso. Misma auth en PC y móvil. Token guardado en
  **`localStorage`**, enviado en el header `Authorization: Bearer` (decidido
  2026-11-17). Sesión **dura hasta cerrar sesión a mano** (sin expiración
  automática). Consecuencia: cerrar sesión solo borra el token del
  navegador; para invalidar tokens ya emitidos hay que cambiar el secreto
  JWT en Render (cierra la sesión en todos los dispositivos).
- Esquema Prisma (`prisma/schema.prisma`): cancelar orden = `Order.status`;
  stock = columna + bitácora `StockMovement`; soft delete solo en clientes
  (los productos no se borran, 2026-11-17); categoría como enum.

## 2. Requisitos funcionales

### Usuarios (clientes)
- ADMIN crea, edita y borra usuarios. Cada usuario tiene teléfono registrado.

### Órdenes
- ADMIN crea órdenes vinculadas a un usuario. No existen órdenes sin usuario.
- Si el usuario no existe al crear la orden: opción de crear usuario desde la
  misma vista; al terminar, se vuelve a la orden conservando lo capturado y
  con el nuevo usuario ya vinculado.
- Cada línea guarda producto, kg, precio usado; la orden lleva concepto.
- La orden descuenta stock automáticamente; al editar/cancelar se restituye.
- Si la orden pide más que el stock: **se advierte y se pregunta** si
  continuar.

### Inventario / productos
- ADMIN agrega/elimina productos, agrega y cambia precios.
- Se cobra siempre por **kg**. Stock por producto con **ajustes manuales**.
  Desde 2026-11-20 un producto puede contarse **por pieza** y existe el
  despiece por animal (sección 5; antes "todo en kg, sin despiece").
- Catálogo agrupado por animal (Res, Puerco, Pollo, Embutidos); Res se
  subdivide en carne y vísceras.

### Estado de cuenta (PDF)
- ADMIN elige usuario y periodo: semanal, quincenal, mensual, anual
  (calendario, según el día de exportación).
- Incluye dirección del negocio, precios claros, información precisa.
- Al sacar el estado de cuenta de un cliente se muestra el botón "Enviar por
  WhatsApp" (con ícono SVG de WhatsApp) que abre WhatsApp Web en la
  conversación de ese cliente. Ver 3.6b.

### Móvil
- Vista de solo lectura de los mismos datos. SUPERADO 2026-12-03 (sección 8).

## 4. Inventario y precios del dueño (referencia, los precios VARÍAN)

Inventario (mensaje del dueño): todo se pesa en kg.
- Res (becerra), carne: pezcuezo; 2 cuartos delanteros; 2 cuartos traseros.
- Res, vísceras: tripas; cabeza; menudo.
- Puerco: 2 medios puercos; cabeza de puerco; cuero; 4 patas.
- Pollo: se pesa todo junto.
- Embutidos: chorizo.

Lista de precios (mensaje del dueño; **$ por kg**; el catálogo excluye
pezcuezo, cabeza de puerco, cuero y patas, ver 3.5):

| Categoría | Producto | Precio |
|---|---|---|
| Res | Cuarto trasero de becerro | $140 |
| Res | Cuarto trasero de vaquilla | $130 |
| Res | Cuarto trasero de vaca | $120 |
| Res | Cuarto delantero de becerro | $120 |
| Res | Cuarto delantero de vaquilla | $110 |
| Res | Cuarto delantero de vaca | $100 |
| Res | Cabeza de res | $60 |
| Res | Tripas de res | $60 |
| Res | Menudo | $60 |
| Puerco | Canal de puerco | $65 |
| Pollo | Pollo | $62 |
| Embutidos | Chorizo | $110 |

## 3. PENDIENTE (decide el usuario)

### 3.1 Stack: B decidido; faltan detalles de B
ORM decidido: **Prisma**. Express y Render ya decididos. Sin pendientes de
stack, salvo lo de backups (3.3).
Nota: la tabla siguiente es el análisis previo; A y C están descartadas.
Todas: TypeScript + PostgreSQL en la nube + PWA.

| | A. Next.js full-stack | B. React (Vite) + API Node | C. React + Supabase |
|---|---|---|---|
| Backend | API routes | Fastify/Express/NestJS aparte | BaaS |
| Deploys | 1 | 2 | front + Supabase |
| Móvil solo lectura | API rechaza escrituras | igual | RLS |
| Pro | pocas piezas | API reutilizable | menos código |
| Contra | acoplado a Next | dos deploys | lock-in |

Criterios del usuario: persistencia, rendimiento, UX con skeleton loaders.
Comparación de rendimiento entre opciones: **no encontrada / no verificada**.

Hallazgos de búsqueda web (2026-11-13; fuentes de terceros discrepan en
cifras, verificar en páginas oficiales antes de comprometerse):
- Supabase Free: 500 MB por proyecto, sin backups automáticos, proyectos
  pueden pausarse tras una semana de baja actividad. Pro: $25/mes, backups
  diarios con 7 días de retención. (supabase.com/pricing)
- Neon Free: 1 GB por proyecto; ventana de historial (restauración) de 6 h
  según FAQ de oct-2026 (fuentes antiguas dicen 1 día). (neon.com/pricing)
- Next.js: `loading.js` + Suspense dan skeletons y streaming con soporte
  documentado oficialmente. (nextjs.org/docs)
- Vite + React: skeletons se manejan en el cliente con el estado de carga de
  la librería de datos (ej. TanStack Query); no se verificó con docs
  oficiales en esta búsqueda.
- Observación (obsoleta): análisis previo al esquema semanal; ver 3.3.

### 3.2 Presupuesto mensual de hosting
Tope de presupuesto: **$25 USD/mes** (fijado 2026-11-15). Workspace Pro
**descartado** (excedía el tope). Se eligió Hobby + API Starter + Postgres
de pago (~$13/mes); la idea de pings cada 15 min queda sin uso. Margen de
~$12/mes bajo el tope.

Estimación indicativa (USD/mes, búsqueda web 2026-11-13; mezcla páginas
oficiales y terceros; **verificar en cada página oficial**; sin impuestos,
sin dominio, sin almacenamiento de copias):
- B (API Node + Postgres): ~$13–26. Ej.: Render web Starter $7 + Postgres
  ~$6–7 (~$13–14); o Neon Launch $19 (+ API ~$7 = ~$26). Railway Hobby $5
  base + uso (reportes de $21–26 reales).
- C (Supabase): Pro $25 (backups diarios, 7 días). PITR cuesta $100 por cada
  7 días de retención (28 días ≈ $400 extra, por verificar).
- Front estático (ambas): Cloudflare Pages free según terceros ($0).
  Vercel Hobby no permite uso comercial.
- Retención de 1 mes: ningún plan base revisado la cubre (Neon Launch máx.
  7 días; Supabase Pro 7 días). Requiere copia propia diaria (costo de
  almacenamiento y dónde corre el job: NO investigado).

### 3.2b Alternativas de hosting en exploración (2026-11-15; SIN decidir)
Render (front+API+BD) sigue siendo lo decidido hasta que el usuario cambie.
Candidatos revisados por capa (cifras de docs oficiales y terceros, por
verificar): front estático Cloudflare Pages (Free: ancho de banda y
peticiones estáticas ilimitadas, 500 builds/mes); API Fly.io (~$2.19/mes
shared-cpu-1x 256 MB), DigitalOcean App Platform (~$5), Koyeb Eco
(desde ~$1.61–5.36, datos de 2023), VPS Hetzner (~€4–5, aviso de
disponibilidad limitada); BD Render ($6), Neon Launch ($19), Supabase Pro
($25), Fly Managed Postgres (~$38 Basic, terceros), Koyeb Postgres
(~$20–30, fuentes en conflicto), BD propia en VPS (tú la administras).

Si se cambiara Postgres de Render a Supabase (sin decidir; supabase.com
docs/pricing, 2026-11-15): Pro $25/mes (incluye $10 de cómputo = 1 Micro,
8 GB de disco, backups diarios 7 días; no se pausa por inactividad). Backup
descargable: `supabase db dump` (CLI); botón de export como el de Render no
confirmado. La API Express tendría que alojarse aparte (Supabase no
documenta hosting de servidores propios). Con PITR activado se dejan de
hacer backups diarios.

### 3.3 Backups — falta definir
Decidido: semanal, retención 1 mes, restaura el usuario.
Hallazgo (docs/artículos de Render, 2026-11-15; confirmar en docs vigentes):
PITR solo en instancias de pago; ventana de 3 días (workspace Hobby) o 7
días (Pro+); exportes lógicos manuales retenidos 7 días. **No cubre 1 mes**:
hace falta copia propia semanal guardada fuera de Render (Render tiene una
guía "Back Up Render Postgres to Amazon S3"; no revisada a detalle).
Decidido: copias descargadas se guardan en un **Google Drive privado**.
Workspace de Render: **Hobby** (Pro descartado por presupuesto); PITR de 3
días.
Decidido: **Render Postgres de pago**. Render retiene los exports 7 días; el
usuario descarga a mano cada semana y conserva la copia 1 mes. El
procedimiento está **sin probar** hasta crear la base real.
Mecanismo (manual): cada domingo 7 pm, Dashboard
de Render > base de datos > Recovery > "Create export"; descargar el
`.dir.tar.gz` (los exportes caducan a los 7 días) y guardarlo en lugar
seguro por 1 mes. Alternativa: `pg_dump` desde la máquina local. No hay
exportes lógicos en el plan Free de cómputo. Comandos de restauración: por
verificar en la doc de Render.
Estimación vigente (render.com/pricing, 2026-11-15): workspace Hobby $0 +
Postgres $6 (256 MB, 100 conexiones) + API Starter $7 (512 MB) =
**$13/mes** (confirmado por el usuario); almacenamiento Postgres expandible
$0.30/GB.

### 3.4 Móvil solo lectura (SUPERADO 2026-12-03, sección 8)
**Decidido (usuario, 2026-11-15): opción 1.** Dos botones de inicio, "PC" y
"Móvil", uno visible por breakpoint, que otorgan permisos de edición o de
solo vista. Solo UI: la API no rechaza escrituras por modo. Se sabe que es
evadible (el breakpoint depende del ancho de ventana) y el usuario indicó
que no es crítico; se explica al cliente cómo usarlo.

### 3.5 Catálogo e inventario
Decidido (usuario, relayando al dueño):
- Precios en **$ por kg**.
- Los 6 cuartos (trasero/delantero × becerro/vaquilla/vaca) son **productos
  separados**, cada uno con su stock.
- Pezcuezo, cabeza de puerco, cuero y patas: el dueño dijo "ignóralo"; **no
  van al catálogo** (SUPERADO 2026-11-20, sección 5: el usuario crea el
pezcuezo y su precio). El pezcuezo se incluía en el precio del cuarto
  delantero.

Puerco: **"canal de puerco" ($65/kg) es el único producto** de la categoría
(confirmado por el usuario). "2 medios puercos" descartado.

### 3.6 Estado de cuenta PDF — falta definir
Decidido: nombre del negocio **Carniceria Don Pancho**; quincena **1–15 y
16–fin de mes**.
Decidido (usuario, 2026-11-17): dirección **Zopoco, Michoacán**; teléfono
**351 224 6195**; logo en `src/Carnicería Don Pancho Logo Toro PNG.png`.
La dirección queda **tal cual** (confirmado por el usuario). Para el PDF
se usa `src/logo-pdf.png`: copia recortada (4216×1824, RGB) del original,
que no se modificó.

### 3.6b Envío por WhatsApp — DECIDIDO (2026-11-17)
Sin costo y sin WhatsApp Business API. Botón "Enviar por WhatsApp" con el
SVG de WhatsApp, visible al sacar el estado de cuenta de un cliente. Al
hacer clic abre **WhatsApp Web** en la conversación del cliente con su
teléfono registrado. Se usa en la computadora de la carnicería. El PDF se
adjunta a mano (un enlace no adjunta archivos).
Descarta la Cloud API de Meta, los BSP y las librerías no oficiales (las
notas de costos de esas vías ya no aplican).
PENDIENTE al implementar (no verificado):
- Teléfonos (decidido 2026-11-17): se capturan y guardan **sin código de
  país** (10 dígitos); todos son de México, la app antepone **+52** al armar
  el enlace de WhatsApp. Validar 10 dígitos al capturar.
- Enlace (decidido 2026-11-19, P10): `https://wa.me/52<10 dígitos>` en pestaña
  nueva (formato oficial `wa.me/<número internacional>`, faq.whatsapp.com).
  Teléfono que no sean 10 dígitos: botón deshabilitado con aviso. Verificado (2026-11-19, número real): `52` basta, no hace falta `521`.
  No verificado: qué hace WhatsApp con un número sin cuenta.

### 3.7 Verificación
Costos y límites vigentes de cualquier proveedor antes de comprometerse.

## 5. Cambios pedidos por el cliente (2026-11-20, fuente: `new.md`)

Todo lo de esta sección lo decidió el usuario. Reemplaza lo contrario de
secciones anteriores.

### Cortes premium
- Nueva categoría **Cortes premium**, al **final** de la lista. Solo la
  categoría: productos y precios los crea y edita el usuario.

### Productos por pieza
- Cada producto tiene un interruptor "se cuenta por pieza". Apagado = igual
  que hoy (stock en kg).
- Encendido: el stock se cuenta en **piezas**; la línea de orden lleva
  **Cantidad (piezas, obligatoria)** y **Peso (kg)**. El precio sigue por kg y
  el total es kg × $/kg (ej. Pezcuezo de becerro, 1 pz, 20 kg, $120 =
  $2,400). La orden descuenta piezas.
- a) Editar órdenes viejas: una línea SIN piezas de un producto por pieza solo
  se permite si la orden original ya tenía una línea en kg de ese producto
  (línea heredada; sigue moviendo `stockKg`). Las líneas nuevas siguen el
  modo actual del producto.
- b) Cambiar el interruptor se bloquea mientras el stock de la unidad actual
  sea distinto de 0 ("Ajusta el stock a 0 antes de cambiar el modo"). Apagarlo
  también se bloquea si el producto es pieza de algún animal. Nunca se
  reinicia nada en silencio.
- c) Líneas heredadas: cancelar o editar una orden vieja con línea en kg de un
  producto que hoy es por pieza sigue moviendo su `stockKg` (congelado). Se
  **muestra, no se bloquea**: cuando el producto es por pieza y `stockKg` ≠ 0,
  la lista de productos y la pantalla de ajustar stock muestran
  "+ X kg de órdenes anteriores", y el ajuste en kg solo se permite hacia 0.

### Animales y llegadas
- El usuario define animales (ej. Becerro = 1 pezcuezo + 2 cuartos delanteros
  + 2 cuartos traseros): nombre + piezas (producto × cantidad, mínimo una).
- Pantalla propia "Registrar llegada": animal y cantidad (entero 1 a 100);
  suma las piezas al stock y deja bitácora.

### Abonos (ligados a una orden)
- Un abono tiene monto, fecha (editable, no futura) y nota opcional. Sin forma
  de pago.
- La fecha del abono no puede ser futura: debe ser anterior al inicio del día
  de mañana en CDMX.
- No se puede abonar ni anular manualmente un abono de una orden cancelada
  (409); al cancelar la orden sus abonos se anulan solos.
- Abono mayor al pendiente de la orden: aviso y bloqueo. Editar una orden de
  modo que su total quede por debajo de lo abonado: bloqueo con aviso.
- Corrección: **anular con motivo obligatorio** (no se edita ni se borra).
- Cancelar una orden con abonos: aviso con el monto abonado y confirmación;
  al confirmar los abonos se anulan con motivo "Orden #N cancelada".
- Estado de cuenta (PDF y pantalla): órdenes del periodo con abonado y
  pendiente; abonos del periodo por fecha del abono con el número de orden
  (incluye órdenes de periodos anteriores y abonos anulados con su motivo);
  **saldo pendiente total** del cliente (todas sus órdenes activas).
- El saldo pendiente también se ve en la lista de órdenes y en la de clientes.

## 6. Cambios pedidos por el cliente (2026-11-27, mensajes de WhatsApp del dueño vía el usuario)

El dueño está pasando las notas de su libreta a la app. Decidido por el usuario
(2026-11-27). Reemplaza lo contrario de secciones anteriores. Sin migración de BD.

### Fecha de la orden editable
- Al crear y al editar una orden se elige el **día** (no futuro: antes del inicio
  de mañana en CDMX, igual que los abonos). Sin elegir: al crear, el momento
  actual; al editar, se conserva la fecha original.
- Un día elegido se guarda a las 00:00 CDMX (las órdenes con fecha pasada se
  muestran como "12:00 a.m."). Reutiliza `Order.createdAt`.
- El "último precio" de un producto (sugerencia al crear una orden) pasa a ser el
  de la orden con **fecha más reciente**, no el de id más alto: una nota vieja
  capturada hoy no reemplaza el precio de una orden de hoy.

### Abono desde el estado de cuenta (abono general)
- El estado de cuenta (solo PC) permite registrar **un monto para el cliente**
  (monto, fecha no futura, nota opcional). La API lo reparte entre las órdenes
  ACTIVA con pendiente, de la **más antigua a la más nueva por fecha de la orden**
  (empate por id), y lo guarda como un abono normal por orden.
- Monto mayor al saldo pendiente total del cliente: 409 `ABONO_EXCEDE_PENDIENTE`
  (no se guarda nada).
- Corregir: se **anula cada parte desde su orden** (como cualquier abono). No hay
  anulación en bloque.
- Sigue existiendo el abono desde la orden (sección 5).

### Saldo anterior en el estado de cuenta
- Pantalla y PDF muestran el **saldo anterior** = lo que el cliente debía justo
  antes de iniciar el periodo (órdenes ACTIVA y abonos vigentes anteriores al
  inicio), y los **abonos vigentes del periodo** (sin anulados).
- Saldo anterior + total del periodo − abonos vigentes del periodo = saldo
  pendiente total (cuando no hay datos posteriores al periodo, que la app no
  permite).
- No es una deuda inicial capturada a mano: se calcula de las órdenes y abonos
  capturados (las notas de la libreta se pasan como órdenes con su fecha).

### Estado de cuenta en el celular
- **Descargar PDF** también está en modo Móvil (es lectura). WhatsApp y el
  formulario de abono siguen solo en PC. Esto precisa lo de "móvil solo
  lectura" (sección 1 y 3.4).
- **No verificado:** el comportamiento de la descarga (pdfmake) en Safari de
  iPhone y en la PWA instalada; se prueba en el teléfono real.

## 7. Cambios pedidos por el cliente (2026-12-02, fuente: `update.md`)

Decidido por el usuario (2026-12-02 y 2026-12-03); detalle y números P61–P74 en
`docs/plan-menudeo.md`. Reemplaza lo contrario de secciones anteriores. Una sola
entrega.

### Perfil de menudeo
- Segundo usuario, creado con un segundo código de activación. Hace las mismas
  funciones que el actual, pero solo sobre menudeo.
- Solo comparten **clientes** y **saldo inicial**. Ningún perfil ve productos,
  órdenes ni deuda de órdenes del otro; la separación la impone la API.
- Stock propio, solo ajuste manual, sin traspasos. Sin productos por pieza,
  Animales ni Registrar llegada: todo por kg.
- 10 productos precargados con stock 0 (Res y Puerco, precios de `update.md`).
- "Menudeo" visible en la barra superior y en el PDF.
- No se puede borrar un cliente que debe en órdenes del otro perfil (aviso sin
  montos).

### Saldo inicial
- Uno por cliente, compartido, con monto (≥ 0) y fecha (no futura), editable y
  abonable; no puede quedar bajo lo ya abonado. Editar sobrescribe sin historial.
- Se muestra siempre dentro de "Saldo anterior", nunca en "Total del periodo".
- El abono general paga primero el saldo inicial y luego las órdenes de la más
  antigua a la más nueva.

### Notas de orden
- Texto sin monto (máx. 500), varias por orden, con fecha y hora; solo se
  agregan, y solo en órdenes activas.
- Se agregan desde PC y celular, en ambos perfiles (única excepción a "móvil solo
  lectura"). Salen en el estado de cuenta y el PDF.


## 8. Edición desde el celular (cliente y usuario, 2026-12-03)

Detalle en `docs/plan-movil.md`. Reemplaza todo lo anterior sobre "móvil solo
lectura" (secciones 1, 2, 3.4, 6 y 7).

- El celular hace **lo mismo que la PC**, en ambos perfiles, incluidos alta de
  clientes, abonos y WhatsApp.
- Se **quita la pantalla "PC / Móvil"**: al iniciar sesión se entra a Órdenes.
- Se usa **con conexión**; no hay captura sin internet.
- Contra duplicados por mala señal: **advertir al cliente y proteger** órdenes,
  abonos, llegadas y ajustes de stock.
