# TECH DEBT

Tracks progress of the backend refactor to the architecture in [CLAUDE.md](CLAUDE.md)
(`controller → service → repository → schema`, Mongoose `.lean()`, no `any`).

Vietnamese translation: [TECH_DEBT.vi.md](TECH_DEBT.vi.md).

Status: ✅ Done · 🚧 In progress · ⏳ Not started

## Progress by module

| Module | Status | Date | Notes |
|---|---|---|---|
| `users` | ✅ Done | 2026-12-04 | See details below |
| `auth` | ✅ Done | 2026-12-04 | See details below |
| `common` layer (shared infrastructure) | ✅ Done | 2026-12-04 | See details below |
| `documents` | ⏳ Not started | | |
| `templates` (including `scan/`) | 🚧 In progress | 2026-12-04 | Scan layout fidelity: tickets 01–07 done, see below |

## ✅ `users` (done 2026-12-04)

**Done**
- Moved every Mongoose query into `repositories/` (`UserRepository`, `RefreshTokenRepository`, `LockRepository`); services no longer inject a `Model`.
- Every read-only query uses `.lean<T>()`; replaced the deprecated `new: true` with `returnDocument: 'after'`.
- Removed hardcoded values into `users.constants.ts`; `toAuthUser` moved to `users.mapper.ts` (still re-exported from `users.service.ts`).
- `:id` is validated with the shared `ParseObjectIdPipe` (`src/common/pipes`).
- Split `RefreshTokensService.rotateOnce` into `issueNext` and `shareRecentRotation`.
- **Fixed the "last admin" race condition:** two concurrent demotion requests could leave the system with no admin. Changes that could remove admin rights are now queued with an atomic lease lock (`locks` collection), since standalone MongoDB has no transactions.
- Tests (integration with mongodb-memory-server): `users.service.spec.ts`, `refresh-tokens.service.spec.ts`, `users.controller.spec.ts` (HTTP contract), `parse-object-id.pipe.spec.ts`.

**Approved behaviour changes**
- A request that waits for the lock longer than 5 seconds gets 409 `'Another admin change is in progress, please try again'`.
- `findByProvider` / `findByEmail` / `recordLogin` / `create` return lean objects instead of Mongoose documents.
- Calling `UsersService.update()` directly with a malformed id throws 404; over HTTP it still returns 400 `'Invalid user ID'` (the pipe rejects it first).

**Remaining / to watch**
- `LockRepository` and the `Lock` schema live in `users`. If another module needs locks, move them to `src/common`.
- `UserCacheService` clears the whole cache when it reaches 5,000 entries; the cache is per process, so a role/status change on another instance can take up to 30 seconds to apply.

## ✅ `auth` (done 2026-12-04)

**Done**
- The controller only reads cookies/query, calls the service, sets cookies and redirects. The OAuth flow (`state` check, `oauth_tx`, code exchange with Google) moved to `OAuthFlowService`; `AuthService.completeLogin` is split into `loginExisting` / `registerNew` / `issueSession`.
- `cookies.ts` is split into `auth.constants.ts` (constants) and `AuthCookiesService` (the `secure` flag comes from `ConfigService`); `cookies.ts` only re-exports.
- New folder layout: `utils/` (`safe-next`, `oauth-tx` with `parseCallback`), `policies/email-domain.ts`, `strategies/jwt.strategy.ts`.
- Removed the implicit `any` on `req.user`: `src/types/express.d.ts` extends `Express.User` to `AuthUser`; `RolesGuard` and `@CurrentUser()` are typed.
- Removed the `users → auth` dependency: `REFRESH_TTL_MS` moved to `users.constants.ts`.
- Removed duplication: `isDuplicateKey` → `isDuplicateKeyError` (common); the JWT secret/algorithm share `JWT_ALGORITHM`.
- **B1:** `FixedWindow` has a hard cap on keys (expired windows are evicted first, then the oldest); `/auth/refresh` also has a ceiling of 300 requests/minute/IP.
- **B2:** unexpected errors in the callback (DB failure, user deleted mid-flow) redirect to `/login?error=server` instead of returning JSON.
- New tests: `auth.service.spec`, `oauth-flow.service.spec`, `auth-cookies.service.spec`, `rate-limit.guard.spec`, `oauth-tx.spec`, `safe-next.spec`, `email-domain.spec`, `fixed-window.spec`; plus an e2e case for `error=server`.

**Accepted trade-offs** (details in [CLAUDE.md](CLAUDE.md#auth-design-trade-offs-accepted-do-not-fix-without-asking))
- B3: login rate limit is per IP, so an office behind NAT shares 20 attempts per minute.
- B4: `ADMIN_EMAILS` only promotes; another admin cannot permanently demote someone on the list.
- B5: an access token stays valid for up to 15 minutes after logout; disabling/demoting takes effect within ~30 seconds.

**Remaining / to watch**
- B6: cookies only get `Secure` when `NODE_ENV=production`. Check this variable in the deploy process, or add an explicit `COOKIE_SECURE` variable.
- B7: rate limits are in per-process memory; with several instances they need a shared store (for example Redis).

## ✅ `common` layer (done 2026-12-04)

**Done**
- Gathered shared infrastructure into `src/common/`: `decorators/` (`@Public`, `@ResponseMessage`), `guards/origin.guard.ts`, `interceptors/transform.interceptor.ts`, `rate-limit/fixed-window.ts`, `utils/` (`sanitize-html.ts`, `file-type.ts`, `text.ts`). Deleted `src/decorator/` and `src/helpers/` outright and fixed the 19 import lines directly (no re-exports left behind).
- `@Roles` and `@CurrentUser` moved to `modules/auth/decorators/`; `common/` is a leaf layer and imports nothing from `modules/`.
- `TransformInterceptor`: removed `data: any` and the redundant generic `T` (type `ApiResponse<T>`); the response format is unchanged.
- `app.module.ts`: cleaned up imports, `APP_GUARD`/`APP_INTERCEPTOR` come from `@nestjs/core`, removed the module-level `dns.setServers`. `createObserveModule()` moved to `src/observe.ts`.
- `dns.setServers` moved to `main.ts` and reads `DNS_SERVERS` (default `1.1.1.1` as before, `system` for the OS DNS). Added `PORT`, `TRUST_PROXY` and `DNS_SERVERS` (all optional) to env validation.
- `nest-cli.json`: `"typeCheck": true`, so `npm run build` fails on type errors; added an `npm run typecheck` script.
- Unit tests run in the same Jest environment as e2e (`test/helpers/node-environment.cjs`) so the real sanitize-html can be tested.
- New tests: `sanitize-html`, `text` (`removeAccents`), `transform.interceptor`, `origin.guard`, the decorators, `config/dns`.

**Remaining / to watch**
- The sanitizer keeps `target`/`rel` on `<a>` as the user sent them and does not force `rel="noopener noreferrer"` (recorded in a test). Modern browsers imply `noopener` for `target="_blank"`; add `transformTags` if older browsers must be supported.
- `@nestjs/observe`: only `ObserveInstrument` is wired into `main.ts`; `ObserveModule.forRoot()` is not in `imports`, so the APM agent neither records nor sends telemetry. Turning it on is a decision to send data to an external service (needs `OBSERVE_APP_KEY` / `OBSERVE_APP_SECRET`, ideally with `enabled` per environment).
- `PORT` is still read through `process.env` in `main.ts` (before `ConfigService` exists), but it is now validated.

## 🚧 Scan layout fidelity (spec `.scratch/scan-layout-fidelity/`)

| Ticket | Status | Date |
|---|---|---|
| 01 Corpus harness and baseline | ✅ Done | 2026-12-04 |
| 02 Engine-neutral geometry | ✅ Done | 2026-12-04 |
| 03 FR-L1 line breaks | ✅ Done | 2026-12-04 |
| 04 FR-L4 stamp filter + droppedText | ✅ Done | 2026-12-04 |
| 05 FR-L2 layout table + Word round trip | ✅ Done | 2026-12-04 |
| 06 FR-L3 Decree 30 header and signature block | ✅ Done | 2026-12-04 |
| 07 FR-L5 relative size class | ✅ Done | 2026-12-04 |
| 08 Blanks from a filled form (opt-in, later) | ⏳ Not started | |

**Ticket 01 done**
- 15 recorded samples in `test/fixtures/scan/` (14 seed renders, 1 anonymised real scan); `ocr-layout.corpus.spec.ts` fails if any sample scores below `baseline.json`.
- `docxToHtml` moved out of `TemplatesService` (`templates/docx-to-html.ts`); the Azure engine exposes `analyzeAll`/`analyzeRange` and the pure `pagesFromChunks`. No behaviour change.
- Baseline for the NVQS scan: presence 20/21, align 16/21, lines 4/9, size 7/8, column 0/12, absent 0/3, CER 0.0706.
- Personal data: the real name left in `azure-layout.mapper.spec.ts` was replaced with a fake one of the same length (it remains in older git history).

**Remaining / to watch**
- FR-L4 thresholds (0.78, cluster) come from one real scan; re-check them when the team adds real scans.
- FR-L3 thresholds (signature block from 40% of the width, body text within 30%) and the "Nơi nhận" left column are measured on NVQS only (no "Nơi nhận") plus unit tests; re-check with real official letters and decisions.
- FR-L5 thresholds (1.1 / 1.25 / 1.4 of the sentence-case median) come from seed renders and two synthetic samples; re-check them on real scans. Known limit: diacritics make capitals vary by ~15%, so a 20pt title in capitals can come out as `<h2>` (spec FR-L5).
- The corpus has 17 samples: 14 seed renders, 2 synthetic sources (`scripts/scan-corpus/sources/`, FR-L5) and 1 anonymised real scan.
- Seed samples already score high, so they mostly guard against regressions; the team will add 5–10 more real scans.

## Other tech debt (found while refactoring `users`, `auth` and `common`)

| Location | Problem | Severity |
|---|---|---|
| CI | No pipeline runs `npm run typecheck`, `npm test` and `npm run test:e2e` on each PR | Medium |
| `src/modules/templates/templates.service.ts:32,38` | oxlint `no-misused-spread`: spreading a class instance | Low |
| `src/modules/documents/documents.service.ts:62` | oxlint `no-misused-spread` | Low |
| `src/modules/templates/templates.service.ts:157` | Parameter `updateTemplateDto` is unused | Low |
