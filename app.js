const EPOCH = "2026-12-29"; // Asia/Shanghai day 1
const MAX_TRIES = 4;
const STORE = "inkhue-v1";

const I18N = {
  zh: {
    langBtn: "EN",
    headline: "今日一色，四次可寻",
    lede: "免登录。线索从诗句到颜料再到色差，答完生成一张宣纸色笺。",
    meta: (n, date) => `第 ${n} 题 · ${date}`,
    clueLabels: ["线索一 · 诗句", "线索二 · 颜料", "线索三 · 色差"],
    locked: "答错一次后展开",
    wrong: "还不是这一色。",
    win: (k) => `寻得了。用了 ${k} 次。`,
    lose: "四次已尽，今日之色在下面。",
    save: "保存色笺",
    share: "分享战绩",
    kit: "东方水墨·宣纸素材包 InkHue Studio Kit · $14",
    foot: "题目按北京时间每日 00:00 更换。战绩只存在你的浏览器里。",
    disc: "古典诗句为公有领域原文。英文线索为原创意译。色彩仅供欣赏与设计参考。",
    stats: (s) => `本地记录：已玩 ${s.played} 天 · 当前连胜 ${s.streak} · 最长连胜 ${s.maxStreak}`,
    copied: "战绩已复制。",
    shareFail: "无法直接分享，已改为复制。",
    cardTitle: "今日诗笺",
    cardSub: "Daily Ink Card",
  },
  en: {
    langBtn: "中文",
    headline: "One color a day, four tries",
    lede: "No login. The clues move from a poem, to the pigment, to a comparison. Finish and keep a rice-paper card.",
    meta: (n, date) => `No. ${n} · ${date}`,
    clueLabels: ["Clue I · Poem", "Clue II · Pigment", "Clue III · Comparison"],
    locked: "Opens after a miss",
    wrong: "Not this color.",
    win: (k) => `Found it in ${k} ${k === 1 ? "try" : "tries"}.`,
    lose: "Four tries used. Today's color is below.",
    save: "Save card",
    share: "Share result",
    kit: "InkHue Studio Kit · 东方水墨·宣纸素材包 · $14",
    foot: "The puzzle changes at 00:00 Beijing time. Results stay in this browser.",
    disc: "Classical lines are public-domain originals. English clues are original renderings. Colors are for appreciation and design reference.",
    stats: (s) => `On this device: ${s.played} played · streak ${s.streak} · best ${s.maxStreak}`,
    copied: "Result copied.",
    shareFail: "Sharing is unavailable, so the result was copied.",
    cardTitle: "今日诗笺",
    cardSub: "Daily Ink Card",
  },
};

let lang = localStorage.getItem("inkhue-lang") || "zh";
let puzzles = [];
let puzzle = null;
let dayKey = "";
let puzzleNo = 1;
let state = null;

function shanghaiDate(d = new Date()) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Shanghai",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(d);
  const get = (t) => parts.find((p) => p.type === t).value;
  return `${get("year")}-${get("month")}-${get("day")}`;
}

function daysBetween(a, b) {
  const [ay, am, ad] = a.split("-").map(Number);
  const [by, bm, bd] = b.split("-").map(Number);
  const ua = Date.UTC(ay, am - 1, ad);
  const ub = Date.UTC(by, bm - 1, bd);
  return Math.round((ub - ua) / 86400000);
}

function hashSeed(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function shuffle(arr, seed) {
  const a = arr.slice();
  let s = seed || 1;
  for (let i = a.length - 1; i > 0; i--) {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    const j = s % (i + 1);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function loadStore() {
  try {
    return JSON.parse(localStorage.getItem(STORE)) || { days: {}, played: 0, streak: 0, maxStreak: 0, lastWin: "" };
  } catch {
    return { days: {}, played: 0, streak: 0, maxStreak: 0, lastWin: "" };
  }
}

function saveStore(s) {
  localStorage.setItem(STORE, JSON.stringify(s));
}

function bySlug(slug) {
  return puzzles.find((p) => p.slug === slug);
}

function colorDist(a, b) {
  return Math.hypot(a.rgb[0] - b.rgb[0], a.rgb[1] - b.rgb[1], a.rgb[2] - b.rgb[2]);
}

function optionsFor(p) {
  const chosen = [p.slug];
  for (const slug of p.distractors || []) {
    if (!chosen.includes(slug) && bySlug(slug)) chosen.push(slug);
  }
  const extras = puzzles
    .filter((q) => !chosen.includes(q.slug))
    .sort((a, b) => {
      const fa = a.family === p.family ? 0 : 1;
      const fb = b.family === p.family ? 0 : 1;
      if (fa !== fb) return fa - fb;
      return colorDist(a, p) - colorDist(b, p);
    });
  for (const q of extras) {
    if (chosen.length >= 6) break;
    chosen.push(q.slug);
  }
  return shuffle(chosen, hashSeed(dayKey + p.slug)).map(bySlug).filter(Boolean);
}

function maskAnswer(text, p) {
  if (!text || (state && state.done)) return text;
  let out = text;
  const blanks = "〇".repeat(Math.max(1, Array.from(p.name_cn).length));
  if (p.name_cn) out = out.split(p.name_cn).join(blanks);
  if (p.name_en) {
    const re = new RegExp(p.name_en.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "ig");
    out = out.replace(re, blanks);
  }
  return out;
}

function clueText(p, i) {
  let text;
  if (i === 0) {
    text = lang === "zh"
      ? `${p.poem_cn} —— ${p.poet_cn}`
      : `${p.clue_1_poem_en} — ${p.poet_en}, ${p.dynasty_en}`;
  } else if (i === 1) {
    text = lang === "zh" ? p.clue_2_pigment_cn : p.clue_2_pigment_en;
  } else {
    text = lang === "zh" ? p.clue_3_hint_cn : p.clue_3_hint_en;
  }
  return maskAnswer(text, p);
}

function setRichText(el, text, withAttribution = false) {
  el.textContent = "";
  let main = text || "";
  let author = "";
  if (withAttribution) {
    const sep = lang === "zh" ? " —— " : " — ";
    const at = main.lastIndexOf(sep);
    if (at >= 0) {
      author = main.slice(at + 1);
      main = main.slice(0, at + 1);
    }
  }
  for (const part of main.split(/(〇+)/)) {
    if (!part) continue;
    if (part.startsWith("〇")) {
      const mask = document.createElement("span");
      mask.className = "mask";
      mask.textContent = part;
      el.append(mask);
    } else {
      el.append(document.createTextNode(part));
    }
  }
  if (author) {
    const span = document.createElement("span");
    span.className = "attribution";
    span.textContent = author;
    el.append(span);
  }
}

function unlockedClues() {
  if (state.done) return 3;
  return Math.min(3, 1 + state.guesses.length);
}

function renderClues() {
  const box = document.getElementById("clues");
  const open = unlockedClues();
  box.innerHTML = "";
  for (let i = 0; i < 3; i++) {
    const el = document.createElement("article");
    el.className = "clue" + (i < open ? "" : " locked");
    const label = document.createElement("p");
    label.className = "label";
    label.textContent = I18N[lang].clueLabels[i];
    const body = document.createElement("p");
    if (i < open) setRichText(body, clueText(puzzle, i), i === 0);
    else body.textContent = I18N[lang].locked;
    el.append(label, body);
    box.append(el);
  }
}

function renderChoices() {
  const box = document.getElementById("choices");
  box.innerHTML = "";
  for (const opt of optionsFor(puzzle)) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "choice";
    btn.dataset.slug = opt.slug;
    const cn = document.createElement("span");
    cn.className = "cn";
    cn.textContent = opt.name_cn;
    const en = document.createElement("span");
    en.className = "en";
    en.textContent = `${opt.pinyin} · ${opt.name_en}`;
    btn.append(cn, en);
    if (state.guesses.includes(opt.slug)) btn.classList.add("wrong");
    if (state.done && opt.slug === puzzle.slug) btn.classList.add("right");
    btn.disabled = state.done || state.guesses.includes(opt.slug);
    btn.addEventListener("click", () => onGuess(opt.slug));
    box.append(btn);
  }
}

function gridMarks() {
  const marks = [];
  for (let i = 0; i < MAX_TRIES; i++) {
    const g = state.guesses[i];
    if (!g) marks.push("·");
    else if (g === puzzle.slug) marks.push("●");
    else marks.push("○");
  }
  return marks.join(" ");
}

const SITE_URL = "https://isaneslctxuy.github.io/inkhue/";

function shareText() {
  const outcome = state.won ? `${state.guesses.length}/${MAX_TRIES}` : `X/${MAX_TRIES}`;
  return `拾色笺 · InkHue #${puzzleNo}\n${gridMarks()}\n${outcome}\n${SITE_URL}`;
}

function renderStatus() {
  const el = document.getElementById("status");
  if (!state.done) {
    el.textContent = state.guesses.length ? I18N[lang].wrong : "";
    return;
  }
  el.textContent = state.won ? I18N[lang].win(state.guesses.length) : I18N[lang].lose;
}

function renderResult() {
  const box = document.getElementById("result");
  if (!state.done) {
    box.classList.add("hidden");
    return;
  }
  box.classList.remove("hidden");
  document.getElementById("swatch").style.background = puzzle.hex;
  document.getElementById("revealName").textContent = `${puzzle.name_cn} · ${puzzle.name_en}`;
  document.getElementById("revealMeta").textContent = `${puzzle.pinyin} · ${puzzle.hex.toUpperCase()}`;
  setRichText(document.getElementById("revealPoem"), lang === "zh"
    ? `${puzzle.poem_cn} —— ${puzzle.poet_cn}`
    : `${puzzle.clue_1_poem_en} — ${puzzle.poet_en}`, true);
  document.getElementById("saveBtn").textContent = I18N[lang].save;
  document.getElementById("shareBtn").textContent = I18N[lang].share;
  drawCard();
}

function renderStats() {
  const s = loadStore();
  document.getElementById("stats").textContent = I18N[lang].stats(s);
}

function applyChrome() {
  document.documentElement.lang = lang === "zh" ? "zh-CN" : "en";
  document.getElementById("langBtn").textContent = I18N[lang].langBtn;
  document.getElementById("headline").textContent = I18N[lang].headline;
  document.getElementById("lede").textContent = I18N[lang].lede;
  document.getElementById("puzzleMeta").textContent = I18N[lang].meta(puzzleNo, dayKey);
  document.getElementById("footNote").textContent = I18N[lang].foot;
  document.getElementById("disc").textContent = I18N[lang].disc;
  document.getElementById("kitLink").textContent = I18N[lang].kit;
}

function render() {
  applyChrome();
  renderClues();
  renderChoices();
  renderStatus();
  renderResult();
  renderStats();
}

function recordFinish() {
  const store = loadStore();
  if (store.days[dayKey]) return;
  store.days[dayKey] = { won: state.won, tries: state.guesses.length, slug: puzzle.slug, guesses: state.guesses.slice() };
  store.played = Object.keys(store.days).length;
  if (state.won) {
    const prev = store.lastWin;
    const gap = prev ? daysBetween(prev, dayKey) : null;
    store.streak = gap === 1 ? store.streak + 1 : 1;
    store.lastWin = dayKey;
    store.maxStreak = Math.max(store.maxStreak || 0, store.streak);
  } else {
    store.streak = 0;
  }
  saveStore(store);
}

function onGuess(slug) {
  if (state.done) return;
  if (state.guesses.includes(slug)) return;
  state.guesses.push(slug);
  if (slug === puzzle.slug) {
    state.done = true;
    state.won = true;
  } else if (state.guesses.length >= MAX_TRIES) {
    state.done = true;
    state.won = false;
  }
  if (!state.done) {
    const store = loadStore();
    store.progress = store.progress || {};
    store.progress[dayKey] = state.guesses;
    saveStore(store);
  } else {
    recordFinish();
  }
  render();
}

function drawLine(ctx, line, x, y) {
  if (!line.includes("〇")) {
    ctx.fillText(line, x, y);
    return;
  }
  const color = ctx.fillStyle;
  let offset = 0;
  for (const part of line.split(/(〇+)/)) {
    if (!part) continue;
    ctx.fillStyle = part.startsWith("〇") ? "#8d96a3" : color;
    ctx.fillText(part, x + offset, y);
    offset += ctx.measureText(part).width;
  }
  ctx.fillStyle = color;
}

function wrapText(ctx, text, x, y, maxWidth, lineHeight, maxLines) {
  const chars = Array.from(text);
  let line = "";
  let lines = 0;
  for (const ch of chars) {
    const test = line + ch;
    if (ctx.measureText(test).width > maxWidth && line) {
      drawLine(ctx, line, x, y);
      y += lineHeight;
      lines += 1;
      line = ch;
      if (lines >= maxLines - 1) break;
    } else {
      line = test;
    }
  }
  if (line && lines < maxLines) drawLine(ctx, line, x, y);
  return y;
}

function drawCard() {
  const canvas = document.getElementById("card");
  const ctx = canvas.getContext("2d");
  const w = canvas.width;
  const h = canvas.height;
  ctx.fillStyle = "#f4efe4";
  ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = "rgba(120, 96, 60, 0.05)";
  for (let i = 0; i < 1800; i++) {
    const x = (hashSeed("f" + i) % w);
    const y = (hashSeed("g" + i * 3) % h);
    ctx.fillRect(x, y, 1.4, 1.4);
  }
  ctx.strokeStyle = "#cbbfae";
  ctx.lineWidth = 2;
  ctx.strokeRect(48, 48, w - 96, h - 96);
  ctx.strokeRect(64, 64, w - 128, h - 128);

  ctx.fillStyle = "#2C3A47";
  ctx.fillRect(96, 96, 78, 78);
  ctx.strokeStyle = "#C9CED6";
  ctx.lineWidth = 2;
  ctx.strokeRect(96, 96, 78, 78);
  ctx.fillStyle = "#f4efe4";
  ctx.font = "48px 'Noto Serif SC', serif";
  ctx.fillText("色", 112, 154);

  ctx.fillStyle = "#1e1b18";
  ctx.font = "42px 'Noto Serif SC', serif";
  ctx.fillText(I18N[lang].cardTitle, 200, 140);
  ctx.fillStyle = "#6d675f";
  ctx.font = "26px 'Noto Serif', serif";
  ctx.fillText(`${I18N[lang].cardSub}  ·  #${puzzleNo}`, 200, 178);

  ctx.fillStyle = puzzle.hex;
  ctx.fillRect(120, 250, w - 240, 420);
  ctx.strokeStyle = "rgba(30,27,24,0.18)";
  ctx.strokeRect(120, 250, w - 240, 420);

  ctx.fillStyle = "#1e1b18";
  ctx.font = "72px 'Noto Serif SC', serif";
  ctx.fillText(puzzle.name_cn, 120, 760);
  ctx.font = "36px 'Noto Serif', serif";
  ctx.fillStyle = "#5c564e";
  ctx.fillText(`${puzzle.name_en}   ${puzzle.hex.toUpperCase()}`, 120, 812);

  ctx.fillStyle = "#1e1b18";
  ctx.font = "34px 'Noto Serif SC', serif";
  const poem = lang === "zh" ? puzzle.poem_cn : puzzle.clue_1_poem_en;
  wrapText(ctx, poem, 120, 900, w - 240, 50, 4);
  ctx.fillStyle = "#6d675f";
  ctx.font = "28px 'Noto Serif SC', serif";
  ctx.fillText(lang === "zh" ? puzzle.poet_cn : `${puzzle.poet_en}, ${puzzle.dynasty_en}`, 120, 1120);

  ctx.fillStyle = "#1e1b18";
  ctx.font = "40px 'Noto Serif', 'Noto Serif SC', serif";
  ctx.fillText(gridMarks(), 120, 1220);
  ctx.font = "26px 'Noto Serif', serif";
  ctx.fillStyle = "#6d675f";
  ctx.fillText(state.won ? `${state.guesses.length}/${MAX_TRIES}` : `X/${MAX_TRIES}`, 120, 1268);

  ctx.fillStyle = "#6b7583";
  ctx.font = "24px 'Noto Serif SC', serif";
  ctx.fillText("拾色笺 · InkHue", 120, 1340);
  ctx.font = "22px 'Noto Serif', 'Noto Serif SC', serif";
  ctx.fillStyle = "#8d96a3";
  ctx.textAlign = "right";
  ctx.fillText(SITE_URL.replace(/^https?:\/\//, "").replace(/\/$/, ""), w - 120, 1340);
  ctx.textAlign = "left";
}

async function saveCard() {
  const canvas = document.getElementById("card");
  const blob = await new Promise((res) => canvas.toBlob(res, "image/png"));
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `inkhue-${dayKey}.png`;
  a.click();
  URL.revokeObjectURL(a.href);
}

async function shareResult() {
  const text = shareText();
  try {
    if (navigator.share) {
      await navigator.share({ title: "InkHue", text });
      return;
    }
  } catch (e) {
    if (e && e.name === "AbortError") return;
  }
  try {
    await navigator.clipboard.writeText(text);
    document.getElementById("status").textContent = I18N[lang].copied;
  } catch {
    document.getElementById("status").textContent = I18N[lang].shareFail;
  }
}

async function boot() {
  const res = await fetch("puzzles.json");
  puzzles = await res.json();
  dayKey = shanghaiDate();
  const offset = daysBetween(EPOCH, dayKey);
  const idx = ((offset % puzzles.length) + puzzles.length) % puzzles.length;
  puzzle = puzzles[idx];
  puzzleNo = offset >= 0 ? offset + 1 : 1;

  const store = loadStore();
  const saved = store.days[dayKey];
  const progress = (store.progress && store.progress[dayKey]) || [];
  if (saved && typeof saved.won === "boolean") {
    const guesses = [];
    // Reconstruct a plausible guess list only if stored; otherwise mark done from saved.
    state = {
      guesses: saved.guesses || progress,
      done: true,
      won: saved.won,
    };
    if (!state.guesses.length) {
      state.guesses = saved.won ? [puzzle.slug] : (puzzle.distractors || []).slice(0, MAX_TRIES);
    }
  } else {
    state = { guesses: progress.slice(), done: false, won: false };
  }

  document.getElementById("langBtn").addEventListener("click", () => {
    lang = lang === "zh" ? "en" : "zh";
    localStorage.setItem("inkhue-lang", lang);
    render();
  });
  document.getElementById("saveBtn").addEventListener("click", saveCard);
  document.getElementById("shareBtn").addEventListener("click", shareResult);
  render();
  if (document.fonts && document.fonts.ready) {
    document.fonts.ready.then(() => {
      if (state && state.done) drawCard();
    });
  }
}

boot();
