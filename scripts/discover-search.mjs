/* Chart-style search crawl: takes concrete queries (artist + song names), runs
   them through innertube search (the same index that answers "פאר טסי שירים"),
   and keeps every result whose channel is a short-form music uploader and
   whose length/duration looks like a song. This reaches official uploads from
   labels and artist channels that own no browsable channel page.

   Usage: node scripts/discover-search.mjs [--dry-run] [--queries=120] [--pages=2]
*/
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const wavoDir = path.join(root, "public", "wavo");
const songsFile = path.join(wavoDir, "songs.js");
const dryRun = process.argv.includes("--dry-run");
const argN = (k, d) => { const h = process.argv.find((a) => a.startsWith(`--${k}=`)); return h ? Number(h.split("=")[1]) || d : d; };
const LIMIT = argN("queries", 120);
const PAGES = argN("pages", 2);

const parse = (file, name) => vm.runInNewContext(fs.readFileSync(file, "utf8") + `\n;${name}`, {}, { timeout: 15000 });
const songs = parse(songsFile, "songs");
const channels = parse(path.join(wavoDir, "channels.js"), "channels");
const followed = new Set(Object.keys(channels));
console.log(`catalog: ${songs.length} songs, ${followed.size} artists`);

const CTX = { client: { clientName: "WEB", clientVersion: "2.20250101.00.00", hl: "he", gl: "IL" } };
const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36";

const api = async (kind, body) => {
  const r = await fetch(`https://www.youtube.com/youtubei/v1/${kind}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "User-Agent": UA, "Accept-Language": "he-IL,he;q=0.9" },
    body: JSON.stringify({ context: CTX, ...body }),
    signal: AbortSignal.timeout(30000),
  });
  if (!r.ok) throw new Error(`${kind} ${r.status}`);
  return await r.json();
};

const walk = (node, hit, depth = 0) => {
  if (!node || typeof node !== "object" || depth > 80) return;
  if (hit(node) === false) return;
  for (const v of Object.values(node)) if (v && typeof v === "object") walk(v, hit, depth + 1);
};
const textOf = (n) => (n && (n.simpleText || (Array.isArray(n.runs) ? n.runs.map((r) => r.text || "").join("") : ""))) || "";
const toSeconds = (label) => {
  const parts = String(label || "").split(":").map((n) => parseInt(n, 10));
  if (!parts.length || parts.some(isNaN)) return 0;
  return parts.reduce((a, n) => a * 60 + n, 0);
};
const fold = (s) => String(s || "").toLowerCase()
  .replace(/[\u0591-\u05c7]/g, "")
  .replace(/[\u05da\u05dd\u05df\u05e3\u05e5]/g, (c) => ({ "\u05da": "\u05db", "\u05dd": "\u05de", "\u05df": "\u05e0", "\u05e3": "\u05e4", "\u05e5": "\u05e6" }[c]))
  .replace(/[^ \u05d0-\u05eaa-z0-9]+/g, " ").replace(/\s+/g, " ").trim();

const SKIP = /(^|[#\s])shorts?(#|\s|$)|\u05d4\u05d5\u05e4\u05e2\u05d4 \u05de\u05dc\u05d0\u05d4|full album|live at|podcast|\u05e4\u05d5\u05d3\u05e7\u05d0\u05e1\u05d8|trailer|\u05e7\u05d3\u05d9\u05de\u05d5\u05df|interview|\u05e8\u05d0\u05d9\u05d5\u05df|\u05e8\u05d0\u05d9\u05d9\u05df|making of|teaser|\u05d8\u05e2\u05d9\u05de\u05d4|behind the scenes|\u05de\u05d9\u05e Ex|\u05d7\u05d3\u05e9\u05d5\u05ea/i;

const seenYt = new Set(songs.map((s) => s.yt));
const seenKey = new Set(songs.map((s) => fold(s.a) + "\u0001" + fold(s.t)));

/* --- build the query list out of the catalog itself --- */
const byArtist = new Map();
for (const s of songs) {
  if (!byArtist.has(s.a)) byArtist.set(s.a, []);
  byArtist.get(s.a).push(s);
}
const artists = [...byArtist.keys()];
const queries = [...followed].map((a) => `${a} שירים`);
for (const a of followed) queries.push(`${a} להיטים`);
for (const a of artists.filter((x) => !followed.has(x))) queries.push(`${a} שירים`);
const cyc = queries.slice(0, LIMIT);

const cleanTitle = (raw) => String(raw || "")
  .replace(/\s*[\(\[](official (music )?video|official audio|audio|lyrics?|visualizer|clip|\u05e7\u05dc\u05d9\u05e4 \u05e8\u05e9\u05d9|vevo|hd|4k)[\)\]]\s*/gi, " ")
  .replace(/\s*[-\u2013\u2014|]\s*(official (music )?video|official audio|lyrics?|\u05e7\u05dc\u05d9\u05e4 \u05e8\u05e9\u05d9)\s*$/gi, " ")
  .replace(/\s+/g, " ").trim();

const resultsOf = (data) => {
  const out = [];
  walk(data, (node) => {
    const l = node.lockupViewModel;
    if (l && l.contentId) {
      const title = l.metadata?.lockupMetadataViewModel?.title?.content || textOf(l.metadata?.title);
      const meta = l.metadata?.lockupMetadataViewModel?.metadata?.contentMetadataViewModel?.metadataRows || [];
      const channel = meta.flatMap((r) => r.metadataParts || []).map((p) => textOf(p.text)).find((t) => t && !/\d|\u05e6\u05e4\u05d9\u05d5|\u05e9\u05e2\u05d4|\u05e4\u05e0\u05d9|\u05e9\u05e0\u05d4|ago|views/i.test(t)) || "";
      let dur = 0;
      walk(l, (n) => { const b = n.thumbnailBadgeViewModel; if (!dur && b && /^\d+(:\d{2}){0,2}$/.test(String(b.text || "").trim())) dur = b.text.trim(); });
      if (title) out.push({ id: l.contentId, title, channel, d: toSeconds(dur) });
    }
    const v = node.videoRenderer;
    if (v && v.videoId && textOf(v.title)) {
      out.push({ id: v.videoId, title: textOf(v.title), channel: textOf(v.ownerText) || textOf(v.longBylineText), d: toSeconds(v.lengthText?.simpleText) });
    }
  });
  return out;
};

const nextToken = (data) => { let t = ""; walk(data, (n) => { if (t) return false; if (n.continuationCommand?.token) t = n.continuationCommand.token; }); return t; };

const added = [];
const stats = { queries: 0, seen: 0, skip: 0, range: 0, dup: 0, errors: 0, videos: 0 };
for (const q of cyc) {
  let data;
  try { data = await api("search", { query: q }); } catch (e) { stats.errors++; continue; }
  stats.queries++;
  for (let page = 0; page < PAGES; page++) {
    for (const v of resultsOf(data)) {
      stats.videos++;
      if (seenYt.has(v.id)) { stats.seen++; continue; }
      if (!v.title || SKIP.test(v.title)) { stats.skip++; continue; }
      if (v.d < 60 || v.d > 1500) { stats.range++; continue; }
      const owner = String(v.channel || "").replace(/ - Topic$/, "").replace(/VEVO$/i, "").trim();
      const known = [...followed].find((a) => fold(a) === fold(owner)) || owner;
      if (!known) { stats.skip++; continue; }
      let title = cleanTitle(v.title);
      const pre = title.match(new RegExp(`^${known.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s*[-\u2013\u2014|]\\s*(.+)$`, "i"));
      if (pre) title = pre[1];
      if (!title || title.length > 60) { stats.skip++; continue; }
      const key = fold(known) + "\u0001" + fold(title);
      if (seenKey.has(key)) { stats.dup++; continue; }
      added.push({ t: title, a: known, d: v.d, yt: v.id });
      seenYt.add(v.id);
      seenKey.add(key);
    }
    const token = nextToken(data);
    if (!token) break;
    try { data = await api("search", { continuation: token }); } catch { break; }
  }
  if (stats.queries % 10 === 0) console.log(`  ${stats.queries}/${cyc.length} queries, +${added.length} songs`);
  await new Promise((r) => setTimeout(r, 150));
}

console.log(`\n${added.length} new songs`, JSON.stringify(stats));
if (dryRun || !added.length) process.exit(0);

const body = added.map((s) => "  " + JSON.stringify(s)).join(",\n");
fs.appendFileSync(songsFile, `\n/* Search crawl — deduped by YouTube ID. */\n{\n  const __ids = new Set(songs.map((s) => s.yt));\n  [\n${body}\n  ].forEach((s) => { if (!__ids.has(s.yt)) { songs.push(s); __ids.add(s.yt); } });\n}\n`, "utf8");
const bump = (file, re) => {
  const t = fs.readFileSync(file, "utf8");
  const m = re.exec(t);
  if (!m) return console.error(`bump: pattern not found in ${file}`);
  fs.writeFileSync(file, t.replace(re, `const ${m[1]} = ${+m[2] + 1}`), "utf8");
  console.log(`bumped ${path.basename(file)} ${m[1]} ${m[2]} -> ${+m[2] + 1}`);
};
bump(path.join(root, "src", "routes", "index.tsx"), /const (SCRIPT_VERSION) = (\d+)/);
bump(path.join(root, "scripts", "ios-web.mjs"), /const (VERSION) = (\d+)/);
console.log("DONE");