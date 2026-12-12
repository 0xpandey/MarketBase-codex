# MarketPulse production configuration and operations

This guide covers application-level preparation only. No production deployment or infrastructure provisioning is performed by this repository.

## Production configuration

Use Node.js 22+ and a supported MongoDB Community Edition deployment. Keep `.env` outside source control and provide it through the host's protected secret mechanism. Set `NODE_ENV=production`, `API_HOST` to the private interface, `API_PORT`, `MONGODB_URI`, two independent random secrets of at least 32 bytes (`JWT_ACCESS_SECRET` and `CSRF_SECRET`), a persistent MFA encryption keyring and active key ID, exact HTTPS `CORS_ALLOWED_ORIGINS`, `TRUST_PROXY_HOPS` to the exact number of controlled proxies, and `PUBLIC_COLLECTION_ENABLED=false` until privacy controls have been verified in the target environment. Do not use wildcard origins. Production startup rejects missing secrets, database URI, and origin configuration.

Terminate TLS at a trusted reverse proxy. The proxy must reject plaintext external traffic, forward only the configured number of proxy hops, and preserve the original host and protocol safely. Restrict direct access to the API listener. The application emits HSTS in production; the proxy remains responsible for HTTPS and forwarded-protocol policy. Use secure, HTTP-only, same-site refresh/CSRF cookies as configured by the authentication transport. Admin must complete MFA bootstrap before normal use. Do not expose API, MongoDB, or Vite development servers publicly.

MongoDB must require authentication and use encrypted storage. Protect local database files with host volume encryption (for example, BitLocker on Windows) and restrict OS access. When MongoDB traffic crosses a host boundary, configure MongoDB TLS and verify the certificate. Store the keyring separately from the database and preserve old key IDs during rotation until re-encryption is complete. Only MFA secrets and enquiry payloads use application-level encryption; other persisted records depend on MongoDB/host encryption at rest.

Website tracking and demo enquiry collection are disabled by default in production. Enable them only after the operator has verified consent grant/withdrawal, visitor proof handling, deletion, retention, indexes, transaction-capable MongoDB topology, and the privacy notice for the deployment. Use `PUBLIC_COLLECTION_ENABLED=true` only for that verified environment. This setting enables public collection routes; it does not assert legal compliance.

## Build, startup, and health

From the repository root:

```powershell
npm ci
npm run build
npm run --workspace=@marketpulse/api db:indexes
npm run --workspace=@marketpulse/api bootstrap:admin
npm run --workspace=@marketpulse/api start
```

Serve the built employee web client as static files from an HTTPS origin listed in `CORS_ALLOWED_ORIGINS`; configure its `VITE_API_BASE_URL` at build time. The public ERP site is a separate frontend and must be built and hosted only if collection/customer walkthrough pages are required. Do not run Vite's development server in production.

`GET /api/v1/health/live` reports process liveness. `GET /api/v1/health/ready` reports MongoDB readiness and returns 503 while the database is unavailable. Neither endpoint returns connection details. Structured application logs omit request bodies, credentials, tokens, visitor IDs, and enquiry contents. Review host log access/retention and alert on startup, readiness, and recurring maintenance errors.

The reminder sweep starts after MongoDB connects and checks due reminders every 30 seconds. The privacy retention sweep starts after connection and repeats every 24 hours. Both are idempotent; MongoDB transactions are required. Keep one application process for the approved deployment model. If process count changes, validate transaction retry and scheduler behavior first.

## Indexes

Run `npm run --workspace=@marketpulse/api db:indexes` after a fresh database install and after a release adding indexes. The command imports model definitions and calls Mongoose `createIndexes()`; it creates declared indexes and does not run `syncIndexes()` or drop undeclared indexes. Review command output and database index state before accepting traffic. Index construction on large collections can consume resources; schedule it appropriately.

## Basic backup and restore

Install MongoDB Database Tools from MongoDB's official distribution on the operator workstation. Keep the URI in a protected environment variable and use a unique, access-controlled backup destination. Example PowerShell commands:

```powershell
$env:BACKUP_URI = 'mongodb://.../marketpulse?authSource=admin'
$backupFile = 'D:\MarketPulseBackups\marketpulse-2026-12-09.archive.gz'
mongodump --uri $env:BACKUP_URI --archive=$backupFile --gzip
```

Protect the archive as sensitive CRM data, copy it to an access-controlled encrypted location, and record the backup time and completion result without logging the URI. Periodically test restoration into a separate empty database using a separately scoped restore URI:

```powershell
$env:RESTORE_URI = 'mongodb://.../marketpulse_restore?authSource=admin'
mongorestore --uri $env:RESTORE_URI --archive=$backupFile --gzip
```

Confirm restored collections and indexes, then run an application readiness check against the restored environment. Do not point restore commands at a live database or add `--drop` without an independently reviewed recovery procedure. This is a manual basic backup/restore procedure; automated disaster recovery, point-in-time recovery, HA, and recovery objectives are outside this milestone.

## Retention and privacy operations

Retention processing removes Website events at 180 days and pseudonymizes/removes enquiry payload and PII-bearing note history at 365 days while retaining non-PII business audit fields. Withdrawal verifies visitor proof, deletes that visitor's Website events, removes visitor/session associations from retained enquiries, and causes intent to be recomputed from remaining eligible facts. Companies, Contacts, Leads, and Manual Activities are not cascade-deleted. Minimal deletion audit records expire after the initial 365-day target. Review these targets with applicable privacy requirements before production use.

## Operational limitations

This repository does not verify a live deployment, reverse proxy, host encryption, MongoDB authentication/TLS, backup execution, restore execution, legal compliance, or external monitoring. Capture those checks in the operator's release record.
