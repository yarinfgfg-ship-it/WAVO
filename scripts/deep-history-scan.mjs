/* Pages through each mapped channel's HISTORY (the "All" view — every video
   the channel ever posted, including lives, mixes and older uploads far past
   the ~400 the Videos tab shows) and appends the song-sized, not-yet-known
   videos to public/wavo/songs.js. No API key: innertube browse only.

   Usage: node scripts/deep-history-scan.mjs [--dry-run] [--channels=0] [--pages=60] [--chunk=400]
*/
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const wavoDir = path.join(root, "public", "wavo");
const songsFile = path.join(wavoDir, "songs.js");
const dryRun = process.argv.includes("--dry-run");
const arg = (name, fallback) => {
  const hit = process.argv.find((a) => a.startsWith(`--${name}=`));
  return hit ? Number(hit.split("=")[1]) || fallback : fallback;
};
const PAGES = arg("pages", 60);
const CHUNK = arg("chunk", 400);
const ONLY = arg("channels", 0);

const parseJs = (file, name) => vm.runInNewContext(fs.readFileSync(file, "utf8") + `\n;${name}`, {}, { timeout: 15000 });
const songs = parseJs(songsFile, "songs");
const channels = parseJs(path.join(wavoDir, "channels.js"), "channels");
console.log(`catalog: ${songs.length} songs, ${Object.keys(channels).length} artists`);

const CTX = { client: { clientName: "WEB", clientVersion: "2.20250101.00.00", hl: "he", gl: "IL" } };
const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36";
const HISTORY_TAB = "EghmZWF0dXJlZPIGBAoC"; /* channel "All"/history chip */

const api = async (body) => {
  const r = await fetch("https://www.youtube.com/youtubei/v1/browse", {
    method: "POST",
    headers: { "Content-Type": "application/json", "User-Agent": UA, "Accept-Language": "he-IL,he;q=0.9" },
    body: JSON.stringify({ context: CTX, ...body }),
    signal: AbortSignal.timeout(30000),
  });
  if (!r.ok) throw new Error(`browse ${r.status}`);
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
  .replace(/[^ \u05d0-\u05eaa-z0-9]+/g, " ")
  .replace(/\s+/g, " ").trim();
const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const SKIP = /(^|[#\s])shorts?(#|\s|$)|full album|all (the )?songs|\u05d4\u05d0\u05dc\u05d1\u05d5\u05dd|\u05d0\u05dc\u05d1\u05d5\u05dd \u05de\u05dc\u05d0|\u05d4\u05d5\u05e4\u05e2\u05d4 \u05de\u05dc\u05d0\u05d4|podcast|\u05e4\u05d5\u05d3\u05e7\u05d0\u05e1\u05d8|trailer|\u05e7\u05d3\u05d9\u05de\u05d5\u05df|interview|\u05e8\u05d0\u05d9\u05d5\u05df|\u05e8\u05d0\u05d9\u05d9\u05df|\u05d7\u05d3\u05e9\u05d5\u05ea|playlist|behind the scenes|making of|teaser|\u05d8\u05e2\u05d9\u05de\u05d4|live at|\u05d4\u05d5\u05e4\u05e2\u05d4|mix\b/i;

const seenYt = new Set(songs.map((s) => s.yt));
const seenKey = new Set(songs.map((s) => fold(s.a) + "\u0001" + fold(s.t)));
const allArtists = [...new Set([...Object.keys(channels), ...songs.map((s) => s.a)])];

const durationOf = (lockup) => {
  let label = "";
  walk(lockup, (node) => {
    if (label) return false;
    const b = node.thumbnailBadgeViewModel;
    if (b && /^\d+(:\d{2}){0,2}$/.test(String(b.text || "").trim())) label = b.text.trim();
  });
  return toSeconds(label);
};

const itemsIn = (data) => {
  const items = [];
  walk(data, (node) => {
    const l = node.lockupViewModel;
    if (l && l.contentId) {
      const title = l.metadata?.lockupMetadataViewModel?.title?.content || textOf(l.metadata?.title);
      if (title) items.push({ id: l.contentId, title, d: durationOf(l), live: JSON.stringify(l).includes("LIVE") });
    }
    const v = node.videoRenderer;
    if (v && v.videoId && textOf(v.title)) items.push({ id: v.videoId, title: textOf(v.title), d: toSeconds(v.lengthText?.simpleText), live: v.badges?.some?.((b) => /LIVE/.test(JSON.stringify(b))) || false });
  });
  return items;
};

const nextToken = (data) => {
  let token = "";
  walk(data, (node) => { if (token) return false; if (node.continuationCommand?.token) token = node.continuationCommand.token; });
  return token;
};

const cleanTitle = (raw) => String(raw || "")
  .replace(/\s*[\(\[](official (music )?video|official audio|audio|lyrics?|visualizer|clip|\u05e7\u05dc\u05d9\u05e4 \u05e8\u05e9\u05d9|\u05d4\u05e7\u05dc\u05d9\u05e4 \u05d4\u05e8\u05e9\u05d9|vevo|hd|4k)[\)\]]\s*/gi, " ")
  .replace(/\s*[-\u2013\u2014|]\s*(official (music )?video|official audio|lyrics?|\u05e7\u05dc\u05d9\u05e4 \u05e8\u05e9\u05d9)\s*$/gi, " ")
  .replace(/\s+/g, " ").trim();

const historyOf = async (channelId) => {
  const out = [];
  let data;
  try { data = await api({ browseId: channelId, params: HISTORY_TAB }); } catch { data = await api({ browseId: channelId }); }
  let pages = 0;
  while (pages++ < PAGES) {
    out.push(...itemsIn(data));
    const token = nextToken(data);
    if (!token) break;
    data = await api({ continuation: token });
    await new Promise((r) => setTimeout(r, 120));
  }
  return out;
};

const byChannel = new Map();
for (const [artist, id] of Object.entries(channels)) {
  if (!id) continue;
  if (!byChannel.has(id)) byChannel.set(id, []);
  byChannel.get(id).push(artist);
}
const work = ONLY ? [...byChannel.entries()].slice(0, ONLY) : [...byChannel.entries()];

const added = [];
const stats = { videos: 0, seen: 0, skip: 0, range: 0, dup: 0, live: 0, errors: 0 };
for (const [channelId, names] of work) {
  let videos;
  try { videos = await historyOf(channelId); } catch (e) { stats.errors++; console.error(`  ! ${names[0]}: ${e.message}`); continue; }
  stats.videos += videos.length;
  let took = 0;
  for (const v of videos) {
    if (seenYt.has(v.id)) { stats.seen++; continue; }
    const raw = String(v.title || "").trim();
    if (!raw || SKIP.test(raw)) { stats.skip++; continue; }
    if (v.live || v.d < 60 || v.d > 1500) { stats.range++; continue; }
    let artist = names[0];
    let title = raw;
    for (const name of [...names, ...allArtists]) {
      const m = title.match(new RegExp(`^${escapeRe(name)}\\s*[-\u2013\u2014|]\\s*(.+)$`, "i"));
      if (m) { artist = name; title = m[1]; break; }
    }
    title = cleanTitle(title);
    if (!title || title.length > 60) { stats.skip++; continue; }
    const key = fold(artist) + "\u0001" + fold(title);
    if (seenKey.has(key)) { stats.dup++; continue; }
    added.push({ t: title, a: artist, d: v.d, yt: v.id });
    seenYt.add(v.id);
    seenKey.add(key);
    took++;
  }
  console.log(`  ${names[0].padEnd(22)} ${String(videos.length).padStart(5)} history -> +${took}`);
}

console.log(`\n${added.length} new songs`, JSON.stringify(stats));
if (dryRun || !added.length) process.exit(0);

for (let i = 0; i < added.length; i += CHUNK) {
  const slice = added.slice(i, i + CHUNK);
  const body = slice.map((s) => "  " + JSON.stringify(s)).join(",\n");
  fs.appendFileSync(songsFile, `\n/* Deep history — deduped by YouTube ID. */\n{\n  const __ids = new Set(songs.map((s) => s.yt));\n  [\n${body}\n  ].forEach((s) => { if (!__ids.has(s.yt)) { songs.push(s); __ids.add(s.yt); } });\n}\n`, "utf8");
  console.log(`  wrote chunk ${i / CHUNK + 1} (${slice.length} songs)`);
}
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