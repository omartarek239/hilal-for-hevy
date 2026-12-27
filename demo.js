// A made-up lifter for "Try a sample". Dates are relative to today, and nothing here can be saved to Hevy.
(function () {
  "use strict";
  const X = {
    bench: ["Bench Press (Barbell)", "chest"], incline: ["Incline Bench Press (Dumbbell)", "chest"], fly: ["Cable Fly Crossovers", "chest"],
    ohp: ["Overhead Press (Barbell)", "shoulders"], lateral: ["Lateral Raise (Dumbbell)", "shoulders"], push: ["Triceps Pushdown", "triceps"],
    row: ["Bent Over Row (Barbell)", "upper_back"], pull: ["Pull Up", "lats"], down: ["Lat Pulldown (Cable)", "lats"], face: ["Face Pull", "shoulders"],
    curl: ["Bicep Curl (Dumbbell)", "biceps"], hammer: ["Hammer Curl (Dumbbell)", "biceps"], squat: ["Squat (Barbell)", "quadriceps"],
    rdl: ["Romanian Deadlift (Barbell)", "hamstrings"], press: ["Leg Press (Machine)", "quadriceps"], legcurl: ["Lying Leg Curl (Machine)", "hamstrings"],
    calf: ["Standing Calf Raise (Machine)", "calves"], plank: ["Plank", "abdominals"]
  };
  const ex = (id, n, w, lo, hi, rest, o = {}) => {
    const sets = o.warm ? [{ type: "warmup", weight_kg: w / 2, reps: 8 }] : [];
    for (let i = 0; i < n; i++) sets.push(o.sec ? { type: "normal", duration_seconds: o.sec }
      : { type: o.fail && i === n - 1 ? "failure" : "normal", weight_kg: w, reps: hi, rep_range: { start: lo, end: hi } });
    return { title: X[id][0], exercise_template_id: "demo-" + id, superset_id: o.ss ?? null, rest_seconds: rest, sets };
  };
  const routines = [
    { id: "d1", title: "Lower", exercises: [ex("squat", 4, 100, 5, 8, 180, { warm: 1 }), ex("rdl", 3, 80, 8, 10, 150), ex("press", 3, 160, 10, 12, 120), ex("legcurl", 3, 40, 10, 15, 90, { fail: 1 }), ex("calf", 4, 60, 10, 15, 60, { fail: 1 }), ex("plank", 3, 0, 0, 0, 60, { sec: 60 })] },
    { id: "d2", title: "Pull", exercises: [ex("row", 4, 70, 6, 10, 150, { warm: 1 }), ex("pull", 3, 0, 6, 10, 150), ex("down", 3, 55, 8, 12, 120, { fail: 1 }), ex("face", 3, 20, 12, 15, 60), ex("curl", 3, 14, 10, 12, 60, { ss: 1 }), ex("hammer", 3, 14, 10, 12, 60, { ss: 1, fail: 1 })] },
    { id: "d3", title: "Push", exercises: [ex("bench", 4, 80, 6, 10, 180, { warm: 1 }), ex("ohp", 3, 45, 6, 10, 150), ex("incline", 3, 26, 8, 12, 120), ex("fly", 3, 15, 10, 15, 60, { fail: 1 }), ex("lateral", 4, 10, 12, 15, 60, { fail: 1 }), ex("push", 3, 25, 10, 15, 60, { fail: 1 })] }
  ];
  const workouts = [], DAY = 86400000, plan = { 1: 2, 2: 1, 4: 0, 6: 2 };   // Mon, Tue, Thu, Sat
  for (let i = 1; i <= 41; i++) {
    const d = new Date(Date.now() - i * DAY);
    if (plan[d.getDay()] == null) continue;
    d.setHours(18, 10, 0, 0);
    const r = routines[plan[d.getDay()]];
    workouts.push({ id: "w" + i, title: r.title, routine_id: r.id, start_time: d.toISOString(), end_time: new Date(+d + 68 * 60000).toISOString(), exercises: r.exercises });
  }
  const muscles = {};
  for (const k in X) muscles["demo-" + k] = X[k][1];
  window.HilalDemo = { workouts, routines, muscles };
})();
