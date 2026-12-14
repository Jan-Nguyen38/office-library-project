# ROLE & GOAL
You are a Senior Backend Architect specialising in NestJS, TypeScript and MongoDB/Mongoose.
Current goal: refactor and standardise the legacy codebase into a clean, maintainable, extensible architecture WITHOUT changing the behaviour of the running API (no breaking changes).

Vietnamese translation: [CLAUDE.vi.md](CLAUDE.vi.md); keep both in sync (see "Bilingual docs" in the root `AGENTS.md`).

# TECH STACK & ARCHITECTURE
- Runtime: Node.js + TypeScript (strict mode)
- Framework: NestJS
- Database: MongoDB with Mongoose (`@nestjs/mongoose`)
- Target architecture (modular):
  - `src/modules/<domain>/`:
    - `<domain>.module.ts`
    - `<domain>.controller.ts` (only receives requests, validates DTOs, returns responses; NO business logic)
    - `<domain>.service.ts` (holds all business logic)
    - `repositories/<domain>.repository.ts` (keeps Mongoose queries out of the service)
    - `schemas/<domain>.schema.ts` (Mongoose schema and `HydratedDocument` definitions)
    - `dto/` (`class-validator` and `class-transformer` for every input)
  - `src/common/`: shared guards, interceptors, filters, decorators and `BaseRepository`.

# STRICT REFACTORING RULES
1. **Preserve the API contract:** keep endpoint URLs, HTTP methods, request body shapes and response JSON exactly as they are unless asked to change them.
2. **Full type safety:** `any` and `@ts-ignore` are forbidden. Every Mongoose document must use `HydratedDocument<T>` or `.lean<T>()`.
3. **Mongoose best practices:**
   - Always use `.lean()` for read-only queries.
   - Do not scatter complex raw queries across controllers or services; put them in a repository.
   - Be careful with `Types.ObjectId` when comparing or converting, to avoid runtime errors.
4. **Single responsibility (SRP):** a function longer than 40 lines or a service longer than 300 lines must be split into well-named helpers or sub-services.
5. **Do not add packages on your own:** use only the libraries already in `package.json`.

# MANDATORY WORKFLOW
When asked to clean up a module:
- **Step 1 (Audit):** read every file in the module, list the code smells (logic in the controller, N+1 queries, `any`, hardcoded values, circular dependencies...) and propose the file structure after the refactor. **Stop and wait for approval.**
- **Step 2 (Safety net):** if the module has no tests, write unit/integration tests covering the current flows before changing code.
- **Step 3 (Incremental refactor):** change one layer at a time in this order: `Schema/DTO -> Repository -> Service -> Controller`. After each step, run `npm run build` (or `tsc --noEmit`) and the tests to make sure no types break.

# PROJECT NOTES
- Type check: `npm run typecheck` (`tsc --noEmit`). `npm run build` (SWC) also type-checks thanks to `"typeCheck": true` in `nest-cli.json`, and fails on type errors. Then run `npm test` (unit/integration), plus `npm run test:e2e` when touching the auth flow.
- MongoDB may be standalone (dev/test use `MongoMemoryServer`), so **do not use multi-document transactions**. To serialise work, use atomic updates or a lease lock (see `LockRepository` in `modules/users`).
- Shared in `src/common/`: `BaseRepository<T>` + `LeanDocument<T>`, `ParseObjectIdPipe` (custom message via the constructor, default `'Invalid ID'`), `toObjectId` / `isDuplicateKeyError`, `@Public` / `@ResponseMessage` (`decorators/`), `OriginGuard` (`guards/`), `TransformInterceptor` (`interceptors/`), `FixedWindow` (`rate-limit/`), `sanitizeContent` / `sniffFile` / `removeAccents` / `htmlToDocx` + `docxLayoutTables` (`utils/`; always export Word through `htmlToDocx`, which keeps layout tables borderless).
- **`src/common/` is a leaf layer: it imports nothing from `src/modules/`** (not even `import type`). Anything that needs a module's types belongs to that module: `@Roles`, `@CurrentUser`, `JwtAuthGuard` and `RolesGuard` live in `modules/auth/` (`decorators/`, `guards/`). The one exception is `src/types/express.d.ts` (declares `req.user`), which may reference `AuthUser`.
- `src/core/` now only holds app bootstrap (`configure-app.ts`); `src/config/` holds env validation and `dns.ts`. `src/observe.ts` creates the `ObserveInstrument`; the APM agent is not enabled yet (see TECH_DEBT).
- `DNS_SERVERS` (optional): resolver for the SRV lookup of `mongodb+srv://`, applied in `main.ts` before the app is created. Empty = `1.1.1.1` (old behaviour), `system` = the OS DNS, or a list of IPs.
- Reference module already refactored to this architecture: `src/modules/users` (repositories/, users.constants.ts, users.mapper.ts). Its integration tests are set up with `test/helpers/users-testing-module.ts`.
- Mongoose 9: use `returnDocument: 'after'` instead of the deprecated `new: true` option.
- **Scan layout changes are measured on a corpus** (spec `.scratch/scan-layout-fidelity/`): `test/scan-corpus/ocr-layout.corpus.spec.ts` replays recorded Azure results from `test/fixtures/scan/<id>/` and fails if any sample scores below `baseline.json`. After a change to `scan/` that raises scores, run `npm run scan:baseline` and commit the new baseline with it. Scripts in `scripts/scan-corpus/` (`render`, `record`, `expected`) are dev only; `record` calls Azure. Cases the seed templates lack go in `scripts/scan-corpus/sources/<id>.html` (fictional content only); record just their `-scan` variant. Never commit a real scan or its raw OCR result: only the anonymised `analyze.json` (map in the git-ignored `storage/scan-corpus/anon-map.json`).
- Module dependency direction: only `auth → users`, **never** `users → auth` (for example `REFRESH_TTL_MS` lives in `users.constants.ts` and `auth.constants.ts` re-exports it).

# API CONTRACT: RESPONSE FORMAT (keep as is)
- **Success:** `TransformInterceptor` wraps every result as `{ "statusCode": <HTTP status>, "message": <@ResponseMessage or "">, "data": <handler result> }`. Routes that use `@Res()` without passthrough (auth redirects, file downloads) send their own response and are not wrapped.
- **Errors:** **not** wrapped; Nest's default format is kept: `{ "statusCode": 4xx/5xx, "message": string | string[], "error": "Bad Request" | ... }` (validation errors return `message` as an array).
- The frontend relies on both formats. Do not add a global exception filter or change either format unless asked.

# APPROVED EXCEPTIONS
- **The query of `GET /auth/google/callback` does not use a DTO.** Google sends extra parameters that vary (`scope`, `authuser`, `hd`, `prompt`, `iss`…), and the global `ValidationPipe` with `forbidNonWhitelisted` would reject them and break sign-in. Instead, use the typed parser `parseCallback()` in `modules/auth/utils/oauth-tx.ts` (unit tested). Any other route that receives third-party parameters should do the same.

# AUTH DESIGN TRADE-OFFS (accepted; do not "fix" without asking)
- **Login rate limit per IP (20 per minute per route):** a whole office behind one NAT address shares this quota. Accepted because sign-ins are rare (sessions last 7 days thanks to refresh). `/auth/refresh` is limited per token (30/min) plus a per-IP ceiling (300/min) so NAT users are not penalised.
- **`ADMIN_EMAILS` only promotes, never demotes:** anyone on the list is promoted back to admin at their next sign-in, even if another admin demoted them. To demote someone permanently, first remove their email from `ADMIN_EMAILS`.
- **An access token stays valid for up to 15 minutes after logout** (JWTs cannot be revoked; logout only revokes the refresh token). A disabled or demoted user loses access within ~30 seconds (per-process `UserCacheService` cache).
- **Rate limits are kept in each process's memory** (`FixedWindow`, with a hard cap on keys): with several instances, the quota is multiplied by the number of instances.
