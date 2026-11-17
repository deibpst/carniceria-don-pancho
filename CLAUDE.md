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
- `REQUIREMENTS.MD`: resultado consolidado (requisitos + perfil de decisión de
  los pendientes). Solo contiene lo confirmado por el usuario o marcado
  explícitamente como pendiente.

- `docs/standards.md`: estándares de calidad, UX y tests. Leerlo antes de
  implementar cualquier cosa; aplicar siempre la skill `ponytail`.

## Decisiones ya tomadas (ver `1.md`)

PWA instalable; BD relacional en la nube; JavaScript/TypeScript; móvil solo
lectura; backups requeridos; historial de precios por línea de orden; concepto
por orden.
