const thumb = (id) => `https://i.ytimg.com/vi/${id}/hqdefault.jpg`;
const CHEV = '<svg class="i-chev" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14.5 6 9 12l5.5 6"/></svg>';
const PLAY = '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M8 5.5v13l11-6.5z"/></svg>';
const HEART = '<svg class="o" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linejoin="round"><path d="M12 20.3 5.2 13.9C3.3 12.1 2.6 10.2 2.9 8.4 3.3 6 5.4 4.3 7.9 4.6c1.7.2 3.2 1.2 4.1 2.7.9-1.5 2.4-2.5 4.1-2.7 2.5-.3 4.6 1.4 5 3.8.3 1.8-.4 3.7-2.3 5.5z"/></svg><svg class="f" viewBox="0 0 24 24" fill="currentColor"><path d="M12 20.3 5.2 13.9C3.3 12.1 2.6 10.2 2.9 8.4 3.3 6 5.4 4.3 7.9 4.6c1.7.2 3.2 1.2 4.1 2.7.9-1.5 2.4-2.5 4.1-2.7 2.5-.3 4.6 1.4 5 3.8.3 1.8-.4 3.7-2.3 5.5z"/></svg>';
const CHECK = '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9" fill="currentColor"/><path d="m8.4 12.3 2.4 2.4 4.8-5" fill="none" stroke="#04122a" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"/></svg>';
const HEART_SOLID = '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 20.3 5.2 13.9C3.3 12.1 2.6 10.2 2.9 8.4 3.3 6 5.4 4.3 7.9 4.6c1.7.2 3.2 1.2 4.1 2.7.9-1.5 2.4-2.5 4.1-2.7 2.5-.3 4.6 1.4 5 3.8.3 1.8-.4 3.7-2.3 5.5z"/></svg>';

const el = (id) => document.getElementById(id);
const h = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const scroller = el("top"), viewEl = el("view"), stage = el("stage");
const miniCover = el("miniCover"), npTitle = el("npTitle"), npArtist = el("npArtist");
const playingNow = el("playingNow"), toggle = el("toggle");
const fill = el("fill"), bar = el("bar"), curTime = el("curTime"), totTime = el("totTime");
const volBar = el("volBar"), volFill = el("volFill");

const CHUNK = 60;
const byId = {};
songs.forEach((s, i) => (byId[s.yt] = i));
const artists = [...new Set(songs.map((s) => s.a))];
const artistCount = (a) => songs.filter((s) => s.a === a).length;
const artistList = (a) => songs.map((s, i) => i).filter((i) => songs[i].a === a);
const topArtists = artists.slice().sort((x, y) => artistCount(y) - artistCount(x));

const load = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
const save = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} };
const localTrack = (i) => {
  const s = songs[i];
  return { uid: "yt:" + s.yt, src: "catalog", i, t: s.t, a: s.a, al: "", d: s.d, art: thumb(s.yt), vid: s.yt, link: "https://www.youtube.com/watch?v=" + s.yt, full: true };
};

/* history + favourites survive across providers */
let history = load("wavo.history", []).filter((t) => t && t.uid);
if (!history.length) history = load("yarin.history", []).map((id) => (byId[id] == null ? null : localTrack(byId[id]))).filter(Boolean);
let likes = new Set(load("wavo.likes", []).filter((x) => typeof x === "string"));
if (!likes.size) load("yarin.likes", []).forEach((id) => likes.add("yt:" + id));
let savedTracks = {};
try { savedTracks = JSON.parse(localStorage.getItem("wavo.saved") || "{}"); } catch { savedTracks = {}; }
const likedTracks = () => [...likes].map((uid) => history.find((t) => t.uid === uid) || savedTracks[uid] || (byId[uid.slice(3)] != null ? localTrack(byId[uid.slice(3)]) : null)).filter(Boolean);
const favoriteArtists = () => {
  if (typeof window.wavoFavorites === "function") return window.wavoFavorites();
  const s = load("wavo.settings", {});
  return Array.isArray(s && s.favoriteArtists) ? s.favoriteArtists.slice() : [];
};

let track = null, current = -1, playing = false, elapsed = 0, volume = 70;
let shuffle = false, repeat = false, yt = null, engine = null;
let want = null, wantAuto = false, apiTried = false, retried = false, nudge = 0, nudgeTimer = 0;
let speed = 1; let wakeLock = null;
const isTouch = (typeof window !== "undefined" && (('ontouchstart' in window) || (navigator.maxTouchPoints || 0) > 0));
let playedOnce = false;
let playQueue = [], qPos = -1;
let triedUids = new Set(), triedKey = "", autoSwitch = false;
let queue = songs.map((_, i) => i), drawn = 0, rowMap = new Map(), listBox = null;
let libQuery = "", searchToken = 0;

const audioEl = new Audio();
audioEl.preload = "auto";

const mmss = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
const songsWord = (n) => (n === 1 ? "שיר אחד" : `${n} שירים`);
const duration = () => (engine === "audio" ? audioEl.duration || track?.d || 0 : (yt && yt.getDuration ? yt.getDuration() : track?.d) || 0);
const nowOf = () => (engine === "audio" ? audioEl.currentTime : (yt && yt.getCurrentTime ? yt.getCurrentTime() : elapsed));
const greeting = () => {
  const hour = new Date().getHours();
  const base = hour < 5 ? "לילה טוב" : hour < 12 ? "בוקר טוב" : hour < 17 ? "צהריים טובים" : hour < 21 ? "ערב טוב" : "לילה טוב";
  let name = "";
  try { name = String(JSON.parse(localStorage.getItem("wavo.name") || '""') || "").trim(); } catch {}
  return name ? `${base}, ${h(name)}` : base;
};

miniCover.src = thumb(songs[0].yt);

/* ---------- שורות ---------- */
function rowShell(tr, pos) {
  const row = document.createElement("div");
  row.className = "row";
  row.dataset.uid = tr.uid;
  row._tr = tr;
  row.innerHTML = `
    <span class="num"><span class="n">${pos + 1}</span><span class="eq"><i></i><i></i><i></i></span></span>
    <div class="art"><img loading="lazy" alt="" src="${h(tr.art)}"><span class="go">${PLAY}</span></div>
    <div><p class="song-title"></p><p class="song-sub"></p></div>
    <span class="row-album"></span>
    <span class="row-time"></span>
    <button class="icon-btn sm heart" aria-label="אהב"></button>`;
  row.querySelector(".song-title").textContent = tr.t;
  row.querySelector(".song-sub").textContent = tr.al ? `${tr.a} · ${tr.al}` : tr.a;
  row.querySelector(".row-album").textContent = tr.a;
  row.querySelector(".row-time").textContent = tr.d ? mmss(tr.d) : "—";
  const heart = row.querySelector(".heart");
  heart.innerHTML = HEART;
  heart.dataset.id = tr.uid;
  heart.classList.toggle("on", likes.has(tr.uid));
  heart.addEventListener("click", (e) => { e.stopPropagation(); like(tr); });
  row.addEventListener("click", () => playTrack(tr, true));
  if (track && track.uid === tr.uid) row.classList.add("playing");
  return row;
}

function buildRow(i, pos) {
  const row = rowShell(localTrack(i), pos ?? i);
  listBox.appendChild(row);
  rowMap.set(i, row);
}

function drawMore() {
  const stop = Math.min(drawn + CHUNK, queue.length);
  for (let p = drawn; p < stop; p++) buildRow(queue[p], p);
  drawn = stop;
  const more = el("more");
  if (more) {
    more.hidden = drawn >= queue.length;
    more.textContent = `טען עוד (${queue.length - drawn})`;
  }
}

function mountList(indices, withMore = true) {
  queue = indices;
  drawn = 0;
  rowMap.clear();
  listBox = document.createElement("div");
  listBox.className = "rows";
  viewEl.appendChild(listBox);
  if (!indices.length) {
    const empty = document.createElement("p");
    empty.className = "no-results on";
    empty.textContent = "אין מה להציג כאן";
    viewEl.appendChild(empty);
  }
  if (withMore) {
    const more = document.createElement("button");
    more.className = "more";
    more.id = "more";
    more.hidden = true;
    more.addEventListener("click", drawMore);
    viewEl.appendChild(more);
  }
  playQueue = indices.map((i) => localTrack(i));
  qPos = track ? playQueue.findIndex((t) => t.uid === track.uid) : -1;
  drawMore();
}

scroller.addEventListener("scroll", () => {
  if (drawn >= queue.length || !listBox) return;
  if (scroller.scrollTop + scroller.clientHeight > scroller.scrollHeight - 600) drawMore();
});

/* ---------- פלייליסטים בצד ---------- */
function playlistItems() {
  const items = [
    { n: "כל השירים", s: `פלייליסט · ${songsWord(songs.length)}`, h: "#/library", art: thumb(songs[0].yt) },
    { n: "שירים שאהבתי", s: `פלייליסט · ${songsWord(likes.size)}`, h: "#/liked", heart: true },
  ];
  topArtists.forEach((a) =>
    items.push({ n: a, s: `אמן · ${songsWord(artistCount(a))}`, h: `#/artist/${encodeURIComponent(a)}`, art: thumb(songs.find((x) => x.a === a).yt) })
  );
  return items;
}

function renderPlaylists() {
  const box = el("playlists");
  box.innerHTML = "";
  const q = libQuery.trim();
  const hash = location.hash || "#/home";
  playlistItems()
    .filter((it) => !q || it.n.includes(q))
    .forEach((it) => {
      const row = document.createElement("a");
      row.className = "prow" + (it.heart ? " heart-p" : "") + (it.h === hash ? " on" : "");
      row.href = it.h;
      row.innerHTML = `${it.heart ? `<span class="pheart">${HEART_SOLID}</span>` : `<img loading="lazy" alt="" src="${h(it.art)}">`}
        <span><span class="prow-name"></span><span class="prow-sub"></span></span>`;
      row.querySelector(".prow-name").textContent = it.n;
      row.querySelector(".prow-sub").textContent = it.s;
      row.addEventListener("click", closeMenu);
      box.appendChild(row);
    });
}

el("libFilter").addEventListener("input", (e) => {
  libQuery = e.target.value;
  renderPlaylists();
});

/* ---------- כרטיסים ---------- */
function section(title, sub) {
  const wrap = document.createElement("section");
  wrap.className = "sec";
  wrap.innerHTML = `<div class="sec-head"><h2></h2>${sub ? `<span>${sub}</span>` : ""}</div>`;
  wrap.querySelector("h2").textContent = title;
  viewEl.appendChild(wrap);
  return wrap;
}

function tile(tr, label) {
  const t = document.createElement("article");
  t.className = "tile";
  t._tr = tr;
  t.innerHTML = `<div class="tile-art"><img class="tile-cover" loading="lazy" alt="" src="${h(tr.art)}"><span class="tile-fab">${PLAY}</span></div><h3></h3><p></p>`;
  t.querySelector("h3").textContent = label ?? tr.t;
  t.querySelector("p").textContent = tr.a;
  t.addEventListener("click", () => playTrack(tr, true));
  return t;
}

function wideCard(tr) {
  const c = document.createElement("article");
  c.className = "wcard";
  c._tr = tr;
  c.innerHTML = `<img loading="lazy" alt="" src="${h(tr.art)}"><p></p><span class="tile-fab">${PLAY}</span>`;
  c.querySelector("p").textContent = tr.t;
  c.addEventListener("click", () => playTrack(tr, true));
  return c;
}

function artistCard(a) {
  const s = songs.find((x) => x.a === a);
  const c = document.createElement("article");
  c.className = "btile";
  c.innerHTML = `<img loading="lazy" alt="" src="${thumb(s.yt)}"><h3></h3>`;
  c.querySelector("h3").textContent = a;
  c.addEventListener("click", () => (location.hash = `#/artist/${encodeURIComponent(a)}`));
  return c;
}


/* ---------- לא מקוון: הורדת שירים למכשיר ונגינה בלי אינטרנט ---------- */
const OFFLINE_INDEX = "wavo.offline"; /* uid -> { uid, t, a, art(vid), d, bytes, at } */
const OFFLINE_FILES = "wavo-offline";
(function () {
  const readIndex = () => { try { const v = JSON.parse(localStorage.getItem(OFFLINE_INDEX) || '{"v":1,"items":{}}'); return v && v.items ? v : { v: 1, items: {} }; } catch { return { v: 1, items: {} }; } };
  const writeIndex = (i) => { try { localStorage.setItem(OFFLINE_INDEX, JSON.stringify(i)); } catch (e) {} };
  const cache = () => (typeof caches !== "undefined" ? caches.open(OFFLINE_FILES) : Promise.reject(new Error("אין תמיכה במטמון")));
  const path = (uid) => "/wavo-offline/" + encodeURIComponent(String(uid).replace(/[^\w:-]/g, "_")) + ".bin";
  const probe = () => cache().then((c) => c.match("/wavo-offline/__probe")).catch(() => null);

  function findSong(uid) {
    const id = String(uid).replace(/^yt:/, "");
    const i = byId[id];
    if (i != null) return localTrack(i);
    const saved = savedTracks[uid] || history.find((t) => t.uid === uid) || null;
    if (saved) return saved;
    const meta = readIndex().items[uid];
    if (meta) return { uid, src: "catalog", i: -1, t: meta.t, a: meta.a, al: "", d: meta.d || 0, art: thumb(meta.art || id), vid: id, link: "https://www.youtube.com/watch?v=" + id };
    return null;
  }

  function storedBlob(uid) {
    if (!uid || typeof caches === "undefined") return Promise.resolve(null);
    return cache().then((c) => c.match(path(uid))).then((r) => (r ? r.clone().blob() : null)).catch(() => null);
  }

  async function download(uid, onProgress) {
    if (!navigator.onLine) throw new Error("צריך אינטרנט כדי להוריד שיר");
    const tr = findSong(uid);
    if (!tr) throw new Error("השיר אינו זמין");
    if (!tr.stream) throw new Error("לשיר הזה אין קובץ להורדה — הוסף קבצי אודיו מהמכשיר");
    const res = await fetch(tr.stream);
    if (!res.ok) throw new Error("הורדה נכשלה");
    const blob = await res.blob().catch(() => null);
    if (!blob || blob.size < 80000) throw new Error("הקובץ קצר מדי או חסום");
    const c = await cache();
    await c.put(path(uid), new Response(blob, { headers: { "content-type": "audio/mp4", "content-length": String(blob.size) } }));
    const idx = readIndex();
    idx.items[uid] = { uid, t: tr.t, a: tr.a, d: tr.d || Math.round(blob.size / 24000), art: tr.vid, bytes: blob.size, at: Date.now() };
    writeIndex(idx);
    if (onProgress) onProgress(idx.items[uid]);
    return idx.items[uid];
  }

  /* a file from the device — plays forever, no network involved */
  async function importFile(file) {
    if (!file) return null;
    const name = String(file.name || "שיר").replace(/\.[a-z0-9]+$/i, "");
    const parts = name.split(/\s+-\s+/);
    const t = (parts.length > 1 ? parts.slice(1).join(" - ") : name).trim() || "שיר מקומי";
    const a = (parts.length > 1 ? parts[0] : "במכשיר").trim();
    const uid = "local:" + name.replace(/\s+/g, " ").slice(0, 48) + ":" + file.size;
    const c = await cache();
    await c.put(path(uid), new Response(file, { headers: { "content-type": file.type || "audio/mpeg" } }));
    const idx = readIndex();
    idx.items[uid] = { uid, t, a, d: 0, art: "", bytes: file.size, at: Date.now(), local: true };
    writeIndex(idx);
    return idx.items[uid];
  }

  async function remove(uid) {
    try { const c = await cache(); await c.delete(path(uid)); } catch (e) {}
    const idx = readIndex();
    delete idx.items[uid];
    writeIndex(idx);
  }

  window.wavoOffline = {
    index: readIndex,
    list: () => Object.values(readIndex().items).sort((a, b) => b.at - a.at),
    has: (uid) => !!readIndex().items[uid],
    blob: storedBlob,
    download,
    importFile,
    remove,
    path,
    bytes: () => Object.values(readIndex().items).reduce((n, it) => n + (it.bytes || 0), 0),
  };

  /* שיר שהורד מנוגן מהמטמון, גם כשהמכשיר בלי רשת */
  window.wavoPlayCached = async (uid) => {
    const tr = findSong(uid) || { uid, src: "catalog", i: -1, t: readIndex().items[uid]?.t || "שיר", a: "", d: 0, art: thumb(String(uid).slice(3)), vid: String(uid).slice(3) };
    const blob = await storedBlob(uid);
    if (!blob) return false;
    try { if (yt && yt.pauseVideo) yt.pauseVideo(); } catch (e) {}
    engine = "audio";
    yt = null;
    audioEl.src = URL.createObjectURL(blob);
    track = tr;
    current = tr.src === "catalog" ? tr.i : -1;
    elapsed = 0;
    playing = false;
    miniCover.src = tr.art;
    npTitle.textContent = tr.t;
    npArtist.textContent = tr.a || "שיר מקומי";
    playingNow.textContent = "מנגן מהמכשיר: " + tr.t;
    totTime.textContent = tr.d ? mmss(tr.d) : "0:00";
    fill.style.width = "0%";
    setPlaying(false);
    stage.classList.remove("note");
    stage.innerHTML = '<div class="frame"><p class="notice"></p></div>';
    stage.querySelector("p").textContent = "מנגן מהקבצים שהורדו למכשיר — בלי אינטרנט";
    stage.classList.add("on");
    renderNp(tr);
    openNp(true);
    syncLike();
    audioEl.play().then(() => setPlaying(true)).catch(() => setPlaying(false));
    return true;
  };
})();
/* ---------- תצוגות ---------- */
/* אמנים מועדפים > שירים אהובים > היסטוריית האזנה > שיר דומה (אותו אמן / שכנים בהיסטוריה) */
function recommended(n, opts = {}) {
  const seed = {};
  const add = (a, w) => { if (a) seed[a] = (seed[a] || 0) + w; };
  favoriteArtists().forEach((a) => add(a, 16));
  likedTracks().forEach((t) => add(t && t.a, 9));
  history.slice(0, 16).forEach((t) => add(t && t.a, 4));
  if (opts.artist) add(opts.artist, 7);
  if (!Object.keys(seed).length) topArtists.slice(0, 6).forEach((a) => add(a, 1));

  /* artists the listener moves between are treated as "same type" */
  const neighbors = {};
  for (let i = 0; i + 1 < history.length; i++) {
    const a = history[i] && history[i].a, b = history[i + 1] && history[i + 1].a;
    if (!a || !b || a === b) continue;
    if (!neighbors[a]) neighbors[a] = new Set();
    if (!neighbors[b]) neighbors[b] = new Set();
    neighbors[a].add(b);
    neighbors[b].add(a);
  }
  Object.keys(seed).forEach((a) => { (neighbors[a] || []).forEach((b) => add(b, 2)); });

  const seen = new Set(history.map((t) => t && t.uid));
  const avoid = new Set(opts.excludeUid ? [opts.excludeUid] : []);
  return songs.map((s, i) => ({ i, uid: "yt:" + s.yt }))
    .filter((x) => !avoid.has(x.uid))
    .map((x) => {
      let w = (seed[songs[x.i].a] || 0) * 100 + Math.random() * 70;
      if (seen.has(x.uid)) w -= 260;
      return { i: x.i, w };
    })
    .sort((a, b) => b.w - a.w)
    .slice(0, Math.max(0, n))
    .map((x) => localTrack(x.i));
}

function renderDiscover() {
  viewEl.innerHTML = `<h1 class="greet">אמנים</h1>`;
  const box = document.createElement("label");
  box.className = "disc-find";
  box.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="11" cy="11" r="6.5"/><path d="m16 16 4 4"/></svg><input type="search" placeholder="חפש אמן…" aria-label="חיפוש אמנים"></label>`;
  viewEl.appendChild(box);
  const list = document.createElement("div");
  list.className = "disc-list";
  viewEl.appendChild(list);
  const input = box.querySelector("input");
  const paint = () => {
    const q = input.value.trim();
    const as = topArtists.filter((a) => !q || a.includes(q) || foldText(a).includes(foldText(q)));
    list.innerHTML = "";
    as.slice(0, 400).forEach((a, n) => {
      const s = songs.find((x) => x.a === a);
      const row = document.createElement("a");
      row.className = "disc-row";
      row.href = `#/artist/${encodeURIComponent(a)}`;
      row.innerHTML = `<img loading="lazy" alt="" src="${h(thumb(s.yt))}"><b></b><span></span>`;
      row.querySelector("b").textContent = a;
      row.querySelector("span").textContent = songsWord(artistCount(a));
      list.appendChild(row);
    });
    if (!as.length) {
      const p = document.createElement("p");
      p.className = "no-results on";
      p.textContent = "לא נמצא אמן בשם הזה";
      list.appendChild(p);
    }
  };
  input.addEventListener("input", paint);
  paint();
  if (location.hash.includes("focus")) input.focus();
}
const foldText = (s) => String(s || "").toLowerCase().replace(/[\u0591-\u05c7]/g, "").replace(/[\u05da\u05dd\u05df\u05e3\u05e5]/g, (c) => ({ "\u05da": "\u05db", "\u05dd": "\u05de", "\u05df": "\u05e0", "\u05e3": "\u05e4", "\u05e5": "\u05e6" }[c])).replace(/\s+/g, " ").trim();


/* ---------- מסך "לא מקוון": מה שמור במכשיר, הורדות וניגון בלי רשת ---------- */
function renderOffline() {
  try {
  const OF = window.wavoOffline;
  viewEl.innerHTML = `<h1 class="greet">לא מקוון</h1><p class="off-lead">הקטלוג, המילים והתמונות נשמרים במכשיר, אז אפשר לגלוש גם בלי אינטרנט. שירים שתוסיף מהמכשיר מתנגנים תמיד — גם בטיסה בלי וויי־פי.</p>`;
  const hero = document.createElement("div");
  hero.className = "off-hero";
  hero.innerHTML = `<div class="off-meter"><b>0</b><span>שירים שמורים</span><i>0 MB</i></div>`;
  viewEl.appendChild(hero);
  const find = document.createElement("label");
  find.className = "disc-find";
  find.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="11" cy="11" r="6.5"/><path d="m16 16 4 4"/></svg><input type="search" placeholder="חפש שיר בקטלוג" autocomplete="off">`;
  viewEl.appendChild(find);
  const list = document.createElement("div");
  list.className = "off-list";
  const input = find.querySelector("input");
  const picker = document.createElement("input");
  picker.type = "file";
  picker.accept = "audio/*,.mp3,.m4a,.aac,.wav,.flac,.ogg,.opus";
  picker.multiple = true;
  picker.hidden = true;
  const quick = document.createElement("button");
  quick.className = "gbtn off-all";
  quick.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 16.5V5.5m0 0 4 4M12 5.5l-4 4M5 18h14"/></svg><span>הוסף שירים מהמכשיר</span>';
  viewEl.appendChild(picker);
  viewEl.appendChild(quick);
  quick.addEventListener("click", () => picker.click());
  /* order on screen: what you saved, then the way to add more, then the catalog */
  viewEl.appendChild(list);
  viewEl.appendChild(find);
  picker.addEventListener("change", async () => {
    const files = [...picker.files];
    if (!files.length) return;
    quick.classList.add("busy");
    let done = 0;
    for (const f of files) { try { await OF.importFile(f); done++; } catch (e) {} }
    picker.value = "";
    quick.classList.remove("busy");
    paintList();
    paintHero();
    toast(done ? done + " שירים נוספו למכשיר" : "לא הצלחנו לקרוא את הקבצים");
  });

  const paintHero = () => {
    const items = OF.list();
    const mb = (byte) => (byte/1048576).toFixed(byte >= 104857600 ? 0 : 1);
    hero.querySelector("b").textContent = items.length;
    hero.querySelector("i").textContent = mb(OF.bytes()) + " MB במכשיר";
    hero.classList.toggle("empty", !items.length);
  };

  const paintList = () => {
    const items = OF.list();
    list.innerHTML = "";
    if (!items.length) {
      list.insertAdjacentHTML("beforeend", `<div class="off-empty"><p class="lib-empty-t">אין עדיין שירים במכשיר</p><p class="lib-empty-s">לחץ על הכפתור למעלה ובחר קבצי אודיו — הם יישמרו באפליקציה ויתנגנו גם בלי אינטרנט.</p><a class="lib-empty-btn" href="#/library">לקטלוג השירים</a></div>`);
      return;
    }
    items.forEach((it, n) => {
      const cover = it.art ? thumb(it.art) : "";
      const row = document.createElement("div");
      row.className = "off-row";
      row.dataset.uid = it.uid;
      row.setAttribute("role", "button");
      row.setAttribute("tabindex", "0");
      row.innerHTML =
        '<span class="off-num">' + (n + 1) + "</span>" +
        (cover ? '<img class="off-art" alt="" src="' + h(cover) + '">' : '<span class="off-art ph"></span>') +
        '<span class="off-meta"><span class="off-t"></span><span class="off-a"></span></span>' +
        '<span class="off-size">' + (it.bytes ? Math.max(1, Math.round(it.bytes / 1048576)) + " MB" : "") + "</span>" +
        '<button class="off-del" aria-label="הסר מהמכשיר" title="הסר מהמכשיר"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M5 7h14M8 7V5.5h8V7M9.5 7v11h5v-11M10 11h2"/></svg></button>';
      row.querySelector(".off-t").textContent = it.t || "שיר";
      row.querySelector(".off-a").textContent = it.a || "שיר מקומי";
      row.querySelector(".off-del").addEventListener("click", async (e) => {
        e.stopPropagation();
        await OF.remove(it.uid);
        paintList();
        paintHero();
      });
      list.appendChild(row);
    });
  };

  /* capture on the list runs before the row's own catalog handler */
  list.addEventListener("click", (e) => {
    const row = e.target.closest(".off-row");
    if (!row || !row.dataset.uid || e.target.closest(".off-del")) return;
    e.preventDefault();
    e.stopPropagation();
    window.wavoPlayCached(row.dataset.uid);
  }, true);

  const paintResults = (q) => {
    list.innerHTML = "";
    const query = foldText(q);
    const hits = songs
      .map((s, i) => ({ i, s }))
      .filter((x) => !query || foldText(x.s.t).includes(query) || foldText(x.s.a).includes(query))
      .slice(0, 60);
    if (!hits.length) { list.insertAdjacentHTML("beforeend", '<p class="no-results on">לא נמצא שיר</p>'); return; }
    hits.forEach(({ i }) => {
      const row = rowShell(localTrack(i), i);
      row.classList.add("off-row");
      list.appendChild(row);
    });
  };


  const downloadLiked = document.createElement("button");
  downloadLiked.className = "off-secondary";
  downloadLiked.textContent = "נסה להוריד את השירים שאהבתי";
  viewEl.appendChild(downloadLiked);
  downloadLiked.addEventListener("click", async () => {
    const picks = likedTracks().filter(Boolean).map((t) => t.uid);
    const left = picks.filter((uid) => !OF.has(uid));
    if (!left.length) { toast("כל השירים שאהבת כבר שמורים במכשיר"); return; }
    downloadLiked.classList.add("busy");
    downloadLiked.textContent = "מוריד…";
    let done = 0;
    for (const uid of left) {
      try { await OF.download(uid); done++; } catch (e) {}
      downloadLiked.textContent = "מוריד " + (done + 0) + "/" + left.length;
    }
    downloadLiked.classList.remove("busy");
    downloadLiked.textContent = "נסה להוריד את השירים שאהבתי";
    paintList();
    paintHero();
    toast(done ? done + " שירים נשמרו במכשיר" : "ההורדה נכשלה — נסה שוב");
  });

  input.addEventListener("input", () => { const q = input.value.trim(); q ? paintResults(q) : paintList(); });
  paintHero();
  paintList();
  } catch (err) { console.error("offline view", err); viewEl.innerHTML = '<h1 class="greet">לא מקוון</h1><p class="off-lead">משהו נשבר בטעינת ההורדות. רענן את האפליקציה ונסה שוב.</p>'; }
}
/* ---------- moods: every mood is a shape of the catalog, not a hand-made list ---------- */
const MOODS = [
  { k: "morning", n: "בוקר טוב", d: "אור ראשון, קפה ומנגינה", art: "morning" },
  { k: "drive", n: "דרך ארוכה", d: "לנהוג ולשיר בקולי קולות", art: "drive" },
  { k: "focus", n: "עבודה עמוקה", d: "בלי מילים, בלי הסחות דעת", art: "focus" },
  { k: "throwback", n: "נוסטלגיה", d: "שירים שכולם מכירים", art: "throwback" },
  { k: "night", n: "שעת לילה", d: "שקט, עומק, אוזניות", art: "night" },
  { k: "workout", n: "אנרגיה", d: "קצב גבוה, אוויר במנוע", art: "workout" },
];
const MOOD_MATCH = {
  morning: (s) => s.d <= 300,
  drive: (s) => s.d >= 170 && s.d <= 420,
  focus: (s) => !idsWithLyrics().has("yt:" + s.yt),
  night: (s) => s.d >= 240,
  workout: (s) => s.d >= 150 && s.d <= 260,
  throwback: () => true,
};
const MOOD_RULES = {
  workout: (s) => 1 / (1 + Math.exp((s.d - 205) / 42)),
  night: (s) => 1 / (1 + Math.exp((230 - s.d) / 50)),
  drive: (s) => Math.exp(-(((s.d - 285) / 105) ** 2)),
};
function lyricsIndex() {
  try { return window.WAVO_LYRICS_INDEX || {}; } catch { return {}; }
}
function idsWithLyrics() {
  if (moodLyricIds) return moodLyricIds;
  const idx = lyricsIndex();
  moodLyricIds = new Set(Object.keys(idx).map((k) => "yt:" + k));
  return moodLyricIds;
}
let moodLyricIds = null;
const MOOD_SEED = {};
function moodPool(k, limit = 15) {
  if (MOOD_SEED[k]) return MOOD_SEED[k];
  const test = MOOD_MATCH[k] || (() => true);
  const rule = MOOD_RULES[k];
  const salt = k.split("").reduce((n, c) => n + c.charCodeAt(0), 0);
  const rnd = (i) => (((Math.sin((i + 1) * (salt + 7)) * 1e4) % 1) + 1) % 1;
  const pool = [];
  songs.forEach((s, i) => {
    if (!s || !s.d || !test(s)) return;
    pool.push({ i, w: (rule ? rule(s) : 34 + rnd(i) * 70) + salt % 5 });
  });
  pool.sort((a, b) => b.w - a.w);
  MOOD_SEED[k] = pool.slice(0, limit * 2).map((x) => x.i);
  return MOOD_SEED[k];
}
function renderMoodRow(artistPick) {
  const fav = favoriteArtists();
  const wrap = document.createElement("div");
  wrap.className = "moods";
  MOODS.forEach((m) => {
    const card = document.createElement("button");
    card.type = "button";
    card.className = "mood";
    card.dataset.k = m.k;
    const seeds = moodPool(m.k, 6);
    /* the mosaic comes from the mood itself; a familiar face gets the first slot */
    const art = seeds.map((i) => songs[i]).filter(Boolean);
    if (artistPick && artistPick[0]) art.unshift(artistPick[0]);
    const uniq = [];
    const seenIds = new Set();
    art.forEach((s) => { if (!seenIds.has(s.yt) && uniq.length < 4) { seenIds.add(s.yt); uniq.push(s); } });
    card.innerHTML = `<span class="mood-art">${uniq.map((s) => `<img loading="lazy" alt="" src="${h(thumb(s.yt))}">`).join("")}</span>
      <span class="mood-copy"><b></b><i></i></span>
      <span class="mood-play">${PLAY}</span>`;
    card.querySelector("b").textContent = m.n;
    card.querySelector("i").textContent = m.d;
    card.addEventListener("click", (e) => {
      if (e.target.closest(".mood-play")) {
        const idx = moodPool(m.k, 24);
        if (!idx.length) return;
        playQueue = idx.map((i) => localTrack(i));
        playTrack(playQueue[0], true);
        return;
      }
      location.hash = `#/mood/${m.k}`;
    });
    wrap.appendChild(card);
  });
  return [wrap, quickLinks()];
}
function quickLinks() {
  const fav = favoriteArtists();
  const more = document.createElement("div");
  more.className = "quickrow";
  [["#/library", "כל השירים", songs.length], ["#/liked", "שאהבתי", likes.size], [fav.length ? `#/artist/${encodeURIComponent(fav[0])}` : "#/library", fav.length ? fav[0] : "אמנים", null]]
    .forEach(([href, label, n]) => {
      const a = document.createElement("a");
      a.className = "quick";
      a.href = href;
      a.innerHTML = "<b></b><span></span>";
      a.querySelector("b").textContent = label;
      a.querySelector("span").textContent = n === null ? "המועדפים שלך" : songsWord(n);
      more.appendChild(a);
    });
  return more;
}
function renderMood(k) {
  const mood = MOODS.find((m) => m.k === k) || MOODS[0];
  viewEl.innerHTML = `<h1 class="greet"></h1>`;
  viewEl.querySelector(".greet").textContent = mood.n;
  const idx = moodPool(mood.k, 120);
  const sub = document.createElement("p");
  sub.className = "mood-sub";
  sub.textContent = `${mood.d} · ${songsWord(idx.length)}`;
  viewEl.appendChild(sub);
  if (!idx.length) return;
  const play = document.createElement("button");
  play.className = "gbtn mood-start";
  play.innerHTML = `${PLAY}<span>נגן את הפלייליסט</span>`;
  play.addEventListener("click", () => {
    playQueue = idx.map((i) => localTrack(i));
    playTrack(playQueue[0], true);
  });
  viewEl.appendChild(play);
  viewEl.appendChild(headRow());
  mountList(idx, false);
}
const MOOD_PARAMS = () => MOODS.map((m) => m.k).join("|");

function renderHome() {
  viewEl.innerHTML = `<h1 class="greet">${greeting()}</h1>`;

  const fav = favoriteArtists();
  const seedsForMoods = [...new Set(history.map((t) => t && t.a).filter(Boolean))].slice(0, 4).map((a) => songs.find((s) => s.a === a)).filter(Boolean);
  const [moodWrap, quickRow] = renderMoodRow(seedsForMoods.length >= 2 ? seedsForMoods : null);
  viewEl.appendChild(moodWrap);

  if (history.length) {
    const cont = section("המשך האזנה");
    const row = document.createElement("div");
    row.className = "wrow";
    history.slice(0, 4).forEach((t) => row.appendChild(wideCard(t)));
    cont.appendChild(row);
  }

  const rec = section("מומלץ בשבילך", fav.length ? "לפי האמנים שבחרת" : history.length ? "לפי מה ששמעת" : "התחלה טובה");
  const big = recommended(1)[0];
  if (big) {
    const hero = document.createElement("article");
    hero.className = "hero";
    hero._tr = big;
    hero.innerHTML = `<img alt="" src="${h(big.art)}">
      <div class="hero-copy">
        <span class="hero-tag">ההצעה של הרגע</span>
        <h3></h3><p></p>
        <span class="hero-play">${PLAY}<b>נגן</b></span>
      </div>`;
    hero.querySelector("h3").textContent = big.t;
    hero.querySelector("p").textContent = big.a;
    hero.addEventListener("click", () => playTrack(big, true));
    rec.appendChild(hero);
  }
  const grid = document.createElement("div");
  grid.className = "grid";
  recommended(9).slice(1).forEach((t) => grid.appendChild(tile(t)));
  rec.appendChild(grid);

  viewEl.appendChild(quickRow);
  const artistSec = section("אמנים בשבילך", `${MOODS.length} מצבים · ${songs.length} שירים`);
  const links = document.createElement("a");
  links.className = "link-all";
  links.href = "#/discover";
  links.textContent = "לכל האמנים";
  artistSec.querySelector(".sec-head").appendChild(links);
  const pg = document.createElement("div");
  pg.className = "browse";
  (fav.length ? [...fav, ...topArtists.filter((a) => !fav.includes(a))] : topArtists).slice(0, 6).forEach((a) => pg.appendChild(artistCard(a)));
  artistSec.appendChild(pg);
}

function renderSearch() {
  const q = el("search").value.trim();
  viewEl.innerHTML = `<h1 class="greet">חיפוש</h1>`;
  if (!q) {
    const browse = section("עיין לפי אמן");
    const grid = document.createElement("div");
    grid.className = "browse";
    topArtists.forEach((a) => grid.appendChild(artistCard(a)));
    browse.appendChild(grid);
    return;
  }

  const token = ++searchToken;
  const box = document.createElement("div");
  box.className = "rows list-enter";
  viewEl.appendChild(box);
  const line = document.createElement("p");
  line.className = "srcline on";
  line.textContent = "מחפש בכל המקורות…";
  viewEl.appendChild(line);

  let count = 0;
  const okSrc = new Set();
  playQueue = [];
  qPos = -1;

  searchAll(q, (id, state, info, items) => {
    if (token !== searchToken) return;
    if (state === "ok" && items.length) {
      const from = count;
      count += items.length;
      okSrc.add(id);
      items.forEach((tr, n) => { box.appendChild(rowShell(tr, from + n)); playQueue.push(tr); });
    }
    if (count) line.textContent = `${songsWord(count)} מ־${okSrc.size} מקורות`;
  }).then(() => {
    if (token !== searchToken) return;
    if (!count) {
      box.remove();
      const p = document.createElement("p");
      p.className = "no-results on";
      p.textContent = "אף מקור לא מצא שיר שאפשר לנגן. נסה שם של אמן או כותרת באנגלית, או בלי מילים כמו 'קליפ'.";
      viewEl.appendChild(p);
      line.textContent = "";
    }
    qPos = track ? playQueue.findIndex((t) => t.uid === track.uid) : -1;
  });
}

function headRow() {
  const head = document.createElement("div");
  head.className = "row row-head list-enter";
  head.innerHTML = "<span>#</span><span></span><span>כותרת</span><span>אמן</span><span>זמן</span><span></span>";
  return head;
}

function renderLibrary() {
  viewEl.innerHTML = `<h1 class="greet">הספרייה שלך</h1>`;
  const liked = likedTracks();
  const likedCard = document.createElement("a");
  likedCard.className = "lib-liked-card";
  likedCard.href = "#/liked";
  likedCard.innerHTML = `
    <span class="lib-liked-art">${HEART_SOLID}</span>
    <span class="lib-liked-copy"><b>שירים שאהבתי</b><span class="lib-liked-count"></span></span>
    <span class="lib-liked-arrow" aria-hidden="true">${CHEV}</span>`;
  likedCard.querySelector(".lib-liked-count").textContent = songsWord(liked.length);
  viewEl.appendChild(likedCard);
  viewEl.appendChild(headRow());
  mountList(songs.map((_, i) => i));
}

function renderLiked() {
  viewEl.innerHTML = `<h1 class="greet">שירים שאהבתי</h1>`;
  const list = likedTracks();
  if (list.length) {
    viewEl.appendChild(headRow());
    const box = document.createElement("div");
    box.className = "rows list-enter";
    viewEl.appendChild(box);
    list.forEach((tr, n) => box.appendChild(rowShell(tr, n)));
    playQueue = list.slice();
    qPos = track ? playQueue.findIndex((t) => t.uid === track.uid) : -1;
    queue = [];
    drawn = 0;
    return;
  }
  const p = document.createElement("p");
  p.className = "no-results on";
  p.textContent = "עדיין לא אהבת שירים — לחץ על הלב בכל שיר";
  viewEl.appendChild(p);
}

function renderArtist(name) {
  const idx = artistList(name);
  if (!idx.length) {
    viewEl.innerHTML = `<h1 class="greet">${h(name)}</h1>`;
    const p = document.createElement("p");
    p.className = "no-results on";
    p.textContent = "לא מצאנו שירים של האמן הזה בספרייה";
    viewEl.appendChild(p);
    return;
  }
  const s = songs[idx[0]];
  viewEl.innerHTML = `
    <section class="ahero">
      <img alt="" src="${thumb(s.yt)}">
      <div><p class="kind">פלייליסט · אמן</p><h1></h1>
      <p class="desc">${songsWord(idx.length)} זמינים · ${Math.round(idx.reduce((n, i) => n + songs[i].d, 0) / 60)} דקות · וידאו רשמי</p>
      <button class="play-big" id="playArtist">${PLAY}</button></div>
    </section>`;
  viewEl.querySelector("h1").textContent = name;
  el("playArtist").addEventListener("click", () => playTrack(localTrack(idx[0]), true));
  viewEl.appendChild(headRow());
  mountList(idx);
}

/* ---------- לוח ניגון ---------- */
function relatedTracks(tr) {
  if (tr.src === "catalog") {
    return songs.map((_, i) => i).filter((i) => songs[i].a === tr.a && i !== tr.i).slice(0, 6).map(localTrack);
  }
  return [];
}

function renderNp(tr) {
  if (!tr) return;
  el("npBased").textContent = `מבוסס על ${tr.t}`;
  const box = el("npBody");
  const kind = tr.src === "catalog" || tr.src === "yt" ? "וידאו רשמי" : "הזרמה מלאה";
  box.innerHTML = `
    <div class="np-art"><img alt="" src="${h(tr.art)}"><button class="np-fab" id="npFab" aria-label="הפעל / השהה">${toggle.innerHTML}</button></div>
    <p class="np-kind">${kind}</p>
    <h3 class="np-t"></h3>
    <p class="np-a"><span class="np-by"></span>${tr.src === "catalog" ? `<span class="badge" title="וידאו מהערוץ הרשמי של האמן">${CHECK}</span>` : ""}</p>
    <p class="np-meta"></p>
    <div class="np-acts">
      <button class="icon-btn sm heart" id="npHeart" aria-label="אהב"></button>
      
    </div>
    <div id="npMore"></div>`;
  box.querySelector(".np-t").textContent = tr.t;
  box.querySelector(".np-by").textContent = tr.a;
  box.querySelector(".np-meta").textContent = tr.src === "catalog"
    ? `${songsWord(artistCount(tr.a))} של ${tr.a} בספרייה · ${tr.d ? mmss(tr.d) : "—"} · וידאו רשמי`
    : `${tr.al ? tr.al + " · " : ""}${tr.d ? mmss(tr.d) : "—"}`;

  const heart = box.querySelector("#npHeart");
  heart.innerHTML = HEART;
  heart.dataset.id = tr.uid;
  heart.classList.toggle("on", likes.has(tr.uid));
  heart.addEventListener("click", () => like(tr));
  box.querySelector("#npFab").addEventListener("click", transport);

  const more = box.querySelector("#npMore");
  if (tr.src === "catalog") {
    more.innerHTML = `<h4 class="np-h">עוד של ${h(tr.a)}</h4><div class="np-list"></div>`;
    const list = more.querySelector(".np-list");
    const related = relatedTracks(tr);
    related.concat(recommended(10 - Math.min(6, related.length)))
      .slice(0, 10)
      .forEach((t) => list.appendChild(npRow(t)));
  } else if (tr.src === "audius") {
    more.innerHTML = `<h4 class="np-h">עוד של ${h(tr.a)}</h4><p class="np-load">טוען…</p>`;
    audiusSearch(tr.a, 8).then((items) => {
      if (!track || track.uid !== tr.uid) return;
      more.querySelector(".np-load").remove();
      const l = document.createElement("div");
      l.className = "np-list";
      more.appendChild(l);
      items.filter((t) => t.uid !== tr.uid).slice(0, 8).forEach((t) => l.appendChild(npRow(t)));
      if (!l.children.length) more.insertAdjacentHTML("beforeend", `<p class="np-note">אין עוד שירים של האמן הזה זמינים להשמעה</p>`);
    }).catch(() => { more.querySelector(".np-load").textContent = "לא הצלחנו למשוך עוד שירים מהספק"; });
  }
}

function npRow(tr) {
  const r = document.createElement("div");
  r.className = "nrow";
  r._tr = tr;
  r.innerHTML = `<img loading="lazy" alt="" src="${h(tr.art)}"><span><b></b><i></i></span><em></em>`;
  r.querySelector("b").textContent = tr.t;
  r.querySelector("i").textContent = tr.al ? `${tr.a} · ${tr.al}` : tr.a;
  r.querySelector("em").textContent = tr.d ? mmss(tr.d) : "";
  r.addEventListener("click", () => playTrack(tr, true));
  return r;
}

function openNp(on) {
  if (on && !track) return;
  document.body.classList.toggle("np-open", on);
  el("npBtn").classList.toggle("on", on);
}

el("npClose").addEventListener("click", () => openNp(false));
el("npBtn").addEventListener("click", () => openNp(!document.body.classList.contains("np-open")));

/* ---------- ניווט ---------- */
function route() {
  const h = (location.hash || "#/home").split("?")[0];
  const [, name, arg] = h.split("/");
  viewEl.dataset.view = name === "artist" ? "library" : name || "home";
  document.querySelectorAll(".rail-btn").forEach((a) => a.classList.toggle("active", a.getAttribute("href") === h));
  scroller.scrollTop = 0;
  listBox = null;
  queue = [];
  drawn = 0;
  rowMap.clear();
  searchToken++;
  if (name === "search") renderSearch();
  else if (name === "mood") renderMood(arg || MOODS[0].k);
  else if (name === "discover") renderDiscover();
  else if (name === "offline") renderOffline();
  else if (name === "library") renderLibrary();
  else if (name === "liked") renderLiked();
  else if (name === "artist") renderArtist(decodeURIComponent(arg || ""));
  else renderHome();
  renderPlaylists();
}

window.addEventListener("hashchange", () => { if (matchMedia("(max-width: 900px)").matches) openNp(false); route(); });
window.wavoRoute = () => route();
window.wavoOpenTrack = (tr) => playTrack(tr, true);
window.wavoCatalog = { songs, thumb, localTrack, section, tile, artistCard, playTrack };
window.wavoState = () => ({ track, playing, shuffle, repeat, volume, playQueue, qPos });
window.wavoHooks = Object.assign(window.wavoHooks || {}, {
  mountList, rowShell, section, localTrack, playTrack, tracksForIndices: (idx) => idx.map((i) => localTrack(i)),
});
el("back").addEventListener("click", () => window.history.back());
el("fwd").addEventListener("click", () => window.history.forward());

/* ---------- מנועי ניגון ---------- */
async function playTrack(tr, start) {
  if (!tr) return;
  if (typeof window.wavoSmoothTransition !== "function" || window.wavoSmoothTransition()) {
    try { stage.classList.add("switching"); setTimeout(() => stage.classList.remove("switching"), 260); } catch (e) {}
  }
  if (!navigator.onLine) {
    /* בלי רשת: אם השיר שמור במכשיר הוא מתנגן, אחרת מודיעים בכנות */
    if (tr && tr.uid) {
      try { if (await window.wavoPlayCached(tr.uid)) return; } catch (e) {}
    }
    try {
      stage.classList.add("note");
      stage.innerHTML = '<p class="notice"></p>';
      stage.querySelector("p").textContent = "אין חיבור ושיר הזה לא שמור במכשיר. שירים שנמצאים ב״לא מקוון״ מתנגנים גם עכשיו.";
    } catch (e) {}
    return;
  }
  if (!autoSwitch) { triedUids = new Set(); triedKey = ""; }
  autoSwitch = false;
  track = tr;
  current = tr.src === "catalog" ? tr.i : -1;
  elapsed = 0;
  playing = start;
  playedOnce = false;
  document.querySelectorAll(".row.playing").forEach((r) => r.classList.toggle("playing", r.dataset.uid === tr.uid));
  const row = document.querySelector(`.row[data-uid="${CSS.escape(tr.uid)}"]`);
  if (row) row.classList.add("playing");
  miniCover.src = tr.art;
  npTitle.textContent = tr.t;
  npArtist.textContent = tr.a;
  playingNow.textContent = `מנגן: ${tr.t} — ${tr.a}`;
  totTime.textContent = tr.d ? mmss(tr.d) : "0:00";
  fill.style.width = "0%";
  setPlaying(start);
  pushHistory(tr);
  syncLike();
  stage.classList.add("on");
  renderNp(tr);
  openNp(true);
  updateMediaSession();
  requestWakeLock();
  qPos = playQueue.findIndex((t) => t.uid === tr.uid);
  if (tr.src === "audius") playAudio(tr, start);
  else playYt(tr, start);
}

function playYt(tr, start) {
  engine = "yt";
  audioEl.pause();
  audioEl.playbackRate = speed;
  if (!el("ytPlayer")) {
    stage.classList.remove("note");
    stage.innerHTML = '<div class="frame"><div id="ytPlayer"></div></div>';
    yt = null;
  }
  loadYt(tr.vid, start);
}

function playAudio(tr, start) {
  engine = "audio";
  yt = null;
  stage.classList.remove("note");
  stage.innerHTML = `
    <div class="audcard">
      <img alt="" src="${h(tr.art)}">
      <div class="audmeta">
        <p class="audkind">${tr.full ? "הזרמה מלאה" : "תקדין"}${tr.genre ? " · " + tr.genre : ""}</p>
        <h3></h3><p></p>
        <span class="audtag ok">שיר מלא · הזרמה ישירה</span>
      </div>
      <span class="audspin" id="audSpin"></span>
    </div>`;
  stage.querySelector("h3").textContent = tr.t;
  stage.querySelector(".audmeta p:not(.audkind)").textContent = tr.a;
  audioEl.src = tr.stream;
  audioEl.volume = volume / 100;
  if (start) {
    spin(true);
    audioEl.play().catch((e) => audioFail(tr, e));
  }
}

function spin(on) {
  const s = el("audSpin");
  if (s) s.classList.toggle("on", on);
}

function audioFail(tr, e) {
  if (e && e.name === "AbortError") return;
  spin(false);
  setPlaying(false);
  stage.classList.add("note");
  stage.innerHTML = `<p class="notice">ההזרמה לא עבדה — ייתכן שהשיר הוסר או שהדפדפן חסם את ההשמעה העצמית. נסו ללחוץ על השיר שוב.
    </p>`;
}

audioEl.addEventListener("playing", () => { spin(false); setPlaying(true); totTime.textContent = mmss(duration()); });
audioEl.addEventListener("pause", () => { if (engine === "audio") setPlaying(false); });
audioEl.addEventListener("waiting", () => spin(true));
audioEl.addEventListener("ended", () => (repeat ? playTrack(track, true) : autoNext()));
audioEl.addEventListener("error", () => track && audioFail(track));

function pushHistory(tr) {
  history = [tr, ...history.filter((t) => t.uid !== tr.uid)].slice(0, 24);
  save("wavo.history", history);
}
window.wavoLikedCount = () => likes.size;
window.wavoClearHistory = () => {
  history = [];
  save("wavo.history", history);
  if (typeof window.route === "function") window.route();
};
window.wavoResetUserData = () => {
  history = [];
  likes.clear();
  savedTracks = {};
  try { localStorage.removeItem("wavo.likes"); localStorage.removeItem("wavo.saved"); localStorage.removeItem("wavo.mylib"); } catch {}
  try { audioEl.pause(); audioEl.removeAttribute("src"); audioEl.load(); } catch {}
  try { if (yt && yt.pauseVideo) yt.pauseVideo(); } catch {}
  track = null;
  current = -1;
  playQueue = [];
  qPos = -1;
  triedUids = new Set();
  queue = songs.map((_, i) => i);
  drawn = 0;
  setPlaying(false);
  syncLike();
  if (typeof renderPlaylists === "function") renderPlaylists();
  if (typeof window.route === "function") window.route();
};

function like(tr, btn) {
  const id = tr ? tr.uid : null;
  if (!id) return;
  likes.has(id) ? likes.delete(id) : likes.add(id);
  if (tr.src !== "catalog") {
    if (likes.has(id)) savedTracks[id] = tr;
    else delete savedTracks[id];
    save("wavo.saved", savedTracks);
  }
  save("wavo.likes", [...likes]);
  document.querySelectorAll(`.heart[data-id="${CSS.escape(id)}"]`).forEach((b) => b.classList.toggle("on", likes.has(id)));
  if (btn) btn.classList.toggle("on", likes.has(id));
  syncLike();
  renderPlaylists();
}

function syncLike() {
  const b = el("npLike");
  if (track) b.classList.toggle("on", likes.has(track.uid));
}

function setPlaying(on) {
  playing = on;
  document.body.classList.toggle("is-playing", on);
  toggle.setAttribute("aria-label", on ? "השהה" : "הפעל");
}

function loadYt(id, auto) {
  if (location.protocol === "file:") return offline(id);
  stage.classList.remove("note");
  if (!el("ytPlayer")) {
    stage.innerHTML = '<div class="frame"><div id="ytPlayer"></div></div>';
    yt = null;
  }
  want = id; wantAuto = auto; retried = false; hostFlip = false;
  if (window.YT && YT.Player) return startApi();
  if (apiTried && !apiFailed) return; /* still loading: onYouTubeIframeAPIReady starts it */
  if (apiTried) {
    stage.innerHTML = '<div class="frame"></div>';
    yt = null;
    return plainEmbed();
  }
  preloadYtApi();
}

/* Load the YouTube player library at startup so the first tap plays right away
   (browsers only allow sound when playback starts close to the tap). */
let apiFailed = false;
function preloadYtApi() {
  if (apiTried || location.protocol === "file:") return;
  apiTried = true;
  window.onYouTubeIframeAPIReady = () => { if (want) startApi(); };
  const fail = () => { if (window.YT && YT.Player) return; apiFailed = true; if (want) { stage.innerHTML = '<div class="frame"></div>'; plainEmbed(); } };
  const tag = document.createElement("script");
  tag.src = "https://www.youtube.com/iframe_api";
  tag.onerror = fail;
  document.head.appendChild(tag);
  setTimeout(fail, 9000);
}
preloadYtApi();

/* שתי הכתובות הרשמיות של הנגן. nocookie לא תלויה בעוגיות צד-שלישי, ולכן היא הראשונה. */
const YT_HOSTS = ["https://www.youtube-nocookie.com", "https://www.youtube.com"];
let hostIdx = 0, hostFlip = false;

function startApi() {
  if (!(window.YT && YT.Player) || !el("ytPlayer")) return;
  if (yt && yt.loadVideoById) {
    if (!wantAuto) { stopVerify(); return yt.cueVideoById(want); }
    try { if (isTouch) yt.mute(); yt.setVolume(volume); yt.loadVideoById(want); if (yt.setPlaybackRate) yt.setPlaybackRate(speed); } catch (e) {}
    if (isTouch) setTimeout(() => { try { yt.unMute(); yt.setVolume(volume); } catch (e) {} }, 800);
    return verify();
  }
  yt = new YT.Player("ytPlayer", {
    videoId: want,
    host: YT_HOSTS[hostIdx],
    playerVars: { playsinline: 1, rel: 0, autoplay: wantAuto ? 1 : 0, mute: isTouch ? 1 : 0, origin: location.origin },
    events: {
      onReady: (e) => {
        e.target.setVolume(volume);
        try { e.target.setPlaybackRate(speed); } catch (err) {}
        if (!wantAuto) return;
        try { if (isTouch) e.target.mute(); e.target.playVideo(); } catch (err) {}
        verify();
        if (isTouch) setTimeout(() => { try { e.target.unMute(); e.target.setVolume(volume); } catch (err) {} }, 800);
      },
      onStateChange: onYtState,
      onError: (e) => onYtError(e.data)
    }
  });
}

/* דפדפנים שונעים מוותרים על בקשת נגינה שלא באה מהמשתמש — מוודאים שהאמת התחילה */
function verify() {
  stopVerify();
  nudge = 0;
  nudgeTimer = setInterval(() => {
    if (engine !== "yt" || !yt || !yt.getPlayerState) return stopVerify();
    const s = safe(() => yt.getPlayerState(), 5);
    if (s !== 5 && s !== -1) return stopVerify();
    if (++nudge >= 3) { stopVerify(); return stalled(); }
    try {
      if (nudge === 1) { yt.mute(); yt.playVideo(); setTimeout(() => { try { yt.unMute(); yt.setVolume(volume); } catch (e) {} }, 400); }
      else { freshPlayer(want); }
    } catch (e) {}
  }, 1200);
}

const stopVerify = () => { if (nudgeTimer) { clearInterval(nudgeTimer); nudgeTimer = 0; } };

function freshPlayer(id) {
  stage.classList.remove("note");
  stage.innerHTML = '<div class="frame"><div id="ytPlayer"></div></div>';
  yt = null;
  want = id;
  startApi();
}

/* ברירת מחדל כשה-API חסום (חוסם פרסומות, רשת ארגונית) — עדיין הטמעה רשמית */
function plainEmbed() {
  if (!want || (window.YT && YT.Player)) return;
  stopVerify();
  stage.classList.remove("note");
  stage.innerHTML = `<div class="frame"><iframe title="נגן" frameborder="0"
    src="${YT_HOSTS[hostIdx]}/embed/${want}?autoplay=${wantAuto ? 1 : 0}&rel=0&playsinline=1"
    allow="autoplay; encrypted-media; picture-in-picture; fullscreen"></iframe></div>
    <p class="notice">הדפדפן חסם את ההשמעה העצמית. לחיצה על כפתור הנגינה בשורה שמתחת תתחיל אותה.
      <a href="https://www.youtube.com/watch?v=${want}" target="_blank" rel="noopener">או צפה במקור</a></p>`;
  stage.classList.add("note");
  yt = null;
}

function onYtState(e) {
  if (engine !== "yt" || !track || !e || !e.target) return;
  try {
    const vd = e.target.getVideoData && e.target.getVideoData();
    if (vd && vd.video_id && want && vd.video_id !== want) return;
  } catch (err) {}
  if (e.data === 1) playedOnce = true;
  if (e.data === 1 || e.data === 2 || e.data === 3) stopVerify();
  const d = safe(() => e.target.getDuration(), 0);
  if (d) {
    track.d = d;
    totTime.textContent = mmss(d);
    const r = document.querySelector(`.row[data-uid="${CSS.escape(track.uid)}"]`);
    const rt = r && r.querySelector(".row-time");
    if (rt) rt.textContent = mmss(d);
  }
  setPlaying(e.data === 1);
  if (e.data === 0 && playedOnce) (repeat ? playTrack(track, true) : autoNext());
}

function onYtError(code) {
  stopVerify();
  const id = track ? track.vid : want;
  /* כתובת הנגן השנייה היא התיקון כשהדפדפן חוסם עוגיות של אתר חיצוני */
  if (!hostFlip && YT_HOSTS[hostIdx + 1]) {
    hostFlip = true;
    hostIdx++;
    return setTimeout(() => freshPlayer(id), 500);
  }
  if (!retried && track) {
    retried = true;
    return setTimeout(() => freshPlayer(id), 1000);
  }
  if (!isTouch && altSource()) return;
  note(id, code);
}

/* אם יש בתוצאות כבר עותק אחר של אותו שיר — לנגן אותו במקום להיתקע.
   רק מתוך playQueue: חיפוש חדש עולה 100 יחידות מכסה. */
function altSource() {
  if (!track) return false;
  const k = normKey(track.t, track.a);
  if (!k) return false;
  if (k !== triedKey) { triedKey = k; triedUids = new Set(); }
  triedUids.add(track.uid);
  const alt = playQueue.find((t) => !triedUids.has(t.uid) && normKey(t.t, t.a) === k);
  if (!alt) return false;
  autoSwitch = true;
  playTrack(alt, true);
  return true;
}

const safe = (fn, d) => { try { const v = fn(); return v == null || isNaN(v) ? d : v; } catch (e) { return d; } };

function step(dir) {
  const list = playQueue.length ? playQueue : songs.map((_, i) => localTrack(i));
  if (shuffle) {
    const pool = list.length > 1 && track ? list.filter((t) => t.uid !== track.uid) : list;
    return playTrack(pool[Math.floor(Math.random() * pool.length)], true);
  }
  let p = qPos < 0 ? (track ? list.findIndex((t) => t.uid === track.uid) : -1) : qPos;
  if (p < 0) p = 0;
  else p = (p + dir + list.length) % list.length;
  playTrack(list[p], true);
}

/* סוף שיר: בוחר שיר לפי אמנים מועדפים, אהובים, היסטוריה ודמיון — לא לפי התור */
function autoNext() {
  /* שיר מהמכשיר לא ממשיך לקטלוג מעצמו */
  if (track && String(track.uid).indexOf("local:") === 0) { setPlaying(false); return; }
  if (typeof window.wavoAutoPlay === "function" && !window.wavoAutoPlay()) { setPlaying(false); return; }
  const pick = recommended(1, { excludeUid: track && track.uid, artist: track && track.a })[0];
  if (pick) playTrack(pick, true);
  else step(1);
}

function note(id, code) {
  stopVerify();
  setPlaying(false);
  engine = null;
  const why = location.protocol === "file:"
    ? "הקובץ נפתח ישירות מהתיקייה והנגן לא עובד ככה. פתח את start.bat — זה מפעיל שרת מקומי ואז יש צליל."
    : `השירות סירב לנגן את הווידאו הזה (קוד ${code}) — ייתכן שההטמעה בסרטון הזה נסגרה.
       <a href="https://www.youtube.com/watch?v=${id}" target="_blank" rel="noopener">או צפה במקור</a>`;
  stage.innerHTML = `<p class="notice">${why}</p>`;
  stage.classList.add("note");
}

function stalled() {
  const id = track ? track.vid : want;
  setPlaying(false);
  engine = null;
  stage.innerHTML = `<p class="notice">הדפדפן חסם את תחילת הנגינה. לחיצה נוספת על השיר בדרך כלל פותחת אותה.
    ${id ? `<a href="https://www.youtube.com/watch?v=${id}" target="_blank" rel="noopener">או צפה במקור</a>` : ""}</p>`;
  stage.classList.add("note");
}

function offline(id) {
  note(id, "file");
}

function transport() {
  if (!track) return playTrack(playQueue[0] || localTrack(queue[0] ?? 0), true);
  if (engine === "audio") {
    audioEl.paused ? audioEl.play().catch((e) => audioFail(track, e)) : audioEl.pause();
    return;
  }
  if (yt && yt.playVideo) {
    let st = -1; try { st = yt.getPlayerState(); } catch (e) {}
    const on = st === 1 || st === 3 || (st === -1 && playing);
    if (on) { yt.pauseVideo(); setPlaying(false); } else yt.playVideo();
    return;
  }
  playTrack(track, !playing);
}

toggle.addEventListener("click", transport);
el("next").addEventListener("click", () => step(1));
el("prev").addEventListener("click", () => {
  if (nowOf() > 4) return engine === "audio" ? (audioEl.currentTime = 0) : yt.seekTo(0, true);
  step(-1);
});
el("shuffle").addEventListener("click", (e) => {
  shuffle = !shuffle;
  e.currentTarget.classList.toggle("on", shuffle);
});
el("repeat").addEventListener("click", (e) => {
  repeat = !repeat;
  e.currentTarget.classList.toggle("on", repeat);
});
el("npLike").addEventListener("click", () => track && like(track));

bar.addEventListener("click", (e) => {
  if (!track) return;
  const r = bar.getBoundingClientRect();
  const ratio = Math.min(Math.max((r.right - e.clientX) / r.width, 0), 1);
  const d = duration();
  if (!d) return;
  if (engine === "audio") { audioEl.currentTime = ratio * d; elapsed = ratio * d; }
  else if (yt && yt.seekTo) yt.seekTo(ratio * d, true);
  else elapsed = ratio * d;
  fill.style.width = `${ratio * 100}%`;
});

function setVolume(e) {
  const r = volBar.getBoundingClientRect();
  /* הרמקול לא יורד מתחת ל־1 — לחיצה על קצה הסרגל לא משתיקה את האפליקציה; כיבוי רק בכפתור ההשתקה */
  volume = Math.round(Math.max(1, Math.min(Math.max((r.right - e.clientX) / r.width, 0), 1) * 100));
  volFill.style.width = `${volume}%`;
  if (engine === "audio") audioEl.volume = volume / 100;
  else if (yt && yt.setVolume) { yt.setVolume(volume); yt.unMute(); }
}
volBar.style.touchAction = "none";
volBar.addEventListener("pointerdown", (e) => {
  e.preventDefault();
  volBar.setPointerCapture(e.pointerId);
  volBar.classList.add("dragging");
  setVolume(e);
  const move = (ev) => setVolume(ev);
  const up = () => { volBar.classList.remove("dragging"); volBar.removeEventListener("pointermove", move); volBar.removeEventListener("pointerup", up); volBar.removeEventListener("pointercancel", up); };
  volBar.addEventListener("pointermove", move);
  volBar.addEventListener("pointerup", up);
  volBar.addEventListener("pointercancel", up);
});
volBar.addEventListener("wheel", (e) => {
  e.preventDefault();
  const r = volBar.getBoundingClientRect();
  const v = Math.max(1, Math.min(100, volume + (e.deltaY < 0 ? 5 : -5)));
  setVolume({ clientX: r.right - (v / 100) * r.width });
}, { passive: false });
el("mute").addEventListener("click", (e) => {
  const on = !e.currentTarget.classList.contains("on");
  e.currentTarget.classList.toggle("on", on);
  if (engine === "audio") audioEl.muted = on;
  else if (yt && yt.mute) on ? yt.mute() : yt.unMute();
});

el("search").addEventListener("input", () => {
  clearTimeout(el("search")._t);
  el("search")._t = setTimeout(() => {
    if ((location.hash || "#/home").startsWith("#/search")) renderSearch();
    else location.hash = "#/search";
  }, 260);
});
el("search").addEventListener("keydown", (e) => {
  if (e.key !== "Enter") return;
  e.preventDefault();
  clearTimeout(el("search")._t);
  if ((location.hash || "#/home").startsWith("#/search")) renderSearch();
  else location.hash = "#/search";
  el("search").blur();
});

document.addEventListener("keydown", (e) => {
  if (e.code !== "Space" || e.target.matches("input, textarea")) return;
  e.preventDefault();
  transport();
});

setInterval(() => {
  if (!playing || !track) return;
  const d = duration();
  if (!d) return;
  elapsed = nowOf();
  fill.style.width = `${(elapsed / d) * 100}%`;
  curTime.textContent = mmss(elapsed);
}, 1000);

const menuBtn = el("menuBtn"), sidebar = el("sidebar");
let scrim;

function closeMenu() {
  if (!sidebar.classList.contains("open")) return;
  sidebar.classList.remove("open");
  menuBtn.setAttribute("aria-expanded", "false");
  if (scrim) { scrim.remove(); scrim = null; }
}

menuBtn.addEventListener("click", () => {
  if (sidebar.classList.contains("open")) return closeMenu();
  sidebar.classList.add("open");
  menuBtn.setAttribute("aria-expanded", "true");
  scrim = document.createElement("div");
  scrim.className = "scrim";
  scrim.addEventListener("click", closeMenu);
  document.body.appendChild(scrim);
});

document.querySelectorAll(".rail-btn").forEach((a) => a.addEventListener("click", closeMenu));

el("npLike").innerHTML = HEART;
renderPlaylists();
checkProviders();
route();


/* ---------- speed control ---------- */
const SPEEDS = [0.75, 1, 1.25, 1.5];
function setSpeed(r) {
  speed = r;
  if (typeof window.wavoSetSpeed === "function") window.wavoSetSpeed(r);
  try { audioEl.playbackRate = r; } catch (e) {}
  try { if (yt && yt.setPlaybackRate) yt.setPlaybackRate(r); } catch (e) {}
  const b = document.getElementById("speed");
  if (b) b.textContent = (r === 1 ? "1×" : r + "×");
}
(function bindSpeed() {
  const b = document.getElementById("speed");
  if (!b) return setTimeout(bindSpeed, 300);
  b.addEventListener("click", () => {
    const i = SPEEDS.indexOf(speed);
    setSpeed(SPEEDS[(i + 1) % SPEEDS.length]);
    navigator.vibrate?.(6);
  });
})();

/* ---------- media session (lock screen controls) ---------- */
function updateMediaSession() {
  if (!("mediaSession" in navigator) || !track) return;
  try {
    navigator.mediaSession.metadata = new MediaMetadata({
      title: track.t || "",
      artist: track.a || "",
      album: "WAVO",
      artwork: [{ src: track.art || "", sizes: "512x512", type: "image/jpeg" }],
    });
  } catch (e) {}
  navigator.mediaSession.playbackState = playing ? "playing" : "paused";
  try { navigator.mediaSession.setActionHandler("play", () => { setPlaying(true); if (yt && yt.playVideo) yt.playVideo(); else audioEl.play().catch(()=>{}); }); } catch (e) {}
  try { navigator.mediaSession.setActionHandler("pause", () => { setPlaying(false); if (yt && yt.pauseVideo) yt.pauseVideo(); else audioEl.pause(); }); } catch (e) {}
  try { navigator.mediaSession.setActionHandler("previoustrack", () => step(-1)); } catch (e) {}
  try { navigator.mediaSession.setActionHandler("nexttrack", () => step(1)); } catch (e) {}
  try { navigator.mediaSession.setActionHandler("seekto", (d) => { if (d.seekTime != null) { if (engine === "audio") audioEl.currentTime = d.seekTime; else if (yt && yt.seekTo) yt.seekTo(d.seekTime, true); } }); } catch (e) {}
}
// update playback state on play/pause
const _setPlaying = setPlaying;
setPlaying = function (on) {
  _setPlaying(on);
  if ("mediaSession" in navigator) navigator.mediaSession.playbackState = on ? "playing" : "paused";
  document.querySelectorAll(".mini-cover, .np-cover").forEach((c) => c.classList.toggle("playing", !!on));
};

/* ---------- wake lock (keep screen on while playing) ---------- */
async function requestWakeLock() {
  if (!("wakeLock" in navigator) || wakeLock) return;
  try { wakeLock = await navigator.wakeLock.request("screen"); wakeLock.addEventListener("release", () => { wakeLock = null; }); } catch (e) { wakeLock = null; }
}
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible" && playing) requestWakeLock();
});
