<p align="center"><img alt="Gatuno API logo" src=".github/assets/logo.svg" width="96" /></p>

<h1 align="center">Gatuno API</h1>

<p align="center">API do Gatuno em NestJS com GraphQL, MySQL e Kafka</p>

<p align="center"><b>Português (BR)</b> · <a href="README.en.md">English</a></p>

<p align="center">
  <picture><source media="(prefers-color-scheme: dark)" srcset="https://shieldcn.dev/github/stars/gatuno-manga/api.svg?variant=secondary&size=sm&mode=dark" /><img alt="GitHub Stars" src="https://shieldcn.dev/github/stars/gatuno-manga/api.svg?variant=secondary&size=sm&mode=light" /></picture>
  <picture><source media="(prefers-color-scheme: dark)" srcset="https://shieldcn.dev/github/forks/gatuno-manga/api.svg?variant=secondary&size=sm&mode=dark" /><img alt="GitHub Forks" src="https://shieldcn.dev/github/forks/gatuno-manga/api.svg?variant=secondary&size=sm&mode=light" /></picture>
  <picture><source media="(prefers-color-scheme: dark)" srcset="https://shieldcn.dev/github/watchers/gatuno-manga/api.svg?variant=secondary&size=sm&mode=dark" /><img alt="Watchers" src="https://shieldcn.dev/github/watchers/gatuno-manga/api.svg?variant=secondary&size=sm&mode=light" /></picture>
  <picture><source media="(prefers-color-scheme: dark)" srcset="https://shieldcn.dev/github/contributors/gatuno-manga/api.svg?theme=emerald&size=sm&mode=dark" /><img alt="Contributors" src="https://shieldcn.dev/github/contributors/gatuno-manga/api.svg?theme=emerald&size=sm&mode=light" /></picture>
  <picture><source media="(prefers-color-scheme: dark)" srcset="https://shieldcn.dev/github/license/gatuno-manga/api.svg?variant=ghost&size=sm&mode=dark" /><img alt="License" src="https://shieldcn.dev/github/license/gatuno-manga/api.svg?variant=ghost&size=sm&mode=light" /></picture>
</p>

<p align="center">
  <img alt="TypeScript" src="https://shieldcn.dev/badge/Language-TypeScript-3178C6.svg?logo=typescript&variant=branded&size=sm" />
  <img alt="NestJS" src="https://shieldcn.dev/badge/Framework-NestJS-E0234E.svg?logo=nestjs&variant=branded&size=sm" />
  <img alt="GraphQL" src="https://shieldcn.dev/badge/API-GraphQL-E10098.svg?logo=graphql&variant=branded&size=sm" />
  <img alt="MySQL" src="https://shieldcn.dev/badge/Database-MySQL-4479A1.svg?logo=mysql&variant=branded&size=sm" />
  <img alt="Apache Kafka" src="https://shieldcn.dev/badge/Messaging-Apache_Kafka-231F20.svg?logo=apachekafka&variant=branded&size=sm" />
  <img alt="Docker" src="https://shieldcn.dev/badge/Tool-Docker-2496ED.svg?logo=docker&variant=branded&size=sm" />
</p>

# 📖 Sobre

A Gatuno API é o backend do **Gatuno**, um sistema para organizar e compartilhar uma coleção pessoal de mangás e e-books em uma rede local. Ela atende o [frontend web](https://github.com/gatuno-manga/web) e o [app](https://github.com/gatuno-manga/app), guarda a biblioteca e coordena os outros serviços: pede a coleta das obras ao [Gatuno Scraper](https://github.com/gatuno-manga/scrapper) e o processamento das imagens ao [Gatuno File Processor](https://github.com/gatuno-manga/file-processor), ambos pelo Kafka.

É feita em **NestJS 11** com TypeScript e expõe REST (documentado no Swagger, em `/api/docs`) e GraphQL com Apollo (em `/api/graphql`). Entre os recursos principais estão:

- **Biblioteca:** obras, capítulos, páginas e capas, sites de origem cadastrados, pedidos de novas obras e atualização automática das obras por agendamento.
- **Usuários:** progresso de leitura, páginas salvas, favoritos, avaliações, coleções públicas ou compartilhadas e sincronização com o app.
- **Autenticação:** JWT com refresh token, passkeys (WebAuthn), MFA, chaves de API e login com Google, Discord e GitHub.
- **Tempo real:** eventos por Socket.IO e MQTT (EMQX), e notificações Web Push.
- **Infraestrutura:** MySQL com replicação master-slave atrás do ProxySQL (TypeORM), Redis para cache e filas BullMQ, Meilisearch para busca e um storage compatível com S3 (RustFS) para os arquivos.
- **Operação:** health checks em `/api/health`, métricas Prometheus em `/api/metrics`, logs estruturados com Pino e scripts de backup e de migração do banco em `scripts/`.

# 📋 Motivo

Vivemos em uma era onde o acesso à informação digital é fundamental, porém volátil. Plataformas online podem desaparecer, o conteúdo pode ser removido e o que está disponível hoje pode não estar amanhã. Essa dependência de fontes externas representa uma fragilidade constante, um risco de perdermos o acesso a obras que julgamos importantes.

# 💻 Como iniciar

### Requisitos

- [Docker](https://docs.docker.com/get-started/get-docker/) com Docker Compose (opção Docker)
- [Node.js](https://nodejs.org/en/download) 24.14.0 (execução local)
- Os serviços de que a API depende, acessíveis pela rede (execução local): [MySQL](https://dev.mysql.com/downloads/mysql/) 8.4, [Redis](https://redis.io/downloads/) 7.4, [Apache Kafka](https://kafka.apache.org/downloads) 4.0.2, [Meilisearch](https://www.meilisearch.com/docs/learn/self_hosted/install_meilisearch_locally) v1.12, um broker MQTT como o [EMQX](https://www.emqx.com/en/downloads-and-install/broker) 5.8.0 e um storage compatível com S3, como o [RustFS](https://github.com/rustfs/rustfs)

### Instalação

1. Clone o repositório:

   ```sh
   git clone https://github.com/gatuno-manga/api.git
   ```

2. Entre no diretório do projeto e crie o `.env` a partir do exemplo:

   ```sh
   cd api
   cp .env.example .env
   ```

#### Opção 1: Docker

3. Suba a API e a infraestrutura (MySQL master e duas réplicas, ProxySQL, Redis, Kafka, EMQX, Meilisearch e RustFS). A replicação do MySQL é configurada pelos scripts `database/master/init.sh` e `database/slave/init.sh`.

   ```sh
   # desenvolvimento, com hot reload e debugger na porta 9229
   docker compose -f docker-compose.common.yml -f docker-compose.dev.yml up -d --build

   # produção: ajuste NODE_ENV, API_HOST e APP_HOST no .env antes
   docker compose -f docker-compose.common.yml -f docker-compose.prod.yml up -d --build
   ```

   A API fica em `http://localhost:3000`, ou na porta definida em `API_PORT`.

4. Opcional: as ferramentas de desenvolvimento (phpMyAdmin, Redis Commander e Kafka UI) e o monitoramento (Prometheus, Grafana, Loki, Promtail e Alertmanager) têm arquivos Compose próprios.

   ```sh
   docker compose -f docker-compose.tools.yml up -d
   docker compose -f docker-compose.monitoring.yml up -d
   ```

#### Opção 2: Execução local

3. Aponte o `.env` para os serviços que estão rodando (`DB_HOST`, `DB_PORT`, `REDIS_HOST`, `KAFKA_HOST`, `MEILI_HOST`, `RUSTFS_ENDPOINT`, `NANOMQ_HOST`) e acrescente `API_URL` e `APP_URL`, que no Docker são montadas pelo Compose. Por exemplo:

   ```env
   API_URL=http://localhost:3000
   APP_URL=http://localhost:4200
   ```

4. Instale as dependências e inicie em modo de desenvolvimento:

   ```sh
   npm ci
   npm run start:dev
   ```

   Para produção, gere o build e inicie a versão compilada:

   ```sh
   npm run build
   npm run start:prod
   ```

### MQTT sobre TLS

A partir da versão v1.19.0, o EMQX do Compose também atende MQTT sobre TLS, na porta 8884 do host. É a versão mínima para a sincronização em tempo real do app v1.0.0 em servidores https. A porta MQTT sem TLS (`NANOMQ_PORT`) continua igual, para os apps v0.x.

1. Coloque em `emqx/certs`, ou na pasta definida em `NANOMQ_TLS_CERT_DIR`, o certificado com a cadeia completa (`fullchain.pem`) e a chave (`privkey.pem`). O certificado precisa valer para o mesmo host da API, e o EMQX roda com o uid 1000, que precisa conseguir ler os dois arquivos.
2. Defina `NANOMQ_TLS_ENABLED=true` no `.env`, libere a porta no firewall e recrie o broker e a API, que anuncia a porta e o TLS aos clientes, com `docker compose up -d emqx api`, com os mesmos arquivos `-f` da instalação.

Com o Let's Encrypt, copie os arquivos em vez de apontar para `/etc/letsencrypt/live`, que só tem links para arquivos que apenas o root lê. Um deploy hook do certbot pode fazer isso a cada renovação:

```sh
install -o 1000 -m 644 "$RENEWED_LINEAGE/fullchain.pem" /caminho/da/api/emqx/certs/fullchain.pem
install -o 1000 -m 600 "$RENEWED_LINEAGE/privkey.pem" /caminho/da/api/emqx/certs/privkey.pem
```

O EMQX passa a usar o certificado renovado em cerca de 2 minutos, sem reiniciar. Se os arquivos faltavam quando ele subiu, a porta TLS recusa todas as conexões, e é preciso reiniciá-lo depois de colocá-los na pasta: `docker restart gatuno-emqx`.

# ⚙️ Variáveis de Ambiente

| Variável | Descrição | Padrão |
| :--- | :--- | :--- |
| `COMPOSE_FILE` | Arquivos Compose usados por `docker compose` sem `-f`, separados por `:`. | - |
| `NODE_ENV` | Ambiente da aplicação (`development`, `production` ou `test`). Fora de `production`, o playground do GraphQL e o Swagger ficam ativos. | `development` |
| `ENABLE_SWAGGER` | Ativa o Swagger em qualquer ambiente, inclusive em produção. | `false` |
| `API_PORT` | Porta do host mapeada para a porta 3000 da API no Docker Compose. | - |
| `API_HOST` | Host público da API. O Compose monta `API_URL` como `<API_SCHEME>://<API_HOST>`. | - |
| `APP_HOST` | Host público do frontend. O Compose monta `APP_URL` como `<APP_SCHEME>://<APP_HOST>`. | - |
| `API_SCHEME` | Esquema de `API_URL`. | `https` |
| `APP_SCHEME` | Esquema de `APP_URL`. | `https` |
| `ALLOWED_URL` | Origens liberadas no CORS, separadas por vírgula. Vazia, vale `APP_URL`. | `APP_URL` |
| `DB_TYPE` | Tipo do banco no TypeORM. Obrigatória. | - |
| `DB_NAME` | Nome do banco. Obrigatória. | - |
| `DB_USER` | Usuário do banco. Obrigatória. | - |
| `DB_PASS` | Senha do banco. Obrigatória. | - |
| `DB_HOST` | Host do banco. No Compose, a API fala com o ProxySQL. | `proxysql` |
| `DB_PORT` | Porta do banco. Obrigatória. No Compose, é a porta 6033 do ProxySQL. | - |
| `DB_MASTER_EXTERNAL_PORT` | Porta do host mapeada para o MySQL master no Compose de desenvolvimento. | - |
| `DB_SLAVE_1_EXTERNAL_PORT` | Porta do host mapeada para a primeira réplica. | - |
| `DB_SLAVE_2_EXTERNAL_PORT` | Porta do host mapeada para a segunda réplica. | - |
| `DB_REPL_USER` | Usuário de replicação criado no master e usado pelas réplicas. | - |
| `DB_REPL_PASS` | Senha do usuário de replicação. | - |
| `REDIS_HOST` | Host do Redis. Obrigatória. | - |
| `REDIS_PORT` | Porta do Redis. | `6379` |
| `REDIS_PASSWORD` | Senha do Redis. | - |
| `JWT_ACCESS_SECRET` | Segredo dos access tokens. Troque em produção. | `default_secret` |
| `JWT_ACCESS_EXPIRATION` | Validade do access token (`15m`, `1h`…). | `15m` |
| `JWT_REFRESH_SECRET` | Segredo dos refresh tokens. Troque em produção. | `default_refresh_secret` |
| `JWT_REFRESH_EXPIRATION` | Validade do refresh token. | `7d` |
| `JWT_ISSUER` | Emissor (`iss`) dos tokens. | `gatuno-auth` |
| `JWT_AUDIENCE` | Audiência (`aud`) dos tokens. | `gatuno-api` |
| `WEBAUTHN_RP_NAME` | Nome do Relying Party exibido nas passkeys. | `Gatuno` |
| `WEBAUTHN_RP_ID` | ID do Relying Party das passkeys. Vazia, usa o host de `APP_URL`. | host de `APP_URL` |
| `ANDROID_PACKAGE_NAME` | Pacote do app Android para App Links e passkeys. | `com.gatuno.app` |
| `ANDROID_SHA256_FINGERPRINTS` | Fingerprints SHA-256 do certificado do app, separadas por vírgula. | - |
| `ANDROID_APPS` | Array JSON com vários apps (`packageName` e `sha256Fingerprints`). Quando definida, substitui as duas anteriores. | - |
| `MFA_ENCRYPTION_SECRET` | Segredo que cifra os dados de MFA, com no mínimo 16 caracteres. | `JWT_REFRESH_SECRET` |
| `USERADMIN_EMAIL` | E-mail do administrador inicial. Obrigatória. | - |
| `USERADMIN_PASSWORD` | Senha do administrador inicial. Obrigatória. | - |
| `CHAPTER_SCRAPING_CONCURRENCY` | Concorrência da fila de coleta de capítulos. | `6` |
| `COVER_IMAGE_CONCURRENCY` | Concorrência da fila de capas. | `3` |
| `FIX_CHAPTER_CONCURRENCY` | Concorrência da fila de correção de capítulos. | `2` |
| `BOOK_UPDATE_CONCURRENCY` | Concorrência da fila de atualização de obras. | `2` |
| `RUSTFS_ACCESS_KEY` | Chave de acesso do RustFS, usada pelo container do storage e pelo script de inicialização. | `rustfsadmin` |
| `RUSTFS_SECRET_KEY` | Chave secreta do RustFS. | `rustfsadmin` |
| `RUSTFS_BUCKET` | Bucket padrão dos arquivos. | `gatuno-files` |
| `RUSTFS_ENDPOINT` | Endpoint S3 usado pela API. | `http://rustfs:9000` |
| `RUSTFS_PUBLIC_URL` | URL pública dos arquivos. Vazia, vale `<API_URL>/api/data`. | `<API_URL>/api/data` |
| `RUSTFS_REGION` | Região S3. | `us-east-1` |
| `RUSTFS_EXTRA_REFERERS` | Referers extras liberados nos buckets públicos, separados por vírgula. No Compose, o valor vem de `ALLOWED_URL`. | - |
| `RUSTFS_PUBLIC_BUCKETS` | Buckets com leitura pública por Referer, separados por espaço. | `books users processing system` |
| `KAFKA_HOST` | Host do broker Kafka. | `kafka` |
| `KAFKA_PORT` | Porta interna do broker Kafka. | `9092` |
| `KAFKA_PORT_EXTERNAL` | Porta do host mapeada para o listener externo do Kafka. | `9092` |
| `PHPMYADMIN_PORT` | Porta do phpMyAdmin em `docker-compose.tools.yml`. | - |
| `REDISCOMMANDER_PORT` | Porta do Redis Commander em `docker-compose.tools.yml`. | - |
| `NANOMQ_HOST` | Host do broker MQTT. No Compose, é o EMQX. | `nanomq` |
| `NANOMQ_PORT` | Porta MQTT do broker. No Compose, é só a porta do host: a API usa sempre a porta interna 1883. Use só o número: a API não inicia com um endereço junto, como `127.0.0.1:1883`. | `1883` |
| `NANOMQ_TLS_ENABLED` | Liga o MQTT sobre TLS no EMQX do Compose. Veja [MQTT sobre TLS](#mqtt-sobre-tls). | `false` |
| `NANOMQ_TLS_PORT` | Porta do host para MQTT sobre TLS. O Compose a publica mesmo com o TLS desligado. Também só o número. | `8884` |
| `NANOMQ_TLS_CERT_DIR` | Pasta do host com `fullchain.pem` e `privkey.pem`. | `./emqx/certs` |
| `NANOMQ_WS_PORT` | Porta MQTT sobre WebSocket. | `8083` |
| `NANOMQ_PUBLIC_PORT` | Porta MQTT sem TLS anunciada aos clientes. O Compose a preenche com `NANOMQ_PORT`. | `NANOMQ_PORT` |
| `NANOMQ_ADVERTISED_PORT` | Sobrescreve a porta anunciada aos clientes (proxy ou broker externo). `0` não anuncia broker. | - |
| `NANOMQ_ADVERTISED_TLS` | Sobrescreve se a porta anunciada usa TLS. | `NANOMQ_TLS_ENABLED` |
| `VAPID_PUBLIC_KEY` | Chave pública VAPID do Web Push (`npx web-push generate-vapid-keys`). | - |
| `VAPID_PRIVATE_KEY` | Chave privada VAPID do Web Push. | - |
| `VAPID_SUBJECT` | Contato VAPID, como `mailto:admin@example.com`. | - |
| `WEB_PUSH_NOTIFICATIONS_URL` | Página do site que o push de uma mensagem do admin abre. | `/home` |
| `WEB_PUSH_BOOK_REQUESTS_URL` | Página do site que o push de um pedido de livro respondido abre. | `/home` |
| `WEB_PUSH_ADMIN_BOOK_REQUESTS_URL` | Página do site que o push de um novo pedido de livro abre para os admins. | `/home` |
| `MEILI_MASTER_KEY` | Chave mestra do Meilisearch. | - |
| `MEILI_HOST` | URL do Meilisearch. | `http://meilisearch:7700` |
| `LOG_LEVEL` | Regras de nível de log por contexto, como `context=AuthService;level=debug/context=*;level=info`. | `context=*;level=info` |
| `LOG_REDACT_PATHS` | Campos ocultados nos logs, em JSON path, separados por vírgula. | cabeçalhos de autenticação, cookies e senhas |
| `LOG_SAMPLING_RATE` | Fração dos logs `info`, `debug` e `trace` que são gravados (0.0 a 1.0). | `1.0` |
| `METRICS_ENABLED` | Ativa o endpoint de métricas Prometheus. | `true` |
| `METRICS_PATH` | Caminho das métricas. | `/api/metrics` |
| `METRICS_PREFIX` | Prefixo das métricas. | `gatuno_` |
| `HEALTH_HEAP_LIMIT_MB` | Limite de heap, em MB, do health check. | `300` |
| `HEALTH_RSS_LIMIT_MB` | Limite de RSS, em MB, do health check. | `500` |
| `HEALTH_DISK_THRESHOLD_PERCENT` | Fração de uso do disco que reprova o health check do storage. | `0.7` |
| `APP_VERSION` | Versão que o `/api/health/liveness` informa. A imagem do CI já a traz; o build do `Dockerfile.prod` usa a tag `v*` mais nova do clone; sem nada disso, `0.0.0-dev`. | - |

# 🤝 Contribuidores

<a href="https://github.com/gatuno-manga/api/graphs/contributors">
  <picture><source media="(prefers-color-scheme: dark)" srcset="https://shieldcn.dev/contributors/gatuno-manga/api.svg?title=false&preset=transparent&border=false&mode=dark" /><img alt="Contribuidores" src="https://shieldcn.dev/contributors/gatuno-manga/api.svg?title=false&preset=transparent&border=false&mode=light" /></picture>
</a>

# 📄 Licença

Distribuído sob a licença [MIT](LICENSE).
