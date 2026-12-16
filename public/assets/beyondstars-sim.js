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
    <span class="bts-demo-label">Guided demo</span>
    <button type="button" data-step="1">1 · Default lunch</button>
    <button type="button" data-step="2">2 · Add one employee</button>
    <button type="button" data-step="3">3 · Add 20 meals</button>
    <button type="button" data-step="4">4 · Compare plans</button>
    <button type="button" data-step="5">5 · Model evaluation</button>
  </div>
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
    tab = "simulator";
    if (s === 2) state.staff = DEFAULTS.staff + 1;
    if (s === 3) state.meals = DEFAULTS.meals + 20;
    if (s === 4) compare();
    if (s === 5) tab = "evaluation";
    root.querySelectorAll("[data-step]").forEach((x) => x.classList.toggle("on", x === b));
  } else if (b.dataset.act || b.dataset.tab) {
    root.querySelectorAll("[data-step]").forEach((x) => x.classList.remove("on"));
  }
  render();
});
document.addEventListener("fullscreenchange", () => {
  root.classList.toggle("bts-fs", document.fullscreenElement === root);
  const btn = root.querySelector('[data-act="fullscreen"]');
  btn.textContent = document.fullscreenElement === root ? "Exit full screen" : "Present full screen";
  render();
});

// ---------------------------------------------------------------- views

const view = root.querySelector(".bts-view");

function simulatorView() {
  const p = engine.evaluate(state, state.staff, state.meals);
  const base = engine.evaluate(DEFAULTS, DEFAULTS.staff, DEFAULTS.meals);
  const delta = (v, b, fmt) => (Math.abs(v - b) < 1e-9 ? "" : `<span class="bts-delta">${fmt(v - b)} vs default</span>`);
  const tiles = [
    ["Predicted rating", `${p.rating.toFixed(2)}<small> / 5</small>`, `target ≥ ${state.minRating.toFixed(2)} ${mark(p.passRating)}`, delta(p.rating, base.rating, (d) => `${d > 0 ? "+" : "−"}${Math.abs(d).toFixed(2)}`)],
    ["Predicted wait", `${p.wait.toFixed(1)}<small> min</small>`, `target ≤ ${state.maxWait} min ${mark(p.passWait)}`, delta(p.wait, base.wait, (d) => `${d > 0 ? "+" : "−"}${Math.abs(d).toFixed(1)} min`)],
    ["Forecast coverage", pct(p.coverage), `target ≥ ${Math.round(state.minCoverage * 100)}% ${mark(p.passCoverage)}`, delta(p.coverage, base.coverage, (d) => `${d > 0 ? "+" : "−"}${Math.abs(d * 100).toFixed(1)} pts`)],
    ["Leftover meals", p.leftovers.toFixed(0), "estimated, from forecast", ""],
    ["Unmet expected demand", p.unmet.toFixed(0), "customers, from forecast", ""],
    ["Direct cost", money(p.cost), "labour + ingredients", delta(p.cost, base.cost, signed)],
  ];
  const nPass = [p.passRating, p.passWait, p.passCoverage].filter(Boolean).length;
  const labour = state.staff * state.hours * state.hourly, food = state.meals * state.mealCost;
  view.innerHTML = `
    <div class="bts-tiles">${tiles.map(([k, v, t, d]) => `<div class="bts-tile"><p class="k">${k}</p><p class="v">${v}</p><p class="t">${t}</p>${d}</div>`).join("")}</div>
    <div class="bts-status ${nPass === 3 ? "ok" : "miss"}">
      ${nPass === 3 ? "✓ This plan is predicted to meet all 3 targets" : `✗ This plan is predicted to meet ${nPass} of 3 targets`}
      <span>${state.staff} × ${state.hours} h × CAD ${state.hourly.toFixed(2)} = ${money(labour)} labour · ${state.meals} × CAD ${state.mealCost.toFixed(2)} = ${money(food)} ingredients</span>
    </div>
    <div class="bts-two">
      <div class="bts-chart" data-chart="staff"></div>
      <div class="bts-chart" data-chart="meals"></div>
    </div>
    <p class="bts-note">Each chart changes one input and holds the others at their current values. Predictions are associations from simulated data, not guarantees.</p>`;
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
    width: 520, height: 250, x: [xs[0], xs.at(-1)], y: [lo, hi],
    xLabel: axis === "staff" ? "Employees" : "Prepared meals",
    yLabel: metric === "wait" ? "Predicted wait (min)" : "Predicted rating",
    xTicks: axis === "staff" ? xs : ticks(xs[0], xs.at(-1), 5),
    yFmt: metric === "wait" ? String : (v) => v.toFixed(1),
    title: metric === "wait"
      ? `<b>Wait by number of employees</b> · ${state.meals} meals`
      : `<b>Rating by meals prepared</b> · ${state.staff} employees`,
  });
  targetLine(f, target, metric === "wait" ? `target ≤ ${target} min` : `target ≥ ${target.toFixed(2)}`, metric !== "wait");
  el("path", { d: pts.map((p, i) => `${i ? "L" : "M"}${f.sx(xs[i])} ${f.sy(ys[i])}`).join(""), fill: "none", stroke: C.meets, "stroke-width": 2 }, f.svg);
  const ok = metric === "wait" ? "passWait" : "passRating";
  pts.forEach((p, i) => {
    if (axis === "meals" && i % 2 && xs[i] !== state.meals) return;
    shape(f.svg, "circle", f.sx(xs[i]), f.sy(ys[i]), xs[i] === state[axis] ? 6 : 3.5, p[ok] ? C.meets : "#fff", p[ok] ? "#fff" : C.miss);
  });
  const cur = pts[xs.indexOf(state[axis])];
  el("text", { x: f.sx(state[axis]), y: f.sy(cur[metric]) - 12, "text-anchor": "middle", class: "bts-label" }, f.svg).textContent = "current";
  const step = (f.sx(xs[1]) - f.sx(xs[0]));
  pts.forEach((p, i) => {
    const hit = el("rect", { x: f.sx(xs[i]) - step / 2, y: f.m.t, width: step, height: f.height - f.m.t - f.m.b, fill: "transparent" }, f.svg);
    hit.addEventListener("mousemove", (e) => showTip(e, `<b>${p.staff} employees · ${p.meals} meals</b><br>Wait ${p.wait.toFixed(1)} min · Rating ${p.rating.toFixed(2)}<br>Coverage ${pct(p.coverage)} · ${money(p.cost)}`));
    hit.addEventListener("mouseleave", hideTip);
  });
}

function resultsView() {
  if (!result || result.key !== keyOf(state)) {
    const stale = result && result.key !== keyOf(state);
    view.innerHTML = `<div class="bts-empty"><p>${stale ? "Inputs changed since the last search." : "Search all 182 staffing and meal plans for the cheapest one that meets every target."}</p>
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
    width: 900, height: 330, x: [xMin, xMax], y: [Math.floor(Math.min(...ratings, state.minRating) * 2) / 2, 5],
    xLabel: "Direct cost (CAD)", yLabel: "Predicted rating (out of 5)", xFmt: (v) => `$${v.toLocaleString("en-CA")}`, yFmt: (v) => v.toFixed(1),
    title: `<b>Every supported plan: cost against predicted rating</b> · ${sup.length} of ${r.plans.length} plans inside training support, ${r.plans.filter((p) => p.feasible).length} meet all targets`,
  });
  targetLine(f, state.minRating, `rating target ≥ ${state.minRating.toFixed(2)}`, true, true);
  const plansSorted = [...sup].sort((a, b) => a.feasible - b.feasible);
  for (const p of plansSorted) {
    const x = f.sx(p.cost), y = f.sy(p.rating);
    if (p.feasible) shape(f.svg, "circle", x, y, 4.5, "#fff", C.meets);
    else shape(f.svg, "x", x, y, 3.5, C.gray);
  }
  const front = r.plans.filter((p) => p.onFrontier).sort((a, b) => a.cents - b.cents);
  if (front.length) {
    el("path", { d: front.map((p, i) => `${i ? "L" : "M"}${f.sx(p.cost)} ${f.sy(p.rating)}`).join(""), fill: "none", stroke: C.meets, "stroke-width": 2.5 }, f.svg);
    front.forEach((p) => shape(f.svg, "circle", f.sx(p.cost), f.sy(p.rating), 4, C.meets, "#fff"));
  }
  const cur = r.current;
  shape(f.svg, "diamond", f.sx(cur.cost), f.sy(cur.rating), 9, C.miss, C.ink);
  el("text", { x: f.sx(cur.cost) + 14, y: f.sy(cur.rating) + 4, class: "bts-label" }, f.svg).textContent = "Current plan";
  if (r.selected) {
    const s = r.selected;
    shape(f.svg, "star", f.sx(s.cost), f.sy(s.rating), 12, C.ink, "#fff");
    el("text", { x: f.sx(s.cost) - 4, y: f.sy(s.rating) - 16, "text-anchor": "middle", class: "bts-label" }, f.svg).textContent = "Selected";
  }
  for (const p of sup.concat(r.plans.includes(cur) ? [] : [cur])) {
    const hit = el("circle", { cx: f.sx(p.cost), cy: f.sy(p.rating), r: 9, fill: "transparent" }, f.svg);
    hit.addEventListener("mousemove", (e) => showTip(e, `<b>${p.staff} employees · ${p.meals} meals</b>${p === cur ? " (current)" : ""}<br>${money(p.cost)} · rating ${p.rating.toFixed(2)}<br>wait ${p.wait.toFixed(1)} min · coverage ${pct(p.coverage)}<br>${p.feasible ? '<span class="bts-ok">✓ meets all targets</span>' : `<span class="bts-miss">✗ misses ${p.failed.join(", ")}</span>`}`));
    hit.addEventListener("mouseleave", hideTip);
  }
  legend(box, [[sym.miss, "Misses a target"], [sym.meets, "Meets all targets"], [sym.frontier, "Feasible frontier"], [sym.current, "Current plan"], [sym.selected, "Selected plan"]]);

  const rows = [["Current plan", cur]];
  if (r.selected) rows.push(["Lowest-cost feasible", r.selected]);
  if (r.higher) rows.push(["Higher service", r.higher]);
  const status = (p) => (p.feasible ? '<span class="bts-ok">✓ Meets targets</span>' : !p.supported ? '<span class="bts-miss">✗ Outside training support</span>' : `<span class="bts-miss">✗ Misses ${p.failed.join(", ")}</span>`);
  const table = document.createElement("div");
  table.className = "bts-table-wrap";
  table.innerHTML = `<table class="bts-table"><thead><tr><th>Plan</th><th>Staff</th><th>Meals</th><th>Rating</th><th>Wait min</th><th>Coverage</th><th>Left-overs</th><th>Direct cost</th><th>vs current</th><th>Status</th></tr></thead><tbody>
    ${rows.map(([label, p]) => `<tr><td>${label}</td><td>${p.staff}</td><td>${p.meals}</td><td>${p.rating.toFixed(2)}</td><td>${p.wait.toFixed(1)}</td><td>${pct(p.coverage)}</td><td>${p.leftovers.toFixed(0)}</td><td>${money(p.cost)}</td><td>${signed(p.cost - cur.cost)}</td><td>${status(p)}</td></tr>`).join("")}
    </tbody></table>`;
  view.appendChild(table);
  const notes = [];
  if (r.status !== "ok") notes.push(`No plan qualifies, and the targets are not relaxed. Nearest plans (not feasible): ${r.nearest.map((p) => `${p.staff} staff / ${p.meals} meals, misses ${p.failed.join(", ")}`).join("; ")}.`);
  else if (!r.higher) notes.push(r.note);
  notes.push("Cost differences are direct cost only, not profit or savings.");
  view.insertAdjacentHTML("beforeend", `<p class="bts-note">${esc(notes.join(" "))}</p>`);
}

function evaluationView() {
  const ev = data.evaluation;
  const targets = [["rating", "Rating", "points / 5", 3], ["wait", "Wait", "minutes", 2], ["served", "Meals served", "meals", 2]];
  view.innerHTML = `<p class="bts-chart-title"><b>Held-out test error by model</b> · mean absolute error on ${ev.split.test.rows} service periods (${ev.split.test.first_date} to ${ev.split.test.last_date}) · lower is better</p>
    <div class="bts-three"></div>
    <div class="bts-two">
      <div class="bts-chart" data-chart="avp"></div>
      <div class="bts-facts">
        <p><b>Chronological split by date.</b> ${ev.rows_total.toLocaleString()} simulated service periods. Train ${ev.split.train.rows.toLocaleString()} rows (${ev.split.train.first_date} to ${ev.split.train.last_date}), validation ${ev.split.validation.rows} rows, test ${ev.split.test.rows} rows. All sites on a date stay in the same split.</p>
        <p><b>How models were chosen.</b> On validation error, before the test set was scored. A simpler model is kept if it is within 2% of the best. Random Forest was chosen for all three targets.</p>
        <p><b>Where a spreadsheet is enough.</b> For meals served, min(meals, forecast) has a test error of ${ev.capacity_rule_test.toFixed(2)} meals, only ${(ev.capacity_rule_test - ev.test.served.random_forest).toFixed(2)} more than Random Forest.</p>
      </div>
    </div>`;
  const three = view.querySelector(".bts-three");
  for (const [t, name, unit, d] of targets) {
    const box = document.createElement("div");
    box.className = "bts-chart";
    three.appendChild(box);
    const rows = ev.models.map((m) => [MODEL_LABELS[m], ev.test[t][m], m === "random_forest"]);
    if (t === "served") rows.push(["Capacity rule", ev.capacity_rule_test, false]);
    const max = Math.max(...rows.map((r) => r[1])) * 1.28;
    const W = Math.max(260, box.clientWidth - 28), rowH = 36, top = 6, H = top + rows.length * rowH + 4, left = 136;
    const p = document.createElement("p");
    p.className = "bts-chart-title";
    p.innerHTML = `<b>${name}</b> · ${unit}`;
    box.appendChild(p);
    const svg = el("svg", { viewBox: `0 0 ${W} ${H}`, class: "bts-svg" }, box);
    const sx = lin(0, max, left, W - 8);
    rows.forEach(([label, v, best], i) => {
      const y = top + i * rowH;
      el("text", { x: left - 8, y: y + 20, "text-anchor": "end", class: "bts-axis", "font-size": 14, "font-weight": best ? 600 : 400 }, svg).textContent = label;
      const w = Math.max(sx(v) - left, 2);
      el("path", { d: `M${left} ${y + 8}H${left + w - 4}a4 4 0 0 1 4 4v8a4 4 0 0 1 -4 4H${left}Z`, fill: best ? C.meets : "#cdc7bc" }, svg);
      el("text", { x: left + w + 6, y: y + 21, class: "bts-label", "font-size": 14, "font-weight": best ? 700 : 400 }, svg).textContent = v.toFixed(d);
      const hit = el("rect", { x: 0, y, width: W, height: rowH, fill: "transparent" }, svg);
      const val = ev.validation[t][ev.models.find((m) => MODEL_LABELS[m] === label)];
      hit.addEventListener("mousemove", (e) => showTip(e, `<b>${label}</b><br>Test MAE ${v.toFixed(d + 1)} ${unit}${val !== undefined ? `<br>Validation MAE ${val.toFixed(d + 1)}` : "<br>min(meals prepared, forecast)"}`));
      hit.addEventListener("mouseleave", hideTip);
    });
  }
  const tp = data.test_predictions;
  const f = frame(view.querySelector('[data-chart="avp"]'), {
    width: 520, height: 280, x: [0, 90], y: [0, 90], xLabel: "Observed wait (min)", yLabel: "Predicted wait (min)",
    title: "<b>Why wait error is large</b> · Random Forest, test set. Near overload, a small forecast miss swings wait by tens of minutes.",
  });
  el("line", { x1: f.sx(0), y1: f.sy(0), x2: f.sx(90), y2: f.sy(90), stroke: C.muted, "stroke-dasharray": "4 4" }, f.svg);
  el("text", { x: f.sx(84), y: f.sy(88), "text-anchor": "end", class: "bts-tick" }, f.svg).textContent = "perfect prediction";
  tp.actual_wait.forEach((a, i) => el("circle", { cx: f.sx(a), cy: f.sy(Math.min(tp.pred_wait[i], 90)), r: 2.6, fill: C.meets, "fill-opacity": 0.35 }, f.svg));
}

function dataView() {
  const o = data.observed;
  view.innerHTML = `<div class="bts-two">
      <div class="bts-chart" data-chart="cps"></div>
      <div class="bts-chart" data-chart="avail"></div>
    </div>
    <p class="bts-note">All ${o.wait.length.toLocaleString()} simulated service periods. The curves were written into the generator (queueing-style wait, a 15-minute rating threshold, convex stockout penalty); the models had to learn them from planning-time inputs alone. Simulated waits are capped at 90 minutes.</p>`;
  const f = frame(view.querySelector('[data-chart="cps"]'), {
    width: 520, height: 280, x: [0, 28], y: [0, 90], xLabel: "Forecast customers per employee-hour", yLabel: "Observed wait (min)",
    title: "<b>Wait climbs steeply once staff are stretched</b>",
  });
  o.wait.forEach((w, i) => el("circle", { cx: f.sx(Math.min(o.customers_per_staff_hour[i], 28)), cy: f.sy(w), r: 2.2, fill: C.meets, "fill-opacity": 0.28 }, f.svg));
  const cur = state.demand / (state.staff * state.hours);
  el("line", { x1: f.sx(cur), x2: f.sx(cur), y1: f.m.t, y2: f.height - f.m.b, stroke: C.miss, "stroke-width": 2 }, f.svg);
  el("text", { x: f.sx(cur) + 6, y: f.m.t + 12, class: "bts-label" }, f.svg).textContent = `current plan: ${cur.toFixed(1)}`;

  const g = frame(view.querySelector('[data-chart="avail"]'), {
    width: 520, height: 280, x: [0, 90], y: [1, 5], xLabel: "Observed wait (min)", yLabel: "Observed rating", yFmt: (v) => v.toFixed(1),
    title: "<b>Ratings drop past about 15 minutes</b> · and when food runs out",
  });
  o.rating.forEach((r, i) => {
    const short = o.availability[i] < 0.95;
    if (short) shape(g.svg, "x", g.sx(o.wait[i]), g.sy(r), 2.2, C.miss).setAttribute("opacity", 0.55);
    else el("circle", { cx: g.sx(o.wait[i]), cy: g.sy(r), r: 2.2, fill: C.meets, "fill-opacity": 0.28 }, g.svg);
  });
  legend(view.querySelector('[data-chart="avail"]'), [[sym.dot, "Enough food (≥ 95% of demand)"], [sym.miss.replaceAll(C.gray, C.miss), "Ran short (< 95%)"]]);
}

function render() {
  syncControls();
  root.querySelectorAll("[data-tab]").forEach((b) => b.setAttribute("aria-selected", String(b.dataset.tab === tab)));
  hideTip();
  ({ simulator: simulatorView, results: resultsView, evaluation: evaluationView, data: dataView })[tab]();
}

render();
