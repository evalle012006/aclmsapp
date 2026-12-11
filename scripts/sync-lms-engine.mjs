// Copies lms's shared LOR engine (and the small pure helpers it uses) into this app,
// at the same paths under src/lib, so its `@/lib/...` imports resolve unchanged here
// (tsconfig maps @/* to src/*). Never edit the copies: change lms, then run
//   npm run sync:lms
// It reads from a git ref of the lms repo, not its working folder, so it works whatever
// branch lms has checked out. Defaults: LMS_DIR=../lms, LMS_REF=claude/project-thread-tlqjhc.
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const app = resolve(here, "..");
const lms = resolve(process.env.LMS_DIR ?? join(app, "..", "lms"));
const ref = process.env.LMS_REF ?? "claude/project-thread-tlqjhc";

const git = (...args) => execFileSync("git", ["-C", lms, ...args], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
const show = (path) => git("show", `${ref}:${path}`);

const HELPERS = [
  "utils.js", "constants.js", "mispayment-utils.js", "remark-flags.js", "reloan-rows.js", "lor-edit-mode.js",
  "collection-rules.js", "csf-utils.js", "mcbu-target-utils.js", "remark-rules.js",
];

const outLib = join(app, "src", "lib");
mkdirSync(join(outLib, "lor-engine"), { recursive: true });
for (const f of HELPERS) writeFileSync(join(outLib, f), show(`src/lib/${f}`));
const engine = git("ls-tree", "--name-only", `${ref}:src/lib/lor-engine`).split("\n").filter(Boolean);
for (const f of engine) writeFileSync(join(outLib, "lor-engine", f), show(`src/lib/lor-engine/${f}`));
const commit = git("rev-parse", "--short", ref).trim();
writeFileSync(
  join(outLib, "README.md"),
  `Synced from the lms repo (${ref} @ ${commit}) by scripts/sync-lms-engine.mjs.\nDo not edit here: change lms and re-run \`npm run sync:lms\`.\n`
);
console.log(`Synced lor-engine (${engine.length} files) and ${HELPERS.length} helpers from ${ref} @ ${commit}`);
