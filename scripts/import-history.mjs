/* Normalizes an exported YouTube "watch history" / "playlist" JSON (Google
   Takeout) into public/wavo/history.json: [{ yt, t, a, d, ts }].

   Usage: node scripts/import-history.mjs <path-to-json>
   Then:  node scripts/expand-history.mjs   (fills in missing durations)
*/
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const out = path.join(root, "public", "wavo", "history.json");
const src = process.argv[2];
if (!src) { console.error("usage: node scripts/import-history.mjs <history.json>"); process.exit(1); }

const raw = JSON.parse(fs.readFileSync(src, "utf8"));
const rows = [];

const titleOf = (x) => {
  if (!x) return "";
  if (typeof x === "string") return x;
  if (Array.isArray(x)) return x.map(titleOf).join("");
  return x.title ? titleOf(x.title) : (x.name || "");
};

const walkProducts = (node) => {
  if (!node || typeof node !== "object") return;
  if (Array.isArray(node)) return node.forEach(walkProducts);
  if (Array.isArray(node.activityControlsMenuRenderer) || node.activityControlsMenuRenderer) return;
  const url = node.titleUrl || node.url || "";
  const id = (String(url).match(/[?&]v=([\w-]{11})/) || String(url).match(/youtu\.be\/([\w-]{11})/) || [])[1];
  const title = url || node.subtitles?.length ? titleOf(node.title) : titleOf(node.title);
  if (id && title) {
    rows.push({
      yt: id,
      t: title.replace(/\s*[-\u2013\u2014|]\s*(official (music )?video|lyrics?|audio)\s*$/i, "").replace(/[\t\n]+/g, " ").trim(),
      a: (node.subtitles || []).map((s) => titleOf(s.name)).filter(Boolean).join(" · ").replace(/^https?:.*$/, "").trim(),
      ts: node.time ? String(node.time) : "",
    });
  }
  for (const v of Object.values(node)) if (v && typeof v === "object") walkProducts(v);
};
walkProducts(raw);

const seen = new Set();
const clean = rows.filter((r) => r.t && !seen.has(r.yt) && seen.add(r.yt));
const existing = fs.existsSync(out) ? JSON.parse(fs.readFileSync(out, "utf8")) : [];
const known = new Set(existing.map((r) => r.yt));
const merged = [...existing];
for (const r of clean) if (!known.has(r.yt)) { merged.push(r); known.add(r.yt); }
fs.writeFileSync(out, JSON.stringify(merged), "utf8");
console.log(`${clean.length} rows in file, ${merged.length} total in ${path.basename(out)}`);