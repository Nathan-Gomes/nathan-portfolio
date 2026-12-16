// Beyond the Stars: browser port of src/scenario_engine.py (github.com/Nathan-Gomes/beyond-the-stars).
// Predictions come from the trained models, precomputed by scripts/export_web.py; everything else
// (direct cost, coverage, target checks, search, frontier) follows the same rules as the Python engine.
// scripts/check_beyondstars.mjs checks this file reproduces the Python search results.

export function createEngine(data) {
  const { axes, pred, supported } = data;
  const nH = axes.hours.length, nS = axes.staff.length, nM = axes.meals.length;

  function index(demand, hours, staff, meals) {
    const d = axes.demand.indexOf(demand), h = axes.hours.indexOf(hours);
    const s = axes.staff.indexOf(staff), m = axes.meals.indexOf(meals);
    if (d < 0 || h < 0 || s < 0 || m < 0) throw new Error(`plan outside web grid: ${demand}/${hours}/${staff}/${meals}`);
    return ((d * nH + h) * nS + s) * nM + m;
  }

  function costCents(staff, hours, hourly, meals, mealCost) {
    return Math.round(staff * hours * hourly * 100) + Math.round(meals * mealCost * 100);
  }

  function evaluate(inp, staff, meals) {
    const i = index(inp.demand, inp.hours, staff, meals);
    const D = inp.demand;
    const wait = pred.wait[i], rating = pred.rating[i], servedModel = pred.served[i];
    const S = Math.min(Math.max(servedModel, 0), Math.min(meals, D));
    const coverage = S / D;
    const passRating = rating >= inp.minRating;
    const passWait = wait <= inp.maxWait;
    const passCoverage = coverage >= inp.minCoverage;
    const isSupported = supported[i] === 1;
    const failed = [passRating ? null : "rating", passWait ? null : "wait", passCoverage ? null : "coverage"].filter(Boolean);
    const cents = costCents(staff, inp.hours, inp.hourly, meals, inp.mealCost);
    return {
      staff, meals, wait, rating, servedModel, served: S, coverage,
      leftovers: meals - S, unmet: D - S, cents, cost: cents / 100,
      passRating, passWait, passCoverage, supported: isSupported,
      meets: failed.length === 0, feasible: failed.length === 0 && isSupported, failed,
      shortfall: Math.max(inp.minRating - rating, 0) / 0.1 + Math.max(wait - inp.maxWait, 0) / 1.0
        + Math.max(inp.minCoverage - coverage, 0) / 0.01,
    };
  }

  // Lowest cost, then highest rating, least waste, fewest staff, fewest meals.
  function rankCompare(a, b) {
    return a.cents - b.cents || b.rating - a.rating || a.leftovers - b.leftovers || a.staff - b.staff || a.meals - b.meals;
  }

  function frontier(feasible) {
    return feasible.filter((p) => !feasible.some((q) =>
      q.cents <= p.cents && q.rating >= p.rating && (q.cents < p.cents || q.rating > p.rating)));
  }

  function search(inp) {
    const plans = [];
    for (const s of axes.staff) for (const m of axes.meals) plans.push(evaluate(inp, s, m));
    const current = evaluate(inp, inp.staff, inp.meals);
    const feasible = plans.filter((p) => p.feasible);
    const front = new Set(frontier(feasible));
    plans.forEach((p) => { p.onFrontier = front.has(p); });
    let selected = null, higher = null, nearest = [], note = "";
    if (!feasible.length) {
      nearest = plans.filter((p) => p.supported).sort((a, b) => a.shortfall - b.shortfall || a.cents - b.cents).slice(0, 3);
      note = "No supported plan meets all three targets.";
    } else {
      selected = [...feasible].sort(rankCompare)[0];
      const better = [...front].filter((p) => p.rating > selected.rating).sort(rankCompare);
      higher = better[0] || null;
      if (!higher) note = "No feasible plan has a higher predicted rating than the selected plan.";
    }
    return { plans, current, selected, higher, nearest, note, status: feasible.length ? "ok" : "no_feasible_plan" };
  }

  return { evaluate, search, costCents, axes };
}

export function inputsFromDefaults(d) {
  return {
    demand: d.expected_demand, staff: d.staff_count, meals: d.meals_prepared, hours: d.service_hours,
    hourly: d.hourly_cost, mealCost: d.meal_cost, minRating: d.min_rating, maxWait: d.max_wait, minCoverage: d.min_coverage,
  };
}
