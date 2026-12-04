# Carniceria Don Pancho

## Regla principal: no asumir, siempre consultar

- Si hay duda o falta aclaración sobre una afirmación que pueda llevar a una
  toma de decisión, **no asumir información ni fuentes de información**.
  Consultarlo con el usuario siempre.
- Las decisiones las toma el usuario. Claude propone opciones y consecuencias;
  **nunca decide de forma autónoma**.
- Si algo no está en los documentos fuente, se marca como "pendiente" y se
  pregunta. No se rellena con suposiciones.
- Datos externos (costos, límites, versiones de proveedores) no se afirman de
  memoria: se verifican con fuente o se marcan "no verificado".

## Documentos fuente

- `req.md`: requisitos originales del cliente.
- `don-pancho-brainstorming.md`: rol ADMIN, órdenes, usuarios, inventario,
  estados de cuenta PDF, envío por WhatsApp.
- `1.md`: decisiones tomadas y pendientes de stack.
- `new.md`: cambios pedidos por el cliente el 2026-11-20 (abonos, piezas,
  despiece, cortes premium); ya consolidados en `REQUIREMENTS.MD` sección 5.
- `REQUIREMENTS.MD`: resultado consolidado (requisitos + perfil de decisión de
  los pendientes). Solo contiene lo confirmado por el usuario o marcado
  explícitamente como pendiente.

- `docs/standards.md`: estándares de calidad, UX y tests. Leerlo antes de
  implementar cualquier cosa; aplicar siempre la skill `ponytail`.

## Antes de mergear a `master` (deploy automático a producción)

`render.yaml` tiene `autoDeployTrigger: commit`: todo lo que llegue a `master`
se despliega solo y corre `prisma migrate deploy` sobre la BD real (ver
`docs/deploy.md`, P60). No hay staging ni CI. Cuando el usuario pida un merge a
`master` (o un push a esa rama), **no lo hagas sin cumplir esto y mostrarle el
resultado**:

1. Trabajar en ramas; a `master` solo se llega por merge pedido por el usuario.
2. Correr y que pasen: `bun run test` (API, requiere `bun run db:up`),
   `bun run test:web` y `bun run typecheck` (más `bun run lint`).
3. Si el cambio trae una migración nueva: pedir al usuario que haga **ese mismo
   día** un export manual de Render (Recovery > Create export) antes del merge.
4. Migraciones destructivas (borrar columnas o tablas) **en dos pasos**: primero
   dejar de usar la columna en el código y desplegar; borrarla en un deploy
   posterior.
5. Antes de confirmar el merge, resumir al usuario: qué cambia, si hay
   migración y si es destructiva.

## Decisiones ya tomadas (ver `1.md`)

PWA instalable; BD relacional en la nube; JavaScript/TypeScript; el celular hace
lo mismo que la PC (`REQUIREMENTS.MD` sección 8); backups requeridos; historial de precios por línea de orden; concepto
por orden.
