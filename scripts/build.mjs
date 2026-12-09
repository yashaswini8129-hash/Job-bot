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
await mkdir(resolve(root, "dist"), { recursive: true });
for (const file of ["index.html", "styles.css", "app.js", "unlock.js"]) {
  await copyFile(resolve(root, file), resolve(root, "dist", file));
}
await copyFile(resolve(root, data), resolve(root, "dist", "data.json"));
for(const filename of ["feed-key.json","live-data.enc.json"])await rm(resolve(root,"dist",filename),{force:true});
if(encryptedLive){
  const [key,feed]=await Promise.all(["feed-key.json","live-data.enc.json"].map(async f=>JSON.parse(await readFile(resolve(root,f),"utf8"))));
  if(key.version!==1||feed.version!==1||key.kid!==feed.kid||!/^[a-f0-9]{64}$/.test(key.kid))throw new Error("Invalid sealed feed");
  const keys=(o,allowed)=>Object.keys(o).sort().join("|")===allowed.sort().join("|");
  if(!keys(key,["version","kid","salt","iv","publicKey","wrappedPrivateKey"]) || !keys(feed,["version","kid","wrappedKey","iv","data"]))throw new Error("Unexpected sealed fields");
  for(const [o,names] of [[key,["salt","iv","publicKey","wrappedPrivateKey"]],[feed,["wrappedKey","iv","data"]]])for(const n of names) {
    if(typeof o[n]!=="string"||!/[A-Za-z0-9+/]/.test(o[n])||!/^[A-Za-z0-9+/]+=*$/.test(o[n]))throw new Error("Non-binary payload");
  }
  const page=await readFile(resolve(root,"dist","index.html"),"utf8");
  await writeFile(resolve(root,"dist","index.html"),page.replace('data-encrypted="false"','data-encrypted="true"').replace('<meta charset="utf-8">', `<meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; connect-src 'self'; img-src 'self' data:; base-uri 'none'; form-action 'none'; object-src 'none'">`));
  for(const f of ["feed-key.json","live-data.enc.json"])await copyFile(resolve(root,f),resolve(root,"dist",f));
}
console.log(`Built ${ownerOnly ? "owner-only" : "public-safe"} dashboard with ${snapshot.records.length} record(s).`);
