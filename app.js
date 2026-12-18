const API = "https://api.tvmaze.com";
const $ = (id) => document.getElementById(id);
const STORE_KEY = "watchPlannerList";

let current = null;          // { show, episodes, seasons } for the selected show
let requestToken = 0;        // ignores late responses from an earlier selection
let watchlist = JSON.parse(localStorage.getItem(STORE_KEY) || "[]");
let lastAction = null;       // used by the retry button

function setStatus(el, msg, isError, retry) {
  el.innerHTML = "";
  if (!msg) return;
  const box = document.createElement("div");
  box.className = "status-box" + (isError ? " error" : "");
  box.textContent = msg;
  if (retry) {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "btn btn-sm btn-outline-danger ms-2";
    b.textContent = "Try again";
    b.addEventListener("click", retry);
    box.append(b);
  }
  el.append(box);
}

async function getJson(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error("Request failed with status " + res.status);
  return res.json();
}

// TVmaze summaries contain HTML; parse and keep only the text.
function plainText(html) {
  if (!html) return "No description available.";
  return new DOMParser().parseFromString(html, "text/html").body.textContent.trim();
}

function fmtMinutes(m) {
  const h = Math.floor(m / 60), r = Math.round(m % 60);
  return h ? `${h} h ${r} min` : `${r} min`;
}

function makePoster(show) {
  const img = document.createElement("img");
  img.className = "poster";
  img.alt = show.image ? `Poster for ${show.name}` : "";
  img.src = show.image ? show.image.medium.replace("http:", "https:")
    : "data:image/svg+xml;utf8," + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="105" height="148"><rect width="100%" height="100%" fill="#dde1e8"/><text x="50%" y="50%" text-anchor="middle" fill="#667" font-size="12" font-family="sans-serif">No image</text></svg>');
  return img;
}

/* ---------- Search ---------- */
$("search-form").addEventListener("submit", (e) => {
  e.preventDefault();
  const q = $("search-input").value.trim();
  if (q) runSearch(q);
});

async function runSearch(q) {
  $("results").innerHTML = "";
  setStatus($("search-status"), "Searching…");
  try {
    const data = await getJson(`${API}/search/shows?q=${encodeURIComponent(q)}`);
    if (!data.length) {
      setStatus($("search-status"), `No shows found for "${q}". Check the spelling or try fewer words.`);
      return;
    }
    setStatus($("search-status"), `${data.length} result${data.length === 1 ? "" : "s"} for "${q}". Choose one to see its seasons.`);
    data.slice(0, 10).forEach(({ show }) => $("results").append(resultItem(show)));
  } catch (err) {
    setStatus($("search-status"), "Could not reach TVmaze. Check your connection.", true, () => runSearch(q));
  }
}

function resultItem(show) {
  const li = document.createElement("li");
  li.className = "col-12 col-md-6";
  const card = document.createElement("div");
  card.className = "result-card";
  const btn = document.createElement("button");
  btn.type = "button";
  btn.className = "result-btn";
  btn.dataset.id = show.id;
  const year = show.premiered ? show.premiered.slice(0, 4) : "Year unknown";
  const info = document.createElement("span");
  const title = document.createElement("strong");
  title.textContent = show.name;
  const meta = document.createElement("span");
  meta.className = "d-block small text-muted";
  meta.textContent = [year, show.language || "Language unknown", (show.genres || []).join(", ") || "No genre listed"].join(" · ");
  info.append(title, meta);
  btn.append(makePoster(show), info);
  btn.addEventListener("click", () => {
    document.querySelectorAll(".result-card").forEach((c) => c.classList.remove("active"));
    card.classList.add("active");
    selectShow(show);
  });
  card.append(btn);
  li.append(card);
  return li;
}

/* ---------- Second request: episodes for the chosen show ---------- */
async function selectShow(show) {
  const token = ++requestToken;
  current = null;
  $("detail").hidden = false;
  $("detail-body").hidden = true;
  setStatus($("detail-status"), `Loading episodes for ${show.name}…`);
  try {
    const episodes = await getJson(`${API}/shows/${show.id}/episodes`);
    if (token !== requestToken) return; // user picked another show meanwhile
    if (!episodes.length) {
      setStatus($("detail-status"), `${show.name} has no episodes listed yet.`);
      return;
    }
    current = { show, episodes, seasons: groupBySeason(episodes) };
    setStatus($("detail-status"), "");
    renderDetail();
  } catch (err) {
    if (token !== requestToken) return;
    setStatus($("detail-status"), `Could not load episodes for ${show.name}.`, true, () => selectShow(show));
  }
}

function groupBySeason(episodes) {
  const map = {};
  episodes.forEach((ep) => {
    const s = map[ep.season] || (map[ep.season] = { season: ep.season, count: 0, minutes: 0, missing: 0 });
    s.count++;
    if (ep.runtime) s.minutes += ep.runtime; else s.missing++;
  });
  return Object.values(map).sort((a, b) => a.season - b.season);
}

function renderDetail() {
  const { show, seasons } = current;
  $("detail-body").hidden = false;
  $("detail-name").textContent = show.name;
  $("detail-meta").textContent = [
    show.premiered ? "Premiered " + show.premiered.slice(0, 4) : "Premiere unknown",
    show.language || "Language unknown",
    (show.genres || []).join(", ") || "No genre listed",
  ].join(" · ");
  $("detail-summary").textContent = plainText(show.summary);
  const img = makePoster(show);
  $("detail-img").src = img.src;
  $("detail-img").alt = img.alt;

  const sel = $("season-select");
  sel.innerHTML = "";
  seasons.forEach((s) => sel.append(new Option(`Season ${s.season} (${s.count} episodes)`, s.season)));

  const tbody = document.querySelector("#season-table tbody");
  tbody.innerHTML = "";
  seasons.forEach((s) => {
    const tr = tbody.insertRow();
    tr.insertCell().textContent = s.season;
    tr.insertCell().textContent = s.count;
    tr.insertCell().textContent = s.minutes ? fmtMinutes(s.minutes) : "Not listed";
  });
  updateSeason();
}

$("season-select").addEventListener("change", updateSeason);

function selectedSeason() {
  return current.seasons.find((s) => s.season === Number($("season-select").value));
}

function updateSeason() {
  const s = selectedSeason();
  const note = s.missing ? ` (${s.missing} episode${s.missing === 1 ? "" : "s"} without a listed runtime)` : "";
  $("season-summary").textContent = s.minutes
    ? `Season ${s.season}: ${s.count} episodes, ${fmtMinutes(s.minutes)} in total${note}.`
    : `Season ${s.season}: ${s.count} episodes, runtime not listed.`;

  const list = $("episode-list");
  list.innerHTML = "";
  current.episodes.filter((e) => e.season === s.season).forEach((ep) => {
    const li = document.createElement("li");
    li.value = ep.number || 0;
    li.textContent = `${ep.name || "Untitled"} (${ep.runtime ? ep.runtime + " min" : "runtime unknown"})`;
    list.append(li);
  });
  drawChart();
}

/* ---------- Canvas graphic: one block per episode, width = runtime, one row per season ---------- */
function drawChart() {
  const c = $("chart"), ctx = c.getContext("2d");
  const { seasons, episodes } = current, chosen = selectedSeason().season;
  const rowH = 26, left = 34, right = 120, top = 8;
  c.height = top * 2 + seasons.length * rowH;
  ctx.clearRect(0, 0, c.width, c.height);
  const maxMin = Math.max(...seasons.map((s) => s.minutes || s.count * 30));
  const scale = (c.width - left - right) / maxMin;
  ctx.font = "13px Arial";
  ctx.textBaseline = "middle";
  seasons.forEach((s, i) => {
    const y = top + i * rowH;
    const on = s.season === chosen;
    ctx.fillStyle = on ? "#23395b" : "#555";
    ctx.textAlign = "left";
    ctx.fillText("S" + s.season, 2, y + 9);
    let x = left;
    episodes.filter((e) => e.season === s.season).forEach((e) => {
      const w = Math.max(2, (e.runtime || 30) * scale - 2);
      if (e.runtime) {
        ctx.fillStyle = on ? "#23395b" : "#c9ced6";
        ctx.fillRect(x, y, w, 18);
      } else {
        ctx.strokeStyle = "#888";
        ctx.strokeRect(x + .5, y + .5, w - 1, 17);
      }
      x += w + 2;
    });
    ctx.fillStyle = on ? "#23395b" : "#555";
    ctx.fillText(`${s.count} eps, ${s.minutes ? Math.round(s.minutes / 60) + " h" : "?"}`, x + 8, y + 9);
  });
}

/* ---------- Weekly watchlist ---------- */
$("add-btn").addEventListener("click", () => {
  const s = selectedSeason();
  const id = `${current.show.id}-${s.season}`;
  if (watchlist.some((w) => w.id === id)) {
    $("season-summary").textContent += " Already in your week.";
    return;
  }
  watchlist.push({ id, name: current.show.name, season: s.season, episodes: s.count, minutes: s.minutes });
  saveAndRender();
});

$("budget").addEventListener("input", renderWeek);

function saveAndRender() {
  localStorage.setItem(STORE_KEY, JSON.stringify(watchlist));
  renderWeek();
}

function renderWeek() {
  const ul = $("watchlist");
  ul.innerHTML = "";
  watchlist.forEach((w) => {
    const li = document.createElement("li");
    li.className = "list-group-item d-flex justify-content-between align-items-center gap-2";
    const t = document.createElement("span");
    t.textContent = `${w.name}, season ${w.season}: ${w.episodes} episodes, ${w.minutes ? fmtMinutes(w.minutes) : "runtime unknown"}`;
    const b = document.createElement("button");
    b.type = "button";
    b.className = "btn btn-sm btn-outline-secondary";
    b.textContent = "Remove";
    b.setAttribute("aria-label", `Remove ${w.name} season ${w.season}`);
    b.addEventListener("click", () => {
      watchlist = watchlist.filter((x) => x.id !== w.id);
      saveAndRender();
    });
    li.append(t, b);
    ul.append(li);
  });
  $("watchlist-empty").hidden = watchlist.length > 0;

  const totalMin = watchlist.reduce((n, w) => n + w.minutes, 0);
  const budgetMin = (parseFloat($("budget").value) || 0) * 60;
  const bar = $("week-bar");
  const pct = budgetMin ? Math.min(100, (totalMin / budgetMin) * 100) : 0;
  bar.style.width = pct + "%";
  bar.className = "progress-bar " + (totalMin > budgetMin ? "bg-danger" : "bg-success");
  if (!watchlist.length) { $("week-summary").textContent = ""; return; }
  const diff = Math.abs(budgetMin - totalMin);
  $("week-summary").textContent = totalMin > budgetMin
    ? `${fmtMinutes(totalMin)} planned, which is ${fmtMinutes(diff)} over your budget.`
    : `${fmtMinutes(totalMin)} planned, with ${fmtMinutes(diff)} to spare.`;
}

renderWeek();
