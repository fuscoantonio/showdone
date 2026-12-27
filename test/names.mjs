/* No product name in the code: the name a person sees comes from
   APP_NAME, and the settings' own names are the only place it appears. */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";

const ROOT = join(import.meta.dirname, "..");
const SCAN = ["app", "components", "lib", "db", "test", "middleware.ts", "next.config.mjs"];
const SELF = relative(ROOT, import.meta.filename);
/* the name, and the one it had before */
const NAME = new RegExp(["show", "done"].join("") + "|\\b" + "de" + "sk\\b", "i");

const files = (p) => statSync(p).isDirectory() ? readdirSync(p).flatMap((f) => files(join(p, f))) : [p];
const found = [];
for (const top of SCAN) {
  for (const f of files(join(ROOT, top))) {
    if (!/\.(ts|tsx|mjs|js|css|sql)$/.test(f) || relative(ROOT, f) === SELF) continue;
    readFileSync(f, "utf8").split("\n").forEach((line, i) => {
      if (NAME.test(line.replace(/\bSHOWDONE_[A-Z_]+\b/g, ""))) found.push(`${relative(ROOT, f)}:${i + 1}: ${line.trim().slice(0, 100)}`);
    });
  }
}
if (found.length) {
  console.log(`names: 0 passed, 1 failed\n  FAIL the product's name is written in the code:\n${found.map((x) => `        ${x}`).join("\n")}`);
  process.exit(1);
}
console.log("names: 1 passed, 0 failed");
