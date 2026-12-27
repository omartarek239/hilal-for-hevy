(function () {
  "use strict";
  const H = window.Hilal, out = [], sum = a => a.reduce((x, y) => x + y, 0);
  let bad = 0;
  const test = (n, f) => { try { f(); out.push("ok   " + n); } catch (e) { bad++; out.push("FAIL " + n + ": " + e.message); } };
  const eq = (a, b, m = "") => { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`${m} got ${JSON.stringify(a)}, want ${JSON.stringify(b)}`); };
  const ok = (c, m) => { if (!c) throw new Error(m || "not true"); };
  const today = new Date().toISOString().slice(0, 10);
  const o = (x = {}) => ({ when: "after", days: 3, minutes: 60, start: "2027-02-08", length: 30, ten: true, place: null, ...x });
  const data = window.HilalDemo, log = H.readLog(data, today);
  const work = s => s.filter(x => x.type !== "warmup").length;

  test("Ramadan dates (Umm al-Qura)", () => {
    eq(H.nextRamadan("2026-12-27").start, "2027-02-08");
    eq(H.nextRamadan("2027-02-20").start, "2027-02-08", "already under way");
    eq(H.nextRamadan("2027-03-17").start, "2027-02-08", "the week back still belongs to it"); ok(H.nextRamadan("2027-03-19").start.startsWith("2028-01"), "next year");
  });
  test("sunset against published times", () => {
    // timeanddate.com-style civil sunsets, two minutes of tolerance
    const near = (d, la, lo, utc) => { const g = H.sunset(d, la, lo), w = Date.parse(d + "T" + utc + "Z"); ok(Math.abs(g - w) <= 120000, `${d} ${new Date(g).toISOString()} vs ${utc}`); };
    near("2027-06-21", 51.51, -0.13, "20:21:00"); near("2027-12-21", 51.51, -0.13, "15:53:00");
    near("2027-03-20", 0, 0, "18:11:00");
    eq(H.sunset("2027-06-21", 78, 15), null, "midnight sun");
  });
  test("log is read correctly", () => {
    eq(log.sources.map(s => s.title), ["Lower", "Pull", "Push"]); eq(log.perWeek, 4); eq(log.from, "routines");
    eq([...log.weekdays.slice(0, 4)].sort(), [1, 2, 4, 6]);
  });
  test("log without routines falls back to workouts", () => {
    const l = H.readLog({ ...data, routines: [], workouts: data.workouts.map(w => ({ ...w, routine_id: null })) }, today);
    eq(l.from, "workouts"); eq(l.sources.length, 3);
  });
  test("after a long break the last six logged weeks are used", () => {
    const l = H.readLog(data, H.addDays(today, 200));
    ok(l.last && l.last < today, "break is dated"); eq(l.sources.map(s => s.title), ["Lower", "Pull", "Push"]); eq(l.perWeek, 4); eq(log.last, null);
  });
  test("no workouts yet: saved routines are used", () => {
    const l = H.readLog({ ...data, workouts: [] }, today);
    eq(l.sources.length, 3); eq(l.workouts, 0); eq(l.perWeek, 3); ok(H.build(l, data.muscles, o()).fast.length === 3);
  });
  test("one-off, cardio and unsaved sessions are told apart", () => {
    const ex = m => [{ title: m, exercise_template_id: m, sets: [{ type: "normal", reps: 8 }, { type: "normal", reps: 8 }] }];
    const w = (d, title, m, routine_id = null) => ({ id: title + d, title, routine_id, start_time: H.addDays(today, -d) + "T17:00:00Z", end_time: H.addDays(today, -d) + "T18:00:00Z", exercises: ex(m) });
    const d = { routines: [{ id: "r", title: "Upper", exercises: ex("chest") }], muscles: { run: "cardio", chest: "chest", quads: "quadriceps", other: "biceps" },
      workouts: [1, 8, 15, 22].flatMap(x => [w(x, "Upper", "chest", "r"), w(x + 2, "Evening", "quads", "deleted"), w(x + 3, "Run", "run"), w(x + 4, "Run", "run")]).concat(w(9, "Hotel gym", "other")) };
    const l = H.readLog(d, today); eq(l.sources.map(s => s.title), ["Evening", "Upper"]); ok(l.perWeek <= 3, "runs are not lifting days"); eq(l.sources[0].start_time, H.addDays(today, -3) + "T17:00:00Z", "latest version is used"); eq(l.sources[0].id, "Evening|quads", "id does not change with the next workout");
    const only = H.readLog({ ...d, workouts: d.workouts.filter(x => x.title === "Run") }, today); eq(only.sources.length, 1); const p = H.build(only, d.muscles, o()); eq(p.ten, []); ok(p.calendar.days.every(x => x.session !== "ten"), "no empty last-ten session");
  });
  test("free weekdays are spread out", () => {
    const l = H.readLog({ ...data, workouts: [] }, today); eq(l.weekdays.slice(0, 3).sort(), [1, 4, 6]); eq([...l.weekdays].sort(), [0, 1, 2, 3, 4, 5, 6]);
  });
  test("a fasted run is shorter, never faster", () => {
    for (const [m, s] of [[5000, 1500], [2000, 610], [100, 12]]) {
      const c = H.cutSets([{ type: "normal", distance_meters: m, duration_seconds: s }], 1, true)[0];
      ok(c.distance_meters / c.duration_seconds <= m / s + 1e-9 && c.duration_seconds < s, JSON.stringify(c));
    }
  });
  test("a fasted carry is shorter", () => eq(H.cutSets([{ type: "normal", distance_meters: 40, weight_kg: 40 }], 1, true)[0].distance_meters, 30));
  test("no evening session on the night of the 21st", () => {
    for (const day of [20, 22, 24, 26, 28]) for (const ten of [true, false]) for (let days = 1; days <= 6; days++) for (const when of ["after", "late"])
      eq(H.build(log, data.muscles, o({ when, ten, days })).calendar.days[day - 1].session, null, `day ${day}`);
  });
  test("empty log", () => {
    const l = H.readLog({ workouts: [], routines: [], muscles: {} }, today);
    eq(l.sources, []); const p = H.build(l, {}, o()); eq(p.fast, []); eq(p.ten, []);
  });
  test("allocate: every shape stays inside its limits", () => {
    for (let k = 0; k < 4000; k++) {
      const c = Array.from({ length: 1 + k % 9 }, (_, i) => (k * 7 + i * 13) % 6), f = [0.6, 0.65, 0.7, 0.75][k % 4], cap = 1 + (k * 11) % 30;
      const r = H.allocate(c, f, cap), t = sum(c);
      ok(r.every((x, i) => x >= 0 && x <= c[i]), "range " + c + " → " + r);
      if (t) ok(sum(r) === Math.max(1, Math.min(Math.round(t * f), cap)), `total ${c} f${f} cap${cap} → ${r}`);
    }
    eq(H.allocate([4, 3, 3, 3], 0.7, 99), [3, 2, 2, 2]);
    eq(H.allocate([3, 4, 2, 2, 3], 0.75, 99), [2, 3, 2, 2, 2], "small exercises are not cut twice as hard");
    eq(H.allocate([3, 3, 3], 0.7, 2), [1, 1, 0], "tight time drops from the end");
  });
  test("weights are never changed", () => {
    for (const when of ["before", "after", "late"]) {
      const p = H.build(log, data.muscles, o({ when }));
      for (const phase of ["fast", "back"]) p[phase].forEach((s, i) => s.exercises.forEach((e, j) => {
        const w = new Set(log.sources[i].exercises[j].sets.map(x => x.weight_kg ?? null));
        ok(e.sets.every(x => w.has(x.weight_kg)), e.title);
      }));
    }
  });
  test("source data is not mutated", () => {
    const a = JSON.stringify(data.routines); H.build(log, data.muscles, o({ when: "before" })); eq(JSON.stringify(data.routines) === a, true);
  });
  test("fasted: fewer reps, more rest, no failure", () => {
    const p = H.build(log, data.muscles, o({ when: "before" })), b = p.fast[2].exercises[0];
    eq(b.sets.find(s => s.type === "normal").rep_range, { start: 4, end: 8 }); eq(b.rest_seconds, 210);
    ok(["fast", "ten", "back"].every(k => p[k].every(s => s.exercises.every(e => e.sets.every(x => x.type !== "failure")))));
    eq([12, 6, 5, 3, 2, 1, null].map(H.easeReps), [10, 4, 4, 2, 2, 1, null]);
    const r = H.build(log, data.muscles, o({ when: "before" })).back[2].exercises[0];
    eq(r.rest_seconds, 180, "back to normal rest");
  });
  test("rep ranges stay in order", () => {
    for (let a = 1; a < 20; a++) for (let b = a; b < 21; b++) ok(H.easeReps(a) <= H.easeReps(b), a + "-" + b);
  });
  test("drop sets go first, warm-ups stay", () => {
    const s = [{ type: "warmup", reps: 5 }, { type: "dropset", reps: 9 }, { type: "normal", reps: 8 }, { type: "normal", reps: 7 }];
    eq(H.cutSets(s, 2, false).map(x => x.reps), [5, 8, 7]); eq(H.cutSets(s, 0, false), []);
  });
  test("the heaviest sets stay, in their own order", () => {
    const s = (...k) => k.map((w, i) => ({ type: "normal", weight_kg: w, reps: i + 1 })), w = (a, n, assisted) => H.cutSets(a, n, false, assisted).map(x => [x.weight_kg, x.reps]);
    eq(w(s(60, 65, 70), 2), [[65, 2], [70, 3]], "ascending"); eq(w(s(70, 65, 60), 2), [[70, 1], [65, 2]], "descending");
    eq(w(s(40, 50), 1), [[50, 2]]); eq(w(s(50, 50, 50), 2), [[50, 1], [50, 2]], "equal: the first ones"); eq(w(s(null, null), 1), [[null, 1]], "no weight");
    eq(w(s(30, 25, 20), 1, true), [[20, 3]], "assisted: the least help");
    eq(H.cutSets([...s(50), { type: "dropset", weight_kg: 60, reps: 9 }], 1, false).map(x => x.weight_kg), [50], "a drop set never outranks a normal one");
    const src = { ...log, sources: [{ id: "a", title: "A", exercises: [{ title: "Dip", exercise_template_id: "a", assisted: true, sets: s(30, 20, 10) }] }] };
    for (const p of ["fast", "ten", "back"]) ok(H.build(src, { a: "chest" }, o())[p][0].exercises[0].sets.some(x => x.weight_kg === 10), p);
  });
  test("weights show in the unit they were logged in", () => {
    const d = (...k) => ({ routines: [], workouts: [{ exercises: [{ sets: k.map(weight_kg => ({ weight_kg })) }] }] });
    eq(H.unitOf(d(60, 62.5, 41.25, 45.359237)), "kg"); eq(H.unitOf(d(45.359237, 61.2349, 20)), "lb"); eq(H.unitOf(d(45.36, 61.23, 83.91)), "lb", "rounded pounds"); eq(H.unitOf(d(null, 0)), null);
  });
  test("last ten: one session, distinct muscles, clear of the odd nights", () => {
    for (const when of ["before", "after", "late"]) {
      const p = H.build(log, data.muscles, o({ when }));
      eq(p.ten.length, 1); const m = p.ten[0].exercises.map(e => data.muscles[e.exercise_template_id]);
      eq(new Set(m).size, m.length); ok(m.length <= 6); ok(p.ten[0].exercises.every(e => e.keep <= 2));
      const d = p.calendar.days.filter(x => x.day > 20 && x.session !== null).map(x => x.day);
      eq(d.length, 2);
      // evening of day d is night d+1; daytime of day d follows night d
      ok(d.every(x => (when === "before" ? x : x + 1) % 2 === 0), when + " " + d);
    }
    const none = H.build(log, data.muscles, o({ ten: false }));
    eq(none.ten, []); eq(none.calendar.days.filter(x => x.day > 20 && x.session !== null), []);
  });
  test("last ten: always has legs, chest, back and shoulders when the log does", () => {
    const upper = ["biceps", "triceps", "forearms", "traps", "chest", "lats", "shoulders", "upper_back"], e = m => ({ title: m, exercise_template_id: m, sets: [{ type: "normal", reps: 8 }, { type: "normal", reps: 8 }] });
    const src = { ...log, sources: [{ id: "a", title: "A", exercises: upper.map(e) }, { id: "b", title: "B", exercises: [...upper.slice(0, 4), "calves", "quadriceps"].map(e) }] };
    const got = H.build(src, Object.fromEntries([...upper, "calves", "quadriceps"].map(m => [m, m])), o()).ten[0].exercises.map(x => x.title);
    eq(got.slice(0, 4), ["quadriceps", "chest", "lats", "shoulders"]); eq(got.length, 6);
  });
  test("calendar: day one free, days per week kept, rotation in order", () => {
    for (let n = 1; n <= 6; n++) {
      const c = H.build(log, data.muscles, o({ days: n })).calendar.days.filter(x => x.phase === "fast");
      eq(c[0].session, null);
      for (let i = 0; i + 7 <= 20; i++) ok(c.slice(i, i + 7).filter(x => x.session !== null).length <= n);
      const s = c.filter(x => x.session !== null).map(x => x.session); ok(s.every((x, i) => x === i % 3));
    }
    eq(H.build(log, data.muscles, o({ length: 29 })).calendar.days.length, 29);
    eq(H.build(log, data.muscles, o()).calendar.back.slice(0, 2).map(x => x.session), [null, null]);
  });
  test("session times sit on the right side of iftar", () => {
    const place = { lat: 30.04, lon: 31.24, tz: "Africa/Cairo" }, t = w => H.sessionTime(o({ when: w, place }), "2027-02-10");
    ok(t("before").end < t("before").iftar); ok(t("after").start > t("after").iftar); ok(t("late").start > t("after").start);
    eq(H.sessionTime(o({ place, gap: 90 }), "2027-02-10").start - t("after").iftar, 90 * 60000);
    eq(H.sessionTime(o(), "2027-02-10"), null);
  });
  test("edits win and are clamped", () => {
    const k = "fast|d3|0";
    eq(H.build(log, data.muscles, o(), { [k]: 0 }).fast[2].exercises[0].keep, 0);
    eq(H.build(log, data.muscles, o(), { [k]: 99 }).fast[2].exercises[0].keep, 4);
    const p = H.build(log, data.muscles, o(), { [k]: 0 }); eq(H.toRoutine(p.fast[2], "x", "").exercises.length, p.fast[2].exercises.length - 1);
  });
  test("a superset that lost its partner is a normal exercise", () => {
    const p = H.build(log, data.muscles, o(), { "fast|d2|5": 0 }); eq(p.fast[1].exercises[4].superset_id, null);
    eq(H.build(log, data.muscles, o()).fast[1].exercises[4].superset_id, 1);
  });
  test("muscle shares", () => {
    const m = H.build(log, data.muscles, o()).muscles; ok(m.every(x => x.now <= x.was && x.share > 0)); eq(m.length, 10); ok(Math.abs(m.find(x => x.muscle === "chest").was - 20) < 3, "real weekly chest sets: " + m.find(x => x.muscle === "chest").was);
  });
  test("time budget is respected", () => {
    const p = H.build(log, data.muscles, o({ minutes: 20 })); ok(p.fast.every(s => sum(s.exercises.map(e => e.keep)) * log.minPerSet <= 20.01));
  });
  test("calendar file", () => {
    const t = Date.parse("2027-02-10T17:00:00Z"), s = H.ics([{ start: t, end: t + 36e5, title: "Push, heavy" }]);
    ok(s.includes("DTSTART:20270210T170000Z")); ok(s.includes("SUMMARY:Push\\, heavy")); ok(s.endsWith("END:VCALENDAR\r\n"));
  });
  test("both languages have the same text keys", () => {
    const keys = (x, p = "") => x && typeof x === "object" && !Array.isArray(x) ? Object.keys(x).flatMap(k => keys(x[k], p + "." + k)).sort() : [p];
    eq(keys(window.HilalText.ar), keys(window.HilalText.en));
  });
  test("every city has a real time zone", () => { for (const c of window.HilalCities) new Intl.DateTimeFormat("en", { timeZone: c[4] }); });

  window.result = { bad, total: out.length, out };
  document.getElementById("out").textContent = out.join("\n") + `\n\n${out.length - bad} of ${out.length} passed`;
})();
