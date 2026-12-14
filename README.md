# Job Application Dashboard

Public status of applications sent by the job-search bots, plus the existing passcode-protected tracker.

## Public status board

GitHub Pages serves this board at the site root: <https://yashaswini8129-hash.github.io/Job-bot/>

Pages is published by Actions (`.github/workflows/pages.yml`) on pushes to `main`. It is not served from a branch folder. The passcode-protected tracker is unchanged and is published at `/private/`.

The board reads two static files and has no backend:

- `data/applications.json` — JSON array of applications. Shipped as `[]`. The job-search system overwrites and commits this file.
- `data/summary.json` — optional `{ "generated_at": "<ISO-8601 timestamp or null>" }`. Shown as “Last updated”.

Add `?demo=1` to the page address to see labeled example data. Those rows are not in the published JSON.

To preview the public page from a checkout, run `python3 -m http.server 8000` in the repo and open `http://127.0.0.1:8000/public/`. The built Pages artifact is what `node scripts/build.mjs --encrypted-live` writes to `dist/`.

### Row schema

| Field | Meaning |
| --- | --- |
| `id` | Application id, from the ledger `job_id`. A blank id becomes `row-1`, `row-2`, and so on. |
| `company` | Employer name |
| `role` | Job title |
| `track` | Search track, such as Analytics or Software |
| `source` | `greenhouse`, `lever`, `ashby`, `dice`, `workday`, `linkedin`, or `other` |
| `job_url` | `https` posting link, or empty |
| `status` | `Reserved`, `Queued`, `Resume ready`, `In progress`, `Submitted`, `Blocked`, `Skipped`, `Rejected`, `Interview`, `Assessment`, or `Offer` |
| `applied_at` | ISO date (`YYYY-MM-DD`) the application was sent, or empty |
| `last_update` | ISO date of the latest status change, or empty |
| `notes_public` | Short public note |

Headline counts treat `Submitted`, `Rejected`, `Interview`, `Assessment`, and `Offer` as sent applications. Reply rate is responses (`Rejected`, `Interview`, `Assessment`, `Offer`) divided by sent applications. “Today” and “this week” follow the viewer’s local timezone. The week starts on Monday. The chart counts sent applications by `applied_at` for the last 30 days.

### Privacy

This repository and the Pages site are public. `data/applications.json` must stay sanitized. Never put a phone number, email address, street address, salary, visa or immigration detail, or recruiter name or contact in that file or in `notes_public`. Do not commit the raw ledger.

### Export a CSV ledger

```sh
python3 scripts/export_ledger.py path/to/ledger.csv
```

`scripts/export_ledger.py` matches columns by header name. Spacing, hyphens, and capitalization do not matter. It reads `job_id`, `company`, `role`, `track`, `ats` or `source`, `link`, `status`, `submitted_at`, `last_update`, and `notes`. When both `ats` and `source` are present, a non-empty `source` wins. Every other column is dropped. The script writes `data/applications.json` and `data/summary.json`, and it strips emails, phone numbers, street addresses, pay, visa or immigration terms, and recruiter mentions from the kept text. Unrecognized statuses are left blank. Links that are not `https` are dropped.

## Run
```sh
node scripts/build.mjs
python3 -m http.server 8000 --bind 127.0.0.1 --directory dist
```

Open http://127.0.0.1:8000 and choose **Import data** to load your personal JSON snapshot. Imported data is kept in that browser, not sent to a server. Export regularly before clearing browser data.

## GitHub
The check workflow builds the passcode tracker and verifies that its plaintext snapshot contains no job records. The Pages workflow rebuilds when the public ledger, the public board, or the encrypted feed changes. It refuses plaintext private snapshots (`dist/data.json` must stay empty) and refuses a public ledger that contains an email address or phone number. Keep private snapshots out of Git history. The sanitized `data/applications.json` file is the exception: it is meant to be committed. Use an authenticated owner-only host if you want to read the same private snapshot across devices.

## Private snapshot
A private host may serve a validated snapshot as `data.json` beside the app. Only use `node scripts/build.mjs --owner-only` for a host whose owner-only access has been confirmed. The dashboard's refresh reloads a published snapshot; it does not connect directly to Gmail or operate application bots.

`data.example.json` defines the envelope. A record contains `date` (YYYY-MM-DD), `company`, `role`, `jobId`, `source`, `bot`, `status`, `url`, `kind` (application/outreach/connection/update), and `countsTowardGoal`. Optional `notes` can explain a hold. Only confirmed submissions in the active round count toward the goal; outreach, connections, history, and unconfirmed attempts are separate.

For a locally opened standalone HTML, an owner can optionally generate a one-file build using `node scripts/standalone.mjs` with a private snapshot present. Keep generated copies private.

The protected build uses GitHub Actions. The default local build still supports browser-only snapshot import and does not include the encrypted feed.

Use an `update` record dated when an employer or recruiter sent the decision. Retain the original `application` record and date. An update does not count as another submission. The calendar uses Eastern Time.

### Passcode-protected live feed
The opt-in GitHub Pages deployment publishes an empty plaintext snapshot and an encrypted feed. The passcode and unencrypted records are never committed. The browser decrypts locally with Web Crypto. If Remember is enabled, only a non-extractable local key persists on that device; Lock removes it. The snapshot publisher needs only the public key, not the passcode. Anyone can download the encrypted artifacts, so use a generated high-entropy passcode and only unlock on a trusted device.
