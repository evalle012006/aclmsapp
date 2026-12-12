// Copies lms's shared LOR engine (and the small pure helpers it uses) into this app,
// at the same paths under src/lib, so its `@/lib/...` imports resolve unchanged here
// (tsconfig maps @/* to src/*). Never edit the copies: change lms, then run
//   npm run sync:lms
// It reads from a git ref of the lms repo, not its working folder, so it works whatever
// branch lms has checked out. Defaults: LMS_DIR=../lms, LMS_REF=claude/project-thread-tlqjhc.
// LMS_REF=worktree reads lms's working folder instead (uncommitted changes included).
import { execFileSync } from "node:child_process";
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const app = resolve(here, "..");
const lms = resolve(process.env.LMS_DIR ?? join(app, "..", "lms"));
const ref = process.env.LMS_REF ?? "claude/project-thread-tlqjhc";

const git = (...args) => execFileSync("git", ["-C", lms, ...args], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
const worktree = ref === "worktree";
const show = (path) => (worktree ? readFileSync(join(lms, path), "utf8") : git("show", `${ref}:${path}`));
const list = (dir) =>
  worktree ? readdirSync(join(lms, dir)).filter((f) => f.endsWith(".js")) : git("ls-tree", "--name-only", `${ref}:${dir}`).split("\n").filter(Boolean);

const HELPERS = [
  "utils.js", "constants.js", "mispayment-utils.js", "remark-flags.js", "reloan-rows.js", "lor-edit-mode.js",
  "collection-rules.js", "csf-utils.js", "mcbu-target-utils.js", "remark-rules.js",
  // loan-engine
  "date-utils.js", "loan-cycle.js", "weekly-schedule.js",
  // loan approval (BM approvals screen)
  "loan-approval-client.js",
  // used by collection-rules (offset)
  "unclaimed-calculations.js",
];
const ENGINES = ["lor-engine", "loan-engine"];

const outLib = join(app, "src", "lib");
for (const f of HELPERS) writeFileSync(join(outLib, f), show(`src/lib/${f}`));
const counts = [];
for (const dir of ENGINES) {
  mkdirSync(join(outLib, dir), { recursive: true });
  const files = list(`src/lib/${dir}`);
  for (const f of files) writeFileSync(join(outLib, dir, f), show(`src/lib/${dir}/${f}`));
  counts.push(`${dir} (${files.length} files)`);
}
const commit = worktree ? `working folder on ${git("branch", "--show-current").trim()}` : git("rev-parse", "--short", ref).trim();
writeFileSync(
  join(outLib, "README.md"),
  `Synced from the lms repo (${worktree ? commit : `${ref} @ ${commit}`}) by scripts/sync-lms-engine.mjs.\nDo not edit here: change lms and re-run \`npm run sync:lms\`.\n`
);
console.log(`Synced ${counts.join(", ")} and ${HELPERS.length} helpers from ${worktree ? commit : `${ref} @ ${commit}`}`);
