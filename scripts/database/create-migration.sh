#!/bin/bash
# Cria uma migration em branco.
#
# Uso: npm run migration:create NomeDaMudanca

set -euo pipefail

NAME="${1:-}"
if [[ ! "$NAME" =~ ^[A-Z][A-Za-z0-9]*$ ]]; then
    echo "❌ Informe o nome em PascalCase. Ex.: npm run migration:create NormalizaTitulos"
    exit 1
fi

ROOT_DIR="$(cd "$(dirname "$0")/../.." && pwd)"
TIMESTAMP="$(date +%s)000"
FILE="src/infrastructure/database/migrations/${TIMESTAMP}-${NAME}.ts"

# O throw impede que a API em modo watch rode a migration ainda vazia e a
# registre como concluída.
cat > "${ROOT_DIR}/${FILE}" <<TS
import { MigrationInterface, QueryRunner } from 'typeorm';

export class ${NAME}${TIMESTAMP} implements MigrationInterface {
	public async up(queryRunner: QueryRunner): Promise<void> {
		throw new Error('${NAME} is not written yet');
	}

	public async down(queryRunner: QueryRunner): Promise<void> {
		throw new Error('${NAME} cannot be reverted');
	}
}
TS

echo "✅ ${FILE}"
