/* Finds the real uploads channel behind a topic/placeholder channel by
   following the "featured channels" rail on the channel home page, and
   rewrites channels.js when a confident match is found.

   Usage: node scripts/fix-channels.mjs [--dry-run] [--min=25]
*/
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const channelsFile = path.join(root, "public", "wavo", "channels.js");
const dryRun = process.argv.includes("--dry-run");
const argN = (k, d) => { const h = process.argv.find((a) => a.startsWith(`--${k}=`)); return h ? Number(h.split("=")[1]) || d : d; };
const MIN = argN("min", 25);

const CTX = { client: { clientName: "WEB", clientVersion: "2.20250101.00.00", hl: "he", gl: "IL" } };
const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36";
const fold = (s) => String(s || "").toLowerCase().replace(/[\u0591-\u05c7]/g, "")
  .replace(/[\u05da\u05dd\u05df\u05e3\u05e5]/g, (c) => ({ "\u05da": "\u05db", "\u05dd": "\u05de", "\u05df": "\u05e0", "\u05e3": "\u05e4", "\u05e5": "\u05e6" }[c]))
  .replace(/[^ \u05d0-\u05eaa-z0-9]+/g, " ").replace(/\s+/g, " ").trim();
const walk = (node, hit, depth = 0) => { if (!node || typeof node !== "object" || depth > 70) return; if (hit(node) === false) return; for (const v of Object.values(node)) if (v && typeof v === "object") walk(v, hit, depth + 1); };
const textOf = (n) => (n && (n.simpleText || (Array.isArray(n.runs) ? n.runs.map((r) => r.text || "").join("") : ""))) || "";

const browse = async (body) => {
  const r = await fetch("https://www.youtube.com/youtubei/v1/browse", { method: "POST", headers: { "Content-Type": "application/json", "User-Agent": UA }, body: JSON.stringify({ context: CTX, ...body }), signal: AbortSignal.timeout(25000) });
  if (!r.ok) throw new Error(`browse ${r.status}`);
  return await r.json();
};

/* how many videos the channel's Videos tab actually lists */
const countVideos = async (id) => {
  const data = await browse({ browseId: id, params: "EgZ2aWRlb3PyBgQKAjoA" });
  let n = 0;
  walk(data, (node) => { if (node.lockupViewModel?.contentId || node.videoRenderer?.videoId) n++; });
  return n;
};

/* channels recommended on the home page (topic channels point at their artists) */
const featured = async (id) => {
  const data = await browse({ browseId: id });
  const out = [];
  walk(data, (node) => {
    const c = node.channelRenderer;
    if (c && c.channelId && c.channelId !== id) out.push({ id: c.channelId, title: textOf(c.title) });
  });
  return out;
};

const channels = vm.runInNewContext(fs.readFileSync(channelsFile, "utf8") + "\n;channels", {});
const byId = new Map();
for (const [artist, id] of Object.entries(channels)) {
  if (!byId.has(id)) byId.set(id, []);
  byId.get(id).push(artist);
}

const changed = [];
for (const [id, artists] of byId) {
  let n = 0;
  try { n = await countVideos(id); } catch (e) { console.error(`  ! ${artists[0]}: ${e.message}`); continue; }
  if (n >= MIN) continue;
  let picks = [];
  try { picks = await featured(id); } catch {}
  if (!picks.length) { console.log(`  - ${artists.join(" / ").padEnd(24)} ${n} videos, no featured channel`); continue; }
  const scored = picks.map((p) => {
    const a = fold(p.title), b = fold(artists[0]).replace(/[^a-z\u05d0-\u05e9 ]/g, "");
    const exact = a === b || a.split(" ")[0] === b.split(" ")[0];
    return { ...p, exact };
  });
  const best = scored.find((s) => s.exact) || scored[0];
  let bestN = 0;
  try { bestN = await countVideos(best.id); } catch {}
  if (bestN < MIN) { console.log(`  - ${artists.join(" / ").padEnd(24)} ${n} videos, best featured "${best.title}" has ${bestN}`); continue; }
  for (const artist of artists) channels[artist] = best.id;
  changed.push(`${artists.join(",")} -> ${best.title} (${bestN})`);
  console.log(`  + ${artists.join(" / ").padEnd(24)} ${n} -> "${best.title}" with ${bestN}`);
  await new Promise((r) => setTimeout(r, 200));
}

console.log(`\n${changed.length} channels repaired`);
if (dryRun || !changed.length) process.exit(0);
fs.writeFileSync(channelsFile, `const channels = ${JSON.stringify(channels)};\n`, "utf8");
console.log("channels.js updated");