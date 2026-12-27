(function () {
  "use strict";
  const H = window.Hilal, app = document.getElementById("app"), dlg = document.getElementById("dlg");
  const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const now = new Date();
  const today = new Date(now - now.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
  const next = H.nextRamadan(today);
  const q = new URLSearchParams(location.search);
  let lang = q.get("lang") || (() => { try { return localStorage.getItem("hilal-lang"); } catch { return null; } })() || (navigator.language || "").slice(0, 2);
  if (lang !== "ar") lang = "en";
  const keepLang = () => { try { localStorage.setItem("hilal-lang", lang); } catch { /* private mode */ } };
  if (q.get("lang")) keepLang();
  const defaults = () => ({ when: "after", days: 3, minutes: 60, start: next.start, length: next.length, ten: true, gap: null, place: null });
  const S = {
    view: "home", sample: false, signedIn: false, data: null, log: null, plan: null, tab: "fast", pick: null, edits: {}, saved: {}, folder: null, busy: null, err: null, msg: null, next: null, touched: false,
    o: defaults()
  };
  const MAX_GAP = 300, MOVE = 2;                      // latest session after iftar; days the first fast can be moved
  // The plan survives a refresh and a new sign-in in this tab. The sample has its own record, so it never hides what was saved.
  const KEY = sample => sample ? "hilal-sample-1" : "hilal-plan-1", isObj = x => !!x && typeof x === "object" && !Array.isArray(x);
  const store = (sample, v) => { try { v === null ? sessionStorage.removeItem(KEY(sample)) : sessionStorage.setItem(KEY(sample), JSON.stringify(v)); } catch { /* storage off */ } };
  function stored(sample) {
    try {
      const v = JSON.parse(sessionStorage.getItem(KEY(sample)));
      return isObj(v) && isObj(v.o) && Math.abs(H.parse(v.o.start) - H.parse(next.start)) <= MOVE * 864e5 && ["before", "after", "late"].includes(v.o.when) && isObj(v.saved) && isObj(v.edits)
        && Array.isArray(v.ids) && ["fast", "ten", "back"].includes(v.tab) ? v : null;
    } catch { return null; }
  }
  const chosenUnit = () => { try { return localStorage.getItem("hilal-unit"); } catch { return null; } }, localUnit = navigator.language === "en-US" ? "lb" : "kg";
  let unit = chosenUnit() || localUnit;
  const T = () => window.HilalText[lang];
  const loc = () => lang === "ar" ? "ar-EG-u-nu-latn" : "en-GB";
  const date = (d, o) => new Intl.DateTimeFormat(loc(), { timeZone: "UTC", ...o }).format(H.parse(d));
  const clock = t => new Intl.DateTimeFormat(loc(), { hour: "numeric", minute: "2-digit", timeZone: S.o.place.tz }).format(t);

  // Moon for a day of the lunar month, drawn as it is lit in the northern sky.
  function moon(day, colour, i = 0) {
    const p = (day - 0.3) / 29.53, r = 15, k = Math.cos(2 * Math.PI * p), waxing = p < 0.5;
    const rx = Math.abs(k) * r, outer = waxing ? 1 : 0, inner = (waxing ? k > 0 : k <= 0) ? 0 : 1;
    const inn = waxing ? inner : (k > 0 ? 1 : 0);
    return `<svg viewBox="0 0 34 34" aria-hidden="true" style="--i:${i}"><circle cx="17" cy="17" r="15" fill="#262c4f"/><path fill="${colour}" d="M17 2A15 15 0 0 ${outer} 17 32A${rx.toFixed(2)} 15 0 0 ${inn} 17 2z"/></svg>`;
  }

  async function api(path, body) {
    let r;
    try {
      r = await fetch("/api/" + path, body === undefined ? {} : { method: "POST", keepalive: path === "logout", headers: { "Content-Type": "application/json", "X-Hilal": "1" }, body: JSON.stringify(body) });
    } catch { throw new Error("other"); }
    const d = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(d.error || "other");
    return d;
  }

  function use(data, sample) {
    S.data = data; S.sample = sample; S.edits = {}; S.saved = {}; S.folder = null; S.pick = S.next = S.msg = null; S.tab = "fast";
    S.log = H.readLog(data, today);
    unit = chosenUnit() || (!sample && H.unitOf(data)) || localUnit;   // the unit the lifter logs in, unless they picked one here
    const days = Math.min(3, S.log.perWeek), mine = stored(sample), old = mine || stored(false) || stored(true);
    if (old) {                                        // the same tab before a refresh or a new sign-in
      S.o = { ...S.o, ...old.o }; S.touched = old.touched;
      if (mine && !sample && old.ids.some(id => ids().includes(id))) {      // and the same account
        S.saved = old.saved; S.folder = old.folder; S.tab = old.tab;
        if (old.shape === shape()) S.edits = old.edits;
      }
    }
    if (!S.touched) S.o.days = days;
    if (sample && !S.o.place) S.o.place = samplePlace();
    if (!sample && S.o.place && S.o.place.auto) S.o.place = null;      // a guessed city is fine for a sample, not for a real fast
    S.view = "plan";
  }
  const ids = () => S.log.sources.map(s => s.id);
  const shape = () => JSON.stringify(S.log.sources.map(s => [s.id, s.exercises.map(e => [e.exercise_template_id, e.sets.length])]));
  const keep = () => store(S.sample, { o: S.o, touched: S.touched, edits: S.edits, saved: S.saved, folder: S.folder, tab: S.tab, ids: ids(), shape: shape() });

  function samplePlace() {
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone, name = tz.split("/").pop().replace(/_/g, " ");
    const c = window.HilalCities.find(c => c[4] === tz && c[0] === name) || window.HilalCities.find(c => c[0] === "Makkah");
    return { name: c[0], lat: c[2], lon: c[3], tz: c[4], auto: true };
  }

  // ---------- views ----------
  function top() {
    const t = T();
    return `<div class="top"><div class="brand"><img src="icon.svg" alt=""><span>${t.name} <small>${t.tag}</small></span></div>
      ${S.view === "plan" && !S.sample ? `<button class="quiet" data-a="signout">${t.signout}</button>` : ""}
      <button class="quiet" data-a="lang" lang="${lang === "ar" ? "en" : "ar"}">${t.other}</button></div>
      <div role="status" aria-live="polite">${S.err ? `<div class="note err">${esc(t.errors[S.err] || t.errors.other)}${S.err === "signed-out" && S.view === "plan" ? ` <button class="primary" data-a="connect">${t.connect}</button>` : ""}${S.err === "routine-limit" && S.view === "plan" ? ` <button class="primary" data-a="cards">${t.errors.toPlan}</button>` : ""}</div>` : ""}${S.msg ? `<div class="note">${esc(S.msg)}${S.next ? ` <button class="primary" data-a="tab" data-v="${S.next}">${t.nextPart(t.tabs[S.next])}</button>` : ""}</div>` : ""}</div>`;
  }

  function home() {
    const t = T();
    const arc = Array.from({ length: next.length }, (_, i) => moon(i + 1, i < 20 ? "#f2b950" : "#7fd1c4", i)).join("");
    return top() + `<main class="hero"><div><h1>${t.h1}</h1><p>${t.lead}</p>
      <div class="acts"><button class="primary" data-a="connect">${t.connect}</button><button data-a="sample">${t.sample}</button></div>
      <p class="promise">${t.promise}</p><p class="promise">${t.access}</p></div><div class="arc">${arc}</div></main>` + foot();
  }

  const foot = () => `<footer>${T().foot} <a href="privacy.html">${T().privacy}</a></footer>`;

  function stepper(id, v, lo, hi, by, label, show = v) {
    return `<span class="step" role="group" aria-label="${label}"><button data-a="num" data-k="${id}" data-d="${-by}" aria-label="${label} −${by}" ${v <= lo ? "disabled" : ""}>−</button><b>${show}</b><button data-a="num" data-k="${id}" data-d="${by}" aria-label="${label} +${by}" ${v >= hi ? "disabled" : ""}>+</button></span>`;
  }

  function setup() {
    const t = T(), o = S.o, L = S.log;
    const cities = window.HilalCities.map((c, i) => [lang === "ar" ? c[1] : c[0], i, c[0]]).sort((a, b) => a[0].localeCompare(b[0], lang));
    return `<section class="panel"><h2>${t.setup}</h2><p class="hint">${!L.workouts ? t.readNone : t.read(L.workouts, L.perWeek, L.minPerSet.toFixed(1))}</p>${L.last ? `<p class="note">${t.stale(date(L.last, { day: "numeric", month: "long", year: "numeric" }))}</p>` : ""}<div class="fields">
      <div class="wide"><span class="lab">${t.when}</span><div class="seg" role="group" aria-label="${t.when}">${["before", "after", "late"].map(w => `<button data-a="when" data-v="${w}" aria-pressed="${o.when === w}">${t[w]}</button>`).join("")}</div>
        <p class="about">${t.about[o.when]}${o.when === "after" ? " " + t.mosque : ""}</p>${t.gloss ? `<p class="hint">${t.gloss}</p>` : ""}${o.when === "before" ? `<p class="care">${t.care}</p>` : ""}</div>
      <div><span class="lab">${t.days}</span>${stepper("days", o.days, 1, 6, 1, t.days)}</div>
      <div><span class="lab">${t.minutes}</span>${stepper("minutes", o.minutes, 20, 120, 10, t.minutes)}</div>
      ${o.when === "before" ? "" : `<div><span class="lab">${t.gap}</span>${stepper("gap", o.gap ?? H.GAP[o.when], 15, MAX_GAP, 15, t.gap)}</div>`}
      <div><span class="lab">${t.start}</span>${stepper("start", Math.round((H.parse(o.start) - H.parse(next.start)) / 864e5), -MOVE, MOVE, 1, t.start, date(o.start, { day: "numeric", month: "short" }))}<p class="hint">${t.startHint}</p></div>
      <div><span class="lab">${t.length}</span>${stepper("length", o.length, 29, 30, 1, t.length)}</div>
      <div><label class="lab" for="place">${t.place}</label><select id="place"><option value="">${t.nowhere}</option><option value="here" ${o.place && o.place.here ? "selected" : ""}>${t.here}</option>${cities.map(c => `<option value="${c[1]}" ${o.place && o.place.name === c[2] ? "selected" : ""}>${c[0]}</option>`).join("")}</select></div>
      <label class="check"><input type="checkbox" id="ten" ${o.ten ? "checked" : ""}>${t.ten}</label></div></section>`;
  }

  const label = x => x.session === "ten" ? T().tabs.ten : S.log.sources[x.session].title;

  function cell(x, i, row) {
    const on = x.session !== null, t = T(), id = row + ":" + i;
    const name = on ? label(x) : x.phase === "eid" ? t.eidDay : "";
    const colour = { fast: "#f2b950", ten: "#7fd1c4", back: "#f0a08c", eid: "#f4eedf" }[x.phase];
    const full = date(x.date, { weekday: "long", day: "numeric", month: "long" });
    const inner = `${moon(x.day, on || x.phase === "eid" ? colour : "#8b8fae")}<span dir="ltr">${+x.date.slice(8)}/${+x.date.slice(5, 7)}</span><b dir="auto">${x.session === "ten" ? t.short : esc(name) || "&nbsp;"}</b>`;
    return on ? `<button class="moon on ${x.phase}" data-a="pick" data-v="${id}" aria-pressed="${S.pick === id}" aria-label="${full}: ${esc(name)}">${inner}</button>`
      : `<div class="moon ${x.phase}" role="img" aria-label="${full}: ${name || t.none}">${inner}</div>`;
  }

  function month() {
    const t = T(), c = S.plan.calendar;
    const rows = [0, 1, 2].map(r => `<div class="third"><span>${t.thirds[r]}</span><div class="moons">${c.days.slice(r * 10, r * 10 + 10).map((x, i) => cell(x, r * 10 + i, "days")).join("")}</div></div>`).join("");
    let info = "";
    const x = picked();
    if (x) {
      const m = x.phase === "back" ? null : H.sessionTime(S.o, x.date);
      info = `<div class="day"><span>${date(x.date, { weekday: "long", day: "numeric", month: "long" })}</span><b dir="auto">${esc(label(x))}</b>${m ? `<span>${t.iftar} <b>${clock(m.iftar)}</b></span><span>${t.session} <b><bdi>${clock(m.start)}</bdi> – <bdi>${clock(m.end)}</bdi></b></span>` : ""}</div>`;
    }
    return `<section class="panel"><div class="head"><h2>${date(S.o.start, { day: "numeric", month: "long" })} – ${date(H.addDays(S.o.start, S.o.length - 1), { day: "numeric", month: "long", year: "numeric" })}</h2>
      <button data-a="ics" ${S.o.place ? "" : "disabled"}>${t.calendar}</button></div>${rows}<div class="third"><span>${t.eid}</span><div class="moons">${c.back.map((x, i) => cell(x, i, "back")).join("")}</div></div>${info}
      <p class="hint">${t.names(S.plan.ten.length > 0)}</p>
      <p class="hint">${S.o.place ? t.timeNote : t.nowhere}</p></section>`;
  }

  function picked() {
    if (!S.pick) return null;
    const [row, i] = S.pick.split(":"), x = S.plan.calendar[row][+i];
    return x && x.session !== null ? x : null;
  }

  function detail(e) {
    const t = T(), work = a => a.filter(s => s.type !== "warmup"), top = a => work(a).find(s => s.type !== "dropset") || work(a)[0];
    const s = top(e.sets), old = top(H.keptSets(e.source.sets, e.keep, e.source.assisted)), bdi = x => `<bdi>${x}</bdi>`;
    if (!s) return t.dropped;
    const range = (a, b) => a === b ? a : `${a}–${b}`;
    const reps = s => s.rep_range && s.rep_range.start != null ? range(s.rep_range.start, s.rep_range.end ?? s.rep_range.start) : s.reps;
    const line = (f, a, b) => a ? [f(bdi(a), b && b !== a ? bdi(b) : null)] : [];
    const kg = work(e.sets).map(s => s.weight_kg).filter(Boolean), show = k => unit === "lb" ? +(k * 2.2046226).toFixed(1) : +k.toFixed(2);
    const rest = n => `${Math.floor(n / 60)}:${String(n % 60).padStart(2, "0")}`;
    return [
      ...(kg.length ? [`<bdi dir="ltr">${range(show(Math.min(...kg)), show(Math.max(...kg)))} ${unit}</bdi>`] : []),
      ...(s.duration_seconds ? line(t.sec, s.duration_seconds, old.duration_seconds) : line(t.reps, reps(s), reps(old))),
      ...(s.distance_meters ? [`<bdi dir="ltr">${s.distance_meters} m</bdi>`] : []),
      ...(e.rest_seconds && e.rest_seconds !== e.source.rest_seconds ? line(t.rest, rest(e.rest_seconds), rest(e.source.rest_seconds)) : [])
    ].map(x => `<span class="nb">${x}</span>`).join(" · ");
  }

  function card(s, phase) {
    const t = T(), sum = k => s.exercises.reduce((a, e) => a + e[k], 0);
    return `<article class="card ${phase}" id="c-${esc(s.id)}"><div class="head"><h3 dir="auto">${esc(s.title || t.tabs.ten)}</h3><span>${t.sets(sum("keep"), phase === "ten" ? null : sum("was"))}</span></div>
      ${s.exercises.filter(e => e.was).map(e => `<div class="ex ${e.keep ? "" : "off"}"><span class="t" dir="auto">${esc(e.title)}</span>
        <span class="d">${Array.from({ length: e.was }, (_, i) => `<i class="dot ${i < e.keep ? "k" : ""}"></i>`).join("")} <span>${detail(e)}</span></span>
        <span class="step" role="group" aria-label="${esc(e.title)}"><button data-a="edit" data-k="${esc(e.key)}" data-v="${e.keep - 1}" aria-label="${t.less}: ${esc(e.title)}" ${e.keep <= 0 ? "disabled" : ""}>−</button><b>${e.keep}</b><button data-a="edit" data-k="${esc(e.key)}" data-v="${e.keep + 1}" aria-label="${t.more}: ${esc(e.title)}" ${e.keep >= e.was ? "disabled" : ""}>+</button></span></div>`).join("")}</article>`;
  }

  function muscles() {
    const t = T(), fmt = n => +n.toFixed(1);
    return `<section class="panel" style="margin-top:18px"><h2>${t.muscles}</h2><div class="bars">${S.plan.muscles.map(m => {
      const low = m.share < 1 / 3;
      return `<div class="bar" ${low ? `title="${t.low}"` : ""}><span>${t.m[m.muscle] || t.m.other}</span><span class="track"><i class="${low ? "low" : ""}" style="width:${Math.min(100, m.share * 100).toFixed(0)}%"></i></span><span><bdi>${fmt(m.now)} / ${fmt(m.was)}</bdi></span></div>`;
    }).join("")}</div>${S.plan.muscles.some(m => m.share < 1 / 3) ? `<p class="hint" style="color:var(--back)">${t.low}</p>` : ""}<p class="hint">${t.muscleNote}</p></section>`;
  }

  // Where the lifter stands: the date, the week, and what the plan does to it.
  function stats() {
    const t = T(), o = S.o, d = Math.round((H.parse(o.start) - H.parse(today)) / 864e5), sum = k => Math.round(S.plan.muscles.reduce((a, m) => a + m[k], 0));
    const s = [d > 0 ? [d, t.togo(d)] : d > -o.length ? [1 - d, t.dayOf(1 - d)] : null, [o.days, t.perWeek(o.days)], [sum("now"), t.weekSets(sum("was"))]];
    return `<div class="stats">${s.filter(Boolean).map(x => `<div><b>${x[0]}</b><span>${x[1]}</span></div>`).join("")}</div>` + heavier(sum("now"), sum("was"));
  }

  // More days than usual can add up to more work than usual, which is the opposite of a lighter month.
  function heavier(now, was) {
    const t = T(), usual = S.log.perWeek, days = S.o.days;
    return now > was && days > usual ? `<div class="note">${t.heavier(now, was, days, usual)} <button data-a="num" data-k="days" data-d="${usual - days}">${t.lighter(usual)}</button></div>` : "";
  }

  // What a routine's note and the line above the cards say.
  const about = tab => tab === "fast" ? T().about[S.o.when] : tab === "back" ? T().about.back : !S.plan.ten.length ? T().about.tenOff : T().about.ten + (S.o.when === "before" ? " " + T().tenFasted : "");

  function planView() {
    const t = T();
    if (!S.log.sources.length) return top() + `<main><p class="note">${t.empty}</p><button data-a="sample">${t.sample}</button></main>` + foot();
    const cards = S.plan[S.tab].filter(s => s.exercises.length);
    const n = cards.filter(s => s.exercises.some(e => e.keep)).length;
    const left = pending().length;
    return top() + `<main>${S.sample ? `<p class="note">${t.sampleNote}</p>` : ""}${stats()}${setup()}${month()}
      <div class="seg tabs" role="tablist">${["fast", "ten", "back"].map(p => `<button role="tab" data-a="tab" data-v="${p}" aria-selected="${S.tab === p}">${t.tabs[p]}</button>`).join("")}</div>
      <div class="head cardhead"><p class="about">${S.tab === "fast" ? "" : about(S.tab)}</p>${cards.length ? `<div class="seg" role="group" aria-label="${t.unit}">${["kg", "lb"].map(u => `<button data-a="unit" data-v="${u}" aria-pressed="${unit === u}">${u}</button>`).join("")}</div>` : ""}</div><div class="cards">${cards.map(s => card(s, S.tab)).join("")}</div>
      ${Object.keys(S.edits).length ? `<button class="quiet" data-a="reset">${t.reset}</button>` : ""}
      ${S.tab === "fast" ? muscles() : ""}
      <details><summary>${t.why}</summary><ul>${t.whyItems.map(w => `<li>${w[0]}${w[1] ? ` <a href="${w[1]}" target="_blank" rel="noopener">${w[2]}</a>` : ""}</li>`).join("")}</ul></details>
      ${S.o.when === "before" ? "" : `<p class="care">${t.care}</p>`}</main>${foot()}
      ${n ? `<div class="save"><div><span>${t.tabs[S.tab]}</span>${S.sample ? `<button class="primary" data-a="connect">${t.sampleSave}</button>`
        : S.busy ? `<button class="primary" disabled>${S.busy}</button>` : left ? `<button class="primary" data-a="ask">${t.save(left)}</button>` : `<button disabled>${t.savedAll}</button>`}</div></div>` : ""}`;
  }

  function draw() {
    document.documentElement.lang = lang;
    document.documentElement.dir = lang === "ar" ? "rtl" : "ltr";
    const f = document.activeElement, key = f && f.dataset && f.dataset.a ? [f.dataset.a, f.dataset.k, f.dataset.v, f.dataset.d] : f && f.id ? f.id : null;
    if (S.view === "plan" && S.log.sources.length) S.plan = H.build(S.log, S.data.muscles, S.o, S.edits);
    if (S.view === "plan" && S.plan && !picked()) {
      const i = S.plan.calendar.days.findIndex(x => x.session !== null);
      S.pick = i < 0 ? null : "days:" + i;
    }
    if (S.view === "plan" && S.data) keep();
    app.innerHTML = S.view === "home" ? home() : S.view === "loading" ? top() + `<p class="loading">${T().loading}</p>` : planView();
    if (typeof key === "string") document.getElementById(key)?.focus({ preventScroll: true });
    else if (key) [...app.querySelectorAll(`[data-a="${key[0]}"]`)].find(b => b.dataset.k === key[1] && b.dataset.d === key[3] && (key[0] === "edit" ? Math.sign(b.dataset.v - key[2]) === 0 || b.textContent === f.textContent : b.dataset.v === key[2]))?.focus({ preventScroll: true });
  }

  // ---------- saving ----------
  // A saved routine is remembered by what was sent, so a changed one can be saved again and an unchanged one cannot.
  const sent = s => JSON.stringify(H.toRoutine(s, "", "").exercises);
  const pending = (tab = S.tab) => S.plan[tab].filter(s => s.exercises.some(e => e.keep) && S.saved[tab + s.id] !== sent(s));
  const folderName = () => S.folder ? S.folder.title : T().folder(S.o.start.slice(0, 4));

  function ask() {
    const t = T();
    dlg.innerHTML = `<h2>${t.confirm}</h2><p>${esc(t.confirmBody(folderName()))}</p><ul>${pending().map(s => `<li dir="auto">${esc(t.titles[S.tab](s.title))}</li>`).join("")}</ul>${pending().some(s => S.saved[S.tab + s.id]) ? `<p class="note err">${t.again}</p>` : ""}<div class="acts"><button class="primary" value="yes">${t.yes}</button><button value="no">${t.no}</button></div>`;
    dlg.onclick = e => { const v = e.target.value; if (v) { dlg.close(); if (v === "yes") save(); } };
    dlg.showModal();
  }

  async function save() {
    const t = T(), tab = S.tab, list = pending();
    S.err = S.msg = S.next = null;
    try {
      S.busy = t.saving(1, list.length); draw();
      if (!S.folder) { const title = folderName(); S.folder = { id: (await api("folder", { title })).id, title }; }
      for (let i = 0; i < list.length; i++) {
        S.busy = t.saving(i + 1, list.length); draw();
        await api("routine", { ...H.toRoutine(list[i], t.titles[tab](list[i].title).slice(0, 120), about(tab)), folder_id: S.folder.id });
        S.saved[tab + list[i].id] = sent(list[i]);
      }
      S.msg = t.done(t.tabs[tab], folderName());
      S.next = ["fast", "ten", "back"].find(p => pending(p).length) || null;
    } catch (e) { S.err = ["other", "hevy-error", "hevy-unreachable"].includes(e.message) ? "save" : e.message; if (e.message === "signed-out") S.signedIn = false; }
    S.busy = null; draw(); scrollTo({ top: 0, behavior: "smooth" });
  }

  function download() {
    const c = S.plan.calendar, ev = [];
    for (const x of c.days) if (x.session !== null) {
      const m = H.sessionTime(S.o, x.date);
      if (m) ev.push({ start: m.start, end: m.end, title: T().titles[x.phase](x.session === "ten" ? "" : S.log.sources[x.session].title) });
    }
    const a = document.createElement("a");
    a.href = "data:text/calendar;charset=utf-8," + encodeURIComponent(H.ics(ev));
    a.download = "ramadan-training.ics"; a.click();
  }

  async function load() {
    S.view = "loading"; S.err = null; draw();
    try { use(await api("data"), false); } catch (e) { S.view = "home"; S.err = e.message; }
    draw();
  }

  // ---------- events ----------
  function changed() { S.msg = S.next = null; }
  async function signOut() {
    try { await api("logout", {}); } catch { S.err = "logout"; draw(); return; }
    store(true, null); store(false, null); S.view = "home"; S.data = S.log = S.plan = S.msg = S.next = S.err = null; S.touched = false; S.o = defaults(); draw();
  }
  app.addEventListener("click", e => {
    const b = e.target.closest("[data-a]");
    if (!b || b.disabled) return;
    const { a, k, v, d } = b.dataset;
    if (a === "lang") { lang = lang === "ar" ? "en" : "ar"; changed(); keepLang(); }
    else if (a === "connect") { location.href = "/api/login"; return; }
    else if (a === "sample") { S.err = null; use(window.HilalDemo, true); scrollTo(0, 0); }
    else if (a === "signout") { signOut(); return; }
    else if (a === "unit") { unit = v; try { localStorage.setItem("hilal-unit", v); } catch { /* private mode */ } }
    else if (a === "when") { S.o.when = v; S.o.gap = null; S.edits = {}; changed(); }
    else if (a === "num" && k === "start") { S.o.start = H.addDays(S.o.start, +d); changed(); }
    else if (a === "num") { S.o[k] = (S.o[k] ?? H.GAP[S.o.when]) + +d; if (k === "days") S.touched = true; changed(); }
    else if (a === "edit") { S.edits[k] = +v; changed(); }
    else if (a === "reset") { S.edits = {}; changed(); }
    else if (a === "tab") { const jump = S.next === v; S.tab = v; changed(); if (jump) { draw(); app.querySelector(".tabs").scrollIntoView({ behavior: "smooth" }); return; } }
    else if (a === "pick") { S.pick = v; S.tab = picked().phase; }
    else if (a === "cards") { app.querySelector(".tabs").scrollIntoView({ behavior: "smooth" }); return; }
    else if (a === "ics") { download(); return; }
    else if (a === "ask") { ask(); return; }
    draw();
  });
  app.addEventListener("change", e => {
    const { id, value, checked } = e.target;
    if (id === "ten") { S.o.ten = checked; changed(); }
    else if (id === "place") {
      if (value === "here") {
        navigator.geolocation.getCurrentPosition(p => {
          S.o.place = { here: true, lat: p.coords.latitude, lon: p.coords.longitude, tz: Intl.DateTimeFormat().resolvedOptions().timeZone }; S.err = null; draw();
        }, () => { S.err = "location"; draw(); });
        return;
      }
      if (S.err === "location") S.err = null;
      const c = window.HilalCities[value];
      S.o.place = value === "" ? null : { name: c[0], lat: c[2], lon: c[3], tz: c[4] };
    }
    draw();
  });

  const connected = q.has("connected"), error = q.get("error"), sample = q.has("sample");
  if (q.size) history.replaceState(null, "", location.pathname);
  if (error) S.err = error;
  if (connected) load();
  else if (sample) { use(window.HilalDemo, true); draw(); }
  else {
    draw();
    if (!error) api("status").then(s => { if (s.signedIn && S.view === "home") load(); }).catch(() => {});
  }
})();
