// Hilal planning engine. Pure functions, no DOM and no network, so tests can run it directly.
(function (root) {
  "use strict";
  const DAY = 86400000;
  const round5 = n => Math.max(5, Math.round(n / 5) * 5);
  const isWork = s => s.type !== "warmup";
  const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));

  // Share of usual working sets kept. These are coaching choices, not measured constants.
  const KEEP = { before: 0.6, after: 0.7, late: 0.65, back: 0.75 };

  // ---------- calendar ----------
  // Dates are handled as UTC midnights, so a day never shifts with the viewer's time zone.
  const iso = d => new Date(d).toISOString().slice(0, 10);
  const parse = s => Date.parse(s + "T00:00:00Z");
  const addDays = (s, n) => iso(parse(s) + n * DAY);
  const weekday = s => new Date(parse(s)).getUTCDay();

  function nextRamadan(today) {
    const f = new Intl.DateTimeFormat("en-u-ca-islamic-umalqura-nu-latn", { month: "numeric", day: "numeric", timeZone: "UTC" });
    const hijri = t => {
      const p = f.formatToParts(new Date(t));
      return { m: +p.find(x => x.type === "month").value, d: +p.find(x => x.type === "day").value };
    };
    let t = parse(today) - 40 * DAY;                 // a Ramadan under way still counts, and so does the week after Eid
    for (let i = 0; i < 420; i++, t += DAY) {
      const h = hijri(t);
      if (h.m === 9 && h.d === 1) {
        let n = 29;
        if (hijri(t + 29 * DAY).m === 9) n = 30;
        if (t + (n + 9) * DAY > parse(today)) return { start: iso(t), length: n };
      }
    }
    return null;
  }

  // Sunset (NOAA equations, about a minute of error at ordinary latitudes). Returns epoch ms, or null.
  function sunset(date, lat, lon) {
    const rad = Math.PI / 180, noon = parse(date) + DAY / 2 - lon * 240000;
    let t = noon;
    for (let i = 0; i < 2; i++) {
      const T = (t / DAY + 2440587.5 - 2451545) / 36525;
      const L = 280.46646 + T * 36000.76983, M = (357.52911 + 35999.05029 * T) * rad;
      const C = (1.914602 - 0.004817 * T) * Math.sin(M) + 0.019993 * Math.sin(2 * M);
      const lam = (L + C - 0.00569) * rad, eps = (23.4393 - 0.013 * T) * rad;
      const dec = Math.asin(Math.sin(eps) * Math.sin(lam));
      const y = Math.tan(eps / 2) ** 2, e = 0.016709 - 0.000042 * T, L0 = L * rad;
      const eot = 4 / rad * (y * Math.sin(2 * L0) - 2 * e * Math.sin(M) + 4 * e * y * Math.sin(M) * Math.cos(2 * L0));
      const c = Math.cos(90.833 * rad) / (Math.cos(lat * rad) * Math.cos(dec)) - Math.tan(lat * rad) * Math.tan(dec);
      if (c < -1 || c > 1) return null;
      t = noon - eot * 60000 + Math.acos(c) / rad * 240000;
    }
    return t;
  }

  // ---------- reading the log ----------
  // Turns Hevy data into the few sessions the lifter really uses.
  function readLog(data, today) {
    const newest = data.workouts.reduce((a, w) => Math.max(a, Date.parse(w.start_time)), 0);
    const now = newest ? parse(iso(newest)) + DAY : parse(today) + DAY;   // six weeks back from the newest workout, whenever that was
    const last = newest && !data.resumed && parse(today) - parse(iso(newest)) > 42 * DAY ? iso(newest) : null;
    const working = x => x.exercises.filter(e => e.sets.some(isWork));
    const cardio = x => working(x).every(e => (data.muscles || {})[e.exercise_template_id] === "cardio");   // true for an empty one too
    let recent = data.workouts.filter(w => now - Date.parse(w.start_time) <= 42 * DAY && working(w).length);
    if (!recent.every(cardio)) recent = recent.filter(w => !cardio(w));   // runs are not lifting days
    const first = recent.reduce((a, w) => Math.min(a, Date.parse(w.start_time)), now);
    const weeks = Math.max(1, (now - first) / (7 * DAY));

    // A session is a saved routine, or a workout logged without one. Those are told apart by name and first exercise.
    const saved = new Map(data.routines.filter(r => working(r).length).map(r => [r.id, r])), groups = new Map();
    for (const w of [...recent].sort((a, b) => Date.parse(b.start_time) - Date.parse(a.start_time))) {
      const r = saved.get(w.routine_id), key = r ? r.id : w.title + "|" + working(w)[0].exercise_template_id;
      const g = groups.get(key) || { src: r || { ...w, id: key }, n: 0, routine: !!r };
      g.n++; groups.set(key, g);
    }
    let all = [...groups.values()];
    if (!recent.length) all = [...saved.values()].map(r => ({ src: r, n: 0, routine: true }));
    const most = Math.max(0, ...all.map(g => g.n));
    if (!all.every(g => cardio(g.src))) all = all.filter(g => !cardio(g.src));
    all = all.filter(g => g.n >= 2 || g.n * 3 > most || !most)          // a one-off session is not part of the week
      .sort((a, b) => b.n - a.n).slice(0, 7).sort((a, b) => a.src.title.localeCompare(b.src.title));
    const sources = all.map(g => g.src);

    const days = [0, 0, 0, 0, 0, 0, 0], pace = [];
    for (const w of recent) {
      days[new Date(w.start_time).getDay()]++;
      const n = w.exercises.reduce((a, e) => a + e.sets.filter(isWork).length, 0);
      const min = (Date.parse(w.end_time) - Date.parse(w.start_time)) / 60000;
      if (n >= 4 && min >= 10 && min <= 240) pace.push(min / n);
    }
    pace.sort((a, b) => a - b);
    const perWeek = recent.length ? clamp(Math.round(recent.length / weeks), 1, 7) : clamp(sources.length, 1, 4);
    return {
      from: all.some(g => g.routine) ? "routines" : "workouts", sources, last,   // last: date of the newest workout, only after a long break
      freq: all.map(g => g.n ? g.n / weeks : perWeek / all.length),               // how often each session is done in a week
      perWeek, weekdays: spread(days),
      minPerSet: pace.length ? clamp(pace[pace.length >> 1], 1.5, 6) : 3,
      workouts: recent.length
    };
  }

  // Usual weekdays first, by count. Then the free day farthest from those already chosen, so sessions do not pile up.
  function spread(counts) {
    const out = counts.map((n, i) => [n, i]).filter(x => x[0]).sort((a, b) => b[0] - a[0] || a[1] - b[1]).map(x => x[1]);
    if (!out.length) out.push(1);
    const gap = (a, b) => Math.min((a - b + 7) % 7, (b - a + 7) % 7);
    while (out.length < 7) {
      const free = [1, 2, 3, 4, 5, 6, 0].filter(d => !out.includes(d)), far = d => Math.min(...out.map(x => gap(d, x)));
      out.push(free.reduce((a, d) => far(d) > far(a) ? d : a));
    }
    return out;
  }

  // Hevy stores kilograms. Weights that are round in kilograms were logged in kilograms, the rest in pounds. Null when there are none.
  function unitOf(data) {
    const all = [...data.workouts, ...data.routines].flatMap(x => x.exercises.flatMap(e => e.sets.map(s => s.weight_kg))).filter(Boolean);
    const round = all.filter(k => Math.abs(k * 4 - Math.round(k * 4)) < 0.004).length;
    return all.length ? round * 2 >= all.length ? "kg" : "lb" : null;
  }

  // ---------- cutting a session ----------
  // How many working sets each exercise keeps. Spare sets go to whoever lost the largest share; ties go to the earlier exercise.
  function allocate(counts, factor, maxSets) {
    const total = counts.reduce((a, b) => a + b, 0);
    if (!total) return counts.slice();
    const target = Math.max(1, Math.min(Math.round(total * factor), Math.max(1, Math.floor(maxSets))));
    const out = counts.map(c => c ? Math.max(1, Math.floor(c * factor)) : 0);
    const sum = () => out.reduce((a, b) => a + b, 0);
    for (let changed = true; changed && sum() < target;) {
      changed = false;
      const need = counts.map((c, i) => [c * factor - out[i], i]).sort((a, b) => Math.abs(b[0] - a[0]) > 1e-9 ? b[0] - a[0] : a[1] - b[1]);
      for (const [, i] of need) if (sum() < target && out[i] < counts[i]) { out[i]++; changed = true; }
    }
    for (let floor = 1; floor >= 0; floor--)          // over budget: trim to one set from the end, then drop
      while (sum() > target) {
        let i = out.length - 1, top = -1;
        for (; i >= 0; i--) if (out[i] > floor && (top < 0 || out[i] > out[top])) top = i;
        if (top < 0) break;
        out[top]--;
      }
    return out;
  }

  function easeReps(n) { return n == null ? n : n >= 6 ? n - 2 : n > 2 ? n - 1 : n; }

  // Which of the lifter's own sets stay, warm-ups included and in their order. Drop sets go first, then the lightest sets,
  // then the later of two equal ones. On an assisted machine more weight is more help, so there the least help is the hardest set.
  function keptSets(sets, keep, assisted) {
    if (!keep) return [];
    const load = s => (s.weight_kg || 0) * (assisted ? -1 : 1);
    const order = sets.filter(isWork).map((s, i) => ({ s, i, drop: s.type === "dropset" ? 1 : 0 }))
      .sort((a, b) => a.drop - b.drop || load(b.s) - load(a.s) || a.i - b.i);
    const kept = new Set(order.slice(0, keep).map(x => x.s));
    return sets.filter(s => !isWork(s) || kept.has(s));
  }

  // Weight is never touched. Failure becomes a normal set.
  function cutSets(sets, keep, fasted, assisted) {
    return keptSets(sets, keep, assisted).map(s => {
      const o = {
        type: s.type === "failure" ? "normal" : s.type, weight_kg: s.weight_kg ?? null, reps: s.reps ?? null,
        distance_meters: s.distance_meters ?? null, duration_seconds: s.duration_seconds ?? null, custom_metric: s.custom_metric ?? null
      };
      if (s.rep_range && s.rep_range.start != null) o.rep_range = { start: s.rep_range.start, end: s.rep_range.end ?? s.rep_range.start };
      if (fasted && isWork(s)) {
        o.reps = easeReps(o.reps);
        if (o.rep_range) o.rep_range = { start: easeReps(o.rep_range.start), end: easeReps(o.rep_range.end) };
        if (o.duration_seconds) {                       // shorter at the same pace, never faster
          const f = round5(o.duration_seconds * 0.75) / o.duration_seconds;
          o.duration_seconds = round5(o.duration_seconds * 0.75);
          if (o.distance_meters) o.distance_meters = Math.floor(o.distance_meters * f);
          if (o.custom_metric) o.custom_metric = Math.floor(o.custom_metric * f);
        } else if (o.distance_meters) o.distance_meters = Math.ceil(o.distance_meters * 0.75);
      }
      return o;
    });
  }

  function cutSession(src, phase, factor, maxSets, fasted, edits) {
    const counts = src.exercises.map(e => e.sets.filter(isWork).length);
    const auto = allocate(counts, factor, maxSets);
    const ex = src.exercises.map((e, i) => {
      const key = [phase, src.id, i].join("|");
      const keep = edits[key] == null ? auto[i] : clamp(edits[key], 0, counts[i]);
      return {
        key, title: e.title, exercise_template_id: e.exercise_template_id, superset_id: e.superset_id ?? null,
        rest_seconds: e.rest_seconds ? e.rest_seconds + (fasted ? 30 : 0) : null,
        source: e, was: counts[i], keep, edited: edits[key] != null && keep !== auto[i], sets: cutSets(e.sets, keep, fasted, e.assisted)
      };
    });
    const live = {};
    for (const e of ex) if (e.keep && e.superset_id != null) live[e.superset_id] = (live[e.superset_id] || 0) + 1;
    for (const e of ex) if (e.superset_id != null && live[e.superset_id] < 2) e.superset_id = null;
    return { id: src.id, title: src.title, exercises: ex };
  }

  // One full-body session for the last ten nights: legs, chest, back and shoulders first, then the muscles still missing.
  const MAIN = [["quadriceps", "glutes", "hamstrings"], ["chest"], ["lats", "upper_back"], ["shoulders"], ["full_body"]];
  function lastTen(sources, muscles, fasted, maxSets, edits) {
    const all = [], picked = [], seen = new Set();
    const depth = Math.max(0, ...sources.map(s => s.exercises.length));
    for (let i = 0; i < depth; i++) for (const s of sources) {
      const e = s.exercises[i];
      if (e && e.sets.some(isWork)) all.push({ e, m: muscles[e.exercise_template_id] || "other" });
    }
    const take = x => { if (x && !seen.has(x.m) && picked.length < 6) { seen.add(x.m); picked.push(x.e); } };
    for (const g of MAIN) take(all.find(x => g.includes(x.m)));
    for (const x of all) if (x.m !== "cardio") take(x);
    const n = picked.length || 1;
    const cap = clamp(Math.floor(maxSets / n), 1, 2);
    const session = cutSession({ id: "ten", title: "", exercises: picked.map(e => ({ ...e, superset_id: null })) }, "ten", 1, 99, fasted, edits);
    session.exercises = session.exercises.map((e, i) => {
      const keep = edits[e.key] == null ? Math.min(cap, e.was) : clamp(edits[e.key], 0, e.was);
      return { ...e, keep, edited: edits[e.key] != null && keep !== Math.min(cap, e.was), sets: cutSets(picked[i].sets, keep, fasted, picked[i].assisted) };
    });
    return session;
  }

  // ---------- the month ----------
  function schedule(o, log, ten) {
    const days = [];
    for (let d = 1; d <= o.length; d++) days.push({ day: d, date: addDays(o.start, d - 1), phase: d > 20 ? "ten" : "fast", session: null });
    const n = log.sources.length;
    let turn = 0;
    const wd = new Set(log.weekdays.slice(0, o.days));
    // Day 1 stays free: it is for finding the new sleep and meal rhythm. The evening of day 20 is already the night of the 21st.
    for (const x of days) if (x.phase === "fast" && x.day > 1 && (x.day < 20 || o.when === "before") && n && wd.has(weekday(x.date))) x.session = turn++ % n;
    // The two short sessions stay clear of the odd nights as well:
    // evening training goes on odd days (an even night follows), daytime training on even days (an even night came before).
    if (ten) for (const d of o.when === "before" ? [24, 28] : [21, 25]) if (d <= o.length) days[d - 1].session = "ten";
    const back = [];
    for (let i = 0; i < 9; i++) {                     // two days of Eid, then a week back
      const date = addDays(o.start, o.length + i);
      back.push({ day: i + 1, date, phase: i < 2 ? "eid" : "back", session: null });
    }
    let t2 = 0;
    const wb = new Set(log.weekdays.slice(0, log.perWeek));
    for (const x of back) if (x.phase === "back" && n && wb.has(weekday(x.date))) x.session = t2++ % n;
    return { days, back };
  }

  const GAP = { after: 60, late: 210 };               // minutes from sunset to the session; the lifter can change it
  function sessionTime(o, date) {
    if (!o.place) return null;
    const m = sunset(date, o.place.lat, o.place.lon);
    if (m == null) return null;
    const start = o.when === "before" ? m - (15 + o.minutes) * 60000 : m + (o.gap ?? GAP[o.when]) * 60000;
    return { iftar: m, start, end: start + o.minutes * 60000 };
  }

  function muscleShare(log, muscles, plan, o) {
    const was = {}, now = {}, n = log.sources.length || 1;
    // Counts the real week: a session done twice a week counts twice.
    log.sources.forEach((s, i) => s.exercises.forEach((e, j) => {
      const m = muscles[e.exercise_template_id] || "other";
      if (m === "cardio") return;
      const c = e.sets.filter(isWork).length;
      was[m] = (was[m] || 0) + c * log.freq[i];
      now[m] = (now[m] || 0) + plan.fast[i].exercises[j].keep * o.days / n;
    }));
    return Object.keys(was).map(m => ({ muscle: m, was: was[m], now: now[m], share: was[m] ? now[m] / was[m] : 0 }))
      .sort((a, b) => b.was - a.was);
  }

  function build(log, muscles, o, edits = {}) {
    const fasted = o.when === "before";
    const maxSets = o.minutes / (log.minPerSet + (fasted ? 0.5 : 0));
    const plan = {
      fast: log.sources.map(s => cutSession(s, "fast", KEEP[o.when], maxSets, fasted, edits)),
      ten: (o.ten ? [lastTen(log.sources, muscles, fasted, maxSets, edits)] : []).filter(s => s.exercises.length),
      back: log.sources.map(s => cutSession(s, "back", KEEP.back, 999, false, edits))
    };
    return { ...plan, calendar: schedule(o, log, plan.ten.length > 0), muscles: muscleShare(log, muscles, plan, o), maxSets };
  }

  // Body for POST /v1/routines. The original routine is never sent back.
  function toRoutine(session, title, notes) {
    return {
      title, notes,
      exercises: session.exercises.filter(e => e.keep > 0).map(e => ({
        exercise_template_id: e.exercise_template_id, superset_id: e.superset_id, rest_seconds: e.rest_seconds, sets: e.sets
      }))
    };
  }

  function ics(events) {
    const z = t => new Date(t).toISOString().replace(/[-:]|\.\d{3}/g, "");
    const esc = s => String(s).replace(/([\\;,])/g, "\\$1").replace(/\r?\n/g, "\\n");
    const L = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Hilal//Ramadan plan//EN"];
    for (const e of events) L.push("BEGIN:VEVENT", "UID:hilal-" + z(e.start) + "@hilal", "DTSTAMP:" + z(e.start), "DTSTART:" + z(e.start), "DTEND:" + z(e.end), "SUMMARY:" + esc(e.title), "END:VEVENT");
    return L.concat("END:VCALENDAR", "").join("\r\n");
  }

  root.Hilal = { KEEP, GAP, addDays, parse, weekday, nextRamadan, sunset, readLog, unitOf, allocate, easeReps, keptSets, cutSets, build, sessionTime, toRoutine, ics };
})(typeof window === "undefined" ? globalThis : window);
