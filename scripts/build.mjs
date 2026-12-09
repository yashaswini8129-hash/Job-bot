import { copyFile, mkdir, readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const ownerOnly = process.argv.includes("--owner-only");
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
await mkdir(resolve(root, "dist"), { recursive: true });
for (const file of ["index.html", "styles.css", "app.js"]) {
  await copyFile(resolve(root, file), resolve(root, "dist", file));
}
await copyFile(resolve(root, data), resolve(root, "dist", "data.json"));
console.log(`Built ${ownerOnly ? "owner-only" : "public-safe"} dashboard with ${snapshot.records.length} record(s).`);
