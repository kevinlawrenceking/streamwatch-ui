// Copies the canonical TMZ Watch web stylesheet from the shared-ui repo into
// src/styles/vendor so the app uses shared_ui tokens without redefining them.
// Usage: npm run sync:shared-ui   (override location with SHARED_UI_DIR)
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const appRoot = path.resolve(here, "..");
const sharedUi = process.env.SHARED_UI_DIR ?? path.resolve(appRoot, "../../../shared-ui");
const source = path.join(sharedUi, "web", "tmz-watch.css");
const target = path.join(appRoot, "src", "styles", "vendor", "tmz-watch.css");

let commit = "unknown";
try {
  commit = execFileSync("git", ["-C", sharedUi, "rev-parse", "--short", "HEAD"], { encoding: "utf8" }).trim();
} catch {
  // Not a git checkout; keep "unknown".
}

const css = readFileSync(source, "utf8");
const header =
  "/* VENDORED from shared-ui/web/tmz-watch.css @ " + commit + ".\n" +
  "   Do not edit here; run `npm run sync:shared-ui`. */\n";
writeFileSync(target, header + css);
console.log(`synced ${source} (${commit}) -> ${target}`);
