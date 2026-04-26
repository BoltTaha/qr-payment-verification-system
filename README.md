# QR Payment Verification System

A production-oriented full-stack system to verify payment screenshots submitted via QR code flow.

Users scan a QR code, upload payment proof, and the backend runs a fraud-aware extraction pipeline using **Google Gemini** vision (model configurable, default `gemini-2.5-flash`). Admins review submissions in a React dashboard.

---

## What Is Implemented

### Current Deployment Status (EC2)
- Backend: **PM2 + systemd startup** (auto-resurrect on reboot)
- Reverse proxy: **Nginx** (`/upload`, `/admin`, `/api`, `/uploads`)
- Async upload flow: **202 accepted** + client polling (`/api/upload/status/:submission_id`)
- Admin dashboard: auto-refreshes every few seconds (no manual refresh needed)
- Public routes currently tested: `http://3.6.39.17/upload/`, `http://3.6.39.17/admin/`


### End-to-End Flow
1. Business generates a QR code with optional `ref` (amount is read from the screenshot, not encoded in QR).
2. User lands on the upload portal and submits a screenshot.
3. Backend stores the image, computes hash, checks **exact duplicate image** (same file bytes).
4. Gemini extracts transaction fields + a conservative visual fraud assessment (prompt anchored to **“today” in Pakistan time** by default).
5. **Post-processing** adjusts obvious model mistakes (e.g. false “future date”, vague JPEG/font-only “editing” claims).
6. **Business rules** run (amount, calendar date in `VALIDATION_TIMEZONE`, status, duplicate **transaction ID**, and **payment fingerprint**: same amount + date + time as an earlier submission for the same `ref`).
7. Record is updated in MongoDB and appears in admin dashboard.

### Core Modules
- **Backend API** (`backend/`) — Express + Mongoose + Multer + Gemini + Jest/Supertest
- **Upload Portal** (`upload-portal/`) — Mobile-first HTML/CSS/JS
- **Admin Dashboard** (`admin-dashboard/`) — React 18 + Vite + Tailwind

---

## Architecture

### Backend (`backend/src`)
- `app.js` — app bootstrap, CORS, static uploads, route mounting, health endpoint, global error handler.
- `models/Transaction.js` — transaction schema with extraction fields + fraud metadata + admin review fields.
- `controllers/uploadController.js` — async upload pipeline (save/hash check -> immediate `202` -> background Gemini/rules -> persist).
- `controllers/submissionController.js` — list/detail/review/delete/stats endpoints.
- `controllers/qrController.js` — QR PNG/SVG generation and URL preview.
- `services/geminiService.js` — Gemini vision integration, global quota guard, retry/backoff, resilient JSON parsing, mock mode for tests.
- `services/fraudService.js` — business-rule fraud checks, PKT-aware calendar rules, Gemini output reconciliation, **fingerprint** duplicate detection.
- `services/imageForensicsService.js` — perceptual hashing (near-duplicate detection), EXIF/metadata inspection, lightweight forensic risk reasons.
- `services/riskScoringService.js` — weighted risk engine (`risk_score`, `risk_level`, `risk_factors`, review policy).
- `services/hashService.js` — MD5 image hash.
- `middleware/multerConfig.js` — image validation + storage.
- `middleware/rateLimiter.js` — API/upload endpoint rate limits.
- `middleware/errorHandler.js` — centralized error response handling.

### Frontends
- `upload-portal/` — lightweight mobile upload UI with preview, size validation, upload status.
- `admin-dashboard/` — searchable/filterable submission list, fraud badges, detail side panel, review actions.

---

## Pipeline & request lifecycle (detailed)

This section describes **how data moves through the system** and **how each important HTTP request is completed**, end to end.

### System overview

```mermaid
flowchart LR
  subgraph clients
    UP[Upload portal]
    AD[Admin dashboard]
  end
  subgraph backend["Backend Express port 5000"]
    API["REST /api routes"]
    ST["Static files under UPLOAD_DIR"]
  end
  subgraph external
    GM[Gemini API]
  end
  DB[(MongoDB)]
  UP -->|POST multipart| API
  AD -->|GET/PATCH/DELETE JSON| API
  API --> DB
  API --> GM
  API --> ST
  AD -->|img src| ST
```

- **Upload portal** talks to **`/api/upload`** and polls **`/api/upload/status/:submission_id`** for async completion (JSON only, no session in the default build).
- **Admin dashboard** talks to **`/api/submissions*`** and loads images from **`/uploads/<filename>`** (same origin or `VITE_API_URL`).
- **MongoDB** holds one document per submission (`Transaction` model).
- **Gemini** is called only from the upload pipeline when the API key is set and the image is not rejected as a byte-identical duplicate.

---

### Upload lifecycle sequence (async path)

```mermaid
sequenceDiagram
  autonumber
  participant U as User Browser (Upload Portal)
  participant A as API (/api/upload)
  participant DB as MongoDB
  participant G as Gemini API
  participant P as Poll API (/api/upload/status/:id)
  participant D as Admin Dashboard

  U->>A: POST screenshot (+ optional ref, expected amount)
  A->>A: Validate file + compute MD5
  A->>DB: Check existing image_hash
  alt Exact duplicate image
    A->>DB: Create fraud row (is_duplicate=true)
    A-->>U: 200 final result (async=false)
  else Normal async flow
    A->>DB: Create row status=processing
    A-->>U: 202 accepted + poll_url
    A->>G: Analyze image (background)
    G-->>A: Extracted fields + fraud signals
    A->>A: Reconcile model output + run fraud/risk rules
    A->>DB: Update row (completed/fraud/error)
    loop Every ~2s until done
      U->>P: GET status by submission_id
      P->>DB: Read latest row
      P-->>U: done/status/message/risk
    end
  end

  D->>DB: Read submissions/stats for review UI
```

This is the default production behavior: uploads return quickly, heavy analysis runs in the background, and clients poll for completion.

---

### A. Main pipeline: `POST /api/upload`

**Route:** `POST /api/upload` (see `backend/src/routes/upload.js` → `uploadController.processUpload`).

**Purpose:** Accept a payment screenshot, run verification, persist structured fields + fraud outcome.

| Step | What happens | Where in code |
|------|----------------|---------------|
| 1 | **Rate limit** — per-IP cap on upload frequency (abuse protection). | `middleware/rateLimiter.js` on upload route |
| 2 | **Multipart parse** — field name `screenshot`; file type/size checks; file written under `UPLOAD_DIR` with a generated filename. | `middleware/multerConfig.js` |
| 3 | **`submission_id`** — new UUID for this attempt. | `uploadController.js` |
| 4 | **Read `ref` / `amount`** — from query or body (`merchant_ref`, optional expected amount for QR flow). | same |
| 5 | **MD5 hash** of the saved file bytes. | `hashService.hashFile` |
| 6 | **Exact duplicate image?** — `Transaction.findOne({ image_hash })`. If found: create a **new** row marked `fraud`, `is_duplicate: true`, `duplicate_of` = first row’s `submission_id`, return **200** JSON immediately (**no Gemini**). | `uploadController.js` |
| 7 | **Otherwise:** create a `Transaction` with `status: 'processing'`, store `image_path`, `image_hash`, `merchant_ref`. | same |
| 8 | **HTTP 202** — respond immediately with `submission_id`, `async: true`, and `poll_url` for **`GET /api/upload/status/:submission_id`**. The browser does not wait on Gemini. | `uploadController.js` |
| 9 | **Background job** — `setImmediate` runs `runPipelineAfterUpload`: same logic as before (Gemini → reconcile → business rules → `findByIdAndUpdate` to `completed` / `fraud` + extracted fields). | `uploadController.js` |
| 10 | **Gemini vision** (background) — `analyzeImage(imagePath)`: RPM/RPD gate, `generateContent`, JSON parse, retries on `429`. | `geminiService.js` |
| 11 | **Reconcile + business rules** (background) — same as previous rows 9–10 in the old synchronous table. | `fraudService.js` |
| 12 | **Persist** (background) — `findByIdAndUpdate` fills extracted fields and final `status`. | `uploadController.js` |
| 13 | **Portal polling** — client calls **`GET /api/upload/status/:submission_id`** every ~2s until `done` is true, then shows success or error message. | `upload-portal/upload.js` |
| **Error path (sync)** | If **`create`** fails before **202** is sent: unlink file, **`next(err)`** (500). | `uploadController.js` |
| **Error path (async)** | If the **background** pipeline throws: row set to `status: 'error'`, file **unlinked**; client sees `error` via poll. | `runPipelineAfterUpload` |

**Important:** the duplicate-**image** branch (step 6) still creates a DB record for auditability, but skips Gemini to save cost and latency.

---

### B. Admin & submission APIs (how each request completes)

All under **`/api/submissions`** (JSON). List/detail responses **enrich** duplicate rows with **`duplicate_source_image_path`** when `duplicate_of` points to a row that still exists, so the UI can show the original slip.

| Method & path | Completion behavior |
|---------------|------------------------|
| **`GET /api/submissions`** | Builds a Mongo **filter** from query (`fraud`, `status`, `merchant_ref`, date range, text `search` on txn/sender/receiver). **Counts** total matches, **finds** one page (`skip`/`limit`), **`lean()`**, then for **each** document **`enrichDuplicateSource`** (extra lookup when `duplicate_of` is set). Returns `{ data, pagination }`. |
| **`GET /api/submissions/stats`** | Four **`countDocuments`** calls for dashboard totals (total / suspicious / completed / processing) plus a derived “reviewed” style bucket. |
| **`GET /api/submissions/:id`** | **`submission_id`** (UUID string) is the `:id`. **`findOne` + `lean`**, then **`enrichDuplicateSource`**. **404** if missing. |
| **`PATCH /api/submissions/:id/review`** | Validates `status` if present (`completed` \| `fraud` \| `reviewed`). **`findOneAndUpdate`** with `{ new: true, lean: true }`**, then **`enrichDuplicateSource`**. **404** if no document. Returns updated document for the dashboard to merge into state. |
| **`DELETE /api/submissions/:id`** | **`findOneAndDelete`** by `submission_id`. **404** if not found. **Does not** delete the image file from `UPLOAD_DIR` (documented gap). |

Static files: **`GET /uploads/:filename`** is served by Express from `UPLOAD_DIR` so the admin “View full image” links resolve.

---

### C. QR & utility endpoints

| Endpoint | Completion behavior |
|----------|------------------------|
| **`GET /api/qr/generate`** | Builds upload URL from `PUBLIC_URL`, `QR_PATH`, and optional `ref` (no amount in QR). Renders **PNG** or **SVG** QR via `qrcode` library. Can take tens of ms on first load. |
| **`GET /api/qr/info`** | Returns JSON describing the URL that would be encoded (for debugging / copy). |
| **`GET /health`** | Returns a small JSON payload if the process is up (used for probes / LAN checks). |
| **`GET /api/gemini/usage`** | Reads in-memory counters from `geminiService` (RPM window + RPD day) for the current Node process — useful on free tier to see how close you are to limits. |

---

### D. Admin dashboard UI flow (after API data arrives)

1. **Dashboard** loads **`GET /api/submissions`** (+ stats). Rows include duplicate enrichment when applicable.
2. **Row click** sets `selected` submission into **`DetailPanel`**.
3. **Detail panel** shows current image from **`/uploads/` + `image_path`**, fraud block, extracted fields, notes, review buttons, delete.
4. If **`is_duplicate`** and **`duplicate_of`**: shows the **earlier `submission_id`**, preview of **`duplicate_source_image_path`**, and **“View full image”** / link on the id — all pointing at the **original** file URL.

---

### E. `Transaction.status` and flags (quick reference)

| Field / status | Meaning |
|----------------|---------|
| `processing` | Row created; Gemini not finished or not yet updated (should be brief). |
| `completed` | Pipeline finished; not marked suspicious. |
| `fraud` | Suspicious and/or duplicate rules fired, or duplicate image path. |
| `reviewed` | Admin used PATCH to mark reviewed (workflow). |
| `error` | Exception during processing; file may have been removed on error path. |
| `is_duplicate` + `duplicate_of` | This row is tied to an **earlier** submission (same file hash, same txn id, or fingerprint). |

---

## Feature Breakdown

### 1) Upload + Verification Pipeline
Implemented in `uploadController.js`:
- File required validation (`screenshot` field)
- Unique `submission_id` (UUID)
- MD5 hash computation (`hashService`)
- Duplicate image detection (instant fraud mark if same **MD5 hash** of file)
- Duplicate-hash rows copy extracted fields from the first matching submission so admin table columns are populated (`amount`, `sender`, `transaction_id`, etc.)
- Pending transaction creation + immediate `202` response (normal non-hash-duplicate path)
- Background Gemini analysis + status polling endpoint
- Reconciliation of Gemini fraud reasons (calendar + artifact false positives)
- Business rule checks (including fingerprint duplicate)
- Image forensics: perceptual hash (near-duplicate) + EXIF/metadata signals
- Weighted risk scoring + policy (`auto_approve` low-risk, `manual_review` medium/high)
- Record update with extracted fields, forensics, and risk metadata (`risk_score`, `risk_level`, `risk_factors`, `review_required`)
- Safe cleanup on errors

### 2) Fraud, Forensics & Duplicate Detection
**A. Duplicate / same-payment signals**
1. **Same image file** — identical bytes → `is_duplicate: true`, `duplicate_of` = first submission, no Gemini call on that path.
2. **Same transaction / reference ID** — OCR’d `transaction_id` already stored on another row → duplicate, `duplicate_of` set to that submission.
3. **Same payment fingerprint** (reference may have been edited) — same **amount**, same **calendar date**, and same **normalized time** (e.g. `3:45 PM` ≡ `15:45`) as an earlier submission; when the upload includes **`ref`**, only rows with the same **`merchant_ref`** are compared. Sets `is_duplicate` and `duplicate_of` with an explanatory `fraud_reasons` entry.
4. **Near-duplicate image (perceptual hash)** — resized/recompressed/lightly edited image variants are compared via aHash (`perceptual_hash`) and Hamming distance. If close enough (default distance <= `PHASH_DISTANCE_MAX`), row is flagged and linked to the matched earlier submission.

**B. Gemini visual assessment** — Prompt asks for conservative flags; normal screenshot compression / anti-aliasing must not alone trigger fraud.

**C. Post-rules on Gemini output** (`reconcileGeminiFraudAssessment`)
- Drops mistaken “future date” reasons when the receipt date is **not after today** on the validation calendar (`VALIDATION_TIMEZONE`, default `Asia/Karachi`).
- Drops vague “font / blur / JPEG / content-aware editing” only reasons (typical false positives on real slips).

**D. Other business rules** in `fraudService.js` / merge:
- Expected **amount** mismatch vs QR/query (`>1%` when `amount` / `expected_amount` provided)
- Payment status not successful
- **Future** receipt calendar date (vs today in `VALIDATION_TIMEZONE`)
- Receipt date **more than 30 days** before today (same TZ)


**E. Weighted risk scoring** (`riskScoringService.js`)
- Converts signals into weighted factors (duplicate hash, near-duplicate pHash, duplicate TX ID, mismatch/date/status rules, Gemini confidence, forensic metadata hints).
- Produces:
  - `risk_score` (0-100)
  - `risk_level` (`low` | `medium` | `high`)
  - `risk_factors` (machine-readable factor list)
  - `review_required` (true for medium/high)
- Decision policy currently used in pipeline:
  - `low` => auto-approve path
  - `medium/high` => suspicious/manual-review path (stored as `status: fraud` + `review_required: true`)

### 3) Gemini Rate-Limit Safety (Free Tier Aware)
Free-tier limits considered: **15 RPM / 1,000,000 TPM / 1,500 RPD**.

Implemented protections:
- **Per-IP upload limiter**: `5 uploads/min/IP` (`rateLimiter.js`)
- **Global project RPM gate** in `geminiService.js`: default `GEMINI_RPM_LIMIT=14`
- **Global project RPD counter** in `geminiService.js`: default `GEMINI_RPD_LIMIT=1500`
- **Exponential backoff + jitter** for 429 retries (1s -> 2s -> 4s + jitter)
- **Usage telemetry endpoint**: `GET /api/gemini/usage`

### 4) Admin Dashboard Capabilities
- Stats cards: total, completed, fraudulent, processing
- Filters: search, fraud status, processing status
- Paginated table
- Row click for detail side panel
- Fraud reasons + confidence + duplicate linkage
- Admin notes + actions:
  - mark reviewed
  - flag fraud
  - approve (completed)

### 5) QR Features
- `GET /api/qr/generate` returns PNG by default, SVG if `format=svg`
- Encodes a **generic** upload URL: optional `ref` only (no `amount` in QR — amount is read from the screenshot by Gemini)
- Configure `PUBLIC_URL` + `QR_PATH` in `.env` so the QR opens your real upload page (e.g. production `/upload`, local `upload-portal` on port 8080)
- `GET /api/qr/info` returns generated upload URL metadata

---

## API Reference

- Local base URL: `http://localhost:5000`
- EC2 base URL (current): `http://3.6.39.17`

### Health
- `GET /health`
  - response: `{ status, timestamp }`

### Upload + Async Verification
- `POST /api/upload`
  - multipart field: `screenshot`
  - optional query/body: `ref`, `amount` / `expected_amount`
  - **202 Accepted** (normal path): immediate persist + async verification
    - payload includes: `submission_id`, `status: "processing"`, `async: true`, `poll_url`
  - **200 OK** (exact hash duplicate path): immediate final fraud result
    - payload includes: `is_duplicate: true`, `duplicate_of`, `async: false`
- `GET /api/upload/status/:submission_id`
  - polling endpoint for upload portal
  - response fields include: `done`, `status`, `message`, `is_suspicious`, `is_duplicate`, `duplicate_of`, `risk_score`, `risk_level`, `review_required`

### Submissions (Admin)
- `GET /api/submissions`
  - query: `page`, `limit`, `fraud`, `status`, `merchant_ref`, `search`, `date_from`, `date_to`
  - returns paginated list + duplicate source enrichment (`duplicate_source_image_path` when available)
- `GET /api/submissions/stats`
- `GET /api/submissions/:id`
- `PATCH /api/submissions/:id/review`
  - body: `{ status?, admin_notes?, reviewed_by? }`
  - allowed `status`: `completed | fraud | reviewed`
- `DELETE /api/submissions/:id`
  - deletes MongoDB document by `submission_id`
  - does not delete physical image file under `UPLOAD_DIR`

### QR
- `GET /api/qr/generate?ref=...&format=png|svg`
- `GET /api/qr/info?ref=...`

### Gemini Usage / Quota
- `GET /api/gemini/usage`
  - returns: `rpm_used`, `rpm_limit`, `rpd_used`, `rpd_limit`, `rpd_resets_at`

---

## Project Structure

```text
payment-verification-system/
├── backend/
│   ├── src/
│   │   ├── app.js
│   │   ├── controllers/
│   │   ├── middleware/
│   │   ├── models/
│   │   ├── routes/
│   │   └── services/
│   ├── tests/
│   ├── .env.example
│   ├── jest.config.js
│   └── package.json
├── upload-portal/
│   ├── index.html
│   ├── style.css
│   └── upload.js
├── admin-dashboard/
│   ├── src/
│   ├── index.html
│   ├── vite.config.js
│   └── package.json
├── CURSOR_BUILD_PROMPT.md
└── README.md
```

---

## Environment Variables

Use `backend/.env.example` as the full baseline. Highlights:

```env
PORT=5000
MONGODB_URI=mongodb://localhost:27017/qr_payments
GEMINI_API_KEY=your_gemini_api_key_here

# Vision model id (retired ids like gemini-1.5-flash may 404 — use a current model from Google’s docs)
GEMINI_MODEL=gemini-2.5-flash

# Optional: larger cap if JSON responses truncate (default 2048)
# GEMINI_MAX_OUTPUT_TOKENS=4096

UPLOAD_DIR=./uploads
MAX_FILE_SIZE_MB=10
ALLOWED_ORIGINS=http://localhost:3000,http://localhost:5173
NODE_ENV=development

# “Today” for Gemini prompt + calendar rules for receipt dates (default Pakistan)
# VALIDATION_TIMEZONE=Asia/Karachi

# QR targets: public origin + upload path (no amount in QR — amount read from image)
# PUBLIC_URL=https://yourdomain.com
# QR_PATH=upload

# Gemini free tier guardrails (per process; shared key = shared limits)
GEMINI_RPM_LIMIT=14
GEMINI_RPD_LIMIT=1500

# Near-duplicate image detection (perceptual hash)
PHASH_DISTANCE_MAX=8
PHASH_CANDIDATE_LIMIT=120
```

**Fingerprint duplicates:** when `ref` is missing on upload, amount+date+time matching against **all** merchants is disabled to avoid accidental collisions; always pass **`ref`** on the QR / upload URL for merchant-scoped fingerprint checks.

---

## Local Setup

### Prerequisites
- Node.js 18+
- npm 10+
- MongoDB running locally (or Atlas URI)

### 1) Backend
```bash
cd backend
npm install
cp .env.example .env
# edit .env with GEMINI_API_KEY + MONGODB_URI
npm test
npm run dev
```

### 2) Admin Dashboard
```bash
cd admin-dashboard
npm install
npm run dev
```

### 3) Upload Portal
Open directly:
- `upload-portal/index.html`

Or serve statically:
```bash
npx serve upload-portal
```

---

## Testing

Configured with Jest + Supertest (`backend/jest.config.js`).

Security/forensics stack also uses `jimp` (perceptual hashing) and `exifr` (metadata parsing).

Current backend test suites:
- `tests/hashService.test.js`
- `tests/geminiService.test.js`
- `tests/fraudService.test.js`
- `tests/upload.test.js`
- `tests/submissions.test.js`

Run:
```bash
cd backend
npm test
# or
npm run test:coverage
```

Notes:
- Tests run with `GEMINI_API_KEY=test_key` from `tests/setup.js`, so Gemini calls use mock responses.
- Upload and routes are validated with Supertest.

---

## Important Operational Notes

### About the QR Upload URL
QR generation currently points to:
- `http://<backend-host>/upload?...`

So in production, your web server (Nginx) should serve the upload portal at `/upload` (or rewrite to it). If not, scanning the QR will not open the upload page.

### Upload Portal API Base
Current production code uses **same-origin API calls** (`API_BASE = ''`) so browser requests go to `/api/...` on the same host served by Nginx. This avoids mixed origins/ports and fixes upload failures behind reverse proxy.

For local-only testing without Nginx, you can still point to `http://localhost:5000`, but in deployed mode keep same-origin and ensure Nginx proxies `/api` and `/uploads` to backend.

### Admin API Proxy
`admin-dashboard/vite.config.js` proxies **`/api`** and **`/uploads`** to the backend for local dev. The dashboard uses **`base: '/admin/'`**, so the app lives at `http://localhost:5173/admin/` while image tags still request **`/uploads/...` at the dev server root** — those requests must be proxied to Express (same as `/api`), otherwise Vite may suggest wrong paths and images 404.

For production, configure the reverse proxy so **`/uploads`** on your public host forwards to the Node app (same as `/api`), **or** set **`VITE_API_URL`** at build time to an absolute API base (e.g. `https://yourapi.com/api`) so `getImageUrl` resolves screenshots to `https://yourapi.com/uploads/...`.

---


## EC2 Operations Runbook

### One-time setup completed
- Backend started with PM2: `payment-backend`
- PM2 startup service enabled: `pm2-ubuntu.service`
- Nginx enabled and routing configured

### Daily operations
- Check process: `pm2 status`
- Tail app logs: `pm2 logs payment-backend --lines 100`
- Restart backend after `.env` or code change: `pm2 restart payment-backend`
- Validate Nginx config: `sudo nginx -t`
- Reload Nginx: `sudo systemctl reload nginx`

### Health checks
- Backend local: `curl -I http://127.0.0.1:5000/health`
- Public upload page: `curl -I http://127.0.0.1/upload/`
- Public admin page: `curl -I http://127.0.0.1/admin/`
- Public API route: `curl -I http://127.0.0.1/api/gemini/usage`

### Generate and download QR
- Generate on server: `curl "http://127.0.0.1/api/qr/generate?ref=merchant1" -o ~/qr.png`
- Download to laptop:
  `scp -i "/home/muhammad-taha/Downloads/payment-verification.pem" ubuntu@3.6.39.17:/home/ubuntu/qr.png "/home/muhammad-taha/Desktop/6A/payment-verification-system/qr-ec2.png"`

## Production Deployment (EC2 + Nginx + PM2)

High-level:
1. Install Node 18, Nginx.
2. Deploy backend and run with PM2.
3. Build admin dashboard and serve static build under `/admin`.
4. Serve upload portal static files under `/` or `/upload`.
5. Reverse proxy `/api` to backend.
6. Enable HTTPS with Certbot.

If using Gemini + mobile upload, **HTTPS is mandatory**.

---

## Current Known Gaps / Next Enhancements

- Delete stored image files from `UPLOAD_DIR` when a submission is removed from MongoDB (today only the DB row is deleted).
- Add authentication for admin dashboard (JWT + bcrypt).
- Replace local upload storage with S3/Cloudinary for resilient production file storage.
- Add background job queue for heavy traffic and predictable Gemini throughput.
- Add CSV export and audit logs in dashboard.
- Add endpoint-level tests for `/api/gemini/usage`.

---

## Quick Smoke Test

1. Start backend + dashboard.
2. Generate QR:
   ```bash
   curl "http://localhost:5000/api/qr/generate?ref=merchant1" -o qr.png
   ```
3. Open upload portal and submit screenshot.
4. Check dashboard for new submission.
5. Check Gemini usage:
   ```bash
   curl "http://localhost:5000/api/gemini/usage"
   ```

---

## License

Private/internal project (add your preferred license before public release).

---

## GitHub Readiness Checklist

Before sharing this repository publicly:

1. Rotate any keys or DB credentials that were ever stored locally.
2. Keep `backend/.env` out of Git (already ignored by `.gitignore`).
3. Remove local credential helper files (for example `id-pass.txt`) and keep them out of Git.
4. Verify no production secrets appear in commit history.
5. Add a license file (`MIT`, `Apache-2.0`, etc.) before making the repo public.
6. Replace hardcoded public IPs in docs with your final domain if available.

Helpful checks:

```bash
# scan tracked files for common secret patterns
git grep -nE 'API_KEY|SECRET|TOKEN|PASSWORD|mongodb\+srv://|AIza'

# inspect tracked files before pushing
git status
git diff --cached --name-only
```

## Contributing

For internal team use, open an issue with:
- problem summary
- steps to reproduce
- expected behavior
- logs or screenshots

For feature changes, include tests under `backend/tests` where relevant.
