import { readFileSync } from "node:fs";
import { parse } from "dotenv";

// BD aparte de la de desarrollo: los tests borran tablas. Cada worktree usa la suya
// (scripts/worktree-setup.sh la crea y escribe TEST_DATABASE_URL en el .env del worktree).
// Orden: variable de entorno > .env de la raíz del repo/worktree > BD compartida por defecto
// (la de siempre; créala una vez con: docker compose exec db createdb -U donpancho donpancho_test).
// Se lee solo esa clave del .env, sin cargar el resto al entorno de los tests.
const fromDotenv = (): string | undefined => {
  try {
    return parse(readFileSync(new URL("../../../../.env", import.meta.url))).TEST_DATABASE_URL || undefined;
  } catch {
    return undefined; // sin .env
  }
};

export const TEST_DB_URL =
  process.env.TEST_DATABASE_URL ?? fromDotenv() ?? "postgresql://donpancho:donpancho@localhost:5432/donpancho_test";
