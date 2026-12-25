const $ = (sel) => document.querySelector(sel);
const PAGE = 30;
const REFRESH_MS = 30_000;

const state = {
  q: "",
  authors: new Set(),
  channel: "",
  messages: [],
  hasMore: false,
  newest: 0,
  pending: [],
  devs: new Map(),
  presence: null, // {updatedAt, users: {user_id: {status, since, lastOnline}}}
};

// ── Formatting ─────────────────────────────────────────
const rtf = new Intl.RelativeTimeFormat("ru", { numeric: "auto" });
const fullDate = new Intl.DateTimeFormat("ru", { dateStyle: "long", timeStyle: "short" });
const shortDate = new Intl.DateTimeFormat("ru", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

function ago(ms) {
  if (!ms) return "нет сообщений";
  const s = (ms - Date.now()) / 1000;
  const abs = Math.abs(s);
  if (abs < 60) return "только что";
  if (abs < 3600) return rtf.format(Math.round(s / 60), "minute");
  if (abs < 86400) return rtf.format(Math.round(s / 3600), "hour");
  if (abs < 86400 * 7) return rtf.format(Math.round(s / 86400), "day");
  return shortDate.format(ms);
}

const escapeHtml = (s) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

// Minimal Discord markdown: escape first, then format.
function renderMarkdown(text) {
  let html = escapeHtml(text);
  const codes = [];
  html = html.replace(/`([^`\n]+)`/g, (_, c) => `\u0000${codes.push(c) - 1}\u0000`);
  html = html
    .replace(/^&gt; (.*)$/gm, "<blockquote>$1</blockquote>")
    .replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>")
    .replace(/__(.+?)__/g, "<u>$1</u>")
    .replace(/(^|[^*])\*([^*\n]+)\*/g, "$1<em>$2</em>")
    .replace(/~~(.+?)~~/g, "<s>$1</s>")
    .replace(/\|\|(.+?)\|\|/g, '<span class="spoiler">$1</span>')
    .replace(/&lt;a?:(\w+):\d+&gt;/g, ":$1:")
    .replace(/&lt;@!?(\d+)&gt;/g, (_, id) => `<span class="mention">@${escapeHtml(state.devs.get(id)?.name || "user")}</span>`)
    .replace(/&lt;#(\d+)&gt;/g, '<span class="mention">#канал</span>')
    .replace(/\bhttps?:\/\/[^\s<]+[^\s<.,;:!?)\]'"]/g, (url) => `<a href="${url}" target="_blank" rel="noopener">${url}</a>`)
    .replace(/<\/blockquote>\n/g, "</blockquote>");
  return html.replace(/\u0000(\d+)\u0000/g, (_, i) => `<code>${codes[i]}</code>`);
}

function hue(id) {
  let h = 0;
  for (const ch of id) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return h;
}

function avatar(dev, lg = false) {
  const name = dev?.name || "?";
  if (dev?.avatar) {
    const img = document.createElement("img");
    img.className = "avatar" + (lg ? " lg" : "");
    img.src = dev.avatar;
    img.alt = "";
    img.loading = "lazy";
    return img;
  }
  const span = document.createElement("span");
  span.className = "avatar" + (lg ? " lg" : "");
  span.textContent = name[0].toUpperCase();
  span.dataset.tone = hue(dev?.user_id || name) % 3; // ink, green or navy
  span.setAttribute("aria-hidden", "true");
  return span;
}

const icons = {
  discord: '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M20 5.3A17 17 0 0 0 15.8 4l-.5 1a15.7 15.7 0 0 0-6.6 0l-.5-1A17 17 0 0 0 4 5.3 18 18 0 0 0 .9 17.4 17 17 0 0 0 6 20l1.1-1.8a11 11 0 0 1-1.7-.8l.4-.3a12.2 12.2 0 0 0 12.4 0l.4.3-1.7.8L18 20a17 17 0 0 0 5.1-2.6A18 18 0 0 0 20 5.3ZM8.5 14.9c-1 0-1.8-.9-1.8-2s.8-2 1.8-2 1.8.9 1.8 2-.8 2-1.8 2Zm7 0c-1 0-1.8-.9-1.8-2s.8-2 1.8-2 1.8.9 1.8 2-.8 2-1.8 2Z"/></svg>',
  copy: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="8" y="8" width="12" height="12" rx="2" fill="none" stroke="currentColor" stroke-width="2"/><path d="M16 8V5a1 1 0 0 0-1-1H5a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h3" fill="none" stroke="currentColor" stroke-width="2"/></svg>',
  link: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M10 14a5 5 0 0 0 7 0l3-3a5 5 0 0 0-7-7l-1 1M14 10a5 5 0 0 0-7 0l-3 3a5 5 0 0 0 7 7l1-1" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>',
};

// ── Data ───────────────────────────────────────────────
// Two backends: the Python server (/api/*), or a prebuilt data.json on static
// hosting (GitHub Pages) where the same queries are answered in the browser.
let staticData = null;

async function loadStatic() {
  const res = await fetch(`data.json?t=${Date.now()}`, { cache: "no-store" });
  if (!res.ok) return false;
  staticData = await res.json();
  return true;
}

async function api(path, params = {}) {
  if (staticData) return staticApi(path, params);
  const qs = new URLSearchParams(Object.entries(params).filter(([, v]) => v !== "" && v != null));
  const res = await fetch(`api/${path}${qs.size ? "?" + qs : ""}`);
  if (!res.ok) throw new Error(`${path}: ${res.status}`);
  return res.json();
}

const DAY = 86_400_000;

function staticApi(path, p) {
  const { messages, developers, status } = staticData;
  const now = Date.now();
  switch (path) {
    case "dev-messages": {
      const q = (p.q || "").trim().toLowerCase();
      const authors = new Set((p.authors || "").split(",").filter(Boolean));
      const limit = p.limit || PAGE;
      const rows = messages.filter((m) =>
        (!q || m.text.toLowerCase().includes(q) || (m.text_ru || "").toLowerCase().includes(q) ||
          (m.thread_name || "").toLowerCase().includes(q)) &&
        (!authors.size || authors.has(m.author_id)) &&
        (!p.channel || m.channel_name === p.channel) &&
        (!p.before || m.time < p.before) &&
        (!p.after || m.time > p.after));
      return { messages: rows.slice(0, limit), hasMore: rows.length > limit };
    }
    case "developers": {
      const devs = developers.map((d) => {
        const own = messages.filter((m) => m.author_id === d.user_id);
        return { ...d, total: own.length, week: own.filter((m) => m.time > now - 7 * DAY).length, last_time: own[0]?.time || null };
      });
      return devs.sort((a, b) => (b.last_time || 0) - (a.last_time || 0) || a.name.localeCompare(b.name));
    }
    case "channels": {
      const counts = {};
      messages.forEach((m) => m.channel_name && (counts[m.channel_name] = (counts[m.channel_name] || 0) + 1));
      return Object.entries(counts).map(([name, total]) => ({ name, total })).sort((a, b) => b.total - a.total);
    }
    case "dev-stats": {
      const week = messages.filter((m) => m.time > now - 7 * DAY);
      const byDev = {};
      week.forEach((m) => (byDev[m.name] = (byDev[m.name] || 0) + 1));
      const [topName, topN] = Object.entries(byDev).sort((a, b) => b[1] - a[1])[0] || [];
      const daily = Array(30).fill(0);
      messages.forEach((m) => {
        const d = Math.floor((now - m.time) / DAY);
        if (d >= 0 && d < 30) daily[29 - d]++;
      });
      return {
        total: messages.length,
        day: messages.filter((m) => m.time > now - DAY).length,
        week: week.length,
        lastTime: messages[0]?.time || null,
        topWeek: topName ? { name: topName, n: topN } : null,
        daily,
      };
    }
    case "status":
      return { ...status, now };
  }
  throw new Error(`unknown path ${path}`);
}

const filterParams = () => ({ q: state.q, authors: [...state.authors].join(","), channel: state.channel });

async function loadFeed() {
  const list = $("#messages");
  list.innerHTML = '<li class="skeleton"></li><li class="skeleton"></li><li class="skeleton"></li>';
  const data = await api("dev-messages", { ...filterParams(), limit: PAGE });
  state.messages = data.messages;
  state.hasMore = data.hasMore;
  state.newest = data.messages[0]?.time || state.newest;
  state.pending = [];
  list.innerHTML = "";
  data.messages.forEach((m) => list.append(renderMessage(m)));
  updateFeedChrome();
}

async function loadMore() {
  const last = state.messages.at(-1);
  if (!last) return;
  const btn = $("#more");
  btn.disabled = true;
  const data = await api("dev-messages", { ...filterParams(), before: last.time, limit: PAGE });
  state.messages.push(...data.messages);
  state.hasMore = data.hasMore;
  data.messages.forEach((m) => $("#messages").append(renderMessage(m)));
  btn.disabled = false;
  updateFeedChrome();
}

async function checkNew() {
  if (!state.newest) return loadFeed();
  const data = await api("dev-messages", { ...filterParams(), after: state.newest, limit: 100 });
  addIncoming(data.messages);
}

// Same filters as the feed query, for messages that arrive in real time.
function matchesFilters(m) {
  const q = state.q.trim().toLowerCase();
  return (!q || m.text.toLowerCase().includes(q) || (m.text_ru || "").toLowerCase().includes(q) ||
      (m.thread_name || "").toLowerCase().includes(q)) &&
    (!state.authors.size || state.authors.has(m.author_id)) &&
    (!state.channel || m.channel_name === state.channel);
}

function addIncoming(messages) {
  const known = new Set([...state.pending, ...state.messages].map((m) => m.id));
  const fresh = messages.filter((m) => !known.has(m.id) && m.time > (state.messages.at(-1)?.time || 0));
  if (!fresh.length) return;
  state.pending = [...fresh, ...state.pending].sort((a, b) => b.time - a.time);
  // Reader is at the top of the feed: show right away; otherwise offer the bar.
  if (window.scrollY < 300) return showPending();
  const bar = $("#new-bar");
  bar.hidden = !state.pending.length;
  bar.textContent = `Новых сообщений: ${state.pending.length} — показать`;
  document.title = (state.pending.length ? `(${state.pending.length}) ` : "") + "zipline — трекер разработчиков Deadlock";
}

function showPending() {
  const list = $("#messages");
  [...state.pending].reverse().forEach((m) => {
    const el = renderMessage(m);
    el.classList.add("fresh");
    list.prepend(el);
  });
  state.messages.unshift(...state.pending);
  state.newest = state.messages[0]?.time || state.newest;
  state.pending = [];
  $("#new-bar").hidden = true;
  document.title = "zipline — трекер разработчиков Deadlock";
}

// ── Rendering ──────────────────────────────────────────
function renderMessage(m) {
  const dev = state.devs.get(m.author_id) || { user_id: m.author_id, name: m.name, avatar: m.avatar };
  const li = document.createElement("li");
  li.className = "msg";
  li.append(avatar(dev, true));

  const body = document.createElement("div");
  const where = m.channel_name
    ? `#${escapeHtml(m.channel_name)}${m.thread_name ? ` <span class="thread">› ${escapeHtml(m.thread_name)}</span>` : ""}`
    : "";
  body.innerHTML = `
    <div class="msg-head">
      <span class="msg-author">${escapeHtml(dev.name || "Неизвестно")}</span>
      <span class="msg-where">${where}</span>
      ${m.edited_time ? '<span class="msg-edited">(изменено)</span>' : ""}
      <time class="msg-time" datetime="${new Date(m.time).toISOString()}" title="${fullDate.format(m.time)}">${ago(m.time)}</time>
    </div>
    <div class="msg-text"></div>`;

  // Developer messages are shown in Russian when a translation exists; the reader can flip to the original.
  const embedsRu = m.embeds_ru || [];
  const hasRu = Boolean(m.text_ru) || Object.values(embedsRu).some((e) => e?.title || e?.description);
  let lang = hasRu ? "ru" : "en";
  const textEl = body.querySelector(".msg-text");
  const embedEls = [];
  const fillText = () => {
    textEl.innerHTML = renderMarkdown((lang === "ru" && m.text_ru) || m.text || "");
    m.embeds.forEach((e, i) => {
      const ru = lang === "ru" ? embedsRu[i] || {} : {};
      const title = ru.title || e.title;
      const description = ru.description || e.description;
      const head = title ? (e.url ? `<a href="${escapeHtml(e.url)}" target="_blank" rel="noopener"><strong>${escapeHtml(title)}</strong></a>` : `<strong>${escapeHtml(title)}</strong>`) : "";
      embedEls[i].querySelector(".embed-body").innerHTML = `${head}${description ? `<p>${renderMarkdown(description)}</p>` : ""}`;
    });
  };

  for (const a of m.attachments) {
    if (a.type?.startsWith("image/")) {
      const img = document.createElement("img");
      img.className = "msg-media";
      img.src = a.url;
      img.alt = a.name || "вложение";
      img.loading = "lazy";
      body.append(img);
    } else if (a.type?.startsWith("video/")) {
      const v = document.createElement("video");
      v.className = "msg-media";
      v.src = a.url;
      v.controls = true;
      v.preload = "metadata";
      body.append(v);
    } else {
      const f = document.createElement("a");
      f.className = "msg-file";
      f.href = a.url;
      f.target = "_blank";
      f.rel = "noopener";
      f.innerHTML = `${icons.link}<span></span>`;
      f.querySelector("span").textContent = a.name || "файл";
      body.append(f);
    }
  }
  for (const e of m.embeds) {
    const box = document.createElement("div");
    box.className = "msg-embed";
    box.innerHTML = '<div class="embed-body"></div>';
    embedEls.push(box);
    if (e.image) {
      const img = document.createElement("img");
      img.className = "msg-media";
      img.src = e.image;
      img.alt = "";
      img.loading = "lazy";
      box.append(img);
    }
    body.append(box);
  }

  const actions = document.createElement("div");
  actions.className = "msg-actions";
  actions.innerHTML = `
    <a class="act" ${m.url ? `href="${escapeHtml(m.url)}" target="_blank" rel="noopener"` : 'aria-disabled="true"'}>${icons.discord}Открыть в Discord</a>
    <button class="act" data-copy="post">${icons.copy}Текст для поста</button>
    <button class="act" data-copy="link" ${m.url ? "" : "disabled"}>${icons.link}Ссылка</button>
    ${hasRu ? '<button class="act act-lang" data-lang></button>' : ""}`;
  const langBtn = actions.querySelector("[data-lang]");
  const fillLangBtn = () => langBtn && (langBtn.textContent = lang === "ru" ? "EN · Оригинал" : "RU · Перевод");
  actions.addEventListener("click", (ev) => {
    if (ev.target.closest("[data-lang]")) {
      lang = lang === "ru" ? "en" : "ru";
      fillText();
      fillLangBtn();
      return;
    }
    const btn = ev.target.closest("[data-copy]");
    if (!btn) return;
    if (btn.dataset.copy === "link") copy(m.url, "Ссылка скопирована");
    else copy(postText(m, dev, lang), "Текст для поста скопирован");
  });
  fillText();
  fillLangBtn();
  body.append(actions);
  li.append(body);
  return li;
}

function postText(m, dev, lang = "ru") {
  const where = m.thread_name ? `#${m.channel_name} › ${m.thread_name}` : `#${m.channel_name}`;
  const text = (lang === "ru" && m.text_ru) || m.text;
  const lines = [`💬 ${dev.name} в Discord Deadlock (${where}):`, "", text.trim()];
  if (m.url) lines.push("", `🔗 ${m.url}`);
  return lines.join("\n");
}

async function copy(text, note) {
  try {
    await navigator.clipboard.writeText(text);
    toast(note);
  } catch {
    toast("Не удалось скопировать");
  }
}

let toastTimer;
function toast(text) {
  const t = $("#toast");
  t.textContent = text;
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (t.hidden = true), 1800);
}

function updateFeedChrome() {
  $("#more").hidden = !state.hasMore;
  $("#empty").hidden = state.messages.length > 0;
  const chips = $("#active-filters");
  chips.innerHTML = "";
  for (const id of state.authors) {
    chips.append(chip(state.devs.get(id)?.name || id, () => toggleAuthor(id)));
  }
  if (state.channel) chips.append(chip(`#${state.channel}`, () => setChannel("")));
  $("#clear-devs").hidden = !state.authors.size;
}

function chip(label, onRemove) {
  const b = document.createElement("button");
  b.type = "button";
  b.className = "chip";
  b.textContent = label;
  b.title = "Убрать фильтр";
  b.addEventListener("click", onRemove);
  return b;
}

function renderDevs(devs) {
  const list = $("#dev-list");
  list.innerHTML = "";
  for (const d of devs) {
    const li = document.createElement("li");
    const b = document.createElement("button");
    b.className = "dev-btn" + (d.total ? "" : " quiet");
    b.setAttribute("aria-pressed", state.authors.has(d.user_id));
    const face = document.createElement("span");
    face.className = "avatar-wrap";
    face.append(avatar(d));
    face.insertAdjacentHTML("beforeend", `<span class="presence-dot" data-user="${escapeHtml(d.user_id)}" hidden></span>`);
    b.append(face);
    b.insertAdjacentHTML("beforeend", `
      <span class="dev-meta"><span class="dev-name"></span><span class="dev-when">${ago(d.last_time)}</span></span>
      <span class="count" title="Сообщений за 7 дней">${d.week || ""}</span>`);
    b.querySelector(".dev-name").textContent = d.name;
    b.addEventListener("click", () => toggleAuthor(d.user_id));
    li.append(b);
    list.append(li);
  }
  paintPresence();
}

// ── Discord status ─────────────────────────────────────
// The live collector watches the developers' Discord status and keeps it in
// Firebase at /live/presence; the dots in the list mirror Discord's colours.
const PRESENCE_LABELS = { online: "В сети", idle: "Отошёл", dnd: "Не беспокоить", offline: "Не в сети" };
const PRESENCE_STALE_MS = 6 * 60_000; // collector stopped pushing: don't show old statuses

function paintPresence() {
  const p = state.presence;
  const fresh = p?.updatedAt && Date.now() - p.updatedAt < PRESENCE_STALE_MS;
  document.querySelectorAll(".presence-dot").forEach((dot) => {
    const entry = fresh && p.users?.[dot.dataset.user];
    dot.hidden = !entry;
    if (!entry) return;
    dot.dataset.status = entry.status;
    let label = PRESENCE_LABELS[entry.status] || PRESENCE_LABELS.offline;
    if (entry.status === "offline" && entry.lastOnline) label += ` · последний раз в сети ${ago(entry.lastOnline)}`;
    dot.title = label;
    dot.setAttribute("aria-label", label);
  });
}

function subscribePresence(url) {
  const stream = new EventSource(`${url}/live/presence.json`);
  stream.addEventListener("put", (ev) => {
    const { path, data } = JSON.parse(ev.data);
    if (path !== "/") return;
    state.presence = data;
    if (staticData?.status) renderStatus(staticData.status);
    paintPresence();
  });
}

function renderChannels(channels) {
  const list = $("#channel-list");
  list.innerHTML = "";
  for (const c of channels) {
    const li = document.createElement("li");
    const b = document.createElement("button");
    b.className = "channel-btn";
    b.setAttribute("aria-pressed", state.channel === c.name);
    b.innerHTML = `<span class="hash">#</span><span class="name"></span><span class="count">${c.total}</span>`;
    b.querySelector(".name").textContent = c.name;
    b.addEventListener("click", () => setChannel(state.channel === c.name ? "" : c.name));
    li.append(b);
    list.append(li);
  }
}

function renderStats(s) {
  $("#stat-day").textContent = s.day;
  $("#stat-week").textContent = s.week;
  $("#stat-top").textContent = s.topWeek ? `${s.topWeek.name} · ${s.topWeek.n}` : "—";
  $("#stat-last").textContent = s.lastTime ? ago(s.lastTime) : "—";
  const max = Math.max(1, ...s.daily);
  $("#spark").innerHTML = s.daily
    .map((n, i) => `<i class="${n ? "on" : ""}" style="height:${Math.max(6, (n / max) * 100)}%" title="${29 - i === 0 ? "сегодня" : `${29 - i} дн. назад`}: ${n}"></i>`)
    .join("");
}

function renderStatus(st) {
  $("#demo-banner").hidden = !st.demo;
  const el = $("#collector-status");
  el.className = "collector-status";
  if (!st.collector) {
    el.textContent = st.ingest ? "Сборщик: ожидаю данные через /api/ingest" : "Сборщик Discord не подключён";
  } else if (st.collector === "live" && state.presence?.unavailable) {
    el.classList.add("err");
    el.textContent = "Discord временно недоступен. Показан архив сообщений.";
  } else if (st.collector === "live") {
    el.classList.add("ok");
    el.textContent = `Discord: отслеживание в реальном времени · данные обновлены ${ago(st.lastPoll?.at)}`;
  } else if (st.lastPoll?.ok) {
    el.classList.add("ok");
    el.textContent = `Discord: последний опрос ${ago(st.lastPoll.at)}, интервал ${st.pollSeconds} с`;
  } else if (st.lastPoll) {
    el.classList.add("err");
    el.textContent = `Discord: ошибка опроса — ${st.lastPoll.error}`;
  } else {
    el.textContent = "Discord: первый опрос…";
  }
}

// ── Filters & URL state ────────────────────────────────
function syncUrl() {
  const p = new URLSearchParams(filterParams());
  for (const [k, v] of [...p]) if (!v) p.delete(k);
  history.replaceState(null, "", p.size ? `?${p}` : location.pathname);
}

function refreshSidebarPressed() {
  document.querySelectorAll(".dev-btn").forEach((b, i) => b.setAttribute("aria-pressed", state.authors.has(devOrder[i])));
  document.querySelectorAll(".channel-btn").forEach((b) => b.setAttribute("aria-pressed", b.querySelector(".name").textContent === state.channel));
}

function applyFilters() {
  syncUrl();
  refreshSidebarPressed();
  $("#new-bar").hidden = true;
  loadFeed().catch(showError);
}

function toggleAuthor(id) {
  state.authors.has(id) ? state.authors.delete(id) : state.authors.add(id);
  applyFilters();
}

function setChannel(name) {
  state.channel = name;
  applyFilters();
}

function showError(err) {
  console.error(err);
  $("#messages").innerHTML = "";
  $("#empty").hidden = false;
  $("#empty").textContent = "Не удалось загрузить сообщения. Сервер доступен?";
}

let devOrder = [];
async function refreshSide() {
  if (staticData) await loadStatic();
  const [devs, channels, stats, status] = await Promise.all([api("developers"), api("channels"), api("dev-stats"), api("status")]);
  state.devs = new Map(devs.map((d) => [d.user_id, d]));
  devOrder = devs.map((d) => d.user_id);
  renderDevs(devs);
  renderChannels(channels);
  renderStats(stats);
  renderStatus(status);
}

// ── Theme ──────────────────────────────────────────────
// The inline script in <head> already set data-theme; this wires the switch.
const systemDark = matchMedia("(prefers-color-scheme: dark)");

function applyTheme(theme, animate) {
  const root = document.documentElement;
  if (animate) {
    root.classList.add("theme-anim");
    setTimeout(() => root.classList.remove("theme-anim"), 350);
  }
  root.dataset.theme = theme;
  $("#theme-toggle").setAttribute("aria-checked", theme === "dark");
  document.querySelector('meta[name="theme-color"]').content = theme === "dark" ? "#0c0d0c" : "#ebebe9";
}

function initTheme() {
  applyTheme(document.documentElement.dataset.theme || "light", false);
  $("#theme-toggle").addEventListener("click", () => {
    const next = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
    try { localStorage.setItem("theme", next); } catch {}
    applyTheme(next, true);
  });
  // Follow the OS switch until the visitor picks a theme themselves.
  systemDark.addEventListener("change", (e) => {
    let saved = null;
    try { saved = localStorage.getItem("theme"); } catch {}
    if (!saved) applyTheme(e.matches ? "dark" : "light", true);
  });
}

// ── Real time ──────────────────────────────────────────
// The live collector writes the newest messages to Firebase; the browser keeps an
// event stream open and shows them within a second or two. If the stream is
// unavailable, the 30-second refresh below still picks them up after a deploy.
function subscribeRealtime() {
  const url = staticData?.status?.realtimeUrl;
  if (!url || !window.EventSource) return;
  subscribePresence(url);
  const stream = new EventSource(`${url}/live/latest.json`);
  stream.addEventListener("put", (ev) => {
    const { path, data } = JSON.parse(ev.data);
    if (path !== "/" || !data?.messages) return;
    // Firebase drops empty arrays and nulls, so restore the fields the feed expects.
    const messages = Object.values(data.messages).map((m) => ({
      thread_name: null, edited_time: null, url: null, avatar: null, ...m,
      attachments: m.attachments || [], embeds: m.embeds || [], text: m.text || "",
    }));
    addIncoming(messages.filter(matchesFilters));
  });
}

// ── Boot ───────────────────────────────────────────────
function init() {
  initTheme();
  const p = new URLSearchParams(location.search);
  state.q = p.get("q") || "";
  state.channel = p.get("channel") || "";
  (p.get("authors") || "").split(",").filter(Boolean).forEach((a) => state.authors.add(a));
  $("#q").value = state.q;

  let debounce;
  $("#q").addEventListener("input", (e) => {
    clearTimeout(debounce);
    debounce = setTimeout(() => {
      state.q = e.target.value;
      applyFilters();
    }, 250);
  });
  $("#filters").addEventListener("submit", (e) => e.preventDefault());
  $("#more").addEventListener("click", () => loadMore().catch(showError));
  $("#new-bar").addEventListener("click", showPending);
  $("#clear-devs").addEventListener("click", () => {
    state.authors.clear();
    applyFilters();
  });

  loadStatic()
    .catch(() => false)
    .then(refreshSide)
    .then(() => loadFeed())
    .then(subscribeRealtime)
    .catch(showError);

  setInterval(() => {
    refreshSide().then(checkNew).catch(console.error);
  }, REFRESH_MS);
}

init();
