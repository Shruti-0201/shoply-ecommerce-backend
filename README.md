# Shoply Backend

NestJS + Prisma + PostgreSQL REST API for the **Shoply** e-commerce platform. Handles JWT authentication, database-verified role-based access control (RBAC), product/category management, reviews, transactional order processing, atomic stock management, order/item cancellations, audit histories, and store settings.

> **Status:** Local development / portfolio project (not deployed to production and not production-ready).

## Key API Capabilities

- **Authentication & RBAC (`/auth/*`, `/admin/access-check`):** Customer registration, bcrypt password hashing, JWT bearer authentication, and database-backed `Role.ADMIN` verification (`RolesGuard`).
- **Storefront Catalog & Reviews (`/products/*`, `/categories/*`, `/reviews/*`):** Public product/category browsing with pre-aggregated rating averages and counts, one-review-per-user-per-product enforcement, and owner-restricted review editing/deletion. Write operations on `/products` and `/categories` require `ADMIN`.
- **Transactional Orders (`/orders/*`):** Server-authoritative pricing (`Decimal(10, 2)`), checkout-time delivery fee and threshold snapshots from `StoreSettings`, and conditional atomic stock deduction (`stock >= quantity`) inside Prisma interactive transactions.
- **Cancellations, Name Edits & Audit History:** Customer and admin support for recipient name editing (`PENDING`/`CONFIRMED`), whole-order cancellation, and partial item-quantity cancellation (`PENDING`, `CONFIRMED`, `PROCESSING`) using PostgreSQL `SELECT ... FOR UPDATE` row locking and exact-once `isStockRestored` stock restoration. Permanent order deletion (`DELETE`) is blocked (`405 Method Not Allowed`).
- **Admin Operations (`/admin/*`):** Dashboard revenue/product/order analytics, product and category CRUD, order fulfillment status transitions, customer details/order history, guarded test-customer cleanup (`@example.com` only, when all orders are cancelled with restored stock and no reviews/actor references), review moderation, admin profile/password updates, and singleton `StoreSettings` (`id = 1`, `INR` currency).

## Screenshots

Captured locally at `1440 × 900` on the Shoply storefront powered by live NestJS + PostgreSQL API responses:

### Product Catalogue & Dynamic Category Filtering (`GET /products`, `GET /categories`)
![Shoply Catalogue Consuming Backend Products and Categories APIs](docs/screenshots/product-catalogue.png)

### Product Details, Pricing, Stock & Ratings (`GET /products/:id`)
![Shoply Product Details Backed by PostgreSQL Product and Review Data](docs/screenshots/product-details.png)

### Cart Live Stock & StoreSettings Delivery Calculation (`GET /products`, `GET /store/settings`)
![Shoply Cart Consuming Live Stock and StoreSettings Thresholds](docs/screenshots/cart-store-settings.png)

## Technology Stack

- **Framework:** NestJS 12 (`@nestjs/common`, `@nestjs/core`, `@nestjs/config`, `@nestjs/passport`, `@nestjs/jwt`)
- **Language:** TypeScript 6
- **Database & ORM:** PostgreSQL 18, Prisma 6 (`@prisma/client`, `@prisma/adapter-pg`, `pg`), 10 Prisma models
- **Validation & Security:** `class-validator`, `class-transformer`, `bcrypt`, `passport-jwt`
- **Testing & Quality:** Vitest, Supertest, Oxlint, Prettier

## Project Structure

```text
shoply-backend/
├── prisma/
│   ├── schema.prisma             # PostgreSQL schema (10 models, 4 enums)
│   ├── migrations/               # Prisma migration history
│   ├── seed.ts                   # Sample categories & 27 products for fresh setup
│   ├── seed-admin.ts             # Idempotent ADMIN account bootstrap script
│   ├── qa-fixtures.ts            # Deterministic fixture seeder for shoply_qa
│   └── qa-runner.ts              # Guarded QA command runner (shoply_qa only)
├── src/
│   ├── auth/                     # JWT strategy, RolesGuard, fail-fast secret helper
│   ├── products/                 # Public product reads & admin-protected writes
│   ├── categories/               # Public category reads & admin-protected writes
│   ├── reviews/                  # Customer product reviews & rating summaries
│   ├── orders/                   # Checkout, cancellations, name-edit & lock helpers
│   ├── store-settings/           # Public & singleton StoreSettings service
│   └── admin/                    # Dashboard, CRUD, orders, customers, reviews, profile, settings
├── test/
│   ├── qa-db-guard.ts            # Fails unless target DB is local shoply_qa
│   ├── qa-env.setup.ts           # Vitest E2E setup loading .env.test safely
│   └── *.e2e-spec.ts             # 17 Supertest E2E suites (210 tests)
└── .github/workflows/ci.yml      # GitHub Actions CI pipeline
```

## Prerequisites

- **Node.js** 20+ (CI workflow targets Node.js 24) and **npm**
- **PostgreSQL** 18:
  - `shoply_db`: existing local development database
  - `shoply_qa`: separate local QA database dedicated to E2E testing

## Installation & Local Setup

1. **Install dependencies:**
   ```bash
   npm install
   ```

2. **Configure `.env`:**
   Copy the example environment file and replace placeholder values with your own local configuration:
   ```bash
   cp .env.example .env
   ```
   Ensure `DATABASE_URL` targets your local development database (for example `shoply_db`) and `JWT_SECRET` is set to a non-empty secret (application startup fails if `JWT_SECRET` is missing or blank).

3. **Generate Prisma client:**
   ```bash
   npx prisma generate
   ```

4. **Database migrations and seeding:**

   > **Warning:** Before running migration or seed commands, configure a **fresh local development database** and verify `DATABASE_URL` in `.env`. Never run seed commands against an existing database containing valuable data.

   ```bash
   npx prisma migrate deploy
   npx prisma db seed
   npm run seed:admin
   ```
   `npm run seed:admin` creates a dedicated `ADMIN` user from `ADMIN_NAME`, `ADMIN_EMAIL`, and `ADMIN_PASSWORD` and refuses to promote or overwrite existing `CUSTOMER` accounts.

5. **Run the API server:**
   ```bash
   npm run start:dev
   ```
   The backend listens on `http://localhost:3000` with CORS configured for frontend port `3001` (`http://localhost:3001`).

## Environment Variables

See `.env.example` for the development template:

| Variable | Required | Used By | Description |
| --- | --- | --- | --- |
| `DATABASE_URL` | Yes | Prisma / App | PostgreSQL connection URL (`shoply_db` for development; `shoply_qa` in `.env.test` for E2E). |
| `JWT_SECRET` | Yes | `AuthModule` | Required signing secret for JWT tokens (no fallback; app fails fast if empty). |
| `JWT_EXPIRES_IN` | No | `AuthModule` | Token expiration duration (defaults to `7d`). |
| `ADMIN_NAME` | For `seed:admin` | `prisma/seed-admin.ts` | Display name for initial admin bootstrap. |
| `ADMIN_EMAIL` | For `seed:admin` | `prisma/seed-admin.ts` | Unique email for initial admin bootstrap. |
| `ADMIN_PASSWORD` | For `seed:admin` | `prisma/seed-admin.ts` | Admin password (minimum 8 characters) for initial bootstrap. |
| `SHOPLY_ENV_FILE` | No | `AppModule`, `prisma.config.ts` | Selects `.env` (default) or `.env.test` (enforces `shoply_qa`). |
| `QA_ADMIN_*`, `QA_CUSTOMER_*`, `QA_CUSTOMER2_*` | For QA fixtures | `prisma/qa-fixtures.ts` | Name, email, and password variables for deterministic `shoply_qa` test accounts in `.env.test`. |

## Available Commands

| Command | Description |
| --- | --- |
| `npm run start` | Start NestJS application. |
| `npm run start:dev` | Start NestJS in watch mode on port `3000`. |
| `npm run start:debug` | Start NestJS in debug watch mode. |
| `npm run build` | Compile NestJS TypeScript build into `dist/`. |
| `npm run start:prod` | Run compiled build (`node dist/main`). |
| `npm run lint` | Run Oxlint across `src/` and `test/`. |
| `npm run format` | Format `src/` and `test/` with Prettier. |
| `npm test` | Run Vitest unit tests (`*.spec.ts`). |
| `npm run test:watch` | Run Vitest in watch mode. |
| `npm run test:cov` | Run unit tests with V8 coverage report. |
| `npm run test:debug` | Run Vitest with Node inspector enabled. |
| `npm run test:e2e` | Run E2E suites sequentially against `shoply_qa`. |
| `npm run seed:admin` | Bootstrap initial `ADMIN` account from `.env`. |
| `npm run qa:verify-db` | Verify PostgreSQL target is local `shoply_qa`. |
| `npm run qa:migrate` | Deploy Prisma migrations to `shoply_qa`. |
| `npm run qa:seed` | Seed deterministic QA fixtures into `shoply_qa`. |
| `npm run qa:start` | Start dev server guarded against `shoply_qa`. |
| `npx tsc --noEmit` | Run TypeScript type checking. |
| `npx prisma validate` | Validate `prisma/schema.prisma`. |

## Authentication & Authorization

- Global `ValidationPipe` strips and rejects unknown request properties (`whitelist: true`, `forbidNonWhitelisted: true`).
- `JwtAuthGuard` validates `Authorization: Bearer <token>` signatures via `JwtStrategy`.
- `RolesGuard` queries PostgreSQL on `Role.ADMIN` routes to verify the user's current database role rather than trusting stale JWT claims alone.

## QA Database Isolation & Testing

- **Unit & E2E Coverage:** `40` unit test files (`311` unit tests) and `17` E2E test suites (`210` E2E tests).
- **Database Separation (`shoply_db` vs `shoply_qa`):** `shoply_db` is the existing local development database, while `shoply_qa` is a separate local QA database used exclusively for E2E testing.
- **QA Isolation Guard (configured with AI assistance):**
  - `test/qa-env.setup.ts` and `test/qa-db-guard.ts` load `.env.test`, enforce `localhost`/`127.0.0.1`, verify `JWT_SECRET` length, and execute `SELECT current_database()` against PostgreSQL to abort immediately unless the active database is `shoply_qa`.
  - `AppModule` and `prisma.config.ts` enforce the same `shoply_qa` check whenever `SHOPLY_ENV_FILE=.env.test`.

### Running QA & E2E Tests Locally

Ensure `.env.test` targets local `shoply_qa` and defines `JWT_SECRET` and `QA_*` variables, then run:

```bash
npm run qa:verify-db   # Verify PostgreSQL connection targets shoply_qa
npm run qa:migrate     # Deploy Prisma migrations to shoply_qa
npm run qa:seed        # Seed deterministic QA accounts, catalog, and settings
npm run test:e2e       # Run all 17 Vitest E2E suites (210 tests) against shoply_qa
```

## CI Workflow

`.github/workflows/ci.yml` was configured with AI assistance for pushes and pull requests to `main` using an ephemeral `postgres:18` service (`shoply_qa`):

1. Creates an ephemeral `.env.test` targeting the isolated `shoply_qa` service.
2. Runs `npx prisma generate`, `npm run qa:verify-db`, `npm run qa:migrate`, and `npm run qa:seed`.
3. Executes `npm run lint`, `npm test`, `npm run test:e2e`, `npx prisma validate`, `npx tsc --noEmit`, and `npm run build`.

> **Note:** The workflow is configured in the repository, but has not yet been verified through an actual GitHub Actions run.

## Limitations & Security Notes

- **No Payment Gateway Integration:** `COD`, `UPI`, and `CARD` are selectable payment methods validated against `StoreSettings.enabledPaymentMethods`, not integrated payment gateways. No live payment capture or automated refunds exist; orders are initialized with `paymentStatus: PENDING`.
- **Local CORS & Port Configuration:** `src/main.ts` binds to port `3000` and enables CORS specifically for `http://localhost:3001`.
- **Order Preservation:** Orders cannot be deleted via `DELETE /orders/:id` or `DELETE /admin/orders/:id` (`405 Method Not Allowed`); use the cancellation endpoints instead.
