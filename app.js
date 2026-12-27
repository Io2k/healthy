"use strict";
/* Healthy — family workout tracker (healthy.applifyhq.com)
   Static app + Supabase (Auth/Postgres/Realtime). Family-only, accounts required.
   Exercise animations: ExerciseDB / AscendAPI, non-commercial terms. */
const SUPABASE_URL = "https://uwwofnhuiinftmcvbuko.supabase.co";
const SUPABASE_ANON_KEY = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InV3d29mbmh1aWluZnRtY3ZidWtvIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTc4Njg2MTgsImV4cCI6MjExMzQ0NDYxOH0.wvGQYgUOyVNBywfbkh71jLCzpnYMPOtYn5CSH2n3Kx4";
const EDB_API = "https://oss.exercisedb.dev/api/v1/exercises";

const sb = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
const $ = id => document.getElementById(id);
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const MUSCLES = ["Chest","Back","Shoulders","Biceps","Triceps","Forearms","Traps","Quads","Hamstrings","Glutes","Adductors","Calves","Core","Cardio","Other"];
const EQUIPMENT = ["Barbell","Dumbbell","Cable","Machine","Smith Machine","EZ Bar","Kettlebell","Bodyweight","Other"];

const state = {
  user: null, profile: null, exercises: [], exById: {}, exByName: {},
  routines: [], history: [], perf: {}, active: null, authMode: "signin",
  genFocus: "Full Body", genTime: 45, genDraft: null, exMuscle: "All",
  realtime: null, pollTimer: null, restTick: null,
  restEnabled: localStorage.getItem("healthy-rest-enabled") !== "off",
  restForSe: null, restForSet: null, histStatus: "",
  histGroups: { week: true, month: false, older: false }, noteOpen: {}
};

/* ------------------------------------------------------------ built-ins */
const BUILTINS = [
  { name: "Push", blurb: "Chest · shoulders · triceps", items: [
    ["Bench Press (Barbell)",4,"6-8"],["Incline Bench Press (Dumbbell)",3,"8-10"],
    ["Seated Shoulder Press (Machine)",3,"8-10"],["Lateral Raise (Dumbbell)",3,"12-15"],
    ["Triceps Rope Pushdown",3,"10-12"],["Chest Fly (Dumbbell)",2,"12-15"] ] },
  { name: "Pull", blurb: "Back · biceps", items: [
    ["Lat Pulldown (Cable)",4,"8-10"],["Seated Cable Row - V Grip (Cable)",3,"10-12"],
    ["One Arm Dumbbell Row",3,"10-12"],["Face Pull (Cable)",3,"12-15"],
    ["Bicep Curl (Dumbbell)",3,"10-12"],["Hammer Curl (Dumbbell)",2,"10-12"] ] },
  { name: "Legs", blurb: "Quads · hamstrings · calves", items: [
    ["Squat (Barbell)",4,"6-8"],["Leg Press (Machine)",3,"10-12"],
    ["Romanian Deadlift (Dumbbell)",3,"10-12"],["Leg Extension (Machine)",3,"12-15"],
    ["Lying Leg Curl (Machine)",3,"10-12"],["Standing Calf Raise (Machine)",4,"12-15"] ] },
  { name: "Upper Body", blurb: "Push + pull in one", items: [
    ["Bench Press (Dumbbell)",3,"8-10"],["Lat Pulldown (Cable)",3,"8-10"],
    ["Overhead Press (Dumbbell)",3,"8-10"],["Seated Cable Row - V Grip (Cable)",3,"10-12"],
    ["Bicep Curl (Dumbbell)",2,"10-12"],["Triceps Pushdown",2,"10-12"] ] },
  { name: "Full Body", blurb: "Everything, ~45 min", items: [
    ["Goblet Squat (Dumbbell)",3,"10-12"],["Bench Press (Dumbbell)",3,"8-10"],
    ["Lat Pulldown (Cable)",3,"10-12"],["Romanian Deadlift (Dumbbell)",3,"10-12"],
    ["Lateral Raise (Dumbbell)",2,"12-15"],["Decline Crunch",2,"12-15"] ] }
];

/* ------------------------------------------------------- generate slots */
const GEN_SLOTS = {
  "Full Body": { 30:["squat","push","pull","core"], 45:["squat","push","pull","hinge","shoulders","core"], 60:["squat","push","pull","hinge","single-leg","shoulders","arms","core"] },
  "Upper":     { 30:["push","pull","shoulders","arms"], 45:["push","pull","push","pull","shoulders","arms"], 60:["push","pull","push","pull","shoulders","arms","arms","core"] },
  "Lower":     { 30:["squat","hinge","legs","calf"], 45:["squat","hinge","single-leg","legs","legs","calf"], 60:["squat","hinge","single-leg","legs","legs","calf","core","calf"] },
  "Push":      { 30:["push","push","shoulders","arms"], 45:["push","push","push","shoulders","arms","arms"], 60:["push","push","push","shoulders","shoulders","arms","arms","core"] },
  "Pull":      { 30:["pull","pull","pull","arms"], 45:["pull","pull","pull","hinge","arms","arms"], 60:["pull","pull","pull","pull","hinge","arms","arms","core"] },
  "Core":      { 30:["core","core","core","core"], 45:["core","core","core","core","core","core"], 60:["core","core","core","core","core","core","core","core"] }
};

/* ------------------------------------------------------------- helpers */
function setStatus(id, msg, kind) {
  const el = $(id); if (!el) return;
  el.textContent = msg || "";
  el.className = "status " + (kind || "info");
}
function fallbackIcon(muscle) {
  // Original simple SVG pictogram (no external art): barbell glyph.
  return `<span class="thumb fallback" aria-hidden="true"><svg width="34" height="34" viewBox="0 0 48 48" fill="none" stroke="#2f81f7" stroke-width="3" stroke-linecap="round"><line x1="10" y1="24" x2="38" y2="24"/><line x1="14" y1="15" x2="14" y2="33"/><line x1="34" y1="15" x2="34" y2="33"/><line x1="8" y1="19" x2="8" y2="29"/><line x1="40" y1="19" x2="40" y2="29"/></svg></span>`;
}
function thumbHTML(ex, big) {
  if (ex && ex.gif_url) {
    return `<img class="${big ? "bigthumb" : "thumb"}" src="${esc(ex.gif_url)}" alt="${esc(ex.name)} demonstration" loading="lazy"
      onerror="this.outerHTML=window.__fallbackThumb('${esc(ex.muscle_group || "")}')">`;
  }
  return big
    ? `<div style="text-align:center;padding:18px 0">${fallbackIcon(ex && ex.muscle_group)}<div class="sub" style="margin-top:8px">No animation for this one yet</div></div>`
    : fallbackIcon(ex && ex.muscle_group);
}
window.__fallbackThumb = m => fallbackIcon(m);
function fmtDate(iso) {
  return new Date(iso).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", year: "numeric" });
}
function shareCode() {
  const chars = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
  let s = ""; for (let i = 0; i < 4; i++) s += chars[Math.floor(Math.random() * chars.length)];
  return "HLT-" + s;
}

/* ------------------------------------------- ExerciseDB match validation
   Hard rules: press != fly, incline/decline angle must match, equipment
   must match. (Incline dumbbell press showing a fly was a real bug.) */
function edbValidate(name, equipment, cand) {
  const n = name.toLowerCase(), c = (cand.name || "").toLowerCase();
  const eq = (cand.equipments || []).join(" ").toLowerCase();
  const bad = [];
  if (/\bfly\b/.test(n) && !/fly/.test(c)) bad.push("fly");
  if (/press/.test(n) && /fly/.test(c)) bad.push("press!=fly");
  if (/press/.test(n) && !/press/.test(c)) bad.push("press");
  for (const a of ["incline", "decline"]) {
    if (n.includes(a) && !c.includes(a)) bad.push(a);
    if (!n.includes(a) && c.includes(a) && /bench|press|fly|curl/.test(n)) bad.push("no-" + a);
  }
  const eqMap = { dumbbell: "dumbbell", barbell: "barbell", cable: "cable", kettlebell: "kettlebell",
                  "smith machine": "smith", "ez bar": "ez", machine: "machine" };
  const want = eqMap[(equipment || "").toLowerCase()];
  if (want && !(c.includes(want) || eq.includes(want))) bad.push("equip");
  if (equipment === "Dumbbell" && /barbell/.test(c)) bad.push("db!=bb");
  if (equipment === "Barbell" && /dumbbell/.test(c)) bad.push("bb!=db");
  const fam = ["curl","squat","deadlift","lunge","crunch","raise","row","pulldown","extension",
               "pushdown","dip","shrug","hammer","pinwheel","arnold","preacher","concentration",
               "spider","kickback","goblet","hack","thrust","plank","twist","chin","calf",
               "abduction","adduction","hanging","pallof","mountain","farmer"];
  for (const f of fam) if (n.includes(f) && !c.includes(f)) bad.push(f);
  if (/pull up/.test(n) && !/pull.?up/.test(c)) bad.push("pullup");
  if (/assisted/.test(n) && !/assisted/.test(c)) bad.push("assisted");
  if (/close grip/.test(n) && !/close/.test(c)) bad.push("close");
  if (/squeeze/.test(n) && !/squeeze/.test(c)) bad.push("squeeze");
  if (/lateral/.test(n) && !/lateral/.test(c)) bad.push("lateral");
  if (/face pull/.test(n) && !/face pull/.test(c)) bad.push("facepull");
  if (/leg press/.test(n) && !/leg press/.test(c)) bad.push("legpress");
  if (/leg curl/.test(n) && !/leg curl/.test(c)) bad.push("legcurl");
  if (/romanian/.test(n) && !/romanian/.test(c)) bad.push("romanian");
  // reject gimmick variants unless asked for
  const gimmick = ["jump","bowling","exercise ball","superman","archer","alternating","march","thruster","single-arm","single arm","one arm","twisted","lunge with"];
  for (const g of gimmick) if (c.includes(g) && !n.includes(g.replace("single-arm","one arm"))) bad.push("gimmick:" + g);
  if (!/calf/.test(n) && /calf/.test(c)) bad.push("calf-mismatch");
  if (!/lunge/.test(n) && /lunge/.test(c)) bad.push("lunge-mismatch");
  if (!/curl/.test(n) && /curl/.test(c) && !/leg curl/.test(n)) bad.push("curl-mismatch");
  return bad;
}
async function edbLookup(name, equipment) {
  const q = name.replace(/\s*\([^)]*\)/g, "").trim();
  const queries = [q, q.toLowerCase()];
  for (const query of queries) {
    let res;
    try { res = await fetch(EDB_API + "?name=" + encodeURIComponent(query)); }
    catch (e) { return null; }
    if (res.status === 429) { await new Promise(r => setTimeout(r, 2500)); continue; }
    if (!res.ok) return null;
    const j = await res.json();
    const cands = (j.data || []).filter(c => edbValidate(name, equipment, c).length === 0);
    if (cands.length) {
      cands.sort((a, b) => a.name.length - b.name.length);
      return cands[0].gifUrl || null;
    }
  }
  return null;
}

/* ------------------------------------------------------------------ auth */
function setAuthMode(mode) {
  state.authMode = mode;
  $("tabSignIn").classList.toggle("on", mode === "signin");
  $("tabSignUp").classList.toggle("on", mode === "signup");
  $("authSubmit").textContent = mode === "signin" ? "Sign in" : "Create account";
  $("authPassword").autocomplete = mode === "signin" ? "current-password" : "new-password";
  setStatus("authStatus", "");
}
$("tabSignIn").onclick = () => setAuthMode("signin");
$("tabSignUp").onclick = () => setAuthMode("signup");
$("authForm").onsubmit = async e => {
  e.preventDefault();
  const email = $("authEmail").value.trim(), password = $("authPassword").value;
  $("authSubmit").disabled = true;
  setStatus("authStatus", state.authMode === "signin" ? "Signing in…" : "Creating account…");
  try {
    if (state.authMode === "signin") {
      const { error } = await sb.auth.signInWithPassword({ email, password });
      if (error) throw error;
      setStatus("authStatus", "Signed in.", "ok");
    } else {
      const { data, error } = await sb.auth.signUp({ email, password });
      if (error) throw error;
      if (data.session) setStatus("authStatus", "Account created — welcome in.", "ok");
      else setStatus("authStatus",
        "Account created. Check your email for a confirmation link, tap it, then come back and sign in.", "ok");
    }
  } catch (err) {
    let m = err.message || String(err);
    if (/email not confirmed/i.test(m)) m = "Email not confirmed yet — check your inbox for the confirmation link, then sign in.";
    if (/invalid login/i.test(m)) m = "Email or password didn't match. Try again, or create an account if you're new.";
    setStatus("authStatus", m, "err");
  } finally { $("authSubmit").disabled = false; }
};
$("signOutBtn").onclick = async () => { stopSync(); await sb.auth.signOut(); };

sb.auth.onAuthStateChange(async (_event, session) => {
  state.user = session ? session.user : null;
  if (state.user) {
    $("authView").classList.add("hidden");
    $("appView").classList.remove("hidden");
    await loadAll();
  } else {
    $("appView").classList.add("hidden");
    $("authView").classList.remove("hidden");
    state.active = null;
  }
});

/* -------------------------------------------------------------- data load */
async function loadAll() {
  const uid = state.user.id;
  const [prof, exs, routines] = await Promise.all([
    sb.from("profiles").select("*").eq("id", uid).maybeSingle(),
    sb.from("exercises").select("*").order("name"),
    sb.from("routines").select("*, routine_exercises(*, exercises(name))")
      .eq("owner_id", uid).order("created_at")
  ]);
  state.profile = prof.data || { display_name: state.user.email.split("@")[0] };
  $("userLine").textContent = "Signed in as " + (state.profile.display_name || state.user.email);
  state.exercises = exs.data || [];
  state.exById = {}; state.exByName = {};
  for (const ex of state.exercises) {
    state.exById[ex.id] = ex;
    if (!state.exByName[ex.name.toLowerCase()] || ex.owner_id === uid)
      state.exByName[ex.name.toLowerCase()] = ex;
  }
  state.routines = routines.data || [];
  await loadHistory();
  renderHome(); renderRoutines(); renderExercises(); renderStats();
  await resumeActive();
}
async function loadHistory() {
  const uid = state.user.id;
  const { data } = await sb.from("sessions")
    .select("*, session_exercises(*, set_logs(*))")
    .or(`owner_id.eq.${uid},partner_id.eq.${uid}`)
    .order("started_at", { ascending: false }).limit(400);
  state.history = data || [];
  computePerf();
}
function computePerf() {
  // PR + last performance per exercise, from MY done sets in finished/imported sessions
  const uid = state.user.id, perf = {};
  const finished = state.history.filter(s => s.status === "finished")
    .sort((a, b) => new Date(a.started_at) - new Date(b.started_at));
  for (const s of finished) {
    for (const se of (s.session_exercises || [])) {
      const mine = (se.set_logs || []).filter(l => l.user_id === uid && l.done && l.weight_lbs != null && l.reps);
      if (!mine.length) continue;
      const p = perf[se.exercise_id] || (perf[se.exercise_id] = { pr: null, last: null, lastDate: null, sessions: 0 });
      p.sessions++;
      for (const l of mine) {
        if (l.set_type === "warmup") continue;
        if (!p.pr || +l.weight_lbs > p.pr.w || (+l.weight_lbs === p.pr.w && l.reps > p.pr.r))
          p.pr = { w: +l.weight_lbs, r: l.reps, date: s.started_at };
      }
      const best = mine.filter(l => l.set_type !== "warmup")
        .sort((a, b) => (+b.weight_lbs * b.reps) - (+a.weight_lbs * a.reps))[0] || mine[0];
      p.last = { w: +best.weight_lbs, r: best.reps };
      p.lastDate = s.started_at;
    }
  }
  state.perf = perf;
}
function exByName(name) { return state.exByName[name.toLowerCase()] || null; }

/* ------------------------------------------------------------------ views */
function showView(v) {
  for (const name of ["home","routines","exercises","session","stats"])
    $("view-" + name).classList.toggle("hidden", name !== v);
  document.querySelectorAll("#tabBar button").forEach(b =>
    b.classList.toggle("on", b.dataset.view === v));
  window.scrollTo(0, 0);
}
document.querySelectorAll("#tabBar button").forEach(b =>
  b.onclick = () => showView(b.dataset.view));

/* home stats bar: day streak / this week / total, from loaded history.
   Finished sessions only (incl. Hevy imports + partner workouts, same set
   the Stats view counts). Dates are local, by started_at. */
function renderStatsBar() {
  if (!$("statsBar")) return;
  const finished = (state.history || []).filter(s => s.status === "finished");
  const dayKey = d => d.getFullYear() + "-" + d.getMonth() + "-" + d.getDate();
  const days = new Set(finished.map(s => dayKey(new Date(s.started_at))));
  const now = new Date();
  let streak = 0;
  const cursor = new Date(now); cursor.setHours(0, 0, 0, 0);
  if (!days.has(dayKey(cursor))) cursor.setDate(cursor.getDate() - 1); // yesterday still counts
  while (days.has(dayKey(cursor))) { streak++; cursor.setDate(cursor.getDate() - 1); }
  const monday = new Date(now);
  monday.setDate(now.getDate() - ((now.getDay() + 6) % 7)); monday.setHours(0, 0, 0, 0);
  const nextMonday = new Date(monday); nextMonday.setDate(monday.getDate() + 7);
  const week = finished.filter(s => {
    const d = new Date(s.started_at); return d >= monday && d < nextMonday;
  }).length;
  $("sbStreak").textContent = streak;
  $("sbWeek").textContent = week;
  $("sbTotal").textContent = finished.length;
  $("sbStatsLink").onclick = () => showView("stats");
}

/* ------------------------------------------------------------------- home */
function renderHome() {
  renderStatsBar();
  $("builtinList").innerHTML = BUILTINS.map((b, i) => `
    <div class="exrow"><div class="grow"><div class="nm">${esc(b.name)}</div>
    <div class="meta">${esc(b.blurb)} · ${b.items.length} exercises</div></div>
    <button class="btn small" data-builtin="${i}" type="button">Start</button></div>`).join("");
  document.querySelectorAll("[data-builtin]").forEach(btn => btn.onclick = async () => {
    const b = BUILTINS[+btn.dataset.builtin];
    btn.disabled = true; setStatus("homeStatus", "Starting " + b.name + "…");
    try {
      const items = b.items.map(([name, sets, reps]) => {
        const ex = exByName(name);
        if (!ex) throw new Error("Library is missing " + name + " — run schema.sql seed first.");
        return { exercise_id: ex.id, sets, reps };
      });
      await startSession(b.name, items, "app");
      setStatus("homeStatus", "");
    } catch (e) { setStatus("homeStatus", e.message, "err"); }
    btn.disabled = false;
  });
  // generate chips
  $("genFocus").innerHTML = Object.keys(GEN_SLOTS).map(f =>
    `<button class="chip ${f === state.genFocus ? "on" : ""}" data-gf="${f}" type="button">${f}</button>`).join("");
  $("genTime").innerHTML = [30,45,60].map(t =>
    `<button class="chip ${t === state.genTime ? "on" : ""}" data-gt="${t}" type="button">${t} min</button>`).join("");
  document.querySelectorAll("[data-gf]").forEach(c => c.onclick = () => { state.genFocus = c.dataset.gf; renderHome(); });
  document.querySelectorAll("[data-gt]").forEach(c => c.onclick = () => { state.genTime = +c.dataset.gt; renderHome(); });
}
$("genBtn").onclick = () => {
  const slots = GEN_SLOTS[state.genFocus][state.genTime];
  const lastIds = new Set();
  const last = state.history.find(s => s.status === "finished");
  if (last) for (const se of last.session_exercises || []) lastIds.add(se.exercise_id);
  const used = new Set(), items = [];
  for (const slot of slots) {
    let pool = state.exercises.filter(e => e.pattern === slot && !used.has(e.id)
      && !/treadmill|running|cycling|elliptical|stair/i.test(e.name));
    if (!pool.length) pool = state.exercises.filter(e => e.pattern === slot && !used.has(e.id));
    if (!pool.length) continue;
    const weighted = [];
    for (const e of pool) { const w = lastIds.has(e.id) ? 1 : 4; for (let i = 0; i < w; i++) weighted.push(e); }
    const pick = weighted[Math.floor(Math.random() * weighted.length)];
    used.add(pick.id);
    items.push({ exercise_id: pick.id, sets: state.genTime === 30 ? 3 : 3, reps: "8-12" });
  }
  state.genDraft = { title: state.genFocus + " · " + state.genTime + " min", items };
  $("genPreview").innerHTML = `<div class="lbl">Your workout</div>` + items.map(it => {
    const ex = state.exById[it.exercise_id];
    return `<div class="exrow">${thumbHTML(ex)}<div class="grow"><div class="nm">${esc(ex.name)}</div>
      <div class="meta">${esc(ex.muscle_group)} · ${it.sets} × ${it.reps}</div></div></div>`;
  }).join("") + `<div class="row" style="margin-top:12px">
      <button class="btn" id="genStart" type="button">Start this workout</button>
      <button class="btn secondary" id="genSave" type="button">Save as routine</button></div>`;
  setStatus("genStatus", "Generated — preview above. Regenerate for a different draw.", "ok");
  $("genStart").onclick = async () => {
    try { await startSession(state.genDraft.title, state.genDraft.items, "generated"); }
    catch (e) { setStatus("genStatus", e.message, "err"); }
  };
  $("genSave").onclick = async () => {
    try {
      await saveRoutine(state.genDraft.title, state.genDraft.items);
      setStatus("genStatus", "Saved to My routines.", "ok");
    } catch (e) { setStatus("genStatus", e.message, "err"); }
  };
};
$("joinBtn").onclick = async () => {
  const code = $("joinCode").value.trim().toUpperCase();
  if (!code) { setStatus("joinStatus", "Enter the code from your partner's session.", "err"); return; }
  $("joinBtn").disabled = true; setStatus("joinStatus", "Joining…");
  const { data, error } = await sb.rpc("join_session", { p_code: code });
  $("joinBtn").disabled = false;
  if (error) { setStatus("joinStatus", error.message, "err"); return; }
  const row = Array.isArray(data) ? data[0] : data;
  setStatus("joinStatus", "Joined " + (row.owner_name || "partner") + "'s " + row.title + ".", "ok");
  await loadHistory();
  await openSession(row.session_id);
};

/* ---------------------------------------------------------------- routines */
async function saveRoutine(name, items, routineId) {
  const uid = state.user.id;
  let rid = routineId;
  if (rid) {
    const { error } = await sb.from("routines").update({ name, updated_at: new Date().toISOString() }).eq("id", rid);
    if (error) throw error;
    await sb.from("routine_exercises").delete().eq("routine_id", rid);
  } else {
    const { data, error } = await sb.from("routines").insert({ owner_id: uid, name }).select().single();
    if (error) throw error;
    rid = data.id;
  }
  const rows = items.map((it, i) => ({
    routine_id: rid, exercise_id: it.exercise_id, position: i,
    target_sets: it.sets || 3, target_reps: it.reps || "8-12",
    superset_group: it.superset_group ?? null
  }));
  const { error } = await sb.from("routine_exercises").insert(rows);
  if (error) throw error;
  await loadAll();
  return rid;
}
function renderRoutines() {
  const el = $("routineList");
  if (!state.routines.length) {
    el.innerHTML = `<p class="sub">No routines yet. Build one, or save a generated workout.</p>`;
    return;
  }
  el.innerHTML = state.routines.map(r => {
    const items = (r.routine_exercises || []).sort((a, b) => a.position - b.position);
    return `<div class="exrow"><div class="grow"><div class="nm">${esc(r.name)}</div>
      <div class="meta">${items.map(i => esc(i.exercises ? i.exercises.name : "")).join(" · ")}</div></div>
      <button class="btn small" data-rstart="${r.id}" type="button">Start</button>
      <button class="iconbtn" data-redit="${r.id}" type="button" aria-label="Edit">✎</button>
      <button class="iconbtn" data-rdel="${r.id}" type="button" aria-label="Delete">×</button></div>`;
  }).join("");
  el.querySelectorAll("[data-rstart]").forEach(b => b.onclick = async () => {
    const r = state.routines.find(x => x.id === b.dataset.rstart);
    const items = (r.routine_exercises || []).sort((a, b) => a.position - b.position)
      .map(i => ({ exercise_id: i.exercise_id, sets: i.target_sets, reps: i.target_reps, superset_group: i.superset_group }));
    try { await startSession(r.name, items, "app"); }
    catch (e) { setStatus("routineStatus", e.message, "err"); }
  });
  el.querySelectorAll("[data-redit]").forEach(b => b.onclick = () =>
    openRoutineEditor(state.routines.find(x => x.id === b.dataset.redit)));
  el.querySelectorAll("[data-rdel]").forEach(b => b.onclick = async () => {
    const r = state.routines.find(x => x.id === b.dataset.rdel);
    if (!confirm("Delete routine “" + r.name + "”?")) return;
    const { error } = await sb.from("routines").delete().eq("id", r.id);
    if (error) { setStatus("routineStatus", error.message, "err"); return; }
    setStatus("routineStatus", "Deleted " + r.name + ".", "ok");
    await loadAll();
  });
}
$("newRoutineBtn").onclick = () => openRoutineEditor(null);
function openRoutineEditor(routine) {
  const draft = {
    id: routine ? routine.id : null,
    name: routine ? routine.name : "",
    items: routine ? (routine.routine_exercises || []).sort((a, b) => a.position - b.position)
      .map(i => ({ exercise_id: i.exercise_id, sets: i.target_sets, reps: i.target_reps, superset_group: i.superset_group })) : []
  };
  ssNormalize(draft.items);
  const root = $("routineEditor");
  function draw() {
    root.innerHTML = `<div class="card"><h2>${draft.id ? "Edit routine" : "New routine"}</h2>
      <div class="lbl">Name</div><input id="reName" value="${esc(draft.name)}" placeholder="Routine name" />
      <div class="lbl">Exercises</div>
      <div id="reItems">${(() => { const labels = ssLabels(draft.items);
        return draft.items.map((it, i) => {
        const ex = state.exById[it.exercise_id];
        const linked = ssLinked(draft.items, i);
        return `<div class="ss-item ${labels[i] ? "ss-in" : ""} ${linked ? "ss-linknext" : ""}">
          <div class="exrow">${thumbHTML(ex)}<div class="grow"><div class="nm">${labels[i] ? `<span class="ss-badge">${labels[i]}</span> ` : ""}${esc(ex ? ex.name : "?")}</div>
          <div class="meta">${it.sets} × ${esc(it.reps)}${labels[i] ? " · superset " + labels[i] : ""}</div></div>
          <button class="iconbtn" data-reup="${i}" type="button" aria-label="Move up">↑</button>
          <button class="iconbtn" data-rerm="${i}" type="button" aria-label="Remove">×</button></div>
          ${i < draft.items.length - 1 ? ssToggleHTML(linked, `data-ress="${i}"`) : ""}
        </div>`;
      }).join(""); })() || '<p class="sub">Add exercises below.</p>'}</div>
      <p class="sub">Superset: link an exercise with the next one — do them back to back, rest after the last in the group. Link two in a row for a group of three.</p>
      <button class="btn secondary" id="reAddBtn" type="button">+ Add exercise</button>
      <div style="height:12px"></div>
      <div class="row"><button class="btn" id="reSave" type="button">Save routine</button>
      <button class="btn secondary" id="reCancel" type="button">Cancel</button></div>
      <div class="status info" id="reStatus" aria-live="polite"></div></div>`;
    root.scrollIntoView({ behavior: "smooth" });
    $("reName").oninput = e => draft.name = e.target.value;
    root.querySelectorAll("[data-rerm]").forEach(b => b.onclick = () => {
      draft.items.splice(+b.dataset.rerm, 1); ssNormalize(draft.items); draw();
    });
    root.querySelectorAll("[data-reup]").forEach(b => b.onclick = () => {
      const i = +b.dataset.reup;
      if (i > 0) { [draft.items[i-1], draft.items[i]] = [draft.items[i], draft.items[i-1]]; ssNormalize(draft.items); draw(); }
    });
    root.querySelectorAll("[data-ress]").forEach(b => b.onclick = () => {
      ssToggle(draft.items, +b.dataset.ress); draw();
    });
    $("reAddBtn").onclick = () => openExercisePicker(ex => {
      draft.items.push({ exercise_id: ex.id, sets: 3, reps: "8-12", superset_group: null });
      draw();
      setStatus("reStatus", "Added " + ex.name + ".", "ok");
    });
    $("reCancel").onclick = () => { root.innerHTML = ""; };
    $("reSave").onclick = async () => {
      if (!draft.name.trim()) { setStatus("reStatus", "Give the routine a name.", "err"); return; }
      if (!draft.items.length) { setStatus("reStatus", "Add at least one exercise.", "err"); return; }
      $("reSave").disabled = true;
      try {
        await saveRoutine(draft.name.trim(), draft.items, draft.id);
        root.innerHTML = "";
        setStatus("routineStatus", "Saved " + draft.name.trim() + ".", "ok");
      } catch (e) { setStatus("reStatus", e.message, "err"); $("reSave").disabled = false; }
    };
  }
  draw();
}

/* --------------------------------------------------------------- exercises */
function renderExercises() {
  $("exMuscleChips").innerHTML = ["All", ...MUSCLES].map(m =>
    `<button class="chip ${m === state.exMuscle ? "on" : ""}" data-m="${m}" type="button">${m}</button>`).join("");
  document.querySelectorAll("[data-m]").forEach(c => c.onclick = () => { state.exMuscle = c.dataset.m; renderExercises(); });
  const q = ($("exSearch").value || "").trim().toLowerCase();
  const list = state.exercises.filter(e =>
    (state.exMuscle === "All" || e.muscle_group === state.exMuscle) &&
    (!q || e.name.toLowerCase().includes(q)));
  $("exList").innerHTML = list.map(ex => {
    const p = state.perf[ex.id];
    return `<div class="exrow" data-exdetail="${ex.id}" style="cursor:pointer">${thumbHTML(ex)}
      <div class="grow"><div class="nm">${esc(ex.name)}${ex.owner_id ? ' <span class="ss-badge">custom</span>' : ""}</div>
      <div class="meta">${esc(ex.muscle_group)} · ${esc(ex.equipment)}${p && p.pr ? ` · PR ${p.pr.w}×${p.pr.r}` : ""}</div></div></div>`;
  }).join("") || '<p class="sub">No exercises match.</p>';
  document.querySelectorAll("[data-exdetail]").forEach(r => r.onclick = () =>
    openExerciseDetail(state.exById[r.dataset.exdetail]));
  setStatus("exStatus", list.length + " exercises", "info");
}
$("exSearch").oninput = () => renderExercises();
function openExerciseDetail(ex) {
  if (!ex) return;
  const p = state.perf[ex.id];
  $("modalRoot").innerHTML = `<div class="modal" id="modalBg"><div class="sheet">
    <h2 style="margin:0 0 12px">${esc(ex.name)}</h2>
    ${thumbHTML(ex, true)}
    <div style="height:12px"></div>
    <div class="kv"><span>Primary</span><b>${esc(ex.muscle_group)}</b></div>
    <div class="kv"><span>Equipment</span><b>${esc(ex.equipment)}</b></div>
    ${p && p.pr ? `<div class="kv"><span>Personal record</span><b>${p.pr.w} lb × ${p.pr.r}</b></div>` : ""}
    ${p && p.last ? `<div class="kv"><span>Last time</span><b>${p.last.w} lb × ${p.last.r} · ${fmtDate(p.lastDate)}</b></div>` : ""}
    ${!ex.gif_url ? `<div style="height:12px"></div><button class="btn secondary" id="findPic" type="button">Find picture on ExerciseDB</button>
    <div class="status info" id="findPicStatus" aria-live="polite"></div>` : ""}
    <div style="height:12px"></div>
    <button class="btn" id="modalClose" type="button">Close</button>
  </div></div>`;
  $("modalClose").onclick = () => $("modalRoot").innerHTML = "";
  $("modalBg").onclick = e => { if (e.target.id === "modalBg") $("modalRoot").innerHTML = ""; };
  const fp = $("findPic");
  if (fp) fp.onclick = async () => {
    fp.disabled = true; setStatus("findPicStatus", "Searching ExerciseDB…");
    const url = await edbLookup(ex.name, ex.equipment);
    if (!url) { setStatus("findPicStatus", "No matching animation found — keeping the fallback icon.", "err"); fp.disabled = false; return; }
    if (ex.owner_id === state.user.id) {
      await sb.from("exercises").update({ gif_url: url }).eq("id", ex.id);
    }
    ex.gif_url = url;
    setStatus("findPicStatus", "Found it.", "ok");
    renderExercises(); openExerciseDetail(ex);
  };
}
$("customMuscle").innerHTML = MUSCLES.map(m => `<option>${m}</option>`).join("");
$("customEquip").innerHTML = EQUIPMENT.map(m => `<option>${m}</option>`).join("");
$("customAddBtn").onclick = async () => {
  const name = $("customName").value.trim();
  if (!name) { setStatus("customStatus", "Name the exercise first.", "err"); return; }
  if (exByName(name)) { setStatus("customStatus", "That exercise is already in the library.", "err"); return; }
  $("customAddBtn").disabled = true;
  setStatus("customStatus", "Adding — looking up its picture on ExerciseDB…");
  const muscle = $("customMuscle").value, equip = $("customEquip").value;
  const gif = await edbLookup(name, equip);
  const pattern = /squat/.test(name.toLowerCase()) ? "squat" : /deadlift|hinge|thrust/.test(name.toLowerCase()) ? "hinge"
    : /row|pull|chin/.test(name.toLowerCase()) ? "pull" : /press|dip|push/.test(name.toLowerCase()) ? "push"
    : /curl|extension|pushdown|kickback/.test(name.toLowerCase()) ? "arms"
    : /crunch|plank|twist|sit/.test(name.toLowerCase()) ? "core" : "other";
  const { data, error } = await sb.from("exercises").insert({
    name, muscle_group: muscle, equipment: equip, pattern, gif_url: gif, owner_id: state.user.id
  }).select().single();
  $("customAddBtn").disabled = false;
  if (error) { setStatus("customStatus", error.message, "err"); return; }
  state.exercises.push(data); state.exById[data.id] = data;
  state.exByName[data.name.toLowerCase()] = data;
  $("customName").value = "";
  renderExercises();
  setStatus("customStatus", gif ? "Added " + name + " with its ExerciseDB animation."
                                 : "Added " + name + " (no matching animation — fallback icon).", "ok");
};

/* Equipment is a real column (seed + custom form). Imported/unknown rows
   can be "Other" — derive those from name keywords for filtering. */
function equipOf(ex) {
  if (ex && ex.equipment && ex.equipment !== "Other") return ex.equipment;
  const n = (ex && ex.name || "").toLowerCase();
  if (/smith/.test(n)) return "Smith Machine";
  if (/ez bar|ez-bar/.test(n)) return "EZ Bar";
  if (/dumbbell/.test(n)) return "Dumbbell";
  if (/barbell/.test(n)) return "Barbell";
  if (/cable|rope pushdown|lat pulldown|face pull/.test(n)) return "Cable";
  if (/kettlebell/.test(n)) return "Kettlebell";
  if (/machine|leg press|pec deck|treadmill|elliptical|stair|rowing machine/.test(n)) return "Machine";
  if (/pull.?up|chin.?up|push.?up|\bdip\b|plank|crunch|sit.?up|hanging|bodyweight/.test(n)) return "Bodyweight";
  return "Other";
}

/* ------------------------------------------------- add-exercise picker
   Full-screen page: search + filter by primary muscle + equipment
   available, sort name/muscle/equipment. onPick(exercise) adds and the
   picker closes, returning to the workout / routine builder. */
function openExercisePicker(onPick, title) {
  const pick = { q: "", muscle: "All", equip: "All", sort: "name" };
  const muscles = ["All", ...MUSCLES.filter(m => state.exercises.some(e => e.muscle_group === m))];
  const equips = ["All", ...EQUIPMENT.filter(m => state.exercises.some(e => equipOf(e) === m))];
  function results() {
    const q = pick.q.trim().toLowerCase();
    const list = state.exercises.filter(e =>
      (pick.muscle === "All" || e.muscle_group === pick.muscle) &&
      (pick.equip === "All" || equipOf(e) === pick.equip) &&
      (!q || e.name.toLowerCase().includes(q)));
    const byName = (a, b) => a.name.localeCompare(b.name);
    if (pick.sort === "muscle") list.sort((a, b) => a.muscle_group.localeCompare(b.muscle_group) || byName(a, b));
    else if (pick.sort === "equipment") list.sort((a, b) => equipOf(a).localeCompare(equipOf(b)) || byName(a, b));
    else list.sort(byName);
    return list;
  }
  function draw() {
    const list = results();
    $("modalRoot").innerHTML = `<div class="picker" role="dialog" aria-label="Add exercise">
      <div class="picker-head">
        <button class="btn secondary small" id="pickBack" type="button">‹ Back</button>
        <h2>${esc(title || "Add exercise")}</h2>
      </div>
      <input id="pickSearch" placeholder="Search exercises…" value="${esc(pick.q)}" />
      <div class="lbl">Primary muscle</div>
      <div class="chips">${muscles.map(m =>
        `<button class="chip ${m === pick.muscle ? "on" : ""}" data-pickmuscle="${m}" type="button">${m}</button>`).join("")}</div>
      <div class="lbl">Equipment available</div>
      <div class="chips">${equips.map(m =>
        `<button class="chip ${m === pick.equip ? "on" : ""}" data-pickequip="${m}" type="button">${m}</button>`).join("")}</div>
      <div class="lbl">Sort by</div>
      <select id="pickSort">
        <option value="name" ${pick.sort === "name" ? "selected" : ""}>Name A–Z</option>
        <option value="muscle" ${pick.sort === "muscle" ? "selected" : ""}>Primary muscle, then name</option>
        <option value="equipment" ${pick.sort === "equipment" ? "selected" : ""}>Equipment, then name</option>
      </select>
      <div class="status info" aria-live="polite">${list.length} exercise${list.length === 1 ? "" : "s"}</div>
      <div id="pickList">${list.map(ex => `<div class="exrow">${thumbHTML(ex)}
        <div class="grow"><div class="nm">${esc(ex.name)}</div>
        <div class="meta">${esc(ex.muscle_group)} · ${esc(equipOf(ex))}</div></div>
        <button class="btn small" data-pickadd="${ex.id}" type="button">+ Add</button></div>`).join("")
        || '<p class="sub">No exercises match those filters.</p>'}</div>
    </div>`;
    $("pickBack").onclick = () => { $("modalRoot").innerHTML = ""; };
    const search = $("pickSearch");
    search.oninput = e => {
      pick.q = e.target.value;
      const pos = search.selectionStart;
      draw();
      const s2 = $("pickSearch"); s2.focus(); s2.setSelectionRange(pos, pos);
    };
    document.querySelectorAll("[data-pickmuscle]").forEach(c => c.onclick = () => { pick.muscle = c.dataset.pickmuscle; draw(); });
    document.querySelectorAll("[data-pickequip]").forEach(c => c.onclick = () => { pick.equip = c.dataset.pickequip; draw(); });
    $("pickSort").onchange = e => { pick.sort = e.target.value; draw(); };
    document.querySelectorAll("[data-pickadd]").forEach(b => b.onclick = () => {
      const ex = state.exById[b.dataset.pickadd];
      $("modalRoot").innerHTML = "";
      if (ex) onPick(ex);
    });
  }
  draw();
  $("pickSearch").focus();
}

/* ----------------------------------------------------------------- session */
async function startSession(title, items, source) {
  if (state.active && state.active.session.status === "active")
    throw new Error("You already have an active workout — finish it first (Workout tab).");
  const uid = state.user.id;
  const { data: sess, error } = await sb.from("sessions")
    .insert({ owner_id: uid, title, status: "active", source: source || "app" })
    .select().single();
  if (error) throw error;
  const seRows = items.map((it, i) => ({
    session_id: sess.id, exercise_id: it.exercise_id, position: i,
    superset_group: it.superset_group ?? null
  }));
  const { data: ses, error: e2 } = await sb.from("session_exercises").insert(seRows).select();
  if (e2) throw e2;
  const setRows = [];
  ses.sort((a, b) => a.position - b.position).forEach((se, i) => {
    const n = items[i].sets || 3;
    for (let s = 0; s < n; s++)
      setRows.push({ session_id: sess.id, session_exercise_id: se.id, user_id: uid, set_index: s });
  });
  const { error: e3 } = await sb.from("set_logs").insert(setRows);
  if (e3) throw e3;
  await loadHistory();
  await openSession(sess.id);
}
async function resumeActive() {
  const uid = state.user.id;
  const act = state.history.find(s => s.status === "active" &&
    (s.owner_id === uid || s.partner_id === uid));
  const card = $("activeCard");
  if (act) {
    card.classList.remove("hidden");
    card.innerHTML = `<h2>Workout in progress</h2>
      <p class="sub" style="margin-top:0">${esc(act.title)} · started ${fmtDate(act.started_at)}</p>
      <button class="btn" id="resumeBtn" type="button">Resume workout</button>`;
    $("resumeBtn").onclick = () => openSession(act.id);
  } else {
    card.classList.add("hidden"); card.innerHTML = "";
  }
  renderSession();
}
async function openSession(sessionId) {
  const { data, error } = await sb.from("sessions")
    .select("*, session_exercises(*, set_logs(*))")
    .eq("id", sessionId).single();
  if (error) throw error;
  state.active = { session: data };
  mergeLocalNotes(data);
  // partner names
  const ids = [data.owner_id, data.partner_id].filter(Boolean);
  const { data: profs } = await sb.from("profiles").select("id, display_name").in("id", ids);
  state.active.names = {};
  for (const p of profs || []) state.active.names[p.id] = p.display_name;
  showView("session");
  renderSession();
  startSync();
}
function mySets(se) {
  return (se.set_logs || []).filter(l => l.user_id === state.user.id)
    .sort((a, b) => a.set_index - b.set_index);
}
function partnerSets(se) {
  return (se.set_logs || []).filter(l => l.user_id !== state.user.id)
    .sort((a, b) => a.set_index - b.set_index);
}
function progressOf(userId) {
  const a = state.active; if (!a) return 0;
  let total = 0, done = 0;
  for (const se of a.session.session_exercises || [])
    for (const l of se.set_logs || [])
      if (l.user_id === userId) { total++; if (l.done) done++; }
  return total ? Math.round(100 * done / total) : 0;
}

/* supersets: a group is a run of consecutive exercises sharing a
   superset_group. Labels A1/A2, B1/B2... by run order. */
function ssRuns(items) {
  const runs = []; let i = 0;
  while (i < items.length) {
    const g = items[i].superset_group;
    if (g == null) { i++; continue; }
    let j = i;
    while (j + 1 < items.length && items[j + 1].superset_group === g) j++;
    if (j > i) runs.push([i, j]);
    i = j + 1;
  }
  return runs;
}
function ssLabels(items) {
  const labels = items.map(() => null);
  ssRuns(items).forEach(([a, b], r) => {
    const letter = String.fromCharCode(65 + (r % 26));
    for (let i = a; i <= b; i++) labels[i] = letter + (i - a + 1);
  });
  return labels;
}
function ssLinked(items, i) {
  return i < items.length - 1 && items[i].superset_group != null &&
    items[i].superset_group === items[i + 1].superset_group;
}
/* Reassign clean group ids from current links; singletons become null. */
function ssNormalize(items) {
  const links = items.map((_, i) => ssLinked(items, i));
  let g = 0;
  items.forEach(it => { it.superset_group = null; });
  for (let i = 0; i < items.length; i++) {
    if (!links[i]) continue;
    let j = i;
    while (links[j]) j++;
    for (let k = i; k <= j; k++) items[k].superset_group = g;
    g++; i = j;
  }
  return items;
}
function ssToggle(items, i) {
  const links = items.map((_, k) => ssLinked(items, k));
  if (i < 0 || i >= items.length - 1) return items;
  links[i] = !links[i];
  let g = 0;
  items.forEach(it => { it.superset_group = null; });
  for (let k = 0; k < items.length; k++) {
    if (!links[k]) continue;
    let j = k;
    while (links[j]) j++;
    for (let m = k; m <= j; m++) items[m].superset_group = g;
    g++; k = j;
  }
  return items;
}
function ssToggleHTML(linked, attr) {
  return `<button class="ss-toggle ${linked ? "on" : ""}" ${attr} type="button" aria-pressed="${linked}">${
    linked ? "✓ Superset with next — tap to unlink" : "⛓ Superset with next"}</button>`;
}

function renderSession() {
  const root = $("sessionRoot");
  const a = state.active;
  if (!a || a.session.status !== "active") {
    root.innerHTML = `<div class="card"><h2>No active workout</h2>
      <p class="sub">Start one from Home or Routines, or join your partner's with a code.</p>
      <button class="btn" onclick="document.querySelector('[data-view=home]').click()" type="button">Go to Home</button></div>`;
    return;
  }
  const s = a.session, uid = state.user.id;
  const isOwner = s.owner_id === uid;
  const partnerId = isOwner ? s.partner_id : s.owner_id;
  const ses = (s.session_exercises || []).slice().sort((x, y) => x.position - y.position);
  root.innerHTML = `
    <div class="card">
      <div class="row" style="align-items:center">
        <h2 style="margin:0;flex:1">${esc(s.title)}</h2>
        <button class="chip ${state.restEnabled ? "on" : ""}" id="restToggle" type="button"
          aria-pressed="${state.restEnabled}" style="flex:0 0 auto">Rest timer: ${state.restEnabled ? "On" : "Off"}</button>
      </div>
      <div class="sub">${fmtDate(s.started_at)}${partnerId ? " · with " + esc(a.names[partnerId] || "partner") : ""}</div>
      <div class="lbl">You · ${progressOf(uid)}%</div>
      <div class="bar"><i style="width:${progressOf(uid)}%"></i></div>
      ${partnerId ? `<div class="lbl">${esc(a.names[partnerId] || "Partner")} · ${progressOf(partnerId)}%</div>
      <div class="bar"><i style="width:${progressOf(partnerId)}%"></i></div>` : ""}
      <div class="row">
        <button class="btn secondary" id="partnerCodeBtn" type="button">${s.share_code ? "Partner code: " + esc(s.share_code) : "Partner code"}</button>
        <button class="btn" id="finishBtn" type="button">Finish workout</button>
      </div>
      <div style="height:8px"></div>
      <button class="btn danger" id="discardBtn" type="button">${isOwner ? "Discard workout" : "Leave workout"}</button>
      <div id="discardBox"></div>
      <div id="partnerCodeBox"></div>
      <div class="status info" id="sessionStatus" aria-live="polite"></div>
    </div>
    ${ses.map((se, i) => sessionExerciseHTML(se, i, ses)).join("")}
    <div class="card"><h3>Add exercise</h3>
      <button class="btn secondary" id="sessAddBtn" type="button">+ Add exercise</button>
      <div class="status info" id="sessAddStatus" aria-live="polite"></div>
    </div>`;
  renderRestBar();
  $("restToggle").onclick = async () => {
    state.restEnabled = !state.restEnabled;
    localStorage.setItem("healthy-rest-enabled", state.restEnabled ? "on" : "off");
    if (!state.restEnabled && s.rest_ends_at && s.rest_started_by === uid) {
      // my timer: stop it for real; partner's timer just hides on this device
      s.rest_ends_at = null; state.restForSe = null; state.restForSet = null;
      await sb.from("sessions").update({ rest_ends_at: null }).eq("id", s.id);
    }
    renderSession();
    setStatus("sessionStatus", state.restEnabled
      ? "Rest timer on — it starts under the exercise when you check a set."
      : "Rest timer off — checking sets won't start a timer.", "ok");
  };
  $("sessAddBtn").onclick = () => openExercisePicker(async ex => {
    try {
      const se = await addSessionExercise(ex.id);
      setStatus("sessAddStatus", "Added " + ex.name + ".", "ok");
      const card = document.querySelector(`[data-se="${se.id}"]`);
      if (card) card.scrollIntoView({ behavior: "smooth", block: "center" });
    } catch (err) { setStatus("sessAddStatus", err.message, "err"); }
  });
  $("finishBtn").onclick = finishSession;
  $("discardBtn").onclick = () => {
    const box = $("discardBox");
    box.innerHTML = `<div class="confirmbox"><span>${isOwner
      ? "Discard “" + esc(s.title) + "”? The whole workout" +
        (partnerId ? " — including your partner's sets" : "") + " is deleted. This can't be undone."
      : "Leave “" + esc(s.title) + "”? It stays in " +
        esc(a.names[s.owner_id] || "your partner") + "'s history; you just drop out."}</span>
      <div class="row"><button class="btn danger small" id="discardYes" type="button">${isOwner ? "Discard" : "Leave"}</button>
      <button class="btn secondary small" id="discardNo" type="button">Cancel</button></div></div>`;
    $("discardNo").onclick = () => { box.innerHTML = ""; };
    $("discardYes").onclick = async () => {
      $("discardYes").disabled = true;
      try {
        if (isOwner) {
          // session_exercises + set_logs cascade-delete with the session row
          const { data, error } = await sb.from("sessions").delete()
            .eq("id", s.id).eq("owner_id", uid).select("id");
          if (error) throw error;
          if (!data || !data.length) throw new Error("Couldn't delete — it may already be gone.");
        } else {
          const { error } = await sb.from("sessions")
            .update({ partner_id: null }).eq("id", s.id);
          if (error) throw error;
        }
        stopSync();
        state.active = null;
        await loadHistory();
        renderHome(); renderStats(); renderSession(); resumeActive();
        showView("home");
        setStatus("homeStatus", isOwner
          ? "Discarded “" + s.title + "”." : "Left “" + s.title + "”.", "ok");
      } catch (err) {
        box.innerHTML = "";
        setStatus("sessionStatus", err.message || String(err), "err");
      }
    };
  };
  $("partnerCodeBtn").onclick = async () => {
    if (!s.share_code) {
      const code = shareCode();
      const { error } = await sb.from("sessions").update({ share_code: code }).eq("id", s.id);
      if (error) { setStatus("sessionStatus", error.message, "err"); return; }
      s.share_code = code;
    }
    $("partnerCodeBox").innerHTML = `<div style="height:12px"></div><div class="code">${esc(s.share_code)}</div>
      <p class="sub" style="text-align:center">Your partner signs in, taps Partner workout on Home, and enters this code.</p>`;
    $("partnerCodeBtn").textContent = "Partner code: " + s.share_code;
  };
  bindSessionInputs();
}
function sessionExerciseHTML(se, idx, ses) {
  const ex = state.exById[se.exercise_id] || { name: "Exercise", muscle_group: "" };
  const p = state.perf[se.exercise_id];
  const mine = mySets(se), theirs = partnerSets(se);
  const a = state.active;
  const partnerName = theirs.length ? (a.names[theirs[0].user_id] || "Partner") : null;
  const labels = ssLabels(ses || [se]);
  const label = labels[idx || 0];
  const linked = ses ? ssLinked(ses, idx) : false;
  const linkedFromPrev = ses && idx > 0 ? ssLinked(ses, idx - 1) : false;
  return `<div class="card ${label ? "ss-card" : ""} ${linkedFromPrev ? "ss-cont" : ""} ${linked ? "ss-linknext" : ""}" data-se="${se.id}">
    <div class="exrow" style="border:0;padding-top:0">${thumbHTML(ex)}
      <div class="grow"><div class="nm">${label ? `<span class="ss-badge">${label}</span> ` : ""}${esc(ex.name)}${label ? `<span class="ss-badge">superset ${label}</span>` : ""}</div>
      <div class="meta">${esc(ex.muscle_group)} · ${esc(ex.equipment || "")}</div>
      ${p && p.last ? `<div class="prev">Last: ${p.last.w} lb × ${p.last.r}${p.pr ? ` · PR ${p.pr.w}×${p.pr.r}` : ""}</div>` : ""}</div>
    </div>
    <div class="setgrid" style="color:var(--muted);font-size:12px;font-weight:800">
      <div style="text-align:center">SET</div><div style="text-align:center">LB</div>
      <div style="text-align:center">REPS</div><div></div></div>
    ${mine.map(l => setRowHTML(se, l, p)).join("")}
    <div class="row" style="margin-top:8px">
      <button class="btn secondary small" data-addset="${se.id}" type="button">+ Add set</button>
      <button class="btn secondary small" data-rmset="${se.id}" type="button">− Remove set</button>
    </div>
    <div class="row" style="margin-top:8px">
      <button class="btn secondary small" data-replaceex="${se.id}" type="button">⇄ Replace</button>
      <button class="btn secondary small" data-noteex="${se.id}" type="button" aria-expanded="${!!state.noteOpen[se.id]}">${state.noteOpen[se.id] ? "Hide note" : (se.note ? "📝 Note ✓" : "📝 Note")}</button>
      <button class="btn danger small" data-removeex="${se.id}" type="button">Remove</button>
    </div>
    <div data-confirmbox="${se.id}"></div>
    ${state.noteOpen[se.id] ? `<div class="notewrap">
      <textarea data-noteinput="${se.id}" rows="3" placeholder="Note for ${esc(ex.name)}…">${esc(se.note || "")}</textarea>
      <div class="row" style="margin-top:6px">
        <button class="btn small" data-notesave="${se.id}" type="button">Save note</button>
        <button class="btn secondary small" data-notehide="${se.id}" type="button">Hide</button>
      </div>
      <div class="status info" data-notestatus="${se.id}" aria-live="polite"></div>
    </div>` : ""}
    <div class="status info" data-setstatus="${se.id}" aria-live="polite"></div>
    <div data-restfor="${se.id}"></div>
    ${ses && idx < ses.length - 1 ? ssToggleHTML(linked, `data-sstoggle="${se.id}"`) : ""}
    <div class="status info" data-ssstatus="${se.id}" aria-live="polite"></div>
    ${theirs.length ? `<div class="partner-sets"><div class="who">${esc(partnerName)}</div>
      ${theirs.map(l => `<div class="kv"><span>Set ${l.set_index + 1}${l.set_type !== "normal" ? " · " + l.set_type : ""}</span>
        <b>${l.weight_lbs ?? "—"} lb × ${l.reps ?? "—"} ${l.done ? "✓" : ""}</b></div>`).join("")}</div>` : ""}
  </div>`;
}
function setRowHTML(se, l, p) {
  const isPR = l.done && p && p.pr && +l.weight_lbs > p.pr.w && l.set_type !== "warmup";
  return `<div class="setgrid" data-setrow="${l.id}">
    <div class="setno">${l.set_index + 1}${isPR ? '<span class="prbadge">PR</span>' : ""}</div>
    <input inputmode="decimal" placeholder="lb" value="${l.weight_lbs ?? ""}" data-f="weight_lbs" data-set="${l.id}" />
    <input inputmode="numeric" placeholder="reps" value="${l.reps ?? ""}" data-f="reps" data-set="${l.id}" />
    <button class="check ${l.done ? "done" : ""}" data-check="${l.id}" type="button"
      aria-pressed="${!!l.done}" title="${l.done ? "Tap to undo — fix weight/reps" : "Mark set done"}"
      aria-label="${l.done ? "Undo set " + (l.set_index + 1) : "Mark set " + (l.set_index + 1) + " done"}">✓</button>
    <div class="settype">${["warmup","normal","drop","failure"].map(t =>
      `<button class="chip ${l.set_type === t ? "on" : ""}" data-settype="${t}" data-set="${l.id}" type="button">${t}</button>`).join("")}</div>
  </div>`;
}
function findSet(setId) {
  for (const se of state.active.session.session_exercises || []) {
    const l = (se.set_logs || []).find(x => x.id === setId);
    if (l) return { se, log: l };
  }
  return {};
}
async function saveSet(log, patch) {
  Object.assign(log, patch);
  const { error } = await sb.from("set_logs")
    .update({ ...patch, updated_at: new Date().toISOString() }).eq("id", log.id);
  if (error) setStatus("sessionStatus", error.message, "err");
  return error;
}
function setSetStatus(seId, msg, kind) {
  const el = document.querySelector(`[data-setstatus="${seId}"]`);
  if (el) { el.textContent = msg; el.className = "status " + (kind || "info"); }
}
function bindSessionInputs() {
  document.querySelectorAll("[data-set][data-f]").forEach(inp => {
    inp.onchange = () => {
      const { log } = findSet(inp.dataset.set);
      if (!log) return;
      const v = inp.value.trim() === "" ? null : Number(inp.value);
      saveSet(log, { [inp.dataset.f]: isNaN(v) ? null : v });
    };
  });
  document.querySelectorAll("[data-check]").forEach(b => b.onclick = async () => {
    const { se, log } = findSet(b.dataset.check);
    if (!log) return;
    // pull current input values first, so edits save with the check/un-check
    document.querySelectorAll(`[data-set="${log.id}"][data-f]`).forEach(inp => {
      const v = inp.value.trim() === "" ? null : Number(inp.value);
      log[inp.dataset.f] = isNaN(v) ? null : v;
    });
    const done = !log.done;
    b.disabled = true;
    const err = await saveSet(log, { done, weight_lbs: log.weight_lbs, reps: log.reps });
    if (err) {
      log.done = !done; // roll back — DB didn't take it
      renderSession();
      setSetStatus(se.id, "Couldn't save: " + err.message, "err");
      return;
    }
    let msg, rest = false;
    if (!done) {
      // undo: kill the rest timer this set started, if it's still running
      if (state.restForSet === log.id && state.active.session.rest_ends_at) {
        state.active.session.rest_ends_at = null;
        state.restForSe = null; state.restForSet = null;
        await sb.from("sessions").update({ rest_ends_at: null }).eq("id", state.active.session.id);
      }
      msg = "Set " + (log.set_index + 1) + " unchecked — fix the weight/reps, then tap ✓ to save.";
    } else {
      const p = state.perf[se.exercise_id];
      const isPR = p && p.pr && +log.weight_lbs > p.pr.w && log.set_type !== "warmup";
      const ses = (state.active.session.session_exercises || []).slice()
        .sort((x, y) => x.position - y.position);
      const idx = ses.findIndex(x => x.id === se.id);
      if (idx >= 0 && ssLinked(ses, idx)) {
        // mid-superset: straight to the next exercise, no rest timer
        const nextName = (state.exById[ses[idx + 1].exercise_id] || {}).name || "next exercise";
        msg = (isPR ? "New PR — " + log.weight_lbs + " lb. " : "") +
          "Superset: straight to " + nextName + ", no rest.";
      } else {
        msg = isPR ? "New PR on " + (state.exById[se.exercise_id] || {}).name + " — " + log.weight_lbs + " lb."
                   : "Set " + (log.set_index + 1) + " done. Tap ✓ again to undo.";
        rest = state.restEnabled;
      }
    }
    renderSession();
    setSetStatus(se.id, msg, "ok");
    if (rest) startRest(se.id, log.id);
  });
  document.querySelectorAll("[data-settype]").forEach(b => b.onclick = async () => {
    const { log } = findSet(b.dataset.set);
    if (!log) return;
    await saveSet(log, { set_type: b.dataset.settype });
    renderSession();
  });
  document.querySelectorAll("[data-addset]").forEach(b => b.onclick = async () => {
    const se = state.active.session.session_exercises.find(x => x.id === b.dataset.addset);
    const mine = mySets(se);
    const { data, error } = await sb.from("set_logs").insert({
      session_id: state.active.session.id, session_exercise_id: se.id,
      user_id: state.user.id, set_index: mine.length
    }).select().single();
    if (error) { setStatus("sessionStatus", error.message, "err"); return; }
    se.set_logs.push(data); renderSession();
  });
  document.querySelectorAll("[data-rmset]").forEach(b => b.onclick = async () => {
    const se = state.active.session.session_exercises.find(x => x.id === b.dataset.rmset);
    const mine = mySets(se);
    if (mine.length <= 1) return;
    const last = mine[mine.length - 1];
    const { error } = await sb.from("set_logs").delete().eq("id", last.id);
    if (error) { setStatus("sessionStatus", error.message, "err"); return; }
    se.set_logs = se.set_logs.filter(l => l.id !== last.id);
    renderSession();
  });
  document.querySelectorAll("[data-sstoggle]").forEach(b => b.onclick = async () => {
    const ses = (state.active.session.session_exercises || []).slice()
      .sort((x, y) => x.position - y.position);
    const i = ses.findIndex(x => x.id === b.dataset.sstoggle);
    if (i < 0 || i >= ses.length - 1) return;
    const wasLinked = ssLinked(ses, i);
    const before = ses.map(x => x.superset_group ?? null);
    ssToggle(ses, i);
    b.disabled = true;
    let err = null;
    for (let k = 0; k < ses.length; k++) {
      if ((ses[k].superset_group ?? null) === before[k]) continue;
      const { error } = await sb.from("session_exercises")
        .update({ superset_group: ses[k].superset_group }).eq("id", ses[k].id);
      if (error) { err = error; break; }
    }
    if (err) { // roll back local state to match DB as best we can
      ses.forEach((x, k) => x.superset_group = before[k]);
      renderSession();
      const el = document.querySelector(`[data-ssstatus="${b.dataset.sstoggle}"]`);
      if (el) { el.textContent = err.message; el.className = "status err"; }
      return;
    }
    const nextName = (state.exById[ses[i + 1].exercise_id] || {}).name || "next exercise";
    renderSession();
    const el = document.querySelector(`[data-ssstatus="${b.dataset.sstoggle}"]`);
    if (el) {
      el.textContent = wasLinked ? "Unlinked from " + nextName + "."
        : "Superset with " + nextName + " — no rest between, rest after the last in the group.";
      el.className = "status ok";
    }
  });
  const seById = id => state.active.session.session_exercises.find(x => x.id === id);
  document.querySelectorAll("[data-replaceex]").forEach(b => b.onclick = () => {
    const se = seById(b.dataset.replaceex); if (!se) return;
    const oldName = (state.exById[se.exercise_id] || {}).name || "exercise";
    openExercisePicker(newEx => {
      const doIt = () => replaceSessionExercise(se, newEx)
        .catch(err => setSetStatus(se.id, err.message || String(err), "err"));
      const logged = loggedSets(se, true).length;
      if (logged) confirmInCard(se.id,
        "Replace " + esc(oldName) + " with " + esc(newEx.name) + "? Your " + logged +
        " logged set" + (logged === 1 ? "" : "s") + " will be discarded and fresh sets started.",
        "Replace", doIt);
      else doIt();
    }, "Replace " + oldName);
  });
  document.querySelectorAll("[data-removeex]").forEach(b => b.onclick = () => {
    const se = seById(b.dataset.removeex); if (!se) return;
    const name = (state.exById[se.exercise_id] || {}).name || "exercise";
    const logged = loggedSets(se, false).length;
    if (logged) confirmInCard(se.id,
      "Remove " + esc(name) + "? " + logged + " logged set" + (logged === 1 ? "" : "s") +
      " will be deleted with it.", "Remove", () => removeSessionExercise(se));
    else removeSessionExercise(se)
      .catch(err => setSetStatus(se.id, err.message || String(err), "err"));
  });
  document.querySelectorAll("[data-noteex]").forEach(b => b.onclick = () => {
    const id = b.dataset.noteex;
    state.noteOpen[id] = !state.noteOpen[id];
    renderSession();
    if (state.noteOpen[id]) {
      const ta = document.querySelector(`[data-noteinput="${id}"]`);
      if (ta) ta.focus();
    }
  });
  document.querySelectorAll("[data-notehide]").forEach(b => b.onclick = () => {
    state.noteOpen[b.dataset.notehide] = false; renderSession();
  });
  document.querySelectorAll("[data-notesave]").forEach(b => b.onclick = async () => {
    const se = seById(b.dataset.notesave); if (!se) return;
    const ta = document.querySelector(`[data-noteinput="${se.id}"]`);
    const note = ta ? ta.value.trim() : "";
    b.disabled = true;
    const inDb = await saveExerciseNote(se, note);
    const st = document.querySelector(`[data-notestatus="${se.id}"]`);
    if (st) {
      st.textContent = note
        ? (inDb ? "Note saved." : "Note saved on this device.")
        : "Note cleared.";
      st.className = "status ok";
    }
    b.disabled = false;
  });
}
/* ---- replace / remove / notes (Dec 27, 2026) ---- */
function loggedSets(se, mineOnly) {
  return (se.set_logs || []).filter(l =>
    (!mineOnly || l.user_id === state.user.id) &&
    (l.done || l.weight_lbs != null || l.reps != null));
}
function localNotes() {
  try { return JSON.parse(localStorage.getItem("healthy-notes") || "{}"); }
  catch (e) { return {}; }
}
function saveLocalNote(seId, note, ts) {
  const all = localNotes();
  if (note) all[seId] = { note, ts }; else delete all[seId];
  try { localStorage.setItem("healthy-notes", JSON.stringify(all)); } catch (e) {}
}
/* Notes live in session_exercises.note (+ note_updated_at, never shown).
   Until that migration runs, notes fall back to this device and merge
   back in on load; the next save after migration pushes them to the DB. */
function mergeLocalNotes(session) {
  const all = localNotes();
  for (const se of session.session_exercises || []) {
    const loc = all[se.id];
    if (!loc) continue;
    const dbTs = se.note_updated_at ? new Date(se.note_updated_at).getTime() : 0;
    if (!se.note || new Date(loc.ts).getTime() > dbTs) {
      se.note = loc.note; se.note_updated_at = loc.ts; se._noteLocal = true;
    } else saveLocalNote(se.id, null);
  }
}
async function saveExerciseNote(se, note) {
  const ts = new Date().toISOString();
  se.note = note || null; se.note_updated_at = ts;
  const { error } = await sb.from("session_exercises")
    .update({ note: note || null, note_updated_at: ts }).eq("id", se.id);
  if (error) { // note columns not migrated yet — keep it on this device
    se._noteLocal = true; saveLocalNote(se.id, note, ts);
    return false;
  }
  se._noteLocal = false; saveLocalNote(se.id, null);
  return true;
}
function confirmInCard(seId, text, yesLabel, onYes) {
  const box = document.querySelector(`[data-confirmbox="${seId}"]`);
  if (!box) { onYes(); return; }
  box.innerHTML = `<div class="confirmbox"><span>${text}</span>
    <div class="row"><button class="btn danger small" data-confirmyes type="button">${yesLabel}</button>
    <button class="btn secondary small" data-confirmno type="button">Cancel</button></div></div>`;
  box.querySelector("[data-confirmno]").onclick = () => { box.innerHTML = ""; };
  box.querySelector("[data-confirmyes]").onclick = async ev => {
    ev.target.disabled = true;
    try { await onYes(); }
    catch (err) { box.innerHTML = ""; setSetStatus(seId, err.message || String(err), "err"); }
  };
}
async function replaceSessionExercise(se, newEx) {
  const s = state.active.session, uid = state.user.id;
  const oldName = (state.exById[se.exercise_id] || {}).name || "exercise";
  const nSets = Math.max(1, mySets(se).length || 3);
  const { error } = await sb.from("session_exercises")
    .update({ exercise_id: newEx.id }).eq("id", se.id);
  if (error) throw error;
  // fresh sets for me; partner's own set rows are theirs and stay
  const { error: e2 } = await sb.from("set_logs").delete()
    .eq("session_exercise_id", se.id).eq("user_id", uid);
  if (e2) throw e2;
  const rows = Array.from({ length: nSets }, (_, i) => ({
    session_id: s.id, session_exercise_id: se.id, user_id: uid, set_index: i }));
  const { data: logs, error: e3 } = await sb.from("set_logs").insert(rows).select();
  if (e3) throw e3;
  se.exercise_id = newEx.id;
  se.set_logs = (se.set_logs || []).filter(l => l.user_id !== uid).concat(logs);
  if (state.restForSe === se.id) { state.restForSe = null; state.restForSet = null; }
  renderSession();
  setSetStatus(se.id, "Replaced " + oldName + " with " + newEx.name + " — fresh sets.", "ok");
  const card = document.querySelector(`[data-se="${se.id}"]`);
  if (card) card.scrollIntoView({ behavior: "smooth", block: "center" });
}
async function removeSessionExercise(se) {
  const s = state.active.session;
  const name = (state.exById[se.exercise_id] || {}).name || "Exercise";
  const { error } = await sb.from("session_exercises").delete().eq("id", se.id);
  if (error) throw error;
  saveLocalNote(se.id, null);
  s.session_exercises = (s.session_exercises || []).filter(x => x.id !== se.id);
  // re-pack positions + superset groups (a group of one unlinks)
  const ses = s.session_exercises.slice().sort((x, y) => x.position - y.position);
  ssNormalize(ses);
  for (let i = 0; i < ses.length; i++) {
    if (ses[i].position === i) continue;
    ses[i].position = i;
    await sb.from("session_exercises")
      .update({ position: i, superset_group: ses[i].superset_group }).eq("id", ses[i].id);
  }
  for (const x of ses)
    await sb.from("session_exercises")
      .update({ superset_group: x.superset_group }).eq("id", x.id);
  if (state.restForSe === se.id) { state.restForSe = null; state.restForSet = null; }
  renderSession();
  setStatus("sessionStatus", "Removed " + name + " from this workout.", "ok");
}
async function addSessionExercise(exerciseId) {
  const s = state.active.session;
  const pos = (s.session_exercises || []).length;
  const { data: se, error } = await sb.from("session_exercises")
    .insert({ session_id: s.id, exercise_id: exerciseId, position: pos }).select().single();
  if (error) throw error;
  const rows = [0,1,2].map(i => ({ session_id: s.id, session_exercise_id: se.id,
    user_id: state.user.id, set_index: i }));
  const { data: logs, error: e2 } = await sb.from("set_logs").insert(rows).select();
  if (e2) throw e2;
  se.set_logs = logs;
  s.session_exercises.push(se);
  renderSession();
  return se;
}
/* rest timer — shared via sessions.rest_ends_at; shown under the exercise
   you just checked (last in the group for supersets). state.restForSe is
   local; for a partner-started/resumed timer we infer the exercise from
   the most recently completed set. */
async function startRest(seId, setId) {
  if (!state.restEnabled) return;
  const s = state.active.session;
  const ends = new Date(Date.now() + (s.rest_seconds || 90) * 1000).toISOString();
  s.rest_ends_at = ends; s.rest_started_by = state.user.id;
  state.restForSe = seId || null; state.restForSet = setId || null;
  await sb.from("sessions").update({ rest_ends_at: ends, rest_started_by: state.user.id }).eq("id", s.id);
  renderRestBar();
}
async function adjustRest(deltaSec) {
  const s = state.active.session;
  if (deltaSec === null) { s.rest_ends_at = null; state.restForSe = null; state.restForSet = null; }
  else s.rest_ends_at = new Date(new Date(s.rest_ends_at).getTime() + deltaSec * 1000).toISOString();
  await sb.from("sessions").update({ rest_ends_at: s.rest_ends_at }).eq("id", s.id);
  renderRestBar();
}
function restTargetSe() {
  const ses = (state.active.session.session_exercises || []).slice()
    .sort((x, y) => x.position - y.position);
  if (state.restForSe && ses.some(se => se.id === state.restForSe)) return state.restForSe;
  // partner timer / resumed: exercise of the latest done set (timer starter first)
  let best = null;
  for (const se of ses) for (const l of se.set_logs || []) {
    if (!l.done) continue;
    const t = new Date(l.updated_at || 0).getTime();
    const mine = l.user_id === state.active.session.rest_started_by;
    if (!best || (mine && !best.mine) || (mine === best.mine && t > best.t))
      best = { seId: se.id, t, mine };
  }
  return best ? best.seId : (ses[0] && ses[0].id);
}
function renderRestBar() {
  clearInterval(state.restTick);
  document.querySelectorAll("[data-restfor]").forEach(el => el.innerHTML = "");
  if (!state.active || !state.restEnabled) return;
  const s = state.active.session;
  if (!s.rest_ends_at || new Date(s.rest_ends_at) <= new Date()) return;
  const host = document.querySelector(`[data-restfor="${restTargetSe()}"]`);
  if (!host) return;
  const who = s.rest_started_by === state.user.id ? "Rest" :
    "Rest · " + (state.active.names[s.rest_started_by] || "partner") + "'s timer";
  host.innerHTML = `<div class="timerbar"><div class="lbl" style="margin:0">${esc(who)}</div>
    <div class="t" id="restCount">--</div>
    <div class="row"><button class="btn secondary small" id="restMinus" type="button">−15s</button>
    <button class="btn secondary small" id="restPlus" type="button">+30s</button>
    <button class="btn secondary small" id="restSkip" type="button">Skip</button></div></div>`;
  const tick = () => {
    const left = Math.max(0, Math.round((new Date(s.rest_ends_at) - Date.now()) / 1000));
    const el = $("restCount");
    if (el) el.textContent = Math.floor(left / 60) + ":" + String(left % 60).padStart(2, "0");
    if (left <= 0) { clearInterval(state.restTick); host.innerHTML = ""; }
  };
  tick(); state.restTick = setInterval(tick, 500);
  $("restMinus").onclick = () => adjustRest(-15);
  $("restPlus").onclick = () => adjustRest(30);
  $("restSkip").onclick = () => adjustRest(null);
}
async function finishSession() {
  const s = state.active.session;
  if (!confirm("Finish " + s.title + "?")) return;
  const { error } = await sb.from("sessions")
    .update({ status: "finished", finished_at: new Date().toISOString(), rest_ends_at: null })
    .eq("id", s.id);
  if (error) { setStatus("sessionStatus", error.message, "err"); return; }
  stopSync();
  state.active = null;
  await loadHistory();
  renderHome(); renderStats(); resumeActive();
  showView("stats");
}
/* partner sync: Realtime + polling fallback */
function startSync() {
  stopSync();
  const sid = state.active.session.id;
  try {
    state.realtime = sb.channel("session-" + sid)
      .on("postgres_changes", { event: "*", schema: "public", table: "set_logs",
          filter: "session_id=eq." + sid }, payload => applyRemoteSet(payload))
      .on("postgres_changes", { event: "UPDATE", schema: "public", table: "sessions",
          filter: "id=eq." + sid }, payload => {
            Object.assign(state.active.session, payload.new);
            if (payload.new.partner_id && !state.active.names[payload.new.partner_id]) refreshSession();
            renderRestBar();
          })
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "session_exercises",
          filter: "session_id=eq." + sid }, () => refreshSession())
      .on("postgres_changes", { event: "UPDATE", schema: "public", table: "session_exercises",
          filter: "session_id=eq." + sid }, () => refreshSession())
      .on("postgres_changes", { event: "DELETE", schema: "public", table: "session_exercises",
          filter: "session_id=eq." + sid }, () => refreshSession())
      .subscribe();
  } catch (e) { /* polling covers it */ }
  state.pollTimer = setInterval(refreshSession, 6000);
}
function stopSync() {
  if (state.realtime) { sb.removeChannel(state.realtime); state.realtime = null; }
  if (state.pollTimer) { clearInterval(state.pollTimer); state.pollTimer = null; }
  clearInterval(state.restTick);
}
function applyRemoteSet(payload) {
  if (!state.active) return;
  const row = payload.new && payload.new.id ? payload.new : payload.old;
  if (!row || row.user_id === state.user.id) return; // mine already rendered
  for (const se of state.active.session.session_exercises || []) {
    if (se.id !== row.session_exercise_id) continue;
    const i = (se.set_logs || []).findIndex(l => l.id === row.id);
    if (payload.eventType === "DELETE") { if (i >= 0) se.set_logs.splice(i, 1); }
    else if (i >= 0) se.set_logs[i] = payload.new;
    else se.set_logs.push(payload.new);
  }
  if (!$("view-session").classList.contains("hidden")) renderSession();
}
async function refreshSession() {
  if (!state.active) return;
  // don't clobber inputs the user is typing in
  if (document.activeElement && ["INPUT","TEXTAREA"].includes(document.activeElement.tagName)
      && document.activeElement.closest("#view-session")) return;
  const sid = state.active.session.id;
  const { data, error } = await sb.from("sessions")
    .select("*, session_exercises(*, set_logs(*))")
    .eq("id", sid).single();
  if (error || !data) return;
  const names = state.active.names;
  state.active = { session: data, names };
  mergeLocalNotes(data);
  if (data.partner_id && !names[data.partner_id]) {
    const { data: p } = await sb.from("profiles").select("id, display_name").eq("id", data.partner_id).maybeSingle();
    if (p) names[p.id] = p.display_name;
  }
  if (!$("view-session").classList.contains("hidden")) renderSession();
}

/* ------------------------------------------------------------------- stats */
function renderStats() {
  const root = $("statsRoot"); if (!root || !state.user) return;
  const uid = state.user.id;
  const finished = state.history.filter(s => s.status === "finished");
  const mine = s => (s.session_exercises || []).flatMap(se =>
    (se.set_logs || []).filter(l => l.user_id === uid && l.done)
      .map(l => ({ ...l, exercise_id: se.exercise_id })));
  const vol = s => mine(s).reduce((t, l) => t + (+l.weight_lbs || 0) * (l.reps || 0), 0);
  // weekly volume, last 8 weeks
  const weeks = [];
  const now = new Date(); const monday = new Date(now);
  monday.setDate(now.getDate() - ((now.getDay() + 6) % 7)); monday.setHours(0,0,0,0);
  for (let i = 7; i >= 0; i--) {
    const start = new Date(monday); start.setDate(monday.getDate() - i * 7);
    const end = new Date(start); end.setDate(start.getDate() + 7);
    weeks.push(finished.filter(s => new Date(s.started_at) >= start && new Date(s.started_at) < end)
      .reduce((t, s) => t + vol(s), 0));
  }
  const maxW = Math.max(1, ...weeks);
  // muscle breakdown, last 30 days
  const cutoff = Date.now() - 30 * 864e5, muscleVol = {};
  for (const s of finished) {
    if (new Date(s.started_at) < cutoff) continue;
    for (const l of mine(s)) {
      const ex = state.exById[l.exercise_id]; if (!ex) continue;
      muscleVol[ex.muscle_group] = (muscleVol[ex.muscle_group] || 0) + (+l.weight_lbs || 0) * (l.reps || 0);
    }
  }
  const muscles = Object.entries(muscleVol).sort((a, b) => b[1] - a[1]);
  const maxM = Math.max(1, ...muscles.map(m => m[1]));
  // calendar, current month
  const y = now.getFullYear(), mo = now.getMonth();
  const first = new Date(y, mo, 1), days = new Date(y, mo + 1, 0).getDate();
  const hitDays = new Set(finished.filter(s => {
    const d = new Date(s.started_at); return d.getFullYear() === y && d.getMonth() === mo;
  }).map(s => new Date(s.started_at).getDate()));
  let cal = "";
  for (let i = 0; i < (first.getDay() + 6) % 7; i++) cal += "<div></div>";
  for (let d = 1; d <= days; d++)
    cal += `<div class="${hitDays.has(d) ? "hit" : ""} ${d === now.getDate() ? "today" : ""}">${d}</div>`;
  const prs = Object.entries(state.perf).filter(([, p]) => p.pr)
    .map(([id, p]) => ({ ex: state.exById[id], pr: p.pr }))
    .filter(x => x.ex).sort((a, b) => b.pr.w - a.pr.w).slice(0, 20);
  // history groups by local calendar day: last week (0-7 days ago),
  // last month (8-30 days ago), older (>30 days). Open/closed state lives
  // in state.histGroups so it survives re-renders (e.g. after a delete).
  const dayStart = d => { const x = new Date(d); x.setHours(0,0,0,0); return x; };
  const todayStart = dayStart(now);
  const ageDays = s => Math.round((todayStart - dayStart(s.started_at)) / 864e5);
  const histEntry = s => `<div class="histwrap">
        <details class="hist"><summary><span class="histtitle">${esc(s.title)}
        <span class="sub">· ${fmtDate(s.started_at)} · ${Math.round(vol(s)).toLocaleString()} lb</span></span>${
        s.owner_id === uid
          ? `<button class="histdel" data-histdel="${s.id}" type="button"
              aria-label="Delete ${esc(s.title)}">Delete</button>` : ""}</summary>
        ${(s.session_exercises || []).slice().sort((a,b)=>a.position-b.position).map(se => {
          const ex = state.exById[se.exercise_id];
          const sets = (se.set_logs || []).filter(l => l.user_id === uid)
            .sort((a,b)=>a.set_index-b.set_index)
            .map(l => `${l.weight_lbs ?? "—"}×${l.reps ?? "—"}${l.set_type !== "normal" ? " (" + l.set_type + ")" : ""}`).join(", ");
          return `<div class="kv"><span>${esc(ex ? ex.name : "Exercise")}</span><b>${esc(sets)}</b></div>`;
        }).join("")}</details>
        <div class="hidden" data-histconfirm="${s.id}"></div></div>`;
  const histGroups = [
    { key: "week", label: "Last week", items: finished.filter(s => ageDays(s) <= 7) },
    { key: "month", label: "Last month", items: finished.filter(s => ageDays(s) > 7 && ageDays(s) <= 30) },
    { key: "older", label: "Older", items: finished.filter(s => ageDays(s) > 30) }
  ].filter(g => g.items.length);
  const histHTML = histGroups.length ? histGroups.map(g => `
      <details class="histgroup" data-histgroup="${g.key}"${state.histGroups[g.key] ? " open" : ""}>
        <summary><span class="histchev" aria-hidden="true">›</span>
        <span class="histgrouplabel">${g.label}</span>
        <span class="histcount">${g.items.length} workout${g.items.length === 1 ? "" : "s"}</span></summary>
        ${g.items.map(histEntry).join("")}
      </details>`).join("")
    : '<p class="sub">No finished workouts yet.</p>';
  root.innerHTML = `
    <div class="card"><h2>This month</h2>
      <div class="kv"><span>Workouts (all time)</span><b>${finished.length}</b></div>
      <div class="kv"><span>Volume this week</span><b>${Math.round(weeks[7]).toLocaleString()} lb</b></div>
      <div class="lbl">${now.toLocaleDateString("en-US",{month:"long",year:"numeric"})}</div>
      <div class="cal">${cal}</div></div>
    <div class="card"><h2>Weekly volume</h2>
      <div class="graph">${weeks.map((w, i) =>
        `<i class="${i === 7 ? "hot" : ""}" style="height:${Math.max(3, Math.round(100 * w / maxW))}%" title="${Math.round(w)} lb"></i>`).join("")}</div>
      <div class="sub">Last 8 weeks, lb lifted</div></div>
    <div class="card"><h2>Muscle groups · last 30 days</h2>
      ${muscles.length ? muscles.map(([m, v]) => `<div class="lbl">${esc(m)} · ${Math.round(v).toLocaleString()} lb</div>
        <div class="bar"><i style="width:${Math.round(100 * v / maxM)}%"></i></div>`).join("")
        : '<p class="sub">Log a workout and this fills in.</p>'}</div>
    <div class="card"><h2>Personal records</h2>
      ${prs.length ? prs.map(x => `<div class="exrow">${thumbHTML(x.ex)}
        <div class="grow"><div class="nm">${esc(x.ex.name)}</div>
        <div class="meta">${fmtDate(x.pr.date)}</div></div><b>${x.pr.w} × ${x.pr.r}</b></div>`).join("")
        : '<p class="sub">No PRs yet.</p>'}</div>
    <div class="card"><h2>History</h2>
      ${state.histStatus ? `<div class="status ok" aria-live="polite">${esc(state.histStatus)}</div>` : ""}
      ${histHTML}
    </div>`;
  // remember group open/closed across re-renders (delete, refresh)
  root.querySelectorAll("[data-histgroup]").forEach(d =>
    d.addEventListener("toggle", () => { state.histGroups[d.dataset.histgroup] = d.open; }));
  // delete a finished workout (own sessions only; RLS enforces owner delete,
  // session_exercises + set_logs cascade with the session row)
  root.querySelectorAll("[data-histdel]").forEach(btn => btn.onclick = e => {
    e.preventDefault(); e.stopPropagation();
    const s = finished.find(x => x.id === btn.dataset.histdel); if (!s) return;
    const box = root.querySelector(`[data-histconfirm="${s.id}"]`); if (!box) return;
    box.innerHTML = `<div class="confirmbox"><span>Delete this workout?
      “${esc(s.title)}” · ${fmtDate(s.started_at)} — this can't be undone.</span>
      <div class="row"><button class="btn danger small" data-histdel-yes type="button">Delete</button>
      <button class="btn secondary small" data-histdel-no type="button">Cancel</button></div>
      <div class="status info" data-histdel-status aria-live="polite"></div></div>`;
    box.classList.remove("hidden");
    box.querySelector("[data-histdel-no]").onclick = () => {
      box.classList.add("hidden"); box.innerHTML = "";
    };
    box.querySelector("[data-histdel-yes]").onclick = async ev => {
      ev.target.disabled = true;
      const st = box.querySelector("[data-histdel-status]");
      st.textContent = "Deleting…";
      const { data, error } = await sb.from("sessions").delete()
        .eq("id", s.id).eq("owner_id", uid).select("id");
      if (error || !data || !data.length) {
        ev.target.disabled = false;
        st.className = "status err";
        st.textContent = error ? error.message
          : "Couldn't delete — it may already be gone.";
        return;
      }
      state.histStatus = "Deleted “" + s.title + "” (" + fmtDate(s.started_at) + ").";
      await loadHistory();
      renderHome(); renderStats();
    };
  });
}

/* ------------------------------------------------------------ Hevy import
   Pure parser (unit-tested offline against Ian's export).
   Columns: title,start_time,end_time,description,exercise_title,superset_id,
   exercise_notes,set_index,set_type,weight_lbs,reps,distance_miles,
   duration_seconds,rpe — dates like "19 Dec 2026, 12:07". */
function parseCSV(text) {
  const rows = []; let row = [], field = "", inQ = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (inQ) {
      if (c === '"' && text[i + 1] === '"') { field += '"'; i++; }
      else if (c === '"') inQ = false;
      else field += c;
    } else if (c === '"') inQ = true;
    else if (c === ",") { row.push(field); field = ""; }
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      row.push(field); field = "";
      if (row.length > 1 || row[0] !== "") rows.push(row);
      row = [];
    } else field += c;
  }
  if (field !== "" || row.length) { row.push(field); rows.push(row); }
  return rows;
}
function parseHevyDate(s) {
  const m = /^(\d{1,2}) ([A-Za-z]{3}) (\d{4}), (\d{1,2}):(\d{2})$/.exec((s || "").trim());
  if (!m) return null;
  const months = { Jan:0,Feb:1,Mar:2,Apr:3,May:4,Jun:5,Jul:6,Aug:7,Sep:8,Oct:9,Nov:10,Dec:11 };
  if (!(m[2] in months)) return null;
  return new Date(+m[3], months[m[2]], +m[1], +m[4], +m[5]);
}
function parseHevyCSV(text) {
  const rows = parseCSV(text);
  if (!rows.length) return { sessions: [], sets: 0 };
  const head = rows[0].map(h => h.trim());
  const idx = {}; head.forEach((h, i) => idx[h] = i);
  const byKey = new Map(); let sets = 0;
  for (let r = 1; r < rows.length; r++) {
    const row = rows[r];
    const get = k => (row[idx[k]] ?? "").trim();
    const title = get("title"), start = get("start_time");
    if (!title || !start) continue;
    const key = title + "|" + start;
    if (!byKey.has(key)) byKey.set(key, {
      title, start_time: start, end_time: get("end_time"),
      started_at: parseHevyDate(start), exercises: new Map()
    });
    const sess = byKey.get(key);
    const exName = get("exercise_title");
    if (!exName) continue;
    if (!sess.exercises.has(exName)) sess.exercises.set(exName, {
      name: exName, superset_id: get("superset_id") === "" ? null : +get("superset_id"), sets: []
    });
    const num = v => v === "" ? null : Number(v);
    sess.exercises.get(exName).sets.push({
      set_index: num(get("set_index")) ?? 0,
      set_type: ["warmup","normal","drop","failure"].includes(get("set_type")) ? get("set_type") : "normal",
      weight_lbs: num(get("weight_lbs")), reps: num(get("reps")),
      distance_miles: num(get("distance_miles")), duration_seconds: num(get("duration_seconds"))
    });
    sets++;
  }
  const sessions = [...byKey.values()].map(s => ({
    ...s, exercises: [...s.exercises.values()]
  })).sort((a, b) => a.started_at - b.started_at);
  return { sessions, sets };
}
if (typeof module !== "undefined" && module.exports)
  module.exports = { parseCSV, parseHevyDate, parseHevyCSV, edbValidate };

$("importBtn").onclick = async () => {
  const file = $("importFile").files[0];
  if (!file) { setStatus("importStatus", "Pick your workout_data.csv first.", "err"); return; }
  $("importBtn").disabled = true;
  try {
    const text = await file.text();
    const { sessions, sets } = parseHevyCSV(text);
    if (!sessions.length) throw new Error("No workouts found in that file — is it the Hevy export?");
    setStatus("importStatus", `Parsed ${sessions.length} workouts / ${sets} sets. Importing…`);
    // ensure every exercise exists (custom, owned by me, picture lookup later)
    const needed = new Set();
    for (const s of sessions) for (const e of s.exercises)
      if (!exByName(e.name)) needed.add(e.name);
    for (const name of needed) {
      const { data, error } = await sb.from("exercises").insert({
        name, muscle_group: "Other", equipment: "Other", pattern: "other",
        gif_url: null, owner_id: state.user.id
      }).select().single();
      if (!error && data) {
        state.exercises.push(data); state.exById[data.id] = data;
        state.exByName[name.toLowerCase()] = data;
      }
    }
    // existing import keys for dedupe
    const { data: existing } = await sb.from("sessions")
      .select("import_key").eq("owner_id", state.user.id).not("import_key", "is", null);
    const seen = new Set((existing || []).map(r => r.import_key));
    let added = 0, skipped = 0, addedSets = 0;
    for (const s of sessions) {
      const importKey = s.title + "|" + s.start_time;
      if (seen.has(importKey)) { skipped++; continue; }
      const { data: sess, error } = await sb.from("sessions").insert({
        owner_id: state.user.id, title: s.title, status: "finished", source: "import",
        import_key: importKey,
        started_at: s.started_at ? s.started_at.toISOString() : new Date().toISOString(),
        finished_at: parseHevyDate(s.end_time)?.toISOString() || null
      }).select().single();
      if (error) { if (/duplicate|unique/i.test(error.message)) { skipped++; continue; } throw error; }
      const seRows = s.exercises.map((e, i) => ({
        session_id: sess.id, exercise_id: exByName(e.name).id,
        position: i, superset_group: e.superset_id
      }));
      const { data: ses, error: e2 } = await sb.from("session_exercises").insert(seRows).select();
      if (e2) throw e2;
      const byPos = {}; ses.forEach(se => byPos[se.position] = se);
      const setRows = [];
      s.exercises.forEach((e, i) => {
        for (const l of e.sets) setRows.push({
          session_id: sess.id, session_exercise_id: byPos[i].id, user_id: state.user.id,
          set_index: l.set_index, set_type: l.set_type, weight_lbs: l.weight_lbs,
          reps: l.reps, distance_miles: l.distance_miles,
          duration_seconds: l.duration_seconds, done: true
        });
      });
      for (let i = 0; i < setRows.length; i += 500) {
        const { error: e3 } = await sb.from("set_logs").insert(setRows.slice(i, i + 500));
        if (e3) throw e3;
      }
      added++; addedSets += setRows.length;
      if (added % 25 === 0) setStatus("importStatus", `Importing… ${added} workouts so far.`);
    }
    await loadAll();
    setStatus("importStatus",
      `Done: ${added} workouts / ${addedSets} sets imported under your account` +
      (skipped ? `, ${skipped} already there (skipped).` : "."), "ok");
  } catch (e) {
    setStatus("importStatus", e.message || String(e), "err");
  } finally { $("importBtn").disabled = false; }
};
