/* Re-maps artists whose current channel is an empty placeholder, by finding
   which channel owns the most of that artist's songs in the catalog.

   Usage: node scripts/remap-channels.mjs [--dry-run] [--min=25]
*/
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const wavoDir = path.join(root, "public", "wavo");
const channelsFile = path.join(wavoDir, "channels.js");
const dryRun = process.argv.includes("--dry-run");
const argN = (k, d) => { const h = process.argv.find((a) => a.startsWith(`--${k}=`)); return h ? Number(h.split("=")[1]) || d : d; };
const MIN = argN("min", 25);
const parse = (file, name) => vm.runInNewContext(fs.readFileSync(file, "utf8") + `\n;${name}`, {}, { timeout: 15000 });
const songs = parse(path.join(wavoDir, "songs.js"), "songs");
const channels = parse(channelsFile, "channels");

const CTX = { client: { clientName: "WEB", clientVersion: "2.20250101.00.00", hl: "he", gl: "IL" } };
const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36";
const api = async (kind, body) => {
  const r = await fetch(`https://www.youtube.com/youtubei/v1/${kind}`, { method: "POST", headers: { "Content-Type": "application/json", "User-Agent": UA }, body: JSON.stringify({ context: CTX, ...body }), signal: AbortSignal.timeout(25000) });
  if (!r.ok) throw new Error(`${kind} ${r.status}`);
  return await r.json();
};
const walk = (node, hit, depth = 0) => { if (!node || typeof node !== "object" || depth > 80) return; if (hit(node) === false) return; for (const v of Object.values(node)) if (v && typeof v === "object") walk(v, hit, depth + 1); };
const textOf = (n) => (n && (n.simpleText || (Array.isArray(n.runs) ? n.runs.map((r) => r.text || "").join("") : ""))) || "";

const countVideos = async (id) => {
  const data = await api("browse", { browseId: id, params: "EgZ2aWRlb3PyBgQKAjoA" });
  let n = 0;
  walk(data, (node) => { if (node.lockupViewModel?.contentId || node.videoRenderer?.videoId) n++; });
  return n;
};

/* youtube's own owner metadata for a video: the channel that published it */
const ownerOf = async (id) => {
  const r = await fetch("https://www.youtube.com/youtubei/v1/player", {
    method: "POST",
    headers: { "Content-Type": "application/json", "User-Agent": UA },
    body: JSON.stringify({ context: CTX, videoId: id }),
    signal: AbortSignal.timeout(20000),
  });
  if (!r.ok) throw new Error(`player ${r.status}`);
  if (!r.ok) throw new Error("player " + r.status);
  const data = await r.json();
  const v = data?.videoDetails;
  const owner = data?.playerOverlays?.playerOverlayRenderer?.videoDetails?.playerOverlayVideoDetailsRenderer?.subtitle || data?.playerOverlays?.playerOverlayRenderer?.videoDetails?.playerOverlayVideoDetailsRenderer?.subtitle;
  const id2 = String(JSON.stringify(data).match(/"(?:browseId|channelId)":"(UC[\w-]{22})"/)?.[1] || "");
};

const byArtist = new Map();
for (const s of songs) {
  if (!byArtist.has(s.a)) byArtist.set(s.a, []);
  byArtist.get(s.a).push(s.yt);
}

const changed = [];
for (const [artist, id] of Object.entries(channels)) {
  let n = 0;
  try { n = await countVideos(id); } catch (e) { console.error(`  ! ${artist}: ${e.message}`); continue; }
  if (n >= MIN) continue;
  const own = (byArtist.get(artist) || []).slice(0, 14);
  if (!own.length) { console.log(`  - ${artist.padEnd(18)} empty channel, no songs to trace`); continue; }
  const tally = new Map();
  let errs = 0;
  for (const vid of own) {
    try {
      const o = await ownerOf(vid);
      const oid = o.id || o.id2;
      if (!oid || oid === id) continue;
      const t = tally.get(oid) || { n: 0, name: o.name };
      t.n++;
      tally.set(oid, t);
      await new Promise((r) => setTimeout(r, 120));
    } catch (e) { errs++; if (errs === 1) console.error("    " + (e.message || e)); }
  }
  const ranked = [...tally.entries()].sort((a, b) => b[1].n - a[1].n);
  if (!ranked.length) { console.log(`  - ${artist.padEnd(18)} ${n} videos, no owner found (${errs} errors)`); continue; }
  const [bestId, best] = ranked[0];
  let bestN = 0;
  try { bestN = await countVideos(bestId); } catch {}
  if (bestN <= n && ranked.length > 1) {
    let alt = null;
    for (const [cid, info] of ranked.slice(1)) {
      let cn = 0;
      try { cn = await countVideos(cid); } catch {}
      if (cn > bestN) { alt = [cid, info, cn]; break; }
    }
    if (alt) { console.log(`  ~ ${artist.padEnd(18)} ${n} -> ${alt[2]} (${alt[1].name})`); channels[artist] = alt[0]; changed.push(artist); continue; }
  }
  if (bestN < MIN && bestN <= n) { console.log(`  - ${artist.padEnd(18)} ${n} videos, best owner "${best.name}" has ${bestN}`); continue; }
  channels[artist] = bestId;
  changed.push(artist);
  console.log(`  + ${artist.padEnd(18)} ${n} -> "${best.name}" with ${bestN}`);
}

console.log(`\n${changed.length} channels re-mapped`);
if (dryRun || !changed.length) process.exit(0);
fs.writeFileSync(channelsFile, `const channels = ${JSON.stringify(channels)};\n`, "utf8");
console.log("channels.js updated");