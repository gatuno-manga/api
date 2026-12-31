# Scripts de Banco de Dados

Scripts para manutenção, migração e reparo da camada de dados MySQL (master-slave).

## Mudanças no schema

A API aplica as migrations pendentes de `src/infrastructure/database/migrations/` ao subir, e não sobe se uma falhar. Alterar uma entidade **não** altera mais o banco sozinho: gere a migration, revise o SQL e faça commit dela junto com a entidade.

```bash
# Compara as entidades com o banco do .env, que precisa estar com as migrations em dia
npm run migration:generate -- src/infrastructure/database/migrations/NomeDaMudanca

# Aplica as pendentes sem subir a API
npm run migration:run

# Lista as migrations aplicadas e as pendentes
npm run migration:show

# Mostra o que falta no banco para bater com as entidades, sem alterar nada
npm run build && npm run typeorm -- schema:log
```

- O MySQL não desfaz DDL quando uma migration falha no meio. Prefira uma mudança por migration.
- Os `.sql` de `database/migrations/` são histórico: a maioria não roda no schema atual. Não adicione novos.

## Transformar ou corrigir dados

Uma migration também pode corrigir dados: um script TypeScript que roda uma vez, no início do deploy, antes de a API atender. Crie o arquivo em branco e escreva o `up`:

```bash
npm run migration:create NormalizaTitulos
```

```ts
export class NormalizaTitulos1798800000000 implements MigrationInterface {
	public async up(queryRunner: QueryRunner): Promise<void> {
		const books: { id: string; title: string }[] = await queryRunner.query(
			'SELECT id, title FROM books',
		);
		for (const book of books) {
			const title = book.title.trim().replace(/\s+/g, ' ');
			if (title === book.title) continue;
			await queryRunner.query('UPDATE books SET title = ? WHERE id = ?', [
				title,
				book.id,
			]);
		}
	}

	public async down(): Promise<void> {
		throw new Error('The original titles are not kept');
	}
}
```

- O arquivo nasce com um `throw`, para não rodar vazio. Remova-o ao escrever o `up`.
- Ao commitar uma migration nova, o hook roda as pendentes no banco local (`127.0.0.1`, na `DB_PORT` do `.env`) e barra o commit se uma falhar. Com o banco fora do ar, ele só avisa.
- Depois que ela rodou no seu banco, editar o arquivo não a roda de novo: apague a linha dela na tabela `migrations` e, se preciso, desfaça os dados.
- Se ela falhar, os dados voltam ao que eram e a API não sobe. Isso não vale se a mesma migration também alterar tabelas.
- Não importe entidades nem serviços: eles mudam, e a migration precisa continuar funcionando num banco novo.
- Se precisar de serviços da API, como o storage, ou demorar muito, use uma migration de dados em segundo plano: veja `src/infrastructure/data-migrations/`.

## Arquivos

| Script | Descrição |
|---|---|
| `apply-migrations.sh` | Legado: aplica arquivos `.sql` do diretório `database/migrations/` no container master. |
| `create-migration.sh` | Cria uma migration em branco (`npm run migration:create`). |
| `run-new-migrations.sh` | Hook de pre-commit: roda as migrations novas no banco local. |
| `recreate-slave-volume.sh` | Recria o volume de um slave MySQL do zero, fazendo reseed completo a partir do master via `mysqldump`. |
| `repair-replication.sh` | Repara a replicação master→slave sem recriar volumes — usa `STOP/RESET REPLICA` + `CHANGE REPLICATION SOURCE`. |
| `set-ptbr-scraping-language.sql` | SQL avulso: atualiza `allowedScrapingLanguages = 'pt-br'` em todos os livros. |

## Uso rápido

```bash
# Reparar replicação (quando slave dessincronizar)
./scripts/database/repair-replication.sh

# Recriar slave-1 do zero (reseed completo)
./scripts/database/recreate-slave-volume.sh slave-1 --yes
./scripts/database/recreate-slave-volume.sh both --yes
```
