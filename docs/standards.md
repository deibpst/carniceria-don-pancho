# Estándares de calidad

Reglas decididas por el usuario (2026-11-15). Lo no definido está marcado
**PENDIENTE**; no se rellena con suposiciones. Siempre aplicar la skill
`ponytail` (la solución más simple que funcione). Prioridad del proyecto:
**excelente UX**.

## Tipos

- TypeScript estricto. **Prohibido `any`**; si algo no tiene tipo, `unknown` y
  se valida.
- Typesafety de extremo a extremo, **planeado antes de implementar**: primero el
  contrato (rutas, entradas, salidas), luego código.
- Tipos compartidos entre `apps/api` y `apps/web`: paquete `packages/contract`
  con esquemas `zod` (decidido 2026-11-17).

## Datos

- Toda llamada a la API en el front pasa por **TanStack Query**. Ninguna
  llamada directa dentro de componentes.

## Carga

- **Skeleton loaders** en toda carga, con el mismo padding y márgenes del
  contenido real. **Sin spinners.**

## Celular

- Un solo modo: el celular hace lo mismo que la PC (usuario, 2026-12-03,
  `REQUIREMENTS.MD` sección 8). Toda pantalla se diseña y revisa también en
  pantalla angosta.
- Toda escritura que **suma** (crear orden, abono, llegada, ajuste de stock)
  manda `Idempotency-Key` y la API la aplica una sola vez. Una escritura nueva de
  ese tipo hace lo mismo.

- Navegación en pantalla angosta (< 1024 px): barra inferior que se queda a la
  vista; sesión y tema en "Cuenta". Es la **única excepción** a "sin elementos
  superpuestos" (usuario, 2026-12-03). La excepción incluye el
  aviso de actualización fallida, fijo abajo en todas las pantallas, PC incluida
  (usuario, 2026-12-04, P87).

## Estilos

- Valores de diseño solo desde **tokens** (variables CSS): colores, espaciado,
  tipografía, duraciones. Nada escrito a mano en componentes.
- Duraciones (delegado al desarrollador, 2026-11-17): `--duration-fast: 100ms`
  (hover, `:active`, focus), `--duration-base: 180ms` (tema, paneles), curva
  `ease-out`, sin `delay`.
- **Fuente: Geist Mono**, definida en una sola variable (p. ej.
  `--font-family`) para cambiarla en un solo lugar. **Sin Inter.**
- **Sin degradados.**
- **Modo claro y oscuro** implementados; ambos usan los mismos tokens.
- Interruptor de tema: **un solo botón con un SVG a la vez** (sol en modo
  oscuro, luna en modo claro); al hacer clic cambia al otro. `aria-label`
  que cambia con el tema (p. ej. "Cambiar a modo oscuro").
  - Color del ícono: token de **alto contraste** en ambos temas; **no usa el
    acento**.
  - Estados hover, `:active` y focus (en móvil no hay hover: el feedback de
    toque es necesario). Transiciones cortas, duración en token.
  - Tema inicial: `localStorage`; si no hay valor, el del sistema
    (`prefers-color-scheme`). Se guarda la elección.
  - Script de arranque en el `<head>`, antes de pintar (evita parpadeo), con
    `try/catch` en `localStorage`. Un solo componente/hook, sin copias por
    página.
  - El tema se aplica con `data-theme` en `<html>` y tokens CSS por tema.
  - Referencia revisada: `deibpst/webtools-project/ProyectoFinal`
    (`rootstyle.css`, `switch.js`). De ahí se descartó: píldora con círculo
    deslizante, transiciones de `.3s`, `let`/`const` omitido en el script, y
    el bloque duplicado por página.
- Color de texto: **negro en modo claro, blanco en modo oscuro** (decidido
  2026-11-17).
- Color de acento: `rgb(178 56 50)` (decidido 2026-11-17). **Nunca como color
  de texto.** Solo para detalles de UI: hover y animación de hover en botones
  y, si acaso, otros detalles menores. Nada más.
- Márgenes y padding **consistentes** (escala de espaciado en tokens). Nunca
  elementos pegados: siempre separados, para armonía visual. **Sin elementos
  superpuestos.**
- Siempre **responsive**.

## Interacción

- Todo elemento accionable tiene estados distintos **antes de presionar
  (hover/enfoque), al presionar (`:active`, mientras se mantiene el clic) y
  después de presionar**. Ej.: el botón cambia de color al mantener el clic,
  antes del release.
- Sensación **snappy pero smooth**: transiciones cortas, sin desvanecimientos
  lentos. Duraciones en tokens; valores en ms: **PENDIENTE**.

## Accesibilidad

- Todo campo de formulario con `label`.
- Contraste suficiente en ambos temas (criterio WCAG AA, 4.5:1 en texto normal;
  **no verificado en doc oficial**).
- Botones con nombre claro y uso completo con teclado.

## Tests

- Lógica de dinero, stock y periodos (CDMX, semana desde lunes) con test antes
  de implementar (TDD).
- Vitest (decidido 2026-11-17). Integración de API contra Postgres en Docker
  local. Niveles propuestos: unit, integración de API, componentes, pocos E2E
  (herramienta de E2E: **PENDIENTE**).

## Flujo de implementación

- Contrato primero; después agentes en paralelo (API / web / tests) solo si
  tocan archivos distintos; revisión del diff al final.
- Automatización (decidido 2026-11-17): linter `oxlint` en web y api, se
  corre a mano. **Sin hooks y sin CI.**
