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
| `documents` | ⏳ Not started | | |
| `templates` (including `scan/`) | ⏳ Not started | | |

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

## Other tech debt (found while refactoring `users` and `auth`)

| Location | Problem | Severity |
|---|---|---|
| `nest-cli.json` | `npm run build` (SWC) does not type-check, so type errors only show up with `npx tsc --noEmit`. Add a `typecheck` script and run it in CI | Medium |
| `src/modules/templates/templates.service.ts:65,71` | oxlint `no-misused-spread`: spreading a class instance | Low |
| `src/modules/documents/documents.service.ts:62` | oxlint `no-misused-spread` | Low |
| `src/modules/templates/templates.service.ts:195` | Parameter `updateTemplateDto` is unused | Low |
| `src/core/transform.interceptor.ts:12` | Generic `T` is unused | Low |
| `src/decorator/customize.ts` | Shared decorators (`@Public`, `@Roles`, `@CurrentUser`…) live outside `src/common/decorators/`, which CLAUDE.md requires. Clean up in the `common` standardisation pass (keep re-exports at the old path since `documents`, `templates` and `auth` import it) | Low |
| `src/core/origin.guard.ts`, `src/modules/auth/guards/` | Global guards (`OriginGuard`, `JwtAuthGuard`, `RolesGuard`) are registered in `AppModule` but scattered; consider moving them to `src/common/guards/` in the same pass | Low |
| `src/app.module.ts:19` | `dns.setServers(["1.1.1.1"])` changes DNS for the whole process on module import, implicitly and hard to test | Low |
