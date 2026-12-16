// Beyond the Stars: interactive simulator for the case study page.
import { createEngine, inputsFromDefaults } from "./beyondstars-engine.js";

const C = {
  ink: "#16181a", body: "#3d4145", muted: "#686c71", line: "#e6e2db", grid: "#efece6",
  meets: "#1a6f57", meetsTint: "#edf3f0", miss: "#b8541a", missTint: "#fbefe7", gray: "#a8a29a",
};
const NS = "http://www.w3.org/2000/svg";
const MODEL_LABELS = { historical_mean: "Historical mean", ridge: "Ridge regression", random_forest: "Random Forest" };

const root = document.getElementById("bts-app");
const data = await fetch(root.dataset.src).then((r) => r.json());
const engine = createEngine(data);
const DEFAULTS = inputsFromDefaults(data.defaults);
let state = { ...DEFAULTS };
let tab = "simulator";
let result = null; // { key, value } from the last Compare plans run
let step = 1; // guided-demo step being narrated (0 = free exploration)

// ---------------------------------------------------------------- formatting

const money = (x) => `CAD ${Math.round(x).toLocaleString("en-CA")}`;
const signed = (x) => (Math.abs(x) < 0.005 ? "±CAD 0" : `${x > 0 ? "+" : "−"}CAD ${Math.abs(Math.round(x)).toLocaleString("en-CA")}`);
const pct = (x, d = 1) => `${(x * 100).toFixed(d)}%`;
const keyOf = (s) => JSON.stringify(s);
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const mark = (ok) => (ok ? '<span class="bts-ok">✓ meets</span>' : '<span class="bts-miss">✗ misses</span>');

// ---------------------------------------------------------------- svg helpers

function el(tag, attrs = {}, parent) {
  const n = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
  if (parent) parent.appendChild(n);
  return n;
}
function lin(d0, d1, r0, r1) { return (v) => r0 + ((v - d0) / (d1 - d0 || 1)) * (r1 - r0); }
function ticks(min, max, n = 5) {
  const step0 = (max - min) / n, mag = 10 ** Math.floor(Math.log10(step0));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= step0);
  const out = [];
  for (let v = Math.ceil(min / step) * step; v <= max + 1e-9; v += step) out.push(+v.toFixed(10));
  return out;
}
const tip = document.createElement("div");
tip.className = "bts-tip";
document.body.appendChild(tip);
function showTip(evt, html) {
  tip.innerHTML = html;
  tip.style.display = "block";
  const pad = 14, w = tip.offsetWidth, h = tip.offsetHeight;
  let x = evt.clientX + pad, y = evt.clientY + pad;
  if (x + w > window.innerWidth - 8) x = evt.clientX - w - pad;
  if (y + h > window.innerHeight - 8) y = evt.clientY - h - pad;
  tip.style.left = `${x}px`;
  tip.style.top = `${y}px`;
}
function hideTip() { tip.style.display = "none"; }

function frame(container, { width: w0 = 560, height: h0 = 260, m = { t: 14, r: 16, b: 44, l: 52 }, x, y, xLabel, yLabel, xFmt = String, yFmt = String, xTicks, yTicks, title }) {
  container.innerHTML = "";
  let width = w0, height = h0;
  // Draw at the container's real width so text renders at its CSS size instead of being scaled down.
  const avail = container.clientWidth - 28;
  if (avail > 200) { height = Math.round(height * Math.min(1, Math.max(0.8, avail / width))); width = avail; }
  if (title) {
    const h = document.createElement("p");
    h.className = "bts-chart-title";
    h.innerHTML = title;
    container.appendChild(h);
  }
  const svg = el("svg", { viewBox: `0 0 ${width} ${height}`, class: "bts-svg", role: "img" }, container);
  const sx = lin(x[0], x[1], m.l, width - m.r), sy = lin(y[0], y[1], height - m.b, m.t);
  for (const t of yTicks || ticks(y[0], y[1], 4)) {
    el("line", { x1: m.l, x2: width - m.r, y1: sy(t), y2: sy(t), stroke: C.grid }, svg);
    el("text", { x: m.l - 8, y: sy(t) + 4, "text-anchor": "end", class: "bts-tick" }, svg).textContent = yFmt(t);
  }
  for (const t of xTicks || ticks(x[0], x[1], 5)) {
    el("text", { x: sx(t), y: height - m.b + 18, "text-anchor": "middle", class: "bts-tick" }, svg).textContent = xFmt(t);
  }
  el("line", { x1: m.l, x2: width - m.r, y1: height - m.b, y2: height - m.b, stroke: "#cfc9bf" }, svg);
  if (xLabel) el("text", { x: (m.l + width - m.r) / 2, y: height - 6, "text-anchor": "middle", class: "bts-axis" }, svg).textContent = xLabel;
  if (yLabel) el("text", { x: 14, y: (m.t + height - m.b) / 2, "text-anchor": "middle", class: "bts-axis", transform: `rotate(-90 14 ${(m.t + height - m.b) / 2})` }, svg).textContent = yLabel;
  return { svg, sx, sy, m, width, height };
}

function targetLine(f, yv, label, above = true, left = false) {
  const y = f.sy(yv);
  el("line", { x1: f.m.l, x2: f.width - f.m.r, y1: y, y2: y, stroke: C.muted, "stroke-dasharray": "4 4", "stroke-width": 1.2 }, f.svg);
  el("text", { x: left ? f.m.l + 6 : f.width - f.m.r, y: above ? y - 6 : y + 14, "text-anchor": left ? "start" : "end", class: "bts-label" }, f.svg).textContent = label;
}

function shape(svg, kind, x, y, size, fill, stroke) {
  if (kind === "diamond") return el("path", { d: `M${x} ${y - size}L${x + size} ${y}L${x} ${y + size}L${x - size} ${y}Z`, fill, stroke, "stroke-width": 2 }, svg);
  if (kind === "star") {
    const pts = [];
    for (let i = 0; i < 10; i++) {
      const r = i % 2 ? size * 0.45 : size, a = -Math.PI / 2 + (i * Math.PI) / 5;
      pts.push(`${x + r * Math.cos(a)},${y + r * Math.sin(a)}`);
    }
    return el("polygon", { points: pts.join(" "), fill, stroke, "stroke-width": 1.5 }, svg);
  }
  if (kind === "x") {
    const g = el("g", { stroke: fill, "stroke-width": 1.8, "stroke-linecap": "round" }, svg);
    el("line", { x1: x - size, y1: y - size, x2: x + size, y2: y + size }, g);
    el("line", { x1: x - size, y1: y + size, x2: x + size, y2: y - size }, g);
    return g;
  }
  return el("circle", { cx: x, cy: y, r: size, fill, stroke, "stroke-width": 2 }, svg);
}

function legend(container, items) {
  const div = document.createElement("div");
  div.className = "bts-legend";
  div.innerHTML = items.map(([sym, label]) => `<span>${sym}${label}</span>`).join("");
  container.appendChild(div);
}
const sym = {
  miss: `<svg width="14" height="14" viewBox="-7 -7 14 14"><path d="M-4-4L4 4M-4 4L4-4" stroke="${C.gray}" stroke-width="1.8" stroke-linecap="round"/></svg>`,
  meets: `<svg width="14" height="14" viewBox="-7 -7 14 14"><circle r="4.5" fill="#fff" stroke="${C.meets}" stroke-width="2"/></svg>`,
  frontier: `<svg width="22" height="14" viewBox="-11 -7 22 14"><path d="M-10 0H10" stroke="${C.meets}" stroke-width="2.5"/><circle r="3.5" fill="${C.meets}"/></svg>`,
  current: `<svg width="16" height="16" viewBox="-8 -8 16 16"><path d="M0-6L6 0L0 6L-6 0Z" fill="${C.miss}" stroke="${C.ink}" stroke-width="1.2"/></svg>`,
  selected: `<svg width="18" height="18" viewBox="-9 -9 18 18"><polygon points="0,-8 1.9,-2.6 7.6,-2.5 3,0.9 4.7,6.5 0,3.2 -4.7,6.5 -3,0.9 -7.6,-2.5 -1.9,-2.6" fill="${C.ink}"/></svg>`,
  dot: `<svg width="14" height="14" viewBox="-7 -7 14 14"><circle r="4" fill="${C.meets}"/></svg>`,
  dash: `<svg width="22" height="14" viewBox="-11 -7 22 14"><path d="M-10 0H10" stroke="${C.muted}" stroke-width="1.4" stroke-dasharray="4 3"/></svg>`,
};

// ---------------------------------------------------------------- layout

root.innerHTML = `
  <div class="bts-bar">
    <div class="bts-brand"><b>Beyond the Stars</b> · Dining decision simulator</div>
    <div class="bts-bar-right">
      <span class="bts-badge">Simulated data — proof of concept</span>
      <button type="button" class="bts-btn bts-ghost" data-act="fullscreen">Present full screen</button>
    </div>
  </div>
  <div class="bts-demo" role="group" aria-label="Guided demo">
    <span class="bts-demo-label">Walk-through</span>
    <button type="button" data-step="1" class="on">1 · Today's lunch</button>
    <button type="button" data-step="2">2 · Add one employee</button>
    <button type="button" data-step="3">3 · Add 20 meals</button>
    <button type="button" data-step="4">4 · Compare plans</button>
    <button type="button" data-step="5">5 · Can we trust it?</button>
  </div>
  <div class="bts-story" aria-live="polite"></div>
  <div class="bts-body">
    <form class="bts-controls" aria-label="Plan inputs"></form>
    <div class="bts-main">
      <div class="bts-tabs" role="tablist">
        <button type="button" role="tab" data-tab="simulator">Simulator</button>
        <button type="button" role="tab" data-tab="results">Compare plans</button>
        <button type="button" role="tab" data-tab="evaluation">Model evaluation</button>
        <button type="button" role="tab" data-tab="data">Simulated data</button>
      </div>
      <div class="bts-view"></div>
    </div>
  </div>`;

const CONTROLS = [
  ["demand", "Forecast customers", data.axes.demand[0], data.axes.demand.at(-1), 10, (v) => v],
  ["staff", "Employees", data.axes.staff[0], data.axes.staff.at(-1), 1, (v) => v],
  ["meals", "Prepared meals", data.axes.meals[0], data.axes.meals.at(-1), 10, (v) => v],
  ["hours", "Service length", data.axes.hours[0], data.axes.hours.at(-1), 1, (v) => `${v} h`],
  ["hourly", "Hourly cost / employee", 15, 40, 0.5, (v) => `CAD ${(+v).toFixed(2)}`],
  ["mealCost", "Ingredients per meal", 2, 10, 0.25, (v) => `CAD ${(+v).toFixed(2)}`],
  ["minRating", "Target: minimum rating", 3.5, 4.8, 0.05, (v) => `≥ ${(+v).toFixed(2)}`],
  ["maxWait", "Target: maximum wait", 5, 30, 1, (v) => `≤ ${v} min`],
  ["minCoverage", "Target: minimum coverage", 0.8, 1, 0.01, (v) => `≥ ${Math.round(v * 100)}%`],
];
const form = root.querySelector(".bts-controls");
form.innerHTML = `
  <div class="bts-actions">
    <button type="button" class="bts-btn bts-primary" data-act="compare">Compare plans</button>
    <button type="button" class="bts-btn bts-ghost" data-act="reset">Reset</button>
  </div>
  ${CONTROLS.map(([k, label, min, max, step], i) => `
    ${i === 6 ? '<p class="bts-group">Service targets</p>' : ""}
    <label class="bts-ctl"><span><span>${label}</span><output data-out="${k}"></output></span>
      <input type="range" name="${k}" min="${min}" max="${max}" step="${step}"></label>`).join("")}
  <p class="bts-fine">Main Campus · Wednesday lunch. All values hypothetical.</p>`;

function syncControls() {
  for (const [k, , , , , fmt] of CONTROLS) {
    form.elements[k].value = state[k];
    form.querySelector(`[data-out="${k}"]`).textContent = fmt(state[k]);
  }
}
form.addEventListener("input", (e) => {
  const k = e.target.name;
  if (!k) return;
  state[k] = +e.target.value;
  step = 0;
  root.querySelectorAll("[data-step]").forEach((x) => x.classList.remove("on"));
  render();
});

function reset() { state = { ...DEFAULTS }; result = null; }
function compare() {
  result = { key: keyOf(state), value: engine.search(state) };
  tab = "results";
}
root.addEventListener("click", (e) => {
  const b = e.target.closest("button");
  if (!b || !root.contains(b)) return;
  if (b.dataset.tab) { tab = b.dataset.tab; }
  if (b.dataset.act === "reset") reset();
  if (b.dataset.act === "compare") compare();
  if (b.dataset.act === "fullscreen") {
    if (document.fullscreenElement) document.exitFullscreen();
    else root.requestFullscreen?.();
  }
  if (b.dataset.step) {
    const s = +b.dataset.step;
    reset();
    step = s;
    tab = "simulator";
    if (s === 2) state.staff = DEFAULTS.staff + 1;
    if (s === 3) state.meals = DEFAULTS.meals + 20;
    if (s === 4) compare();
    if (s === 5) tab = "evaluation";
    root.querySelectorAll("[data-step]").forEach((x) => x.classList.toggle("on", x === b));
  } else if (b.dataset.act === "reset") {
    step = 1;
    root.querySelectorAll("[data-step]").forEach((x) => x.classList.toggle("on", x.dataset.step === "1"));
  } else if (b.dataset.act || b.dataset.tab) {
    step = b.dataset.act === "compare" ? 4 : 0;
    root.querySelectorAll("[data-step]").forEach((x) => x.classList.toggle("on", x.dataset.step === String(step)));
  }
  render();
});
document.addEventListener("fullscreenchange", () => {
  root.classList.toggle("bts-fs", document.fullscreenElement === root);
  const btn = root.querySelector('[data-act="fullscreen"]');
  btn.textContent = document.fullscreenElement === root ? "Exit full screen" : "Present full screen";
  render();
});

// ---------------------------------------------------------------- explanations

const PLAIN = { historical_mean: "Simple average", ridge: "Linear model (Ridge)", random_forest: "Machine learning (Random Forest)" };
const story = root.querySelector(".bts-story");

function explain(box, how, take) {
  box.insertAdjacentHTML("beforeend", `<p class="bts-how"><b>How to read it:</b> ${how}</p>${take ? `<p class="bts-take">${take}</p>` : ""}`);
}

function changeSentence(base, p) {
  const parts = [];
  const verb = (a, b, unit, d, good) => (Math.abs(a - b) < 10 ** -d / 2 ? `stays at ${a.toFixed(d)}${unit}` : `${good ? "improves" : "goes"} from ${b.toFixed(d)} to ${a.toFixed(d)}${unit}`);
  parts.push(`wait ${verb(p.wait, base.wait, " min", 1, p.wait < base.wait)} (${p.passWait ? "within" : "over"} the ${state.maxWait}-minute target)`);
  parts.push(`rating ${verb(p.rating, base.rating, "", 2, p.rating > base.rating)} (${p.passRating ? "meets" : "below"} ${state.minRating.toFixed(2)})`);
  parts.push(`customers fed ${verb(p.coverage * 100, base.coverage * 100, "%", 1, p.coverage > base.coverage)} (${p.passCoverage ? "meets" : "below"} ${Math.round(state.minCoverage * 100)}%)`);
  return parts.join("; ");
}

function renderStory() {
  const base = engine.evaluate(DEFAULTS, DEFAULTS.staff, DEFAULTS.meals);
  const p = engine.evaluate(state, state.staff, state.meals);
  const ev = data.evaluation;
  let html = "";
  if (step === 1) {
    html = `<b>Today's lunch plan.</b> ${state.demand} customers are forecast. With ${state.staff} employees and ${state.meals} meals it costs <b>${money(p.cost)}</b>, but it is predicted to miss ${3 - [p.passRating, p.passWait, p.passCoverage].filter(Boolean).length} of 3 service targets: customers wait <b>${p.wait.toFixed(1)} min</b> (target ${state.maxWait}), the rating is <b>${p.rating.toFixed(2)}</b> (target ${state.minRating.toFixed(2)}), and only <b>${pct(p.coverage)}</b> of forecast customers get a meal (target ${Math.round(state.minCoverage * 100)}%).`;
  } else if (step === 2 || step === 3) {
    const what = step === 2 ? `Adding one employee costs <b>${signed(p.cost - base.cost)}</b>` : `Preparing 20 more meals costs <b>${signed(p.cost - base.cost)}</b>`;
    const n = [p.passRating, p.passWait, p.passCoverage].filter(Boolean).length;
    html = `<b>${step === 2 ? "Change one thing: staffing." : "Change one thing: food."}</b> ${what} (total ${money(p.cost)}). The ${changeSentence(base, p)}. <b>${n} of 3 targets met</b>, so ${step === 2 ? "staff alone is not enough" : "food alone is not enough"}.`;
  } else if (step === 4 && result) {
    const r = result.value, nOk = r.plans.filter((x) => x.feasible).length;
    html = r.selected
      ? `<b>Let the search decide.</b> It tried all ${r.plans.length} combinations of ${data.axes.staff[0]}–${data.axes.staff.at(-1)} employees and ${data.axes.meals[0]}–${data.axes.meals.at(-1)} meals; ${nOk} meet every target. The cheapest is <b>${r.selected.staff} employees and ${r.selected.meals} meals for ${money(r.selected.cost)}</b>, ${signed(r.selected.cost - r.current.cost)} versus today. Cheaper plans all miss at least one target.`
      : `<b>Let the search decide.</b> No plan meets all three targets with these settings; the app shows the nearest plans instead of quietly lowering the bar.`;
  } else if (step === 5) {
    const rf = ev.test.rating.random_forest, hm = ev.test.rating.historical_mean;
    html = `<b>Can we trust the predictions?</b> The models learned from ${ev.split.train.first_date.slice(0, 4)}–${ev.split.train.last_date.slice(0, 4)} lunches and were graded once on ${ev.split.test.rows} later lunches they never saw. Machine learning missed the rating by <b>${rf.toFixed(2)} points</b> on average, versus ${hm.toFixed(2)} for a simple average. For meals served, a spreadsheet rule was nearly as good, so the model is not needed everywhere.`;
  }
  story.innerHTML = html;
  story.hidden = !html;
}

// ---------------------------------------------------------------- views

const view = root.querySelector(".bts-view");

function simulatorView() {
  const p = engine.evaluate(state, state.staff, state.meals);
  const base = engine.evaluate(DEFAULTS, DEFAULTS.staff, DEFAULTS.meals);
  const delta = (v, b, fmt) => (Math.abs(v - b) < 1e-9 ? "" : `<span class="bts-delta">${fmt(v - b)} vs today's plan</span>`);
  const tiles = [
    ["Customer rating", `${p.rating.toFixed(2)}<small> / 5</small>`, `target ≥ ${state.minRating.toFixed(2)} ${mark(p.passRating)}`, delta(p.rating, base.rating, (d) => `${d > 0 ? "+" : "−"}${Math.abs(d).toFixed(2)}`)],
    ["Average wait", `${p.wait.toFixed(1)}<small> min</small>`, `target ≤ ${state.maxWait} min ${mark(p.passWait)}`, delta(p.wait, base.wait, (d) => `${d > 0 ? "+" : "−"}${Math.abs(d).toFixed(1)} min`)],
    ["Customers fed", pct(p.coverage), `target ≥ ${Math.round(state.minCoverage * 100)}% ${mark(p.passCoverage)}`, delta(p.coverage, base.coverage, (d) => `${d > 0 ? "+" : "−"}${Math.abs(d * 100).toFixed(1)} pts`)],
    ["Leftover meals", p.leftovers.toFixed(0), "cooked but not served", ""],
    ["Customers without a meal", p.unmet.toFixed(0), "of the forecast", ""],
    ["Cost of the plan", money(p.cost), "staff wages + ingredients", delta(p.cost, base.cost, signed)],
  ];
  const nPass = [p.passRating, p.passWait, p.passCoverage].filter(Boolean).length;
  const labour = state.staff * state.hours * state.hourly, food = state.meals * state.mealCost;
  view.innerHTML = `
    <div class="bts-tiles">${tiles.map(([k, v, t, d]) => `<div class="bts-tile"><p class="k">${k}</p><p class="v">${v}</p><p class="t">${t}</p>${d}</div>`).join("")}</div>
    <div class="bts-status ${nPass === 3 ? "ok" : "miss"}">
      ${nPass === 3 ? "✓ This plan is predicted to meet all 3 targets" : `✗ This plan is predicted to meet ${nPass} of 3 targets`}
      <span>${state.staff} employees × ${state.hours} h × CAD ${state.hourly.toFixed(2)} = ${money(labour)} · ${state.meals} meals × CAD ${state.mealCost.toFixed(2)} = ${money(food)}</span>
    </div>
    <div class="bts-two">
      <div class="bts-chart" data-chart="staff"></div>
      <div class="bts-chart" data-chart="meals"></div>
    </div>
    <p class="bts-note">Predictions come from models trained on simulated lunches. They show likely outcomes, not guarantees.</p>`;
  sensitivity(view.querySelector('[data-chart="staff"]'), "staff");
  sensitivity(view.querySelector('[data-chart="meals"]'), "meals");
}

function sensitivity(box, axis) {
  const xs = axis === "staff" ? data.axes.staff : data.axes.meals;
  const pts = xs.map((x) => (axis === "staff" ? engine.evaluate(state, x, state.meals) : engine.evaluate(state, state.staff, x)));
  const metric = axis === "staff" ? "wait" : "rating";
  const ys = pts.map((p) => p[metric]);
  const target = metric === "wait" ? state.maxWait : state.minRating;
  const lo = metric === "wait" ? 0 : Math.min(3, ...ys, target) - 0.1, hi = metric === "wait" ? Math.max(40, ...ys, target) * 1.05 : 5;
  const f = frame(box, {
    width: 520, height: 260, m: { t: 16, r: 18, b: 50, l: 58 }, x: [xs[0], xs.at(-1)], y: [lo, hi],
    xLabel: axis === "staff" ? "Number of employees" : "Meals prepared",
    yLabel: metric === "wait" ? "Average wait (min)" : "Customer rating",
    xTicks: axis === "staff" ? xs : ticks(xs[0], xs.at(-1), 5),
    yFmt: metric === "wait" ? String : (v) => v.toFixed(1),
    title: metric === "wait"
      ? `<b>More staff, shorter lines</b> · with ${state.meals} meals`
      : `<b>More food, happier customers</b> · with ${state.staff} employees`,
  });
  // shade the side of the target that passes
  const yT = f.sy(target);
  el("rect", metric === "wait"
    ? { x: f.m.l, y: yT, width: f.width - f.m.l - f.m.r, height: f.height - f.m.b - yT, fill: C.meetsTint, opacity: 0.6 }
    : { x: f.m.l, y: f.m.t, width: f.width - f.m.l - f.m.r, height: yT - f.m.t, fill: C.meetsTint, opacity: 0.6 }, f.svg);
  // Target label sits inside the passing (green) zone at the left, clear of the curve and the current-plan label.
  el("line", { x1: f.m.l, x2: f.width - f.m.r, y1: yT, y2: yT, stroke: C.muted, "stroke-dasharray": "4 4", "stroke-width": 1.2 }, f.svg);
  el("text", { x: f.m.l + 8, y: metric === "wait" ? yT + 18 : yT - 8, class: "bts-tick" }, f.svg).textContent =
    metric === "wait" ? `target: ${target} min or less` : `target: ${target.toFixed(2)} or higher`;
  el("path", { d: pts.map((p, i) => `${i ? "L" : "M"}${f.sx(xs[i])} ${f.sy(ys[i])}`).join(""), fill: "none", stroke: C.meets, "stroke-width": 2.5 }, f.svg);
  const ok = metric === "wait" ? "passWait" : "passRating";
  pts.forEach((p, i) => {
    if (axis === "meals" && i % 2 && xs[i] !== state.meals) return;
    shape(f.svg, "circle", f.sx(xs[i]), f.sy(ys[i]), xs[i] === state[axis] ? 7 : 4, p[ok] ? C.meets : "#fff", p[ok] ? "#fff" : C.miss);
  });
  const cur = pts[xs.indexOf(state[axis])];
  const cy = f.sy(cur[metric]), below = metric === "rating" || cy < f.m.t + 30;
  el("text", { x: f.sx(state[axis]), y: below ? cy + 26 : cy - 14, "text-anchor": "middle", class: "bts-label" }, f.svg).textContent = `this plan: ${metric === "wait" ? cur.wait.toFixed(1) + " min" : cur.rating.toFixed(2)}`;
  const step = (f.sx(xs[1]) - f.sx(xs[0]));
  pts.forEach((p, i) => {
    const hit = el("rect", { x: f.sx(xs[i]) - step / 2, y: f.m.t, width: step, height: f.height - f.m.t - f.m.b, fill: "transparent" }, f.svg);
    hit.addEventListener("mousemove", (e) => showTip(e, `<b>${p.staff} employees · ${p.meals} meals</b><br>Wait ${p.wait.toFixed(1)} min · Rating ${p.rating.toFixed(2)}<br>Customers fed ${pct(p.coverage)} · ${money(p.cost)}`));
    hit.addEventListener("mouseleave", hideTip);
  });
  const first = pts.find((p) => p[ok]);
  if (metric === "wait") {
    explain(box, `each point is the predicted average wait if the lunch had that many employees. The green zone meets the ${target}-minute target. Orange outlines miss it.`,
      first ? `→ With ${state.meals} meals, <b>at least ${first.staff} employees</b> keep the wait within target. This plan has ${state.staff}.` : `→ No staffing level keeps the wait within ${target} minutes at this demand.`);
  } else {
    explain(box, `each point is the predicted rating for that many meals. The green zone meets the ${target.toFixed(2)} target. Running out of food pulls ratings down; extra food beyond demand barely helps.`,
      first ? `→ With ${state.staff} employees, <b>${first.meals} meals or more</b> reach the rating target. This plan has ${state.meals}.` : `→ With ${state.staff} employees, <b>no amount of food reaches ${target.toFixed(2)}</b>: the wait is holding ratings down, so add staff first.`);
  }
}

function resultsView() {
  if (!result || result.key !== keyOf(state)) {
    const stale = result && result.key !== keyOf(state);
    view.innerHTML = `<div class="bts-empty"><p>${stale ? "The plan changed since the last search." : "Search all 182 staffing and meal plans for the cheapest one that meets every target."}</p>
      <button type="button" class="bts-btn bts-primary" data-act="compare">Compare plans</button></div>`;
    return;
  }
  const r = result.value;
  const sup = r.plans.filter((p) => p.supported);
  const costs = sup.map((p) => p.cost).concat(r.current.cost), ratings = sup.map((p) => p.rating).concat(r.current.rating);
  const box = document.createElement("div");
  box.className = "bts-chart";
  view.innerHTML = "";
  view.appendChild(box);
  const xMin = Math.floor(Math.min(...costs) / 100) * 100, xMax = Math.ceil(Math.max(...costs) / 100) * 100;
  const f = frame(box, {
    width: 900, height: 340, m: { t: 16, r: 18, b: 50, l: 58 }, x: [xMin, xMax], y: [Math.floor(Math.min(...ratings, state.minRating) * 2) / 2, 5],
    xLabel: "Cost of the plan (staff wages + ingredients)", yLabel: "Customer rating (out of 5)", xFmt: (v) => `$${v.toLocaleString("en-CA")}`, yFmt: (v) => v.toFixed(1),
    title: `<b>Which plan gives the best service for the money?</b> · ${sup.length} realistic plans compared`,
  });
  targetLine(f, state.minRating, `rating target ${state.minRating.toFixed(2)}`, true, true);
  for (const p of [...sup].sort((a, b) => a.feasible - b.feasible)) {
    const x = f.sx(p.cost), y = f.sy(p.rating);
    if (p.feasible) shape(f.svg, "circle", x, y, 5, "#fff", C.meets);
    else shape(f.svg, "x", x, y, 4, C.gray);
  }
  const front = r.plans.filter((p) => p.onFrontier).sort((a, b) => a.cents - b.cents);
  if (front.length) {
    el("path", { d: front.map((p, i) => `${i ? "L" : "M"}${f.sx(p.cost)} ${f.sy(p.rating)}`).join(""), fill: "none", stroke: C.meets, "stroke-width": 3 }, f.svg);
    front.forEach((p) => shape(f.svg, "circle", f.sx(p.cost), f.sy(p.rating), 4.5, C.meets, "#fff"));
  }
  const cur = r.current;
  shape(f.svg, "diamond", f.sx(cur.cost), f.sy(cur.rating), 10, C.miss, C.ink);
  el("text", { x: f.sx(cur.cost) + 15, y: f.sy(cur.rating) + 5, class: "bts-label" }, f.svg).textContent = `Today: ${money(cur.cost)}`;
  if (r.selected) {
    const s = r.selected;
    shape(f.svg, "star", f.sx(s.cost), f.sy(s.rating), 13, C.ink, "#fff");
    el("text", { x: f.sx(s.cost), y: f.sy(s.rating) - 18, "text-anchor": "middle", class: "bts-label" }, f.svg).textContent = `Recommended: ${money(s.cost)}`;
  }
  for (const p of sup.concat(r.plans.includes(cur) ? [] : [cur])) {
    const hit = el("circle", { cx: f.sx(p.cost), cy: f.sy(p.rating), r: 9, fill: "transparent" }, f.svg);
    hit.addEventListener("mousemove", (e) => showTip(e, `<b>${p.staff} employees · ${p.meals} meals</b>${p === cur ? " (today)" : ""}<br>${money(p.cost)} · rating ${p.rating.toFixed(2)}<br>wait ${p.wait.toFixed(1)} min · customers fed ${pct(p.coverage)}<br>${p.feasible ? '<span class="bts-ok">✓ meets all targets</span>' : `<span class="bts-miss">✗ misses ${p.failed.join(", ")}</span>`}`));
    hit.addEventListener("mouseleave", hideTip);
  }
  legend(box, [[sym.miss, "Misses a target"], [sym.meets, "Meets all 3 targets"], [sym.frontier, "Best rating for each budget"], [sym.current, "Today's plan"], [sym.selected, "Recommended"]]);
  explain(box, "each mark is one combination of employees and meals. Further right costs more; higher means happier customers. A plan only counts if it also passes the wait and food targets, so some marks above the dashed line are still grey.",
    r.selected ? `→ The <b>star</b> is the cheapest plan that passes all three targets. Everything to its left is cheaper but fails at least one.` : "→ No plan passes all three targets; the table lists the nearest ones.");

  const rows = [["Today's plan", cur]];
  if (r.selected) rows.push(["Recommended", r.selected]);
  if (r.higher) rows.push(["Higher-service option", r.higher]);
  const status = (p) => (p.feasible ? '<span class="bts-ok">✓ Meets all targets</span>' : !p.supported ? '<span class="bts-miss">✗ Outside the data</span>' : `<span class="bts-miss">✗ Misses ${p.failed.join(", ")}</span>`);
  const table = document.createElement("div");
  table.className = "bts-table-wrap";
  table.innerHTML = `<table class="bts-table"><thead><tr><th>Plan</th><th>Employees</th><th>Meals</th><th>Rating</th><th>Wait min</th><th>Fed</th><th>Left over</th><th>Cost</th><th>Change</th><th>Status</th></tr></thead><tbody>
    ${rows.map(([label, p]) => `<tr><td>${label}</td><td>${p.staff}</td><td>${p.meals}</td><td>${p.rating.toFixed(2)}</td><td>${p.wait.toFixed(1)}</td><td>${pct(p.coverage)}</td><td>${p.leftovers.toFixed(0)}</td><td>${money(p.cost)}</td><td>${signed(p.cost - cur.cost)}</td><td>${status(p)}</td></tr>`).join("")}
    </tbody></table>`;
  view.appendChild(table);
  const notes = [];
  if (r.status !== "ok") notes.push(`No plan qualifies, and the targets are not lowered. Nearest plans (not qualifying): ${r.nearest.map((p) => `${p.staff} employees / ${p.meals} meals, misses ${p.failed.join(", ")}`).join("; ")}.`);
  else if (r.higher) notes.push(`The higher-service option adds ${(r.higher.rating - r.selected.rating).toFixed(2)} rating points for ${signed(r.higher.cost - r.selected.cost)} more: a judgement call, not a clear win.`);
  else notes.push(r.note);
  notes.push("Costs are staff wages plus ingredients only, not profit or savings.");
  view.insertAdjacentHTML("beforeend", `<p class="bts-note">${esc(notes.join(" "))}</p>`);
}

function evaluationView() {
  const ev = data.evaluation;
  const targets = [["rating", "Customer rating", "rating points", 2], ["wait", "Wait time", "minutes", 1], ["served", "Meals served", "meals", 1]];
  const yr = (d) => new Date(d).toLocaleString("en-CA", { month: "short", year: "numeric" });
  view.innerHTML = `<div class="bts-intro"><b>How accurate are the predictions?</b> The models learned from lunches between ${yr(ev.split.train.first_date)} and ${yr(ev.split.validation.last_date)}, then were graded once on ${ev.split.test.rows} later lunches they had never seen (${yr(ev.split.test.first_date)} – ${yr(ev.split.test.last_date)}). Each bar is the <b>average miss</b>: how far a prediction typically landed from what actually happened. <b>Shorter bars are better.</b></div>
    <div class="bts-three"></div>
    <div class="bts-two">
      <div class="bts-chart" data-chart="avp"></div>
      <div class="bts-facts">
        <p><b>What we compared.</b> A <i>simple average</i> (predict what usually happens), a <i>linear model</i> (straight-line relationships) and <i>machine learning</i> (Random Forest, which can learn curves and thresholds).</p>
        <p><b>Fair test.</b> The winner was picked on a separate set of lunches before the final grading, and a simpler model would have been kept if it was within 2% of the best.</p>
        <p><b>Honest result.</b> Machine learning won all three, but for meals served a spreadsheet rule, the smaller of meals cooked and customers forecast, was only ${(ev.capacity_rule_test - ev.test.served.random_forest).toFixed(1)} meals worse. Use the simple tool where it is good enough.</p>
      </div>
    </div>`;
  const three = view.querySelector(".bts-three");
  for (const [t, name, unit, d] of targets) {
    const box = document.createElement("div");
    box.className = "bts-chart";
    three.appendChild(box);
    const rows = ev.models.map((m) => [PLAIN[m].replace(" (Random Forest)", "").replace(" (Ridge)", ""), ev.test[t][m], m === "random_forest", m]);
    if (t === "served") rows.push(["Spreadsheet rule", ev.capacity_rule_test, false, null]);
    const max = Math.max(...rows.map((r) => r[1])) * 1.3;
    const W = Math.max(260, box.clientWidth - 28), rowH = 40, top = 6, H = top + rows.length * rowH + 4, left = 132;
    const p = document.createElement("p");
    p.className = "bts-chart-title";
    p.innerHTML = `<b>${name}</b> · average miss in ${unit}`;
    box.appendChild(p);
    const svg = el("svg", { viewBox: `0 0 ${W} ${H}`, class: "bts-svg" }, box);
    const sx = lin(0, max, left, W - 8);
    rows.forEach(([label, v, best, m], i) => {
      const y = top + i * rowH;
      el("text", { x: left - 8, y: y + 23, "text-anchor": "end", class: "bts-axis", "font-weight": best ? 600 : 400 }, svg).textContent = label;
      const w = Math.max(sx(v) - left, 2);
      el("path", { d: `M${left} ${y + 9}H${left + w - 4}a4 4 0 0 1 4 4v10a4 4 0 0 1 -4 4H${left}Z`, fill: best ? C.meets : "#cdc7bc" }, svg);
      el("text", { x: left + w + 6, y: y + 24, class: "bts-label", "font-weight": best ? 700 : 400 }, svg).textContent = v.toFixed(d + (t === "rating" ? 0 : 0));
      const hit = el("rect", { x: 0, y, width: W, height: rowH, fill: "transparent" }, svg);
      hit.addEventListener("mousemove", (e) => showTip(e, `<b>${m ? PLAIN[m] : label}</b><br>Average miss on unseen lunches: ${v.toFixed(d + 1)} ${unit}${m ? `<br>On the tuning lunches: ${ev.validation[t][m].toFixed(d + 1)}` : "<br>Rule: the smaller of meals cooked and customers forecast"}`));
      hit.addEventListener("mouseleave", hideTip);
    });
    const rf = ev.test[t].random_forest, hm = ev.test[t].historical_mean;
    box.insertAdjacentHTML("beforeend", `<p class="bts-take">→ Machine learning misses by <b>${rf.toFixed(d)}</b> vs ${hm.toFixed(d)} for a simple average: <b>${Math.round((1 - rf / hm) * 100)}% smaller</b> errors.</p>`);
  }
  const tp = data.test_predictions;
  const box = view.querySelector('[data-chart="avp"]');
  const f = frame(box, {
    width: 520, height: 280, m: { t: 16, r: 18, b: 50, l: 58 }, x: [0, 90], y: [0, 90], xLabel: "Actual wait (min)", yLabel: "Predicted wait (min)",
    title: "<b>Predicted vs actual wait</b> · on lunches the model never saw",
  });
  el("line", { x1: f.sx(0), y1: f.sy(0), x2: f.sx(90), y2: f.sy(90), stroke: C.muted, "stroke-dasharray": "5 4", "stroke-width": 1.5 }, f.svg);
  const ang = (Math.atan2(f.sy(90) - f.sy(0), f.sx(90) - f.sx(0)) * 180) / Math.PI;
  el("text", { x: f.sx(62), y: f.sy(62) + 18, "text-anchor": "middle", class: "bts-label", transform: `rotate(${ang} ${f.sx(62)} ${f.sy(62) + 18})` }, f.svg).textContent = "perfect prediction";
  tp.actual_wait.forEach((a, i) => el("circle", { cx: f.sx(a), cy: f.sy(Math.min(tp.pred_wait[i], 90)), r: 3, fill: C.meets, "fill-opacity": 0.35 }, f.svg));
  const err = (keep) => { const e = tp.actual_wait.map((a, i) => [a, Math.abs(a - tp.pred_wait[i])]).filter(([a]) => keep(a)).map(([, x]) => x); return [e.reduce((s, x) => s + x, 0) / e.length, e.length]; };
  const [calm, nCalm] = err((a) => a < 20), [busy, nBusy] = err((a) => a >= 20);
  explain(box, "each dot is one lunch. Dots on the dashed line were predicted exactly; the further from the line, the bigger the miss.",
    `→ On normal lunches (actual wait under 20 min, ${nCalm} lunches) predictions were off by <b>${calm.toFixed(1)} min</b> on average. On overloaded lunches (${nBusy}) the miss grew to <b>${busy.toFixed(0)} min</b>: once the line is overwhelmed, waits spiral unpredictably, so treat predicted waits close to the target with caution.`);
}

function dataView() {
  const o = data.observed;
  view.innerHTML = `<div class="bts-intro"><b>What the models learned from.</b> ${o.wait.length.toLocaleString()} simulated lunches across 4 sites and 800 days. The patterns below were built into the simulation on purpose; the models had to discover them using only what a manager knows before lunch starts.</div>
    <div class="bts-two">
      <div class="bts-chart" data-chart="cps"></div>
      <div class="bts-chart" data-chart="avail"></div>
    </div>`;
  const box1 = view.querySelector('[data-chart="cps"]');
  const f = frame(box1, {
    width: 520, height: 280, m: { t: 16, r: 18, b: 50, l: 58 }, x: [0, 28], y: [0, 90], xLabel: "Customers per employee per hour", yLabel: "Actual wait (min)",
    title: "<b>Lines grow fast once staff are stretched</b>",
  });
  o.wait.forEach((w, i) => el("circle", { cx: f.sx(Math.min(o.customers_per_staff_hour[i], 28)), cy: f.sy(w), r: 2.4, fill: C.meets, "fill-opacity": 0.28 }, f.svg));
  const cur = state.demand / (state.staff * state.hours);
  el("line", { x1: f.sx(cur), x2: f.sx(cur), y1: f.m.t, y2: f.height - f.m.b, stroke: C.miss, "stroke-width": 2.5 }, f.svg);
  el("text", { x: f.sx(cur) + 6, y: f.sy(62), class: "bts-label" }, f.svg).textContent = `this plan: ${cur.toFixed(1)}`;
  const avgWait = (lo, hi) => { const w = o.wait.filter((_, i) => o.customers_per_staff_hour[i] >= lo && o.customers_per_staff_hour[i] < hi); return w.reduce((s, x) => s + x, 0) / w.length; };
  explain(box1, "each dot is one lunch. Moving right, each employee has more customers to serve. The orange line marks the current plan's workload.",
    `→ Lunches under 10 customers per employee-hour averaged a <b>${avgWait(0, 10).toFixed(0)}-minute</b> wait; above 15 they averaged <b>${avgWait(15, 99).toFixed(0)} minutes</b>.`);

  const box2 = view.querySelector('[data-chart="avail"]');
  const g = frame(box2, {
    width: 520, height: 280, m: { t: 16, r: 18, b: 50, l: 58 }, x: [0, 90], y: [1, 5], xLabel: "Actual wait (min)", yLabel: "Customer rating", yFmt: (v) => v.toFixed(1),
    title: "<b>Long waits and running out of food both hurt ratings</b>",
  });
  o.rating.forEach((r, i) => {
    if (o.availability[i] < 0.95) shape(g.svg, "x", g.sx(o.wait[i]), g.sy(r), 2.4, C.miss).setAttribute("opacity", 0.55);
    else el("circle", { cx: g.sx(o.wait[i]), cy: g.sy(r), r: 2.4, fill: C.meets, "fill-opacity": 0.28 }, g.svg);
  });
  legend(box2, [[sym.dot, "Enough food for 95%+ of customers"], [sym.miss.replaceAll(C.gray, C.miss), "Ran short of food"]]);
  const avgR = (keep) => { const r = o.rating.filter((_, i) => keep(i)); return r.reduce((s, x) => s + x, 0) / r.length; };
  explain(box2, "each mark is one lunch: green had enough food, orange crosses ran short.",
    `→ Short waits with enough food averaged <b>${avgR((i) => o.wait[i] < 15 && o.availability[i] >= 0.95).toFixed(2)}</b>; waits over 20 minutes averaged <b>${avgR((i) => o.wait[i] > 20).toFixed(2)}</b>, and running short of food averaged <b>${avgR((i) => o.availability[i] < 0.95).toFixed(2)}</b>.`);
}

function render() {
  syncControls();
  root.querySelectorAll("[data-tab]").forEach((b) => b.setAttribute("aria-selected", String(b.dataset.tab === tab)));
  hideTip();
  renderStory();
  ({ simulator: simulatorView, results: resultsView, evaluation: evaluationView, data: dataView })[tab]();
}

render();
