#!/usr/bin/env bash
# Prepara un git worktree para correr tests sin pisar a otros: .env, dependencias, cliente de Prisma
# y una BD de pruebas propia (donpancho_test_<sufijo>) en el Postgres del repo principal.
#
#   scripts/worktree-setup.sh [sufijo]          # sufijo por defecto: nombre de la carpeta del worktree
#   scripts/worktree-setup.sh --drop [sufijo]   # borra la BD de ese sufijo (limpieza)
#
# Idempotente. Requiere Docker; el Postgres es el del docker-compose.yml del repo PRINCIPAL
# (nunca se levanta otro desde el worktree: chocaría en el puerto 5432).
set -euo pipefail

DROP=0
if [[ "${1:-}" == "--drop" ]]; then DROP=1; shift; fi

TOP="$(git rev-parse --show-toplevel)"
MAIN="$(dirname "$(git rev-parse --path-format=absolute --git-common-dir)")"
RAW="${1:-$(basename "$TOP")}"
if [[ "$TOP" == "$MAIN" && -z "${1:-}" ]]; then
  echo "Estás en el repo principal: usa donpancho_test (ya existe) o pasa un sufijo explícito." >&2
  exit 1
fi
# Identificador válido de Postgres (máx. 63 caracteres).
SUFFIX="$(printf '%s' "$RAW" | tr '[:upper:]' '[:lower:]' | tr -c 'a-z0-9\n' '_' | cut -c1-40)"
DB="donpancho_test_${SUFFIX}"
URL="postgresql://donpancho:donpancho@localhost:5432/${DB}"

compose() { docker compose -f "$MAIN/docker-compose.yml" "$@"; }
compose up -d db >/dev/null
for _ in $(seq 1 30); do compose exec -T db pg_isready -U donpancho >/dev/null 2>&1 && break; sleep 1; done

if [[ $DROP -eq 1 ]]; then
  compose exec -T db dropdb -U donpancho --if-exists "$DB"
  echo "BD $DB borrada"
  exit 0
fi

command -v bun >/dev/null || export PATH="$HOME/.bun/bin:$PATH"
cd "$TOP"

# .env es lo único ignorado por git que hace falta (secretos y DATABASE_URL de desarrollo).
[[ -f .env ]] || cp "$MAIN/.env" .env
{ grep -v '^TEST_DATABASE_URL=' .env || true; echo "TEST_DATABASE_URL=$URL"; } > .env.tmp && mv .env.tmp .env

bun install --frozen-lockfile
bunx prisma generate

compose exec -T db createdb -U donpancho "$DB" 2>/dev/null || echo "BD $DB ya existe"
DATABASE_URL="$URL" bunx prisma migrate deploy

echo "Listo: tests de este worktree usan $DB"
