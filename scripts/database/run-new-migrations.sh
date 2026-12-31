#!/bin/bash
# Hook de pre-commit: roda no banco local as migrations que estão sendo
# adicionadas e barra o commit se alguma falhar.

set -euo pipefail

cd "$(git rev-parse --show-toplevel)"

NEW="$(git diff --cached --name-only --diff-filter=A -- 'src/infrastructure/database/migrations/*.ts')"
if [ -z "$NEW" ]; then
    exit 0
fi

echo "Migrations novas:"
echo "$NEW"

PORT="$(grep -E '^DB_PORT=' .env 2>/dev/null | head -n1 | cut -d= -f2- | tr -d "\"'\r" || true)"

# Sempre 127.0.0.1: um commit não pode alterar um banco remoto do .env, e o
# nome do container não resolve fora do Docker.
if [ -z "$PORT" ] || ! (exec 3<>"/dev/tcp/127.0.0.1/${PORT}") 2>/dev/null; then
    echo "⚠️  Banco local fora do ar: as migrations NÃO foram testadas. Elas rodam quando a API subir."
    exit 0
fi

DB_HOST=127.0.0.1 npm run --silent migration:run
echo "✅ Banco local em dia."
