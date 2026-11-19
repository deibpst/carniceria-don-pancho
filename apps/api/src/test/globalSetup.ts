import { execFileSync } from "node:child_process";
import { TEST_DB_URL } from "./env.js";

// Aplica las migraciones a la BD de pruebas. dotenv no pisa variables ya definidas, así que gana TEST_DB_URL.
export default function setup() {
  execFileSync("bunx", ["prisma", "migrate", "deploy"], {
    cwd: new URL("../../../..", import.meta.url),
    env: { ...process.env, DATABASE_URL: TEST_DB_URL },
    stdio: "pipe",
  });
}
