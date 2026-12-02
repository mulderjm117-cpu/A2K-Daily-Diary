// Daily Diary: the Contract Daily Diary (QUA-CG-TMP-125) as an app.
// The form itself is built from config/diary.yaml, so sections and boxes are changed there, not here.

const state = {
  config: null,          // { form, sections, layout, today }
  users: [],
  me: JSON.parse(localStorage.getItem("me") || "null"),
  token: localStorage.getItem("token"),
  activeTab: localStorage.getItem("activeTab") || "diary",
  date: null,            // My diary: the day being filled in (YYYY-MM-DD)
  mine: null,            // { diary, previous } for that day
  draft: {},             // the form's current values (saved automatically)
  save: { pending: false, saving: false, error: "", savedAt: null },
  diaries: [],           // Diaries tab list
  filter: { user_id: "", from: "", to: "", status: "" },
  viewing: null,         // a diary opened from the Diaries tab
  adminUsers: [],
};

// ---------- helpers ----------
const $ = (sel) => document.querySelector(sel);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const todayISO = () => new Date().toLocaleDateString("en-CA");
const sections = () => state.config.sections;
const form = () => state.config.form;
const layout = () => state.config.layout;
const isAdmin = () => !!state.me?.is_admin;
const userName = (id) => state.users.find((u) => u.id === id)?.name ?? state.adminUsers.find((u) => u.id === id)?.name ?? "Removed user";
const fmtDate = (iso) => (iso ? new Date(iso.slice(0, 10) + "T00:00:00").toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short", year: "numeric" }) : "");
const fmtShort = (iso) => (iso ? new Date(iso.slice(0, 10) + "T00:00:00").toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" }) : "");
const addDays = (iso, n) => { const d = new Date(iso + "T00:00:00Z"); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const fmtTime = (d) => d.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" });
const STATUS = { draft: ["Draft", "warn"], submitted: ["Submitted", "good"] };
const statusBadge = (s) => `<span class="badge ${STATUS[s]?.[1] ?? ""}">${STATUS[s]?.[0] ?? esc(s)}</span>`;

function toast(msg) {
  const t = $("#toast");
  t.textContent = msg;
  t.classList.add("show");
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => t.classList.remove("show"), 2800);
}

function confirmDialog(message, detail = "", { danger = false, yes = "Yes" } = {}) {
  const d = $("#confirm-dialog");
  $("#confirm-message").textContent = message;
  $("#confirm-detail").textContent = detail;
  $("#confirm-detail").hidden = !detail;
  $("#confirm-yes").textContent = yes;
  $("#confirm-yes").className = `btn ${danger ? "danger" : ""}`;
  d.returnValue = "";
  d.showModal();
  d.querySelector('[value="cancel"]').focus();
  return new Promise((resolve) => d.addEventListener("close", () => resolve(d.returnValue === "yes"), { once: true }));
}

async function api(path, options = {}) {
  const headers = { "Content-Type": "application/json" };
  if (state.token) headers.Authorization = `Bearer ${state.token}`;
  const res = await fetch(path, { ...options, headers });
  if (res.status === 401 && state.token) logout(false);
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body?.detail || `Error ${res.status}`);
  return body;
}


// The other Asphalt2000 app (layout.yaml linked_app), next to this app's name: one tap to switch, same tab.
function showLinkedApp() {
  const link = document.getElementById("linked-app"), app = state.config.layout.linked_app;
  if (!link) return;
  link.hidden = !app?.url;
  if (!app?.url) return;
  link.href = app.url;
  link.textContent = app.name || "Other app";
  link.title = `Switch to ${app.name || "the other app"}`;
}

// ---------- light / dark ----------
const prefersDark = matchMedia("(prefers-color-scheme: dark)");
const themeMode = () => localStorage.getItem("themeMode") || (prefersDark.matches ? "dark" : "light");
function applyTheme() {
  const L = layout(), root = document.documentElement, dark = themeMode() === "dark";
  for (const k of Object.keys({ ...L.theme, ...L.theme_dark })) root.style.removeProperty(`--${k}`);
  for (const [k, v] of Object.entries({ ...(L.theme || {}), ...(dark ? L.theme_dark || {} : {}) })) root.style.setProperty(`--${k}`, v);
  root.dataset.theme = dark ? "dark" : "light";
}
prefersDark.addEventListener("change", () => { if (!localStorage.getItem("themeMode") && state.config) applyTheme(); });

// ---------- install ----------
let deferredInstall = null;
const isInstalled = () => matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;
addEventListener("beforeinstallprompt", (e) => { e.preventDefault(); deferredInstall = e; if (state.config) renderHeader(); });
async function installApp() {
  if (deferredInstall) {
    const p = deferredInstall;
    deferredInstall = null;
    p.prompt();
    toast((await p.userChoice).outcome === "accepted" ? "Installing…" : "Install cancelled");
    renderHeader();
    return;
  }
  const ios = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  toast(ios ? "Tap the Share button, then 'Add to Home Screen'." : "Use your browser menu: 'Install app' or 'Add to Home screen'.");
}

// ---------- header & tabs ----------
const ICON_REFRESH = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12a9 9 0 1 1-2.64-6.36"/><path d="M21 3v6h-6"/></svg>`;
const ICON_MOON = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/></svg>`;
const ICON_SUN = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>`;
const ICON_LOGOUT = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><path d="M16 17l5-5-5-5"/><path d="M21 12H9"/></svg>`;
const initials = (name) => (name || "?").trim().split(/\s+/).slice(0, 2).map((w) => w[0]).join("").toUpperCase();

const ICON_SHARE = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 15V3"/><path d="M7 8l5-5 5 5"/><path d="M5 12v7a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-7"/></svg>`;

// Admins only: share the app's address (phone share menu, or copy the link on computers)
async function shareApp() {
  const url = `${location.origin}/`, title = layout().app_title || "Daily Diary";
  if (navigator.share && matchMedia("(pointer: coarse)").matches) {
    try {
      await navigator.share({ title, text: `${title}: log in with your name and PIN.`, url });
      return;
    } catch (err) {
      if (err.name === "AbortError") return;
    }
  }
  try {
    await navigator.clipboard.writeText(url);
  } catch {
    const box = Object.assign(document.createElement("textarea"), { value: url });
    document.body.append(box);
    box.select();
    const ok = document.execCommand("copy");
    box.remove();
    if (!ok) return toast(`Copy this link: ${url}`);
  }
  toast(`Link copied: ${url}`);
}

const HEADER_BUTTONS = {
  refresh: () => `<button class="btn small icon-phone" data-action="refresh" title="Refresh" aria-label="Refresh">${ICON_REFRESH}<span class="btn-label">Refresh</span></button>`,
  share: () => (isAdmin() ? `<button class="btn small icon-phone" data-action="share-app" title="Share a link to the app" aria-label="Share a link to the app">${ICON_SHARE}<span class="btn-label">Share</span></button>` : ""),
  install: () => (isInstalled() ? "" : `<button class="btn small" data-action="install-app">Install</button>`),
  theme: () => {
    const dark = themeMode() === "dark", label = dark ? "Switch to light mode" : "Switch to night mode";
    return `<button class="btn small icon" data-action="toggle-theme" title="${label}" aria-label="${label}">${dark ? ICON_SUN : ICON_MOON}</button>`;
  },
  login: () => state.me
    ? `<span class="avatar-btn" style="--av:var(--primary)" title="Logged in as ${esc(state.me.name)}">${esc(initials(state.me.name))}</span>
       <button class="btn small icon-phone" data-action="logout" title="Log out" aria-label="Log out">${ICON_LOGOUT}<span class="btn-label">Log out</span></button>`
    : `<button class="btn small" data-action="login">Log in</button>`,
};
function renderHeader() {
  const buttons = state.token ? layout().header_buttons || Object.keys(HEADER_BUTTONS) : ["install", "theme", "login"];
  $("#header-buttons").innerHTML = buttons.map((b) => HEADER_BUTTONS[b]?.() || "").join("");
}
function renderTabs() {
  const tab = (key, label) => `<button class="tab ${state.activeTab === key ? "active" : ""}" data-tab="${key}">${label}</button>`;
  $("#tabs").innerHTML = !state.me ? tab("diary", "📝 My diary")
    : tab("diary", "📝 My diary") + tab("diaries", isAdmin() ? "📚 All diaries" : "📚 My diaries") + (isAdmin() ? tab("admin", "⚙ Manage users") : "");
}

// ---------- the form (built from config/diary.yaml) ----------
const datalists = new Map(); // suggestions -> <datalist> id
function inputFor(col, value, path) {
  const v = esc(value ?? "");
  const attrs = `data-path="${path}" aria-label="${esc(col.label)}"`;
  if (col.type === "yesno") {
    return `<select ${attrs}><option value=""></option>${["Y", "N"].map((o) => `<option ${value === o ? "selected" : ""}>${o}</option>`).join("")}</select>`;
  }
  if (col.type === "select") {
    return `<select ${attrs}><option value=""></option>${(col.options || []).map((o) => `<option ${value === o ? "selected" : ""}>${esc(o)}</option>`).join("")}</select>`;
  }
  if (col.type === "unit") {
    // Every row gets its own drop-down: standard units + ones people added, or "+ Other unit…" to type a new one
    const units = [...(state.config.units || [])];
    if (value && !units.some((u) => u.toLowerCase() === String(value).toLowerCase())) units.push(value);
    return `<span class="unit-pick">
      <select ${attrs} data-unit-select><option value=""></option>${units.map((u) => `<option ${u === value ? "selected" : ""}>${esc(u)}</option>`).join("")}<option value="__new">+ Other unit…</option></select>
      <input type="text" data-path="${path}" data-unit-new maxlength="40" placeholder="Type the unit" hidden aria-label="New unit">
    </span>`;
  }
  if (col.type === "comment") return `<textarea ${attrs} rows="3" maxlength="${col.max_length || 2000}">${v}</textarea>`;
  if (col.type === "number" || col.type === "integer") {
    const range = `${col.min != null ? `min="${col.min}"` : ""} ${col.max != null ? `max="${col.max}"` : ""}`;
    const box = `<input ${attrs} type="number" ${range} step="${col.type === "integer" ? 1 : "any"}" inputmode="${col.type === "integer" ? "numeric" : "decimal"}" value="${v}">`;
    return col.unit ? `<span class="unit-box">${box}<span class="unit">${esc(col.unit)}</span></span>` : box;
  }
  let list = "";
  if (col.suggestions?.length) {
    const key = col.suggestions.join("|");
    if (!datalists.has(key)) datalists.set(key, `dl-${datalists.size}`);
    list = `list="${datalists.get(key)}"`;
  }
  return `<input ${attrs} type="text" ${list} maxlength="${col.max_length || 300}" value="${v}" autocomplete="off">`;
}
const datalistHtml = () => [...datalists].map(([key, id]) => `<datalist id="${id}">${key.split("|").map((o) => `<option value="${esc(o)}">`).join("")}</datalist>`).join("");

const colsTemplate = (columns, extra = "") => columns.map((c) => `minmax(0, ${c.width || 2}fr)`).join(" ") + extra;

function sectionForm(s) {
  const data = state.draft[s.key];
  let body = "";
  if (s.type === "fields") {
    body = `<div class="form-grid">${s.fields.map((f) => `<label class="${f.type === "comment" ? "wide" : ""}">${esc(f.label)}${f.required ? " *" : ""}
      ${inputFor(f, data?.[f.key], `${s.key}.${f.key}`)}</label>`).join("")}</div>`;
  } else if (s.type === "table") {
    const rows = data?.length ? data : [];
    const shown = Math.max(rows.length, s.min_rows || 1);
    const head = `<div class="ft-head">${s.numbered ? "<span>#</span>" : ""}${s.columns.map((c) => `<span>${esc(c.label)}${c.unit ? ` (${esc(c.unit)})` : ""}</span>`).join("")}<span></span></div>`;
    const body_ = Array.from({ length: shown }, (_, i) => `<div class="ft-row">
        ${s.numbered ? `<span class="ft-num">${i + 1}.</span>` : ""}
        ${s.columns.map((c) => `<label class="ft-cell"><span class="ft-label">${esc(c.label)}</span>${inputFor(c, rows[i]?.[c.key], `${s.key}.${i}.${c.key}`)}</label>`).join("")}
        <button type="button" class="icon-x" data-action="remove-row" data-sec="${s.key}" data-row="${i}" title="Remove this row" aria-label="Remove row ${i + 1}">×</button>
      </div>`).join("");
    const totals = s.columns.filter((c) => c.total);
    const foot = totals.length ? `<p class="ft-total">${totals.map((c) => `Total ${esc(c.label.replace(/\.$/, ""))}: <strong data-total="${s.key}.${c.key}">${sumCol(rows, c.key)}</strong>`).join(" · ")}</p>` : "";
    body = `<div class="ftable ${s.numbered ? "numbered" : ""}" style="--cols: ${s.numbered ? "2.2rem " : ""}${colsTemplate(s.columns, " 2.2rem")}">${head}${body_}</div>
      ${foot}<div class="row left"><button type="button" class="btn small secondary" data-action="add-row" data-sec="${s.key}">+ Add row</button></div>`;
  } else if (s.type === "fixed_table") {
    body = `<div class="ftable fixed" style="--cols: minmax(0, 2fr) ${colsTemplate(s.columns)}">
      <div class="ft-head"><span>${esc(s.title)}</span>${s.columns.map((c) => `<span>${esc(c.label)}</span>`).join("")}</div>
      ${s.rows.map((r) => `<div class="ft-row"><span class="ft-rowlabel">${esc(r.label)}</span>
        ${s.columns.map((c) => `<label class="ft-cell"><span class="ft-label">${esc(c.label)}</span>${inputFor(c, data?.[r.key]?.[c.key], `${s.key}.${r.key}.${c.key}`)}</label>`).join("")}
      </div>`).join("")}</div>`;
  }
  return `<section class="card diary-section" data-section="${s.key}"><h2>${esc(s.title)}</h2>${body}</section>`;
}
const sumCol = (rows, key) => (rows || []).reduce((n, r) => n + (Number(r?.[key]) || 0), 0);

// Typing in any box updates the draft and schedules an automatic save.
function setPath(path, raw) {
  const [sec, a, b] = path.split(".");
  const s = sections().find((x) => x.key === sec);
  if (!s) return;
  if (s.type === "fields") {
    state.draft[sec] = { ...(state.draft[sec] || {}), [a]: raw };
  } else if (s.type === "table") {
    const rows = [...(state.draft[sec] || [])];
    const i = Number(a);
    while (rows.length <= i) rows.push({});
    rows[i] = { ...rows[i], [b]: raw };
    state.draft[sec] = rows;
    const total = document.querySelector(`[data-total="${sec}.${b}"]`);
    if (total) total.textContent = sumCol(rows, b);
  } else {
    state.draft[sec] = { ...(state.draft[sec] || {}), [a]: { ...(state.draft[sec]?.[a] || {}), [b]: raw } };
  }
  scheduleSave();
}

// ---------- saving ----------
let saveTimer = null;
function scheduleSave() {
  state.save.pending = true;
  state.save.error = "";
  showSaveState();
  clearTimeout(saveTimer);
  saveTimer = setTimeout(saveNow, 1200);
}
async function saveNow() {
  clearTimeout(saveTimer);
  if (!state.save.pending || state.save.saving) return;
  state.save.saving = true;
  state.save.pending = false;
  showSaveState();
  const date = state.date;
  try {
    const { units, ...d } = await api(`/api/my/diaries/${date}`, { method: "PUT", body: JSON.stringify({ data: state.draft }) });
    if (date === state.date) state.mine.diary = d;
    if (units) addUnits(units);
    state.save.savedAt = new Date();
  } catch (err) {
    state.save.error = err.message;
    state.save.pending = true; // try again on the next change / before leaving
  }
  state.save.saving = false;
  showSaveState();
  if (state.save.pending && !state.save.error) saveNow();
}
// A newly typed unit is saved for everyone: add it to every Unit drop-down on the page straight away
function addUnits(units) {
  state.config.units = units;
  document.querySelectorAll("[data-unit-select]").forEach((sel) => {
    const have = new Set([...sel.options].map((o) => o.value.toLowerCase()));
    const other = sel.querySelector('option[value="__new"]');
    for (const u of units) if (!have.has(u.toLowerCase())) sel.insertBefore(new Option(u, u), other);
  });
}

function showSaveState() {
  const el = $("#save-state");
  if (!el) return;
  const s = state.save;
  el.className = `save-state ${s.error ? "bad" : ""}`;
  el.textContent = s.error ? `Not saved: ${s.error}` : s.saving || s.pending ? "Saving…" : s.savedAt ? `Saved ${fmtTime(s.savedAt)}` : state.mine?.diary ? "Saved" : "Not started";
}
// Before switching day/tab or closing: make sure the last changes are saved.
async function flushSave() { if (state.save.pending) await saveNow(); }
addEventListener("beforeunload", (e) => { if (state.save.pending || state.save.saving) { saveNow(); e.preventDefault(); } });

// ---------- My diary tab ----------
async function loadMine() {
  state.date ||= state.config.today || todayISO();
  state.mine = await api(`/api/my/diaries/${state.date}`);
  state.draft = structuredClone(state.mine.diary?.data || {});
  state.save = { pending: false, saving: false, error: "", savedAt: null };
}

function myDiaryHtml() {
  if (!state.me) {
    return `<section class="card welcome"><h2>${esc(form().title || "Daily Diary")}</h2>
      <p class="readonly-note">Fill in the day's diary on your phone instead of on paper: plant, personnel, materials delivered, SHE and work in progress. Then sign it off.</p>
      <div class="row left"><button class="btn" data-action="login">Log in</button>
      ${layout().allow_signup === false ? "" : `<button class="btn secondary" data-action="signup">Create an account</button>`}</div></section>`;
  }
  const d = state.mine?.diary, locked = d && d.status !== "draft", today = state.config.today || todayISO();
  const head = `<section class="card diary-head">
    <div class="card-head wrap">
      <div><h2>${esc(form().title || "Daily Diary")}</h2><p class="readonly-note">${esc(fmtDate(state.date))}${state.date === today ? " · today" : ""}</p></div>
      <div class="head-actions">
        <button class="btn small secondary" data-action="day" data-step="-1" aria-label="Previous day">‹</button>
        <input type="date" id="diary-date" value="${state.date}" max="${today}" aria-label="Diary date">
        <button class="btn small secondary" data-action="day" data-step="1" aria-label="Next day" ${state.date >= today ? "disabled" : ""}>›</button>
      </div>
    </div>
    <div class="status-line">${d ? statusBadge(d.status) : `<span class="badge">Not started</span>`}
      ${locked ? `<span class="readonly-note">Submitted ${esc(fmtShort(d.submitted_at))}. It's locked; an admin can reopen it.</span>`
        : `<span id="save-state" class="save-state"></span>`}
    </div>
    ${!locked && state.mine?.previous && !Object.keys(state.draft).length
      ? `<div class="copy-banner"><span>Start from your diary of <strong>${esc(fmtShort(state.mine.previous.date))}</strong>? Copies ${sections().filter((s) => s.copy_forward).map((s) => esc(s.title.toLowerCase())).join(", ")}.</span>
         <button class="btn small" data-action="copy-previous">Copy</button></div>` : ""}
  </section>`;
  if (locked) {
    return `${head}<section class="card">${diaryView(d)}<div class="row">${exportButton("mine", "")}</div></section>`;
  }
  return `${head}${sections().map(sectionForm).join("")}
    <section class="card signoff">
      <p class="signoff-text">The above is accepted as an accurate record of the events on site for this day.</p>
      <p class="readonly-note">Submitting signs the diary off as <strong>${esc(state.me.name)}</strong> and locks it. Your changes are saved automatically until then.</p>
      <p class="error" id="submit-error"></p>
      <div class="row">${exportButton("mine", "")}
        <button class="btn" data-action="submit">Submit diary</button></div>
    </section>${datalistHtml()}`;
}

async function changeDay(date) {
  const today = state.config.today || todayISO();
  if (!date || date > today) return;
  await flushSave();
  state.date = date;
  await refresh();
}

function copyPrevious() {
  const prev = state.mine?.previous?.data || {};
  for (const s of sections()) if (s.copy_forward && prev[s.key] != null) state.draft[s.key] = structuredClone(prev[s.key]);
  // Plant: copied as "working" unknown, so it's confirmed for today
  if (Array.isArray(state.draft.plant)) state.draft.plant = state.draft.plant.map(({ working, ...r }) => r);
  render();
  scheduleSave();
  toast("Copied. Check and update anything that changed today.");
}

async function submitDiary() {
  await flushSave();
  if (state.save.error) return ($("#submit-error").textContent = state.save.error);
  if (!state.mine?.diary) return ($("#submit-error").textContent = "Fill in the diary first.");
  if (!(await confirmDialog("Submit this diary?", `You're signing it off as an accurate record of ${fmtDate(state.date)}. It will be locked after this.`, { yes: "Submit" }))) return;
  try {
    state.mine.diary = await api(`/api/diaries/${state.mine.diary.id}/submit`, { method: "POST" });
    toast("Diary submitted");
    render();
  } catch (err) {
    $("#submit-error").textContent = err.message;
  }
}

// ---------- a diary, read-only (also what's printed): laid out like the paper form ----------
function cellValue(col, v) {
  if (v == null || v === "") return "";
  return esc(v) + (col.unit && (col.type === "number" || col.type === "integer") ? ` ${esc(col.unit)}` : "");
}
function diaryView(d, { print = false } = {}) {
  const data = d.data || {}, f = form();
  const fieldsSec = (s) => `<div class="dv-fields">${s.fields.map((x) => `<div class="${x.type === "comment" ? "wide" : ""}"><span class="dv-label">${esc(x.label)}</span>
      <span class="dv-value ${x.type === "comment" ? "note" : ""}">${cellValue(x, data[s.key]?.[x.key]) || "—"}</span></div>`).join("")}</div>`;
  const tableSec = (s) => {
    const rows = data[s.key] || [];
    const blank = print ? Math.max(0, (s.min_rows || 0) - rows.length) : 0;
    if (!rows.length && !print) return `<p class="readonly-note">None recorded.</p>`;
    const totals = s.columns.filter((c) => c.total);
    return `<div class="table-wrap"><table class="dv-table ${print ? "" : "stack"}">
      <thead><tr>${s.numbered ? "<th>#</th>" : ""}${s.columns.map((c) => `<th>${esc(c.label)}</th>`).join("")}</tr></thead>
      <tbody>${rows.map((r, i) => `<tr>${s.numbered ? `<td data-label="#">${i + 1}.</td>` : ""}${s.columns.map((c) => `<td data-label="${esc(c.label)}">${cellValue(c, r[c.key])}</td>`).join("")}</tr>`).join("")}
      ${Array.from({ length: blank }, (_, i) => `<tr class="blank">${s.numbered ? `<td>${rows.length + i + 1}.</td>` : ""}${s.columns.map(() => "<td>&nbsp;</td>").join("")}</tr>`).join("")}</tbody>
      ${totals.length && rows.length ? `<tfoot><tr>${s.numbered ? "<td></td>" : ""}${s.columns.map((c, i) => `<td data-label="${c.total ? `Total ${esc(c.label)}` : ""}">${c.total ? `<strong>${sumCol(rows, c.key)}</strong>` : i === 0 ? "<strong>Total</strong>" : ""}</td>`).join("")}</tr></tfoot>` : ""}
    </table></div>`;
  };
  const fixedSec = (s) => `<div class="table-wrap"><table class="dv-table ${print ? "" : "stack"}">
      <thead><tr><th>${esc(s.title)}</th>${s.columns.map((c) => `<th>${esc(c.label)}</th>`).join("")}</tr></thead>
      <tbody>${s.rows.map((r) => `<tr><td data-label="${esc(s.title)}"><strong>${esc(r.label)}</strong></td>${s.columns.map((c) => `<td data-label="${esc(c.label)}">${cellValue(c, data[s.key]?.[r.key]?.[c.key])}</td>`).join("")}</tr>`).join("")}</tbody>
    </table></div>`;
  const body = sections().map((s) => `<div class="dv-section"><h3>${esc(s.title)}</h3>${s.type === "fields" ? fieldsSec(s) : s.type === "table" ? tableSec(s) : fixedSec(s)}</div>`).join("");
  return `<div class="diary-view">
    <div class="dv-top">
      <div><div class="dv-title">${esc(f.title || "Daily Diary")}</div><div class="dv-sub">${esc(userName(d.user_id))} · ${esc(fmtDate(d.date))}</div></div>
      <div class="dv-doc">${f.doc_no ? `Doc. No: ${esc(f.doc_no)}<br>` : ""}${f.rev_no ? `Rev. No: ${esc(f.rev_no)}` : ""}${f.rev_date ? ` · ${esc(f.rev_date)}` : ""}</div>
    </div>
    ${body}
    <div class="dv-signoff">
      <p class="signoff-text">The above is accepted as an accurate record of the events on site for this day:</p>
      ${print ? signatureBoxes(d) : `<div class="dv-signs">
        <div><span class="dv-label">Construction Manager</span><span class="dv-value">${d.submitted_at ? esc(userName(d.user_id)) : ""}</span></div>
        <div><span class="dv-label">Date</span><span class="dv-value">${esc(fmtShort(d.submitted_at))}</span></div>
      </div>
      ${d.status === "draft" ? `<p class="readonly-note">Draft: not yet signed off.</p>` : ""}`}
    </div>
  </div>`;
}

// Printed / PDF only: room for wet signatures and dates, for the user (Construction Manager) and the client.
// The user's name is filled in once the diary is submitted; everything else is left blank to sign by hand.
function signatureBoxes(d) {
  const box = (title, name) => `<div class="sig-box">
      <div class="sig-title">${title}</div>
      <div class="sig-line"><span class="dv-label">Name</span><span class="sig-fill">${name ? esc(name) : ""}</span></div>
      <div class="sig-line sig-sign"><span class="dv-label">Signature</span><span class="sig-fill"></span></div>
      <div class="sig-line"><span class="dv-label">Date</span><span class="sig-fill"></span></div>
    </div>`;
  return `<div class="sig-boxes">${box("Construction Manager", d.submitted_at ? userName(d.user_id) : "")}${box("Client", "")}</div>
    ${d.status === "draft" ? `<p class="readonly-note">Draft: not yet submitted in the app.</p>` : ""}`;
}

// One button, two choices: PDF (the browser's print → Save as PDF) or an Excel file
const exportButton = (which, size = "small") => `<button type="button" class="btn ${size} secondary menu-button" data-action="export-menu" data-which="${which}"
  aria-haspopup="menu" aria-expanded="false">Print / Export ▾</button>`;

let menuAnchor = null;
function openExportMenu(anchor) {
  closeMenu();
  const menu = document.createElement("div");
  menu.className = "menu";
  menu.setAttribute("role", "menu");
  menu.innerHTML = `<button type="button" role="menuitem" class="menu-item" data-action="export-pdf" data-which="${anchor.dataset.which}">📄 Print / Save as PDF</button>
    <button type="button" role="menuitem" class="menu-item" data-action="export-excel" data-which="${anchor.dataset.which}">📊 Download Excel (.xlsx)</button>`;
  document.body.appendChild(menu);
  const r = anchor.getBoundingClientRect(), w = menu.offsetWidth, h = menu.offsetHeight;
  menu.style.left = `${Math.max(8, Math.min(r.right - w, innerWidth - w - 8))}px`;
  menu.style.top = `${r.bottom + 6 + h > innerHeight - 8 ? Math.max(8, r.top - h - 6) : r.bottom + 6}px`;
  anchor.setAttribute("aria-expanded", "true");
  menuAnchor = anchor;
  menu.querySelector(".menu-item").focus();
}
function closeMenu() {
  document.querySelector(".menu")?.remove();
  menuAnchor?.setAttribute("aria-expanded", "false");
  menuAnchor = null;
}
addEventListener("keydown", (e) => { if (e.key === "Escape") closeMenu(); });
addEventListener("resize", () => closeMenu());

// The diary a Print / Export button belongs to: the one being filled in, or the one opened from the list
function diaryFor(which) {
  if (which === "view") return state.viewing;
  return state.mine?.diary ? { ...state.mine.diary, data: state.draft } : { user_id: state.me.id, date: state.date, data: state.draft, status: "draft" };
}

async function downloadExcel(which) {
  if (which === "mine") await flushSave();
  const d = which === "view" ? state.viewing : state.mine?.diary;
  if (!d?.id) return toast("Fill in the diary first");
  try {
    const res = await fetch(`/api/diaries/${d.id}/export`, { headers: { Authorization: `Bearer ${state.token}` } });
    if (!res.ok) throw new Error((await res.json().catch(() => ({})))?.detail || `Error ${res.status}`);
    const name = /filename="([^"]+)"/.exec(res.headers.get("content-disposition") || "")?.[1] || `Daily Diary - ${d.date}.xlsx`;
    const url = URL.createObjectURL(await res.blob());
    const a = Object.assign(document.createElement("a"), { href: url, download: name });
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
    toast("Excel file downloaded");
  } catch (err) { toast(err.message); }
}

function printDiary(d) {
  $("#print-area").innerHTML = diaryView(d, { print: true });
  window.print();
}

// ---------- Diaries tab ----------
async function loadDiaries() {
  const p = new URLSearchParams(Object.entries(state.filter).filter(([, v]) => v));
  state.diaries = await api(`/api/diaries${p.toString() ? `?${p}` : ""}`);
  if (isAdmin() && !state.adminUsers.length) state.adminUsers = await api("/api/admin/users");
}

function diariesHtml() {
  if (state.viewing) return viewingHtml();
  const f = state.filter;
  const opt = (v, label, cur) => `<option value="${esc(v)}" ${String(v) === String(cur) ? "selected" : ""}>${esc(label)}</option>`;
  const rows = state.diaries.map((d) => `<tr class="clickable" data-open="${d.id}">
      <td data-label="Date">${esc(fmtShort(d.date))}</td>
      ${isAdmin() ? `<td data-label="By">${esc(userName(d.user_id))}</td>` : ""}
      <td data-label="Contract">${esc(d.contract || "—")}${d.contract_no ? ` <span class="readonly-note">(${esc(d.contract_no)})</span>` : ""}</td>
      <td data-label="Job code">${esc(d.job_code || "—")}</td>
      <td data-label="Plant" class="num">${d.plant}</td>
      <td data-label="People" class="num">${d.people}</td>
      <td data-label="Activities" class="num">${d.activities}</td>
      <td data-label="SHE" class="num">${d.she_events ? `<span class="badge bad">${d.she_events}</span>` : "0"}</td>
      <td data-label="Status">${statusBadge(d.status)}</td>
      <td class="actions"><button class="btn small secondary" data-open="${d.id}">Open</button></td>
    </tr>`).join("");
  return `<section class="card">
    <div class="card-head wrap"><h2>${isAdmin() ? "All diaries" : "My diaries"}</h2><span class="readonly-note">${state.diaries.length} diar${state.diaries.length === 1 ? "y" : "ies"}</span></div>
    <div class="filters">
      ${isAdmin() ? `<label>By <select data-filter="user_id">${opt("", "Everyone", f.user_id)}${state.users.map((u) => opt(u.id, u.name, f.user_id)).join("")}</select></label>` : ""}
      <label>From <input type="date" data-filter="from" value="${esc(f.from)}"></label>
      <label>To <input type="date" data-filter="to" value="${esc(f.to)}"></label>
      <label>Status <select data-filter="status">${opt("", "Any", f.status)}${Object.entries(STATUS).map(([k, [l]]) => opt(k, l, f.status)).join("")}</select></label>
    </div>
    ${rows ? `<div class="table-wrap"><table class="stack"><thead><tr><th>Date</th>${isAdmin() ? "<th>By</th>" : ""}<th>Contract</th><th>Job code</th><th class="num">Plant</th><th class="num">People</th><th class="num">Activities</th><th class="num">SHE</th><th>Status</th><th></th></tr></thead><tbody>${rows}</tbody></table></div>`
      : `<p class="empty">No diaries${Object.values(f).some(Boolean) ? " match these filters" : " yet"}.</p>`}
  </section>`;
}

function viewingHtml() {
  const d = state.viewing;
  const admin = isAdmin();
  return `<section class="card">
    <div class="card-head wrap"><button class="btn small secondary" data-action="back">‹ Back</button>
      <div class="head-actions">${statusBadge(d.status)}
        ${exportButton("view")}
        ${admin && d.status !== "draft" ? `<button class="btn small secondary" data-action="reopen">Reopen</button>` : ""}
        ${admin ? `<button class="btn small danger" data-action="delete-diary">Delete</button>` : ""}
      </div></div>
    ${diaryView(d)}
  </section>`;
}

async function openDiary(id) {
  try {
    state.viewing = await api(`/api/diaries/${id}`);
    render();
    scrollTo({ top: 0 });
  } catch (err) { toast(err.message); }
}

async function diaryAction(kind) {
  const d = state.viewing;
  if (kind === "reopen") {
    if (!(await confirmDialog("Reopen this diary?", `${userName(d.user_id)} can then change it and submit it again. Their sign-off is removed.`, { yes: "Reopen" }))) return;
    state.viewing = await api(`/api/diaries/${d.id}/reopen`, { method: "POST" });
    toast("Diary reopened");
  } else if (kind === "delete-diary") {
    if (!(await confirmDialog("Delete this diary?", `${userName(d.user_id)}, ${fmtDate(d.date)}. This cannot be undone.`, { danger: true, yes: "Delete" }))) return;
    await api(`/api/diaries/${d.id}`, { method: "DELETE" });
    state.viewing = null;
    toast("Diary deleted");
  }
  await refresh();
}

// ---------- Manage users (admins) ----------
function adminHtml() {
  const waiting = state.adminUsers.filter((u) => u.active && !u.approved);
  const pending = waiting.length ? `<section class="card pending-card">
    <h2>Waiting for approval <span class="tab-count">${waiting.length}</span></h2>
    <p class="readonly-note">These people created an account. They can't see anything until you approve them.</p>
    <ul class="pending-list">${waiting.map((u) => `<li><strong>${esc(u.name)}</strong>
      <span class="row"><button class="btn small" data-action="approve-user" data-id="${u.id}">Approve</button>
      <button class="btn small danger" data-action="reject-user" data-id="${u.id}">Reject</button></span></li>`).join("")}</ul>
  </section>` : "";
  const rows = state.adminUsers.filter((u) => u.approved || !u.active).map((u) => `<tr class="${u.active ? "" : "removed"}">
      <td data-label="Name">${esc(u.name)}${u.id === state.me.id ? ' <span class="readonly-note">(you)</span>' : ""}</td>
      <td data-label="Role">${u.is_admin ? '<span class="badge admin">Admin</span>' : '<span class="badge">User</span>'}</td>
      <td data-label="Diaries" class="num">${u.diaries}</td>
      <td data-label="Status">${u.active ? "Active" : "Removed"}</td>
      <td class="actions">${u.active
        ? `<button class="btn small secondary" data-action="reset-pin" data-id="${u.id}">Reset PIN</button>
           ${u.id === state.me.id ? "" : `<button class="btn small secondary" data-action="toggle-admin" data-id="${u.id}">${u.is_admin ? "Remove admin" : "Make admin"}</button>
           <button class="btn small danger" data-action="remove-user" data-id="${u.id}">Remove</button>`}`
        : `<button class="btn small secondary" data-action="restore-user" data-id="${u.id}">Restore</button>`}</td>
    </tr>`).join("");
  return `${pending}<section class="card">
    <div class="card-head"><h2>Users</h2><button class="btn small" data-action="add-user">+ Add user</button></div>
    <div class="table-wrap"><table class="stack"><thead><tr><th>Name</th><th>Role</th><th class="num">Diaries</th><th>Status</th><th></th></tr></thead>
      <tbody>${rows || '<tr><td colspan="5" class="empty">No users.</td></tr>'}</tbody></table></div>
    <p class="readonly-note">Admins see everyone's diaries and can reopen a submitted diary so it can be corrected. <strong>Remove</strong> blocks a user's login but keeps their diaries.</p>
  </section>`;
}

async function userAction(kind, id) {
  const u = state.adminUsers.find((x) => x.id === id);
  try {
    if (kind === "remove-user") {
      if (!(await confirmDialog(`Remove ${u.name}?`, "They won't be able to log in. Their diaries are kept and you can restore them.", { danger: true, yes: "Remove" }))) return;
      await api(`/api/admin/users/${id}`, { method: "DELETE" });
    } else if (kind === "restore-user") {
      await api(`/api/admin/users/${id}/restore`, { method: "POST" });
    } else if (kind === "approve-user") {
      await api(`/api/admin/users/${id}/approve`, { method: "POST" });
      toast(`${u.name} approved. They can log in now.`);
    } else if (kind === "reject-user") {
      if (!(await confirmDialog(`Reject ${u.name}'s account?`, "The account is deleted. They can sign up again if it was a mistake.", { danger: true, yes: "Reject" }))) return;
      await api(`/api/admin/users/${id}/reject`, { method: "DELETE" });
      toast(`Rejected ${u.name}`);
    } else if (kind === "toggle-admin") {
      await api(`/api/admin/users/${id}/admin`, { method: "PUT", body: JSON.stringify({ is_admin: !u.is_admin }) });
    }
    state.adminUsers = [];
    await refresh();
  } catch (err) { toast(err.message); }
}

let pinUserId = null;
function openResetPin(id) {
  pinUserId = id;
  $("#pin-form").reset();
  $("#pin-title").textContent = `Reset PIN for ${state.adminUsers.find((u) => u.id === id)?.name ?? "user"}`;
  $("#pin-error").textContent = "";
  $("#pin-dialog").showModal();
  $("#pin-new").focus();
}
async function submitResetPin(e) {
  e.preventDefault();
  const pin = $("#pin-new").value;
  if (!/^\d{4,12}$/.test(pin)) return ($("#pin-error").textContent = "PIN must be 4–12 digits.");
  if (pin !== $("#pin-new2").value) return ($("#pin-error").textContent = "The PINs don't match.");
  try {
    await api(`/api/admin/users/${pinUserId}/pin`, { method: "PUT", body: JSON.stringify({ pin }) });
    $("#pin-dialog").close();
    toast("PIN updated");
  } catch (err) { $("#pin-error").textContent = err.message; }
}

// ---------- login / sign-up ----------
function openLogin() {
  $("#signup-dialog").close();
  $("#login-switch").hidden = layout().allow_signup === false;
  const name = $("#login-user");
  name.value = localStorage.getItem("lastName") || "";
  $("#login-pin").value = "";
  $("#login-error").textContent = "";
  $("#login-dialog").showModal();
  (name.value ? $("#login-pin") : name).focus();
}
async function submitLogin(e) {
  e.preventDefault();
  try {
    signIn(await api("/api/login", { method: "POST", body: JSON.stringify({ name: $("#login-user").value.trim(), pin: $("#login-pin").value }) }));
    $("#login-dialog").close();
  } catch (err) { $("#login-error").textContent = err.message; }
}
async function signIn(res) {
  state.token = res.token;
  state.me = res.user;
  signupNotice = "";
  localStorage.setItem("token", res.token);
  localStorage.setItem("me", JSON.stringify(res.user));
  localStorage.setItem("lastName", res.user.name);
  try { await loadConfig(); } catch (err) { toast(err.message); } // the full form, now that we're logged in
  const waiting = res.pending_approvals || 0;
  toast(waiting ? `Welcome, ${res.user.name}. ${waiting} ${waiting === 1 ? "person is" : "people are"} waiting for approval (Manage users).`
    : `Welcome, ${res.user.name}`);
  selectTab("diary");
}

let signupByAdmin = false;
function openSignup({ byAdmin = false } = {}) {
  signupByAdmin = byAdmin;
  $("#login-dialog").close();
  $("#signup-form").reset();
  $("#signup-title").textContent = byAdmin ? "Add user" : "Create account";
  $("#signup-submit").textContent = byAdmin ? "Add user" : "Create account";
  $("#signup-admin-row").hidden = !byAdmin;
  $("#signup-switch").hidden = byAdmin;
  $("#signup-error").textContent = "";
  $("#signup-dialog").showModal();
  $("#signup-name").focus();
}
async function submitSignup(e) {
  e.preventDefault();
  const name = $("#signup-name").value.trim(), pin = $("#signup-pin").value;
  const err = (m) => ($("#signup-error").textContent = m);
  if (!name) return err("Please enter a name.");
  if (!/^\d{4,12}$/.test(pin)) return err("PIN must be 4–12 digits.");
  if (pin !== $("#signup-pin2").value) return err("The PINs don't match.");
  try {
    if (signupByAdmin) {
      await api("/api/admin/users", { method: "POST", body: JSON.stringify({ name, pin, is_admin: $("#signup-admin").checked }) });
      $("#signup-dialog").close();
      toast(`Added ${name}`);
      state.adminUsers = [];
      await refresh();
    } else {
      const res = await api("/api/signup", { method: "POST", body: JSON.stringify({ name, pin }) });
      $("#signup-dialog").close();
      if (res.token) return signIn(res); // the very first account: the admin, approved straight away
      localStorage.setItem("lastName", res.name);
      signupNotice = res.message; // stays signed out until an admin approves
      render();
      toast(res.message);
    }
  } catch (e2) { err(e2.message); }
}

async function logout(announce = true) {
  if (!state.token && !announce) return; // already signed out
  if (state.token) await flushSave().catch(() => {}); // don't lose the last few seconds of typing
  state.token = state.me = null;
  localStorage.removeItem("token");
  localStorage.removeItem("me");
  // Forget everything that was loaded, so nothing stays on the page
  Object.assign(state, { users: [], mine: null, viewing: null, draft: {}, diaries: [], adminUsers: [], activeTab: "diary",
    save: { pending: false, saving: false, error: "", savedAt: null } });
  document.querySelectorAll("dialog[open]").forEach((d) => d.close());
  try { await loadConfig(); } catch { /* keep the old title/theme */ }
  render();
  if (announce) toast("Logged out");
  else openLogin();
}

// ---------- loading & rendering ----------
async function loadData() {
  if (!state.token) return; // signed out: nothing is loaded (the server refuses anyway)
  state.users = await api("/api/users");
  if (state.activeTab === "admin" && !isAdmin()) state.activeTab = "diary";
  if (state.activeTab === "diary") await loadMine();
  else if (state.activeTab === "diaries") await loadDiaries();
  else if (state.activeTab === "admin") state.adminUsers = await api("/api/admin/users");
}

// Signed out: only the top bar (theme, install, log in) and a sign-in card. No tabs, no form, no data.
let signupNotice = ""; // "Account created; waiting for approval" after someone signs up
function renderSignedOut() {
  renderHeader();
  $("#tabs").innerHTML = "";
  $("#content").innerHTML = `<section class="card signin-card">
      <h2>Sign in</h2>
      <p class="readonly-note">Log in with your name and PIN to fill in or see diaries.</p>
      ${signupNotice ? `<p class="signin-notice">${esc(signupNotice)}</p>` : ""}
      <div class="row"><button class="btn" data-action="login">Log in</button>
        ${layout().allow_signup === false ? "" : '<button class="btn secondary" data-action="signup">Create an account</button>'}</div>
    </section>`;
}

function render() {
  if (!state.token) return renderSignedOut();
  renderHeader();
  renderTabs();
  const html = state.activeTab === "diaries" ? diariesHtml() : state.activeTab === "admin" ? adminHtml() : myDiaryHtml();
  $("#content").innerHTML = html;
  showSaveState();
}

async function refresh() {
  try {
    await loadData();
    render();
  } catch (err) { toast(err.message); }
}

async function selectTab(tab) {
  await flushSave();
  state.activeTab = tab;
  state.viewing = null;
  localStorage.setItem("activeTab", tab);
  refresh();
}

// ---------- events ----------
document.addEventListener("input", (e) => {
  if (e.target.matches?.("[data-unit-select]") && e.target.value === "__new") { // show the box to type a new unit
    const box = e.target.parentElement.querySelector("[data-unit-new]");
    box.hidden = false;
    box.value = "";
    box.focus();
    return;
  }
  if (e.target.matches?.("[data-unit-select]")) e.target.parentElement.querySelector("[data-unit-new]").hidden = true;
  const path = e.target.dataset?.path;
  if (path) return setPath(path, e.target.value);
  const key = e.target.dataset?.filter;
  if (key) {
    state.filter[key] = e.target.value;
    loadDiaries().then(render).catch((err) => toast(err.message));
  }
});
document.addEventListener("change", (e) => {
  if (e.target.id === "diary-date") changeDay(e.target.value);
});

document.addEventListener("click", (e) => {
  if (!e.target.closest(".menu, [data-action=export-menu]") || e.target.closest(".menu-item")) closeMenu();
  const tab = e.target.closest(".tab[data-tab]");
  if (tab) return selectTab(tab.dataset.tab);
  const open = e.target.closest("[data-open]");
  if (open) return openDiary(Number(open.dataset.open));
  const btn = e.target.closest("[data-action]");
  if (!btn) return;
  const id = Number(btn.dataset.id);
  ({
    refresh: () => refresh(),
    login: openLogin,
    logout: () => flushSave().then(() => logout()),
    signup: () => openSignup(),
    "toggle-theme": () => { localStorage.setItem("themeMode", themeMode() === "dark" ? "light" : "dark"); applyTheme(); renderHeader(); },
    "install-app": installApp,
    day: () => changeDay(addDays(state.date, Number(btn.dataset.step))),
    "copy-previous": copyPrevious,
    "add-row": () => {
      const sec = btn.dataset.sec, s = sections().find((x) => x.key === sec);
      const rows = [...(state.draft[sec] || [])];
      while (rows.length < Math.max(s.min_rows || 1, rows.length)) rows.push({});
      rows.push({});
      state.draft[sec] = rows;
      render();
      document.querySelectorAll(`[data-section="${sec}"] .ft-row`)[rows.length - 1]?.querySelector("input, select")?.focus();
    },
    "remove-row": () => {
      const sec = btn.dataset.sec, rows = [...(state.draft[sec] || [])];
      rows.splice(Number(btn.dataset.row), 1);
      state.draft[sec] = rows;
      render();
      scheduleSave();
    },
    submit: submitDiary,
    "export-menu": () => (menuAnchor === btn ? closeMenu() : openExportMenu(btn)),
    "export-pdf": () => printDiary(diaryFor(btn.dataset.which)),
    "export-excel": () => downloadExcel(btn.dataset.which),
    "share-app": shareApp,
    back: () => { state.viewing = null; refresh(); },
    reopen: () => diaryAction("reopen").catch((err) => toast(err.message)),
    "delete-diary": () => diaryAction("delete-diary").catch((err) => toast(err.message)),
    "add-user": () => openSignup({ byAdmin: true }),
    "reset-pin": () => openResetPin(id),
    "toggle-admin": () => userAction("toggle-admin", id),
    "remove-user": () => userAction("remove-user", id),
    "restore-user": () => userAction("restore-user", id),
    "approve-user": () => userAction("approve-user", id),
    "reject-user": () => userAction("reject-user", id),
  })[btn.dataset.action]?.();
});

$("#login-form").addEventListener("submit", submitLogin);
$("#login-cancel").addEventListener("click", () => $("#login-dialog").close());
$("#signup-form").addEventListener("submit", submitSignup);
$("#signup-cancel").addEventListener("click", () => $("#signup-dialog").close());
$("#pin-form").addEventListener("submit", submitResetPin);
$("#pin-cancel").addEventListener("click", () => $("#pin-dialog").close());

async function loadConfig() {
  state.config = await api("/api/config");
  document.title = layout().app_title || "Daily Diary";
  showLinkedApp();
  applyTheme();
}

// ---------- start ----------
(async function init() {
  if ("serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js").catch(() => {});
  try {
    await loadConfig();
    if (state.token && state.config.signed_out) { // the saved login has expired or the account was removed
      await logout(false);
    } else if (state.token) {
      await refresh();
    } else {
      render();
      openLogin();
    }
  } catch (err) {
    $("#content").innerHTML = `<p class="error">Could not reach the server: ${esc(err.message)}</p>`;
  }
  // The Diaries list keeps itself up to date (new and submitted diaries)
  setInterval(() => {
    if (!document.hidden && state.me && state.activeTab === "diaries" && !state.viewing) loadDiaries().then(render).catch(() => {});
  }, (layout()?.refresh_seconds || 30) * 1000);
})();
