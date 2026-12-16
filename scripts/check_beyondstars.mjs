// Parity check: the browser engine must reproduce the Python search results exported in beyondstars-data.json.
// Usage: node scripts/check_beyondstars.mjs
import { readFileSync } from "node:fs";
import { createEngine, inputsFromDefaults } from "../public/assets/beyondstars-engine.js";

const data = JSON.parse(readFileSync(new URL("../public/assets/beyondstars-data.json", import.meta.url)));
const engine = createEngine(data);
const keyMap = {
  expected_demand: "demand", staff_count: "staff", meals_prepared: "meals", service_hours: "hours",
  hourly_cost: "hourly", meal_cost: "mealCost", min_rating: "minRating", max_wait: "maxWait", min_coverage: "minCoverage",
};
let failures = 0;
for (const c of data.checks) {
  const inp = inputsFromDefaults(data.defaults);
  for (const [k, v] of Object.entries(c.inputs)) inp[keyMap[k]] = v;
  const r = engine.search(inp);
  const got = {
    status: r.status,
    selected: r.selected ? [r.selected.staff, r.selected.meals] : null,
    higher: r.higher ? [r.higher.staff, r.higher.meals] : null,
    n_supported: r.plans.filter((p) => p.supported).length,
    n_feasible: r.plans.filter((p) => p.feasible).length,
    n_frontier: r.plans.filter((p) => p.onFrontier).length,
  };
  const want = { status: c.status, selected: c.selected, higher: c.higher, n_supported: c.n_supported, n_feasible: c.n_feasible, n_frontier: c.n_frontier };
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (!ok) failures++;
  console.log(ok ? "ok  " : "FAIL", JSON.stringify(c.inputs), ok ? "" : `\n  got  ${JSON.stringify(got)}\n  want ${JSON.stringify(want)}`);
}
const d = engine.evaluate(inputsFromDefaults(data.defaults), 4, 200);
if (d.cost !== 1252) { failures++; console.log("FAIL default cost", d.cost); }
console.log(failures ? `${failures} failure(s)` : `all ${data.checks.length} scenarios match Python`);
process.exit(failures ? 1 : 0);
