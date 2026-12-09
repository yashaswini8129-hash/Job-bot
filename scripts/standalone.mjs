import { readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
const here = dirname(dirname(fileURLToPath(import.meta.url)));
const [html, css, js, snapshot] = await Promise.all(
  ["index.html","styles.css","app.js","private-data.json"].map(p => readFile(resolve(here,p),"utf8"))
);
const data = JSON.stringify(JSON.parse(snapshot)).replaceAll("<","\\u003c");
let out = html.replace('<link rel="stylesheet" href="./styles.css">', () => "<style>\n" + css + "\n</style>");
out = out.replace(/<script src="\.\/(?:app|unlock)\.js(?:\?[^"]*)?" defer><\/script>/g,"");
out = out.replace("</body>", () => '<script type="application/json" id="initial-data">' + data + '</script><script>\n' + js.replaceAll("</script","<\\/script") + "\n</script></body>");
if (out.includes('src="./app.js"') || out.includes('href="./styles.css"') || !out.includes('id="initial-data"')) throw new Error("Asset integration failed");
const file = process.argv[2] || resolve(here,"../Job-Application-Dashboard.html");
await writeFile(file,out,{mode:0o600});
console.log("Standalone dashboard written with embedded private snapshot.");
