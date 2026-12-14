import { copyFile, mkdir, readFile, writeFile, rm } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const ownerOnly = process.argv.includes("--owner-only");
const encryptedLive = process.argv.includes("--encrypted-live");
if (ownerOnly && encryptedLive) throw new Error("Cannot combine plaintext and encrypted modes.");
const data = ownerOnly ? "private-data.json" : "data.example.json";
const snapshot = JSON.parse(await readFile(resolve(root, data), "utf8"));
if (!Array.isArray(snapshot.records) || !Array.isArray(snapshot.bots)) {
  throw new Error("Invalid snapshot: expected records and bots arrays.");
}
if (!ownerOnly && snapshot.records.length) {
  throw new Error("Refusing to copy application records into a public build.");
}
const seen = new Set();
for (const row of snapshot.records) {
  if (!row.company || !row.role || !/^\d{4}-\d{2}-\d{2}$/.test(row.date)) throw new Error("Incomplete application record.");
  const key = [row.kind, row.company, row.jobId || row.role].join("|");
  if (seen.has(key)) throw new Error("Duplicate application record: " + key);
  seen.add(key);
  if (row.url && !row.url.startsWith("https://")) throw new Error("Expected HTTPS for external links.");
}

const PUBLIC_KEYS = new Set(["id", "company", "role", "track", "source", "job_url", "status", "applied_at", "last_update", "notes_public"]);
const PUBLIC_SOURCES = new Set(["greenhouse", "lever", "ashby", "dice", "workday", "linkedin", "other"]);
const PUBLIC_STATUSES = new Set(["Reserved", "Queued", "Resume ready", "In progress", "Submitted", "Blocked", "Skipped", "Rejected", "Interview", "Assessment", "Offer"]);
const EMAIL = /[A-Z0-9._%+\-]+@[A-Z0-9.\-]+\.[A-Z]{2,}/i;
const PHONE = /(?:\+?\d{1,3}[\s.\-]?)?(?:\(?\d{3}\)?[\s.\-])\d{3}[\s.\-]\d{4}/;

function assertPublicLedger(applications, summary) {
  if (!Array.isArray(applications)) throw new Error("data/applications.json must be a JSON array.");
  for (const row of applications) {
    if (!row || typeof row !== "object" || Array.isArray(row)) throw new Error("Invalid public application row.");
    for (const key of Object.keys(row)) {
      if (!PUBLIC_KEYS.has(key)) throw new Error("Unexpected field in data/applications.json.");
    }
    if (row.source != null && row.source !== "" && !PUBLIC_SOURCES.has(row.source)) throw new Error("Unexpected source in data/applications.json.");
    if (row.status != null && row.status !== "" && !PUBLIC_STATUSES.has(row.status)) throw new Error("Unexpected status in data/applications.json.");
    if (row.job_url && !String(row.job_url).startsWith("https://")) throw new Error("job_url must be an https link.");
    const blob = JSON.stringify(row);
    if (EMAIL.test(blob) || PHONE.test(blob)) throw new Error("Refusing to publish contact details in data/applications.json.");
  }
  if (!summary || typeof summary !== "object" || Array.isArray(summary)) throw new Error("data/summary.json must be an object.");
  if (Object.keys(summary).some((key) => key !== "generated_at")) throw new Error("data/summary.json has unexpected fields.");
  if (summary.generated_at != null && typeof summary.generated_at !== "string") throw new Error("generated_at must be a string or null.");
}

const applications = JSON.parse(await readFile(resolve(root, "data", "applications.json"), "utf8"));
const summary = JSON.parse(await readFile(resolve(root, "data", "summary.json"), "utf8"));
assertPublicLedger(applications, summary);

const dist = resolve(root, "dist");
await mkdir(dist, { recursive: true });
const siteDir = encryptedLive ? resolve(dist, "private") : dist;
await mkdir(siteDir, { recursive: true });
for (const file of ["index.html", "styles.css", "app.js", "unlock.js"]) {
  await copyFile(resolve(root, file), resolve(siteDir, file));
}
await copyFile(resolve(root, data), resolve(siteDir, "data.json"));
if (encryptedLive) await copyFile(resolve(root, data), resolve(dist, "data.json"));
for (const filename of ["feed-key.json", "live-data.enc.json"]) {
  await rm(resolve(dist, filename), { force: true });
  if (siteDir !== dist) await rm(resolve(siteDir, filename), { force: true });
}
if (encryptedLive) {
  const [key, feed] = await Promise.all(["feed-key.json", "live-data.enc.json"].map(async (f) => JSON.parse(await readFile(resolve(root, f), "utf8"))));
  if (key.version !== 1 || feed.version !== 1 || key.kid !== feed.kid || !/^[a-f0-9]{64}$/.test(key.kid)) throw new Error("Invalid sealed feed");
  const keys = (o, allowed) => Object.keys(o).sort().join("|") === allowed.sort().join("|");
  if (!keys(key, ["version", "kid", "salt", "iv", "publicKey", "wrappedPrivateKey"]) || !keys(feed, ["version", "kid", "wrappedKey", "iv", "data"])) throw new Error("Unexpected sealed fields");
  for (const [o, names] of [[key, ["salt", "iv", "publicKey", "wrappedPrivateKey"]], [feed, ["wrappedKey", "iv", "data"]]]) for (const n of names) {
    if (typeof o[n] !== "string" || !/[A-Za-z0-9+/]/.test(o[n]) || !/^[A-Za-z0-9+/]+=*$/.test(o[n])) throw new Error("Non-binary payload");
  }
  const page = await readFile(resolve(siteDir, "index.html"), "utf8");
  await writeFile(resolve(siteDir, "index.html"), page.replace('data-encrypted="false"', 'data-encrypted="true"').replace('<meta charset="utf-8">', `<meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; connect-src 'self'; img-src 'self' data:; base-uri 'none'; form-action 'none'; object-src 'none'">`));
  for (const f of ["feed-key.json", "live-data.enc.json"]) await copyFile(resolve(root, f), resolve(siteDir, f));
  await mkdir(resolve(dist, "data"), { recursive: true });
  for (const file of ["index.html", "dashboard.css", "dashboard.js"]) {
    await copyFile(resolve(root, "public", file), resolve(dist, file));
  }
  await copyFile(resolve(root, "data", "applications.json"), resolve(dist, "data", "applications.json"));
  await copyFile(resolve(root, "data", "summary.json"), resolve(dist, "data", "summary.json"));
}
console.log(`Built ${ownerOnly ? "owner-only" : "public-safe"} dashboard with ${snapshot.records.length} record(s).`);
if (encryptedLive) console.log("Pages root is the public status board. Private tracker is at /private/.");
