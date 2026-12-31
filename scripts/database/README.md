# Scripts de Banco de Dados

Scripts para manutenção, migração e reparo da camada de dados MySQL (master-slave).

## Mudanças no schema

A API aplica as migrations pendentes de `src/infrastructure/database/migrations/` ao subir, e não sobe se uma falhar. Alterar uma entidade **não** altera mais o banco sozinho: gere a migration, revise o SQL e faça commit dela junto com a entidade.

```bash
# Compara as entidades com o banco do .env, que precisa estar com as migrations em dia
npm run migration:generate -- src/infrastructure/database/migrations/NomeDaMudanca

# Lista as migrations aplicadas e as pendentes
npm run migration:show

# Mostra o que falta no banco para bater com as entidades, sem alterar nada
npm run build && npm run typeorm -- schema:log
```

- O MySQL não desfaz DDL quando uma migration falha no meio. Prefira uma mudança por migration.
- Correções de dados que dependem do código, como conferir arquivos no storage, são migrations de dados: veja `src/infrastructure/data-migrations/`.
- Os `.sql` de `database/migrations/` são histórico: a maioria não roda no schema atual. Não adicione novos.

## Arquivos

| Script | Descrição |
|---|---|
| `apply-migrations.sh` | Legado: aplica arquivos `.sql` do diretório `database/migrations/` no container master. |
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
