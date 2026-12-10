// Copies lms's shared LOR engine (and the small pure helpers it uses) into this app,
// at the same paths under src/lib, so its `@/lib/...` imports resolve unchanged here
// (tsconfig maps @/* to src/*). Never edit the copies: change lms, then run
//   npm run sync:lms            (or LMS_DIR=/path/to/lms npm run sync:lms)
import { cpSync, mkdirSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const app = resolve(here, "..");
const lms = resolve(process.env.LMS_DIR ?? join(app, "..", "lms"));

const HELPERS = [
  "utils.js", "constants.js", "mispayment-utils.js", "remark-flags.js", "reloan-rows.js", "lor-edit-mode.js",
  "collection-rules.js", "csf-utils.js", "mcbu-target-utils.js", "remark-rules.js",
];

const outLib = join(app, "src", "lib");
mkdirSync(join(outLib, "lor-engine"), { recursive: true });
for (const f of HELPERS) cpSync(join(lms, "src", "lib", f), join(outLib, f));
for (const f of readdirSync(join(lms, "src", "lib", "lor-engine"))) {
  cpSync(join(lms, "src", "lib", "lor-engine", f), join(outLib, "lor-engine", f));
}
writeFileSync(
  join(outLib, "README.md"),
  "Synced from the lms repo by scripts/sync-lms-engine.mjs. Do not edit here: change lms and re-run `npm run sync:lms`.\n"
);
console.log(`Synced lor-engine and ${HELPERS.length} helpers from ${lms}`);
