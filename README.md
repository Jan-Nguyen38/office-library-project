# Office Template Library

A library of Vietnamese office document templates (leave requests, labour contracts, meeting minutes, quotes, CVs…). Users browse and search templates, preview them, create their own copy, fill in the blanks in a rich-text editor, then download it as Word/HTML, print it, or share a read-only link.

| Part | Stack |
| --- | --- |
| `backend/` | NestJS 12, MongoDB (Mongoose), Passport JWT + Google OpenID Connect, mammoth (DOCX → HTML), html-to-docx (HTML → DOCX), Azure AI Document Intelligence (optional OCR) |
| `frontend/` | Next.js 14 (App Router), Ant Design 6, Tiptap 2 editor |

## Features

- **Sign-in with Google**, limited to allowed email domains. Every page except `/login` and `/share/<id>` needs a session. See [Authentication](#authentication).
- **Roles**: `user` and `admin`. Only admins add templates or manage users. See [Authorization](#authorization).
- **Browse & search** templates by category, with accent-insensitive keyword search (`nghi phep` matches `nghỉ phép`), grid/list views and pagination.
- **Preview** a template rendered from its `.docx`, keeping paragraph alignment and underline, with blanks such as `[Họ và tên]` highlighted.
- **Upload** new templates (`.docx` + optional thumbnail image). Admin only.
- **Create a template from a scan** (PDF, JPG or PNG) with OCR, review the draft next to the original, then save it as a `.docx` template. Admin only, optional. See [Templates from scans (OCR)](#templates-from-scans-ocr).
- **Documents**: "Use template" creates an editable copy, private to the user who made it. The editor has formatting tools, a *Fill in blanks* panel that replaces every `[Label]` with one value, a filled-result preview, Ctrl+S saving and an unsaved-changes guard.
- **Export**: Word (`.docx`, generated on the server), HTML, Print / PDF.
- **Share**: create or revoke a public read-only link (`/share/<id>`).

## Getting started

### Prerequisites

- Node.js 20+
- A MongoDB instance (local or Atlas)

### 1. Backend

```bash
cd backend
npm install
cp .env.example .env     # then edit if needed
npm run start:dev        # http://localhost:8080
```

`backend/.env`:

| Variable | Example | Purpose |
| --- | --- | --- |
| `PORT` | `8080` | HTTP port (defaults to 3000 if unset) |
| `MONGODB_URI` | `mongodb://localhost:27017/template-library` | MongoDB connection string |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | | **Required.** OAuth client from Google Cloud Console (type *Web application*) |
| `GOOGLE_CALLBACK_URL` | `http://localhost:3000/api/auth/google/callback` | **Required.** Must be listed exactly under *Authorized redirect URIs*. It goes through the frontend's `/api` proxy |
| `JWT_SECRET`, `COOKIE_SECRET` | | **Required.** Random secrets, at least 32 characters each |
| `FRONTEND_URL` | `http://localhost:3000` | **Required.** Origin of the Next.js app. State-changing requests from any other `Origin` are rejected |
| `ALLOWED_EMAIL_DOMAINS` | `example.com` | Comma-separated domains allowed to sign in. Adding `gmail.com` lets *any* personal Gmail account in |
| `ADMIN_EMAILS` | `admin@example.com` | Comma-separated emails promoted to admin when they sign in (never demoted automatically) |
| `OCR_ENGINE` | `azure` | Optional. Empty or unset hides the scan feature |
| `AZURE_DI_ENDPOINT`, `AZURE_DI_KEY` | `https://<resource>.cognitiveservices.azure.com/` | Needed when `OCR_ENGINE=azure` (Azure Portal → Document Intelligence → *Keys and Endpoint*) |
| `AZURE_DI_PAGES_PER_REQUEST` | `2` | Optional. Pages sent per OCR request: 2 on the free F0 tier, up to 10 on S0 |
| `OCR_LOW_CONFIDENCE` | `0.7` | Optional. Words below this confidence (0–1) are highlighted for review |
| `TRUST_PROXY` | `loopback` | Optional. Express `trust proxy` (default: Next.js on the same host) |
| `NODE_ENV` | `production` | Set in production so cookies get the `Secure` flag |

`backend/.env.example` documents every variable, including `DNS_SERVERS` for `mongodb+srv://` lookups.

On start the backend inserts any of the 7 built-in templates from `src/modules/templates/seed.ts` that are missing (matched by `filePath`). Existing and uploaded templates are left untouched.

### 2. Frontend

```bash
cd frontend
npm install
cp .env.example .env     # then check BACKEND_URL and FRONTEND_URL
npm run dev              # http://localhost:3000
```

`frontend/.env`:

| Variable | Example | Purpose |
| --- | --- | --- |
| `BACKEND_URL` | `http://localhost:8080` | **Required.** Backend API base URL, no trailing slash. Must match the backend's `PORT`. Server-only: Next.js proxies `/api/*` to it and server components call it directly; the browser never calls the backend itself |
| `FRONTEND_URL` | `http://localhost:3000` | **Required.** Public origin of this app. Must equal the backend's `FRONTEND_URL` (used for the CSRF `Origin` check) |

> Next.js reads these when the dev server starts or the app is built, so restart `npm run dev` (or rebuild) after changing them.

Run the backend on a port other than 3000 (e.g. 8080 as above) so it doesn't clash with Next.js.

### Debugging in VS Code

`.vscode/launch.json` is not tracked: each developer keeps their own. To start from the full-stack configuration the project used to share (backend under the debugger, then Next.js with Chrome attached), restore it with:

```bash
git show 6d37ee1:.vscode/launch.json > .vscode/launch.json
```

## Project structure

```
backend/
  public/
    templates/         .docx files (seeded + uploaded), served statically
    thumbnails/        thumbnail images, served statically
  storage/scan-drafts/ scan drafts (original file + meta.json), never served statically
  src/
    main.ts            bootstrap
    app.module.ts      Mongo connection, global guards (Origin, JWT, roles) and response interceptor
    core/              configure-app.ts: helmet, cookies, trust proxy, validation, static files
    common/            guards, decorators, interceptors, pipes, rate limiting, shared utils
    config/            environment validation, DNS for mongodb+srv
    modules/
      auth/            Google sign-in, JWT strategy, cookies, refresh/logout, guards, roles
      users/           users, refresh-token families, admin user API
      templates/       template CRUD, upload, search, DOCX → HTML conversion, seed data
        scan/          templates from scans: OCR engine, layout mapping, drafts
      documents/       user documents, Word export, share links
frontend/
  src/
    middleware.ts      sends signed-out pages to /login, renews the session before it expires
    app/               routes: /, /login, /templates/[id], /templates/new, /documents, /documents/[id], /share/[shareId]
    app/api/auth/resume/  refreshes the session for middleware.ts, then returns to the page
    components/        library UI, editor, toolbar, fill-blanks panel, previews, scan form
    utils/api.ts       fetch wrapper (unwraps `data`, throws ApiError, refreshes on 401)
```

`next.config.mjs` rewrites `/api/*` to `BACKEND_URL`, so the browser only ever talks to the Next.js origin.

## Authentication

Sign-in uses Google OpenID Connect. There is no password login.

1. `/login` sends the browser to `GET /api/auth/google?next=<page>`. The backend stores a short-lived signed `oauth_tx` cookie (state, PKCE verifier, `next`) and redirects to Google.
2. Google returns to `GOOGLE_CALLBACK_URL` (`/api/auth/google/callback`). The backend checks the transaction and the ID token, then the account:
   - The email must be verified and its domain listed in `ALLOWED_EMAIL_DOMAINS`. A company (Workspace) domain must also match Google's `hd` claim; a listed personal domain (`gmail.com`) must have no `hd`.
   - The first successful sign-in creates the user (role `user`, or `admin` if the email is in `ADMIN_EMAILS`). Rejected accounts are not stored.
   - A disabled user cannot sign in.
   - On failure the browser lands on `/login?error=<code>`: `domain`, `disabled`, `conflict`, `state`, `google` or `server`.
3. On success the backend sets two `HttpOnly`, `SameSite=Lax` cookies and redirects to `next` (only same-site paths are accepted):

| Cookie | Lifetime | Path | Content |
| --- | --- | --- | --- |
| `access_token` | 15 minutes | `/` | JWT (HS256, `JWT_SECRET`) |
| `refresh_token` | 7 days | `/api/auth` | Random token, stored hashed in MongoDB |

**Renewing the session.** Refresh tokens rotate on every use and belong to a *family* (one per sign-in). Reusing a replaced token more than 30 s after it was replaced ends the whole family, as does logout or disabling the user. A user can have up to 10 sessions; a new sign-in beyond that ends the least recently used one.
- Pages: `middleware.ts` checks the access token's expiry. If it is missing or expires within a minute, it redirects through `/api/auth/resume`, which receives the refresh cookie, calls `POST /auth/refresh` and returns to the page, or goes to `/login?next=…`.
- API calls from the browser: `utils/api.ts` retries once after `POST /api/auth/refresh` when it gets a 401, and goes to `/login` if that fails.

**Other protections.**
- Every route needs a valid access token (global `JwtAuthGuard`) unless marked `@Public()`. The user is re-read on each request, so disabling someone takes effect at once.
- `OriginGuard` rejects `POST`/`PUT`/`PATCH`/`DELETE` whose `Origin` is not `FRONTEND_URL` (CSRF defence on top of `SameSite=Lax`).
- Rate limits: 20 sign-in requests per minute per IP and route; `/auth/refresh` 30 per minute per token and 300 per IP.
- `helmet` sets security headers; cookies get `Secure` when `NODE_ENV=production`.

## Authorization

Two roles, checked by the global `RolesGuard` on routes marked `@Roles('admin')`:

| Action | Signed out | `user` | `admin` |
| --- | :---: | :---: | :---: |
| Open a shared document (`/share/<id>`) | ✓ | ✓ | ✓ |
| Browse, search and preview templates | | ✓ | ✓ |
| Create, edit, export, share and delete **own** documents | | ✓ | ✓ |
| Upload templates, create templates from scans | | | ✓ |
| List users, change a user's role or status | | | ✓ |

- **Documents are private to their owner.** Every query filters on `ownerId`, so another user's document answers 404, not 403. Documents created before sign-in existed have no owner and are hidden from everyone (the backend logs how many on start).
- **Admins.** `ADMIN_EMAILS` only promotes; it never demotes. Admins can change role (`user`/`admin`) and status (`active`/`disabled`) through `PATCH /users/:id`. Disabling a user ends all their sessions. The last active admin cannot be demoted or disabled; these changes run one at a time across processes. If no active admin exists the backend logs a warning: add an email to `ADMIN_EMAILS` and sign in with it.
- **Scan drafts** belong to the admin who uploaded them; other admins get 404.

## Templates from scans (OCR)

Admins can turn a scanned PDF, JPG or PNG into a template on *Tạo mẫu → Từ bản scan*. The tab only appears when `OCR_ENGINE` is set; today the engine is Azure AI Document Intelligence (`prebuilt-layout` model).

1. **Upload.** The type is checked on the file's bytes. Limits: 20 MB, 10 pages, 10 scans per admin per minute (429), 3 scans running at once on the server (503). The file is saved under `backend/storage/scan-drafts/<uuid>/` and OCR runs in the background.
2. **Progress.** The page polls the draft every 1.5 s and shows the phase: `uploading`, `ocr` (with the page batch), `rate_limited` (waiting on Azure, with the retry delay) and `building`. Long PDFs are sent in batches of `AZURE_DI_PAGES_PER_REQUEST` pages. OCR gives up after 2 minutes.
3. **Review.** The draft opens in the editor next to the original file. The OCR result is turned into template HTML:
   - blanks such as `[Họ và tên]` or dot leaders become `[Label]` blanks, tolerating OCR noise;
   - line breaks, alignment, headings and text size follow the scan; side-by-side blocks become borderless layout tables;
   - Vietnamese administrative layout (national name and motto, signature block) is recognised;
   - text from stamps and signatures is dropped and listed so the admin can retype it;
   - words below `OCR_LOW_CONFIDENCE` get a red wavy underline.
4. **Save.** *Lưu mẫu* converts the reviewed HTML to `.docx`, creates the template (an image scan is the default thumbnail) and deletes the draft. Cancelling or leaving the page also deletes it.

Drafts older than 24 hours are deleted (checked hourly). Drafts still processing when the backend restarts are marked failed. If OCR fails the draft shows the error with *Thử lại*.

Without `OCR_ENGINE` the feature is hidden and `GET /templates/scan/enabled` returns `{ enabled: false }`; nothing else changes.

Tests for this feature run offline on recorded Azure results (`backend/test/fixtures/scan/`, `npm test` in `backend/`). `e2e/` holds Playwright tests that call Azure for real; run them on demand.

## API

Every response has the shape `{ statusCode, message, data }`. The browser calls these through the frontend as `/api/<path>`.

**Access** column: *public* needs no session, *signed in* needs a valid `access_token`, *admin* needs role `admin`. Every `POST`/`PATCH`/`DELETE` must also carry `Origin: FRONTEND_URL`.

### Auth

| Method | Path | Access | Description |
| --- | --- | --- | --- |
| `GET` | `/auth/google?next=` | public | Starts Google sign-in |
| `GET` | `/auth/google/callback` | public | Google's redirect target; sets the session cookies, then redirects to `next` or `/login?error=` |
| `POST` | `/auth/refresh` | public (refresh cookie) | Rotates the session → `{ expiresIn }` |
| `POST` | `/auth/logout` | public | Ends the session and clears the cookies (idempotent) → 204 |
| `GET` | `/auth/me` | signed in | `{ _id, email, name, avatarUrl, role }` |

### Users

| Method | Path | Access | Description |
| --- | --- | --- | --- |
| `GET` | `/users` | admin | All users: `_id, email, name, avatarUrl, role, status, lastLoginAt, createdAt` |
| `PATCH` | `/users/:id` | admin | `{ role?: 'user' \| 'admin', status?: 'active' \| 'disabled' }`. 409 for the last active admin |

### Templates

| Method | Path | Access | Description |
| --- | --- | --- | --- |
| `GET` | `/templates?current=1&pageSize=8&q=&category=` | signed in | Paginated list → `{ total, results }` |
| `GET` | `/templates/categories` | signed in | Distinct category names |
| `GET` | `/templates/categories/counts?q=` | signed in | `{ [category]: count }` for the current keyword |
| `GET` | `/templates/:id` | signed in | One template |
| `GET` | `/templates/:id/content` | signed in | Template converted to HTML → `{ html }` |
| `POST` | `/templates` | admin | Create from JSON (file already in `public/`) |
| `POST` | `/templates/upload` | admin | Multipart: `file` (.docx, required), `thumbnail` (image), `name`, `category`, `description`, `tags` (comma-separated). 10 MB limit |
| `PATCH` / `DELETE` | `/templates/:id` | admin | Not implemented yet (stubs) |

### Templates from scans

| Method | Path | Access | Description |
| --- | --- | --- | --- |
| `GET` | `/templates/scan/enabled` | admin | `{ enabled }`: whether an OCR engine is configured |
| `POST` | `/templates/scan` | admin | Multipart `file` (PDF/JPG/PNG, 20 MB, 10 pages) → draft with `status: 'processing'`. 429 over 10 per minute, 503 when 3 scans are running |
| `GET` | `/templates/scan/:draftId` | admin (owner) | Draft: `status` (`processing`/`ready`/`failed`), progress (`phase`, `processedPages`, `pageCount`, `currentBatch`, `retryAfterSec`), `result` when ready, `error` when failed |
| `GET` | `/templates/scan/:draftId/source` | admin (owner) | The original file, for side-by-side review (not wrapped in the JSON envelope) |
| `POST` | `/templates/scan/:draftId/commit` | admin (owner) | Multipart: `html` plus the `/templates/upload` fields and optional `thumbnail` → creates the template, deletes the draft |
| `DELETE` | `/templates/scan/:draftId` | admin (owner) | Cancels OCR and deletes the draft |

### Documents

All document routes except the shared view act only on the signed-in user's own documents; anyone else's answers 404.

| Method | Path | Access | Description |
| --- | --- | --- | --- |
| `POST` | `/documents` | signed in | `{ templateId }` → creates a copy → `{ _id }` |
| `GET` | `/documents` | signed in | Own documents, newest edit first (without content) |
| `GET` | `/documents/:id` | signed in | One document |
| `PATCH` | `/documents/:id` | signed in | `{ title?, content? }` |
| `DELETE` | `/documents/:id` | signed in | Delete |
| `GET` | `/documents/:id/download` | signed in | Download as `.docx` |
| `POST` | `/documents/:id/share` | signed in | Create (or return the existing) share link → `{ shareId }` |
| `DELETE` | `/documents/:id/share` | signed in | Revoke the share link |
| `GET` | `/documents/shared/:shareId` | public | Read-only view → `{ title, content, updatedAt }` |

## Template blanks

In a `.docx` template, write blanks in square brackets:

- `[Họ và tên]`, `[Tên công ty]`: **named** blanks. The editor's *Fill in blanks* panel asks for each label once and fills every occurrence.
- `[..]`, `[___]`: **unnamed** blanks, which the user types over directly in the document.

## Scripts

| Where | Command | Purpose |
| --- | --- | --- |
| backend | `npm run start:dev` | Dev server with watch |
| backend | `npm run build` / `npm run start:prod` | Production build / run |
| backend | `npm run lint` | oxlint |
| backend | `npm test` / `npm run test:e2e` | Jest unit / e2e tests |
| frontend | `npm run dev` | Next.js dev server |
| frontend | `npm run build` / `npm start` | Production build / run |
| frontend | `npm run lint` | ESLint |

## Known limitations

- Updating and deleting templates isn't implemented.
- Users are managed only through the API (`GET /users`, `PATCH /users/:id`); there is no admin screen yet.
- Documents created before sign-in existed have no owner and cannot be opened by anyone.
- Scan drafts and OCR limits live in one backend process (in-memory counters, local disk), so they assume a single instance.
