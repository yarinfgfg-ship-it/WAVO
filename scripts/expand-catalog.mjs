/* Deep catalog expansion: walks each mapped YouTube channel's full upload
   list through YouTube's innertube browse API (no API key) and appends the
   song-sized videos that are not in public/wavo/songs.js yet.

   Unlike auto-add-songs.mjs (which reads the 15-item RSS feed), this pages
   through the channel history, so a channel with 300 uploads contributes
   up to 300 songs. Durations come from the listing, so no per-video call.

   Usage:
     node scripts/expand-catalog.mjs --dry-run
     node scripts/expand-catalog.mjs [--channels=2] [--max=400]
*/
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const wavoDir = path.join(root, "public", "wavo");
const dryRun = process.argv.includes("--dry-run");
const arg = (name, fallback) => {
  const hit = process.argv.find((a) => a.startsWith(`--${name}=`));
  return hit ? Number(hit.split("=")[1]) || fallback : fallback;
};
const MAX_PER_CHANNEL = arg("max", 400);
const ONLY_CHANNELS = arg("channels", 0);

const parseJs = (file, name) => {
  const text = fs.readFileSync(file, "utf8");
  return vm.runInNewContext(text + `\n;${name}`, {}, { timeout: 15000 });
};

const songsFile = path.join(wavoDir, "songs.js");
const songs = parseJs(songsFile, "songs");
const channels = parseJs(path.join(wavoDir, "channels.js"), "channels");
console.log(`catalog: ${songs.length} songs, ${Object.keys(channels).length} mapped artists`);

const CTX = { client: { clientName: "WEB", clientVersion: "2.20250101.00.00", hl: "he", gl: "IL" } };
const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36";

const api = async (endpoint, body) => {
  const r = await fetch(`https://www.youtube.com/youtubei/v1/${endpoint}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "User-Agent": UA, "Accept-Language": "he-IL,he;q=0.9" },
    body: JSON.stringify({ context: CTX, ...body }),
    signal: AbortSignal.timeout(25000),
  });
  if (!r.ok) throw new Error(`${r.status} ${endpoint}`);
  return await r.json();
};

/* every object in the tree that matches a predicate */
const walk = (node, hit, depth = 0) => {
  if (!node || typeof node !== "object" || depth > 60) return;
  if (hit(node) === false) return;
  for (const v of Object.values(node)) if (v && typeof v === "object") walk(v, hit, depth + 1);
};

const textOf = (node) =>
  node && (node.simpleText || (Array.isArray(node.runs) ? node.runs.map((r) => r.text || "").join("") : ""));

const toSeconds = (label) => {
  const parts = String(label || "").split(":").map((n) => parseInt(n, 10));
  if (!parts.length || parts.some(isNaN)) return 0;
  return parts.reduce((acc, n) => acc * 60 + n, 0);
};

const fold = (s) =>
  String(s || "").toLowerCase()
    .replace(/[\u0591-\u05c7]/g, "")
    .replace(/[\u05da\u05dd\u05df\u05e3\u05e5]/g, (c) => ({ "\u05da": "\u05db", "\u05dd": "\u05de", "\u05df": "\u05e0", "\u05e3": "\u05e4", "\u05e5": "\u05e6" }[c]))
    .replace(/[^ \u05d0-\u05eaa-z0-9]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();

const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const SKIP = /(^|[#\s])shorts?(#|\s|$)|full album|all (the )?songs|\u05d4\u05d0\u05dc\u05d1\u05d5\u05dd|\u05d0\u05dc\u05d1\u05d5\u05dd \u05de\u05dc\u05d0|\u05d4\u05d5\u05e4\u05e2\u05d4 \u05de\u05dc\u05d0\u05d4|podcast|\u05e4\u05d5\u05d3\u05e7\u05d0\u05e1\u05d8|trailer|\u05e7\u05d3\u05d9\u05de\u05d5\u05df|interview|\u05e8\u05d0\u05d9\u05d5\u05df|\u05e8\u05d0\u05d9\u05d9\u05df|\u05d7\u05d3\u05e9\u05d5\u05ea|playlist|behind the scenes|making of|teaser|\u05d8\u05e2\u05d9\u05de\u05d4/i;

const seenYt = new Set(songs.map((s) => s.yt));
const seenKey = new Set(songs.map((s) => fold(s.a) + "\u0001" + fold(s.t)));
const allArtists = [...new Set([...Object.keys(channels), ...songs.map((s) => s.a)])];

const cleanTitle = (raw) => String(raw || "")
  .replace(/\s*[\(\[](official (music )?video|official audio|audio|lyrics?|visualizer|clip|\u05e7\u05dc\u05d9\u05e4 \u05e8\u05e9\u05d9|\u05d4\u05e7\u05dc\u05d9\u05e4 \u05d4\u05e8\u05e9\u05d9|vevo|hd|4k)[\)\]]\s*/gi, " ")
  .replace(/\s*[-\u2013\u2014|]\s*(official (music )?video|official audio|lyrics?|\u05e7\u05dc\u05d9\u05e4 \u05e8\u05e9\u05d9)\s*$/gi, " ")
  .replace(/\s+/g, " ")
  .trim();

/* the channel's "Videos" tab token; the title is empty in the JSON, so the
   tab is matched by its params instead of its localized label */
const VIDEOS_TAB = "EgZ2aWRlb3PyBgQKAjoA";

/* YouTube now renders listings as lockupViewModel (older: videoRenderer) */
const durationOf = (lockup) => {
  let label = "";
  walk(lockup, (node) => {
    if (label) return false;
    const badge = node.thumbnailBadgeViewModel;
    if (badge && /^\d+(:\d{2}){0,2}$/.test(String(badge.text || "").trim())) label = badge.text.trim();
  });
  return toSeconds(label);
};

const videosIn = (data) => {
  const items = [];
  walk(data, (node) => {
    const v = node.videoRenderer;
    if (v && v.videoId && textOf(v.title)) {
      items.push({ id: v.videoId, title: textOf(v.title), d: toSeconds(v.lengthText?.simpleText) });
      return;
    }
    const l = node.lockupViewModel;
    if (!l || !l.contentId) return;
    const title = l.metadata?.lockupMetadataViewModel?.title?.content || textOf(l.metadata?.lockupMetadataViewModel?.title) || textOf(l.metadata?.title);
    if (!title) return;
    items.push({ id: l.contentId, title, d: durationOf(l) });
  });
  return items;
};
/* channels can come back with an empty Videos tab (placeholder channels that
   only publish Shorts or were migrated), while their home lists uploads — so
   take whichever response actually carries videos */
const videosTab = async (channelId) => {
  let tab = null;
  try {
    tab = await api("browse", { browseId: channelId, params: VIDEOS_TAB });
  } catch {}
  if (tab && videosIn(tab).length) return tab;
  const home = await api("browse", { browseId: channelId });
  if (videosIn(home).length) return home;
  return tab || home;
};

const nextToken = (data) => {
  let token = "";
  walk(data, (node) => {
    if (token) return false;
    if (node.continuationCommand?.token) token = node.continuationCommand.token;
  });
  return token;
};

const listChannel = async (channelId, artist) => {
  const out = [];
  let data = await videosTab(channelId);
  let pages = 0;
  while (pages++ < 20) {
    out.push(...videosIn(data));
    if (out.length >= MAX_PER_CHANNEL) break;
    const token = nextToken(data);
    if (!token) break;
    data = await api("browse", { continuation: token });
  }
  return out.map((v) => ({ ...v, artist }));
};

const byChannel = new Map();
for (const [artist, id] of Object.entries(channels)) {
  if (!id) continue;
  if (!byChannel.has(id)) byChannel.set(id, []);
  byChannel.get(id).push(artist);
}

const entries = [...byChannel.entries()];
const work = ONLY_CHANNELS ? entries.slice(0, ONLY_CHANNELS) : entries;
const added = [];
const stats = { videos: 0, seen: 0, skip: 0, range: 0, dup: 0, longTitle: 0, errors: 0 };

for (const [channelId, channelArtists] of work) {
  let videos;
  try {
    videos = await listChannel(channelId, channelArtists[0]);
  } catch (e) {
    stats.errors++;
    console.error(`  ! ${channelArtists[0]}: ${e.message}`);
    continue;
  }
  stats.videos += videos.length;
  let took = 0;
  for (const v of videos) {
    if (seenYt.has(v.id)) { stats.seen++; continue; }
    const raw = v.title.trim();
    if (!raw || SKIP.test(raw)) { stats.skip++; continue; }
    if (v.d < 60 || v.d > 900) { stats.range++; continue; }
    let artist = v.artist;
    let title = raw;
    for (const name of [...channelArtists, ...allArtists]) {
      const m = title.match(new RegExp(`^${escapeRe(name)}\\s*[-\u2013\u2014|]\\s*(.+)$`, "i"));
      if (m) { artist = name; title = m[1]; break; }
    }
    title = cleanTitle(title);
    if (!title) continue;
    if (title.length > 60) { stats.longTitle++; continue; }
    const key = fold(artist) + "\u0001" + fold(title);
    if (seenKey.has(key)) { stats.dup++; continue; }
    added.push({ t: title, a: artist, d: v.d, yt: v.id });
    seenYt.add(v.id);
    seenKey.add(key);
    took++;
  }
  console.log(`  ${channelArtists[0].padEnd(22)} ${String(videos.length).padStart(4)} videos -> +${took}`);
}

console.log(`\n${added.length} new songs from ${work.length} channels`, JSON.stringify(stats));

if (dryRun || !added.length) process.exit(0);

const lines2 = added.map((s) => "  " + JSON.stringify(s)).join(",\n");
fs.appendFileSync(
  songsFile,
  `\n/* Deep crawl — deduped by YouTube ID. */\n{\n  const __deepIds = new Set(songs.map((s) => s.yt));\n  [\n${lines2}\n  ].forEach((s) => { if (!__deepIds.has(s.yt)) { songs.push(s); __deepIds.add(s.yt); } });\n}\n`,
  "utf8",
);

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