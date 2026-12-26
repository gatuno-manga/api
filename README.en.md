<p align="center"><img alt="Gatuno API logo" src=".github/assets/logo.svg" width="96" /></p>

<h1 align="center">Gatuno API</h1>

<p align="center">Gatuno API in NestJS with GraphQL, MySQL and Kafka</p>

<p align="center"><b>English</b> · <a href="README.md">Português (BR)</a></p>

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

# 📖 About

The Gatuno API is the backend of **Gatuno**, a system to organize and share a personal collection of manga and e-books on a local network. It serves the [web frontend](https://github.com/gatuno-manga/web) and the [app](https://github.com/gatuno-manga/app), stores the library, and coordinates the other services: it asks the [Gatuno Scraper](https://github.com/gatuno-manga/scrapper) to collect works and the [Gatuno File Processor](https://github.com/gatuno-manga/file-processor) to process images, both through Kafka.

It is built with **NestJS 11** and TypeScript and exposes REST (documented with Swagger, at `/api/docs`) and GraphQL with Apollo (at `/api/graphql`). Its main features are:

- **Library:** works, chapters, pages and covers, registered source websites, requests for new works, and scheduled automatic updates of the works.
- **Users:** reading progress, saved pages, favorites, reviews, public or shared collections, and sync with the app.
- **Authentication:** JWT with refresh tokens, passkeys (WebAuthn), MFA, API keys, and sign-in with Google, Discord and GitHub.
- **Real time:** events over Socket.IO and MQTT (EMQX), and Web Push notifications.
- **Infrastructure:** MySQL with master-slave replication behind ProxySQL (TypeORM), Redis for cache and BullMQ queues, Meilisearch for search, and S3-compatible storage (RustFS) for files.
- **Operations:** health checks at `/api/health`, Prometheus metrics at `/api/metrics`, structured logs with Pino, and database backup and migration scripts in `scripts/`.

# 📋 Motivation

We live in an era where access to digital information is essential, yet volatile. Online platforms can disappear, content can be removed, and what is available today may not be tomorrow. This dependence on external sources is a constant fragility, a risk of losing access to works we consider important.

# 💻 Getting Started

### Requirements

- [Docker](https://docs.docker.com/get-started/get-docker/) with Docker Compose (Docker option)
- [Node.js](https://nodejs.org/en/download) 24.14.0 (local execution)
- The services the API depends on, reachable over the network (local execution): [MySQL](https://dev.mysql.com/downloads/mysql/) 8.4, [Redis](https://redis.io/downloads/) 7.4, [Apache Kafka](https://kafka.apache.org/downloads) 4.0.2, [Meilisearch](https://www.meilisearch.com/docs/learn/self_hosted/install_meilisearch_locally) v1.12, an MQTT broker such as [EMQX](https://www.emqx.com/en/downloads-and-install/broker) 5.8.0, and S3-compatible storage such as [RustFS](https://github.com/rustfs/rustfs)

### Installation

1. Clone the repository:

   ```sh
   git clone https://github.com/gatuno-manga/api.git
   ```

2. Enter the project directory and create `.env` from the example:

   ```sh
   cd api
   cp .env.example .env
   ```

#### Option 1: Docker

3. Start the API and its infrastructure (a MySQL master with two replicas, ProxySQL, Redis, Kafka, EMQX, Meilisearch and RustFS). MySQL replication is set up by the `database/master/init.sh` and `database/slave/init.sh` scripts.

   ```sh
   # development, with hot reload and the debugger on port 9229
   docker compose -f docker-compose.common.yml -f docker-compose.dev.yml up -d --build

   # production: set NODE_ENV, API_HOST and APP_HOST in .env first
   docker compose -f docker-compose.common.yml -f docker-compose.prod.yml up -d --build
   ```

   The API listens on `http://localhost:3000`, or on the port set in `API_PORT`.

4. Optional: the development tools (phpMyAdmin, Redis Commander and Kafka UI) and the monitoring stack (Prometheus, Grafana, Loki, Promtail and Alertmanager) have their own Compose files.

   ```sh
   docker compose -f docker-compose.tools.yml up -d
   docker compose -f docker-compose.monitoring.yml up -d
   ```

#### Option 2: Local execution

3. Point `.env` at the running services (`DB_HOST`, `DB_PORT`, `REDIS_HOST`, `KAFKA_HOST`, `MEILI_HOST`, `RUSTFS_ENDPOINT`, `NANOMQ_HOST`) and add `API_URL` and `APP_URL`, which Compose builds in the Docker option. For example:

   ```env
   API_URL=http://localhost:3000
   APP_URL=http://localhost:4200
   ```

4. Install the dependencies and start in development mode:

   ```sh
   npm ci
   npm run start:dev
   ```

   For production, build and start the compiled output:

   ```sh
   npm run build
   npm run start:prod
   ```

### MQTT over TLS

Since version v1.19.0, the Compose EMQX also serves MQTT over TLS, on host port 8884. This is the minimum version for live sync of the v1.0.0 app on https servers. The MQTT port without TLS (`NANOMQ_PORT`) stays the same, for the v0.x apps.

1. Put the certificate with its full chain (`fullchain.pem`) and the key (`privkey.pem`) in `emqx/certs`, or in the folder set in `NANOMQ_TLS_CERT_DIR`. The certificate must be valid for the same host as the API, and EMQX runs as uid 1000, which must be able to read both files.
2. Set `NANOMQ_TLS_ENABLED=true` in `.env`, open the port in the firewall and recreate the broker and the API, which tells clients the port and the TLS flag, with `docker compose up -d emqx api`, using the same `-f` files as the installation.

With Let's Encrypt, copy the files instead of pointing to `/etc/letsencrypt/live`, which only holds links to files that only root can read. A certbot deploy hook can do it on every renewal:

```sh
install -o 1000 -m 644 "$RENEWED_LINEAGE/fullchain.pem" /path/to/api/emqx/certs/fullchain.pem
install -o 1000 -m 600 "$RENEWED_LINEAGE/privkey.pem" /path/to/api/emqx/certs/privkey.pem
```

EMQX starts using the renewed certificate in about 2 minutes, without a restart. If the files were missing when it started, the TLS port refuses every connection, and it must be restarted once they are in the folder: `docker restart gatuno-emqx`.

# ⚙️ Environment Variables

| Variable | Description | Default |
| :--- | :--- | :--- |
| `COMPOSE_FILE` | Compose files used by `docker compose` without `-f`, separated by `:`. | - |
| `NODE_ENV` | Application environment (`development`, `production` or `test`). Outside `production`, the GraphQL playground and Swagger are enabled. | `development` |
| `ENABLE_SWAGGER` | Enables Swagger in any environment, production included. | `false` |
| `API_PORT` | Host port mapped to the API's port 3000 in Docker Compose. | - |
| `API_HOST` | Public host of the API. Compose builds `API_URL` as `<API_SCHEME>://<API_HOST>`. | - |
| `APP_HOST` | Public host of the frontend. Compose builds `APP_URL` as `<APP_SCHEME>://<APP_HOST>`. | - |
| `API_SCHEME` | Scheme of `API_URL`. | `https` |
| `APP_SCHEME` | Scheme of `APP_URL`. | `https` |
| `ALLOWED_URL` | Origins allowed by CORS, comma-separated. When empty, `APP_URL` is used. | `APP_URL` |
| `DB_TYPE` | Database type in TypeORM. Required. | - |
| `DB_NAME` | Database name. Required. | - |
| `DB_USER` | Database user. Required. | - |
| `DB_PASS` | Database password. Required. | - |
| `DB_HOST` | Database host. In Compose, the API talks to ProxySQL. | `proxysql` |
| `DB_PORT` | Database port. Required. In Compose, it is ProxySQL's port 6033. | - |
| `DB_MASTER_EXTERNAL_PORT` | Host port mapped to the MySQL master in the development Compose file. | - |
| `DB_SLAVE_1_EXTERNAL_PORT` | Host port mapped to the first replica. | - |
| `DB_SLAVE_2_EXTERNAL_PORT` | Host port mapped to the second replica. | - |
| `DB_REPL_USER` | Replication user created on the master and used by the replicas. | - |
| `DB_REPL_PASS` | Password of the replication user. | - |
| `REDIS_HOST` | Redis host. Required. | - |
| `REDIS_PORT` | Redis port. | `6379` |
| `REDIS_PASSWORD` | Redis password. | - |
| `JWT_ACCESS_SECRET` | Secret for access tokens. Change it in production. | `default_secret` |
| `JWT_ACCESS_EXPIRATION` | Access token lifetime (`15m`, `1h`…). | `15m` |
| `JWT_REFRESH_SECRET` | Secret for refresh tokens. Change it in production. | `default_refresh_secret` |
| `JWT_REFRESH_EXPIRATION` | Refresh token lifetime. | `7d` |
| `JWT_ISSUER` | Token issuer (`iss`). | `gatuno-auth` |
| `JWT_AUDIENCE` | Token audience (`aud`). | `gatuno-api` |
| `WEBAUTHN_RP_NAME` | Relying Party name shown in passkeys. | `Gatuno` |
| `WEBAUTHN_RP_ID` | Relying Party ID for passkeys. When empty, the host of `APP_URL` is used. | host of `APP_URL` |
| `ANDROID_PACKAGE_NAME` | Android app package for App Links and passkeys. | `com.gatuno.app` |
| `ANDROID_SHA256_FINGERPRINTS` | SHA-256 fingerprints of the app certificate, comma-separated. | - |
| `ANDROID_APPS` | JSON array with several apps (`packageName` and `sha256Fingerprints`). When set, it overrides the two above. | - |
| `MFA_ENCRYPTION_SECRET` | Secret that encrypts MFA data, at least 16 characters long. | `JWT_REFRESH_SECRET` |
| `USERADMIN_EMAIL` | Email of the initial administrator. Required. | - |
| `USERADMIN_PASSWORD` | Password of the initial administrator. Required. | - |
| `CHAPTER_SCRAPING_CONCURRENCY` | Concurrency of the chapter scraping queue. | `6` |
| `COVER_IMAGE_CONCURRENCY` | Concurrency of the cover queue. | `3` |
| `FIX_CHAPTER_CONCURRENCY` | Concurrency of the chapter fix queue. | `2` |
| `BOOK_UPDATE_CONCURRENCY` | Concurrency of the work update queue. | `2` |
| `RUSTFS_ACCESS_KEY` | RustFS access key, used by the storage container and its init script. | `rustfsadmin` |
| `RUSTFS_SECRET_KEY` | RustFS secret key. | `rustfsadmin` |
| `RUSTFS_BUCKET` | Default bucket for files. | `gatuno-files` |
| `RUSTFS_ENDPOINT` | S3 endpoint used by the API. | `http://rustfs:9000` |
| `RUSTFS_PUBLIC_URL` | Public URL of the files. When empty, `<API_URL>/api/data` is used. | `<API_URL>/api/data` |
| `RUSTFS_REGION` | S3 region. | `us-east-1` |
| `RUSTFS_EXTRA_REFERERS` | Extra referers allowed on the public buckets, comma-separated. In Compose, the value comes from `ALLOWED_URL`. | - |
| `RUSTFS_PUBLIC_BUCKETS` | Buckets with public read access by Referer, space-separated. | `books users processing system` |
| `KAFKA_HOST` | Kafka broker host. | `kafka` |
| `KAFKA_PORT` | Internal Kafka broker port. | `9092` |
| `KAFKA_PORT_EXTERNAL` | Host port mapped to Kafka's external listener. | `9092` |
| `PHPMYADMIN_PORT` | phpMyAdmin port in `docker-compose.tools.yml`. | - |
| `REDISCOMMANDER_PORT` | Redis Commander port in `docker-compose.tools.yml`. | - |
| `NANOMQ_HOST` | MQTT broker host. In Compose, it is EMQX. | `nanomq` |
| `NANOMQ_PORT` | MQTT port of the broker. In Compose, it is only the host port: the API always uses the internal port 1883. Use only the number: the API does not start with an address in it, such as `127.0.0.1:1883`. | `1883` |
| `NANOMQ_TLS_ENABLED` | Turns on MQTT over TLS in the Compose EMQX. See [MQTT over TLS](#mqtt-over-tls). | `false` |
| `NANOMQ_TLS_PORT` | Host port for MQTT over TLS. Compose publishes it even while TLS is off. Only the number here too. | `8884` |
| `NANOMQ_TLS_CERT_DIR` | Host folder with `fullchain.pem` and `privkey.pem`. | `./emqx/certs` |
| `NANOMQ_WS_PORT` | MQTT over WebSocket port. | `8083` |
| `NANOMQ_PUBLIC_PORT` | MQTT port without TLS told to clients. Compose fills it from `NANOMQ_PORT`. | `NANOMQ_PORT` |
| `NANOMQ_ADVERTISED_PORT` | Overrides the port told to clients (proxy or external broker). `0` advertises no broker. | - |
| `NANOMQ_ADVERTISED_TLS` | Overrides whether the advertised port uses TLS. | `NANOMQ_TLS_ENABLED` |
| `VAPID_PUBLIC_KEY` | VAPID public key for Web Push (`npx web-push generate-vapid-keys`). | - |
| `VAPID_PRIVATE_KEY` | VAPID private key for Web Push. | - |
| `VAPID_SUBJECT` | VAPID contact, such as `mailto:admin@example.com`. | - |
| `WEB_PUSH_NOTIFICATIONS_URL` | Website page opened by the push of an admin message. | `/home` |
| `WEB_PUSH_BOOK_REQUESTS_URL` | Website page opened by the push of an answered book request. | `/home` |
| `WEB_PUSH_ADMIN_BOOK_REQUESTS_URL` | Website page opened for admins by the push of a new book request. | `/home` |
| `MEILI_MASTER_KEY` | Meilisearch master key. | - |
| `MEILI_HOST` | Meilisearch URL. | `http://meilisearch:7700` |
| `LOG_LEVEL` | Per-context log level rules, such as `context=AuthService;level=debug/context=*;level=info`. | `context=*;level=info` |
| `LOG_REDACT_PATHS` | Fields hidden in logs, as JSON paths, comma-separated. | auth headers, cookies and passwords |
| `LOG_SAMPLING_RATE` | Fraction of `info`, `debug` and `trace` logs that are written (0.0 to 1.0). | `1.0` |
| `METRICS_ENABLED` | Enables the Prometheus metrics endpoint. | `true` |
| `METRICS_PATH` | Metrics path. | `/api/metrics` |
| `METRICS_PREFIX` | Metrics prefix. | `gatuno_` |
| `HEALTH_HEAP_LIMIT_MB` | Heap limit, in MB, for the health check. | `300` |
| `HEALTH_RSS_LIMIT_MB` | RSS limit, in MB, for the health check. | `500` |
| `HEALTH_DISK_THRESHOLD_PERCENT` | Disk usage fraction that fails the storage health check. | `0.7` |
| `APP_VERSION` | Version reported by `/api/health/liveness`. CI images already carry it; a `Dockerfile.prod` build uses the newest `v*` tag of the clone; otherwise `0.0.0-dev`. | - |

# 🤝 Contributors

<a href="https://github.com/gatuno-manga/api/graphs/contributors">
  <picture><source media="(prefers-color-scheme: dark)" srcset="https://shieldcn.dev/contributors/gatuno-manga/api.svg?title=false&preset=transparent&border=false&mode=dark" /><img alt="Contributors" src="https://shieldcn.dev/contributors/gatuno-manga/api.svg?title=false&preset=transparent&border=false&mode=light" /></picture>
</a>

# 📄 License

Distributed under the [MIT](LICENSE) license.
