# Edición desde el celular (2026-12-03)

## Decisiones

| # | Decisión |
|---|----------|
| P75 | El celular hace **lo mismo que la PC**, en ambos perfiles (alta de clientes, abonos y WhatsApp incluidos). |
| P76 | Se quita la pantalla "PC / Móvil" y con ella el modo de solo lectura. |
| P77 | Se usa con conexión; no hay captura sin internet. |
| P78 | Contra duplicados: advertir al cliente **y** proteger crear orden, abonos (de orden y general), llegada y ajuste manual de stock. |
| P79 | Sin protección: alta de cliente, producto o animal (un repetido se ve en la lista) y notas. Editar, cancelar, anular y saldo inicial no duplican. |
| P80 | En pantalla angosta (< 1024 px, corte de P42) las cuatro secciones van en una **barra inferior**; "Cerrar sesión" y el tema pasan a "Cuenta". En la PC no cambia. Excepción aceptada a "sin elementos superpuestos". |
| P81 | En pantalla angosta, Órdenes muestra "Nueva orden" arriba y los filtros plegados; la línea plegada dice todo lo que está filtrando. |
| P82 | En pantalla angosta, el detalle de una orden activa con saldo y el estado de cuenta con saldo tienen arriba un botón "Registrar abono" que lleva al campo "Monto"; junto al formulario se repite el pendiente. |
| P83 | En pantalla angosta, los formularios de abono y de saldo inicial (y los filtros, P81) van en una sola columna a todo el ancho. |
| P84 | Los montos se muestran con separador de miles en **todas** las pantallas, PC incluida (solo presentación). Los campos de captura y los mensajes de error del servidor van sin separador. |
| P85 | En pantalla angosta, la casilla "Se cuenta por pieza" es grande, va junto al texto y todo el renglón se puede tocar. |
| P86 | Sin respuesta al guardar, el mensaje dice qué hacer (todas las pantallas, PC incluida): en las escrituras protegidas (P78), "guarda otra vez, no se duplicará" sin salir de la pantalla; en las demás, "revisa si ya quedó registrado". Al cargar y al entrar queda el mensaje genérico. |
| P87 | Si falla la actualización de datos que ya están en pantalla, la pantalla se conserva (con lo capturado) y sale un aviso con "Reintentar": fijo abajo (en pantalla angosta, sobre la barra inferior; en la PC también abajo). El error a pantalla completa queda para lo que nunca cargó. |
| P88 | Toda petición se corta a los **20 s** sin respuesta: al guardar sale el mensaje de P86 y al cargar el error con "Reintentar". |

## Cómo funciona la protección

- La web manda la cabecera `Idempotency-Key` y la repite en cada reintento desde
  el mismo formulario. En la orden nueva la llave se guarda con el borrador.
- La API la reserva en la tabla `Submission` dentro de la misma transacción que
  la escritura. Si llega repetida, devuelve la primera respuesta sin escribir.
- Misma llave con otros datos o en otra ruta: `409 ENVIO_REPETIDO` ("El envío
  anterior sí se guardó. Revísalo antes de volver a guardar."). Después de ese
  aviso, el siguiente envío cuenta como nuevo.
- Un intento rechazado (p. ej. stock insuficiente) no gasta la llave.
- Sin cabecera todo funciona como antes (app instalada sin actualizar).

**Límite:** salir de la pantalla de abono, llegada o ajuste, o cerrar la app, y
capturar de nuevo cuenta como un envío nuevo.

## Despliegue

Migración `20261203120000_envios_repetidos`: solo crea la tabla `Submission`
(no destructiva). El día del merge a `master`, export manual en Render antes
(`CLAUDE.md`). La tabla no se purga.

## Aviso para el cliente

> Ya podrá usar el celular igual que la computadora. Necesita internet: sin
> conexión no se guarda nada. Si al guardar aparece un error de conexión, haga lo
> que diga el mensaje: en órdenes, abonos, llegadas y ajustes puede volver a
> guardar sin salir de la pantalla; en lo demás, revise primero si quedó
> registrado. Si ya salió o cerró la app, revise antes de capturarlo otra vez.
> Ponga bloqueo de pantalla al celular: la sesión queda abierta. Si lo pierde,
> avise para cerrar todas las sesiones.
