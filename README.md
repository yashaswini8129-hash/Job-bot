# Job Application Dashboard

An interactive, responsive dashboard for job applications, recruiter outreach and bot activity. No external runtime dependencies, third-party trackers or credentials.

## Run
```sh
node scripts/build.mjs
python3 -m http.server 8000 --bind 127.0.0.1 --directory dist
```

Open http://127.0.0.1:8000 and choose **Import data** to load your personal JSON snapshot. Imported data is kept in that browser, not sent to a server. Export regularly before clearing browser data.

## GitHub
This source is ready for a GitHub repository. The included workflow tests the source and verifies that the public-safe build contains no job data. The deployment workflow publishes the passcode-protected site when an encrypted feed update is pushed. GitHub Pages can be public even when the source repository is private. Publish only the public-safe build on Pages, and keep application snapshots out of Git history. Use an authenticated owner-only host if you want to read the same private snapshot across devices.

## Private snapshot
A private host may serve a validated snapshot as `data.json` beside the app. Only use `node scripts/build.mjs --owner-only` for a host whose owner-only access has been confirmed. The dashboard's refresh reloads a published snapshot; it does not connect directly to Gmail or operate application bots.

`data.example.json` defines the envelope. A record contains `date` (YYYY-MM-DD), `company`, `role`, `jobId`, `source`, `bot`, `status`, `url`, `kind` (application/outreach/connection/update), and `countsTowardGoal`. Optional `notes` can explain a hold. Only confirmed submissions in the active round count toward the goal; outreach, connections, history, and unconfirmed attempts are separate.

For a locally opened standalone HTML, an owner can optionally generate a one-file build using `node scripts/standalone.mjs` with a private snapshot present. Keep generated copies private.

The protected build uses GitHub Actions. The default local build still supports browser-only snapshot import and does not include the encrypted feed.

Use an `update` record dated when an employer or recruiter sent the decision. Retain the original `application` record and date. An update does not count as another submission. The calendar uses Eastern Time.

### Passcode-protected live feed
The opt-in GitHub Pages deployment publishes an empty plaintext snapshot and an encrypted feed. The passcode and unencrypted records are never committed. The browser decrypts locally with Web Crypto. If Remember is enabled, only a non-extractable local key persists on that device; Lock removes it. The snapshot publisher needs only the public key, not the passcode. Anyone can download the encrypted artifacts, so use a generated high-entropy passcode and only unlock on a trusted device.
