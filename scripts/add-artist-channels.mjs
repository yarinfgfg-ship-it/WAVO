/* Adds artist → YouTube channel mappings for artists that have no channel yet.
   Resolves each name through YouTube's innertube search (channel filter, no
   API key), keeps the best name match, and merges it into channels.js.

   Usage: node scripts/add-artist-channels.mjs [--dry-run]
*/
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const channelsFile = path.join(root, "public", "wavo", "channels.js");
const dryRun = process.argv.includes("--dry-run");

/* extra names to try (existing keys are skipped): --dry-run first if unsure.
   Edit this list or pass names on stdin-free argv after --names=a,b,c */
const EXTRA = (process.argv.find((a) => a.startsWith("--names=")) || "").slice(8).split(",").filter(Boolean);

/* artists worth mapping. Existing keys are skipped automatically. */
const ARTISTS = [
  "עידן רייכל", "עברי לידר", "מוקי", "רמי קלינשטיין", "ריטה", "יהודה פוליקר",
  "נתן גושן", "בניה ברבי", "עדן חסון", "אושר כהן", "פאר טסי", "נועה קירל",
  "אגם בוחבוט", "משה פרץ", "שלומי שבת", "הראל סקעת", "בועז שרעבי",
  "נועם קפלן", "רוני דלומי", "שירי מימון", "דודי אהרון", "אבי ביטר",
  "ליאור פרחי", "קובי פרץ", "כוכבית", "איזי", "עידן עמדי", "נטע ברזילי",
  "סטטיק", "נועה קירל", "עילי בוטנר", "קרן פלס", "מירי מסיקה", "דנה אינטרנשיונל",
  "צליל מיתר", "הפיל הכחול", "הדג נחש", "כנסיית השכל", "גלי עטרי", "יהודית רביץ",
  "ברי סחרוף", "שלמה גרוניך", "אריק ברמן", "אביהו מדינה", "אייל גולן",
  "ליאור נרקיס", "שרית חדד", "עומר אדם", "איתי לוי", "נסרין קדרי", "ספיר סבן",
  "גל מלכה", "אלה לי", "שיר לוי", "ישי לוי", "אביב גפן", "אברהם טל",
  "טונה", "סאבלימינל", "האולטראס", "כהן@מושון", "עידו בי וצוקי", "נאור כהן",
  "עדן בן זקן", "אנה זק", "מור", "אפוקליפסה", "חיים בצחוק", "נריה אדיר",
  "דולי ופן", "אודימן & 9 מ\"מ", "אבי אוחיון", "קרן הדר", "עידן יניב", "שוש רם",
];

const CTX = { client: { clientName: "WEB", clientVersion: "2.20250101.00.00", hl: "he", gl: "IL" } };
const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36";

const fold = (s) =>
  String(s || "").toLowerCase()
    .replace(/[\u0591-\u05c7]/g, "")
    .replace(/[\u05da\u05dd\u05df\u05e3\u05e5]/g, (c) => ({ "\u05da": "\u05db", "\u05dd": "\u05de", "\u05df": "\u05e0", "\u05e3": "\u05e4", "\u05e5": "\u05e6" }[c]))
    .replace(/[^ \u05d0-\u05eaa-z0-9]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();

const walk = (node, hit, depth = 0) => {
  if (!node || typeof node !== "object" || depth > 60) return;
  if (hit(node) === false) return;
  for (const v of Object.values(node)) if (v && typeof v === "object") walk(v, hit, depth + 1);
};

const textOf = (n) => (n && (n.simpleText || (Array.isArray(n.runs) ? n.runs.map((r) => r.text || "").join("") : ""))) || "";

const searchChannels = async (q) => {
  const r = await fetch("https://www.youtube.com/youtubei/v1/search", {
    method: "POST",
    headers: { "Content-Type": "application/json", "User-Agent": UA, "Accept-Language": "he-IL,he;q=0.9" },
    body: JSON.stringify({ context: CTX, query: q, params: "EgIQAg%3D%3D" }),
    signal: AbortSignal.timeout(20000),
  });
  if (!r.ok) throw new Error(`search ${r.status}`);
  const data = await r.json();
  const found = [];
  walk(data, (node) => {
    const c = node.channelRenderer;
    if (c && c.channelId) found.push({ id: c.channelId, title: textOf(c.title) });
  });
  return found;
};

const channels = vm.runInNewContext(fs.readFileSync(channelsFile, "utf8") + "\n;channels", {});
const known = new Set(Object.keys(channels));
const knownIds = new Set(Object.values(channels));
const added = [];

for (const name of [...new Set([...ARTISTS, ...EXTRA])]) {
  if (known.has(name)) continue;
  let results = [];
  for (const q of [name, `${name} official`, `${name} - נושא`]) {
    try { results = await searchChannels(name); } catch (e) { console.error(`  ! ${name}: ${e.message}`); }
    if (results.length) break;
  }
  const target = fold(name);
  const best = results.find((c) => fold(c.title) === target || fold(c.title).replace(/ official$/, "") === target);
  if (!best) { console.log(`  ? ${name.padEnd(20)} no confident channel match`); continue; }
  if (knownIds.has(best.id)) { console.log(`  = ${name.padEnd(20)} already mapped to ${best.title}`); continue; }
  channels[name] = best.id;
  known.add(name);
  knownIds.add(best.id);
  added.push(`${name} -> ${best.title}`);
  console.log(`  + ${name.padEnd(20)} ${best.title} (${best.id})`);
  await new Promise((r) => setTimeout(r, 250));
}

console.log(`\n${added.length} new artist channels`);
if (dryRun || !added.length) process.exit(0);
fs.writeFileSync(channelsFile, `const channels = ${JSON.stringify(channels)};\n`, "utf8");
console.log("channels.js updated");