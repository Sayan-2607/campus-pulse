# Methods and assumptions

Every quantitative claim the product makes comes from one of the methods below. Assumptions are named
explicitly and are configurable, so they can be replaced with Swiggy data.

## 1. Intent clustering (`lib/engine/ai.ts`)

Cravings are mixed-type records, so we use a domain distance and DBSCAN with `metric="precomputed"`.

- Cravings are first **partitioned by diet side**: {veg, any} versus {nonveg, egg}. DBSCAN is transitive, so
  without this, "any"-diet cravings chain veg and non-veg students into a cluster that no single offer can
  serve. We found this bug on the synthetic data: a "veg" biryani cluster with 16 non-veg members. The
  partition fixed it.
- Within a partition: different category → distance 10 (never neighbours). Otherwise
  `d = sqrt((Δt / 45 min)² + (Δbudget / ₹80)² + (Δzone / 50 map units)²)`.
- `eps = 1.2`, `min_samples = k = 5`. Every cluster therefore has ≥ k students, which matches the k-anonymity rule.
- Scales were chosen by sweeping (scale, eps) on synthetic data, picking the tightest setting that leaves less
  than one third of cravings as noise. **Re-tune on pilot data.**
- Cluster diet: a veg-side cluster is `veg` if any member is veg (otherwise `any`). A non-veg-side cluster is
  `egg` if any member is eggetarian (eggetarians don't eat meat), otherwise `nonveg`.

## 2. Demand forecasting (`lib/engine/ai.ts`)

Per (meal, category) daily series of craving counts. Three candidate models:

| model | definition |
|---|---|
| seasonal naive (baseline) | value from the same weekday last week |
| moving average 7 | mean of the last 7 days |
| Holt-Winters (additive level + weekly season) | α ∈ {.1,.2,.3,.5,.7}, γ ∈ {.05,.1,.2,.3} by in-sample SSE |

Selection is by a **rolling-origin, one-step-ahead backtest** over the last 14 days (lowest MAE wins).
We report `skill = 1 − MAE_model / MAE_seasonal_naive`. Negative skill is shown, not hidden.
The ≈80% interval is `±1.28 · 1.25 · MAE` (MAE·1.25 ≈ σ for normal errors). This is approximate and assumes
stationary errors.

## 3. Offer optimizer: Pulse Bids (`lib/engine/ai.ts`)

For a cluster of N students and a candidate ladder:

- Join probability: `p = sigmoid(a + b · top_discount)`. `(a, b)` is fitted by weighted logistic regression (Newton–Raphson, L2 on the slope) on
  past drops (reach, joined) once ≥ 5 exist with ≥ 2 distinct discounts; otherwise priors `a = −1.6, b = 7`.
  The response states `model_source: fitted | prior`.
- Joiners `J ~ Binomial(N, p)`. `P(unlock) = P(J ≥ first rung)` (exact, log-space). `E[J | J ≥ m]` is computed exactly and capped at capacity.
- Completed orders = `P(unlock) · E[J | unlock] · p_checkout` (`p_checkout = 0.72`, prior).
- Delivery: pickup-pod cost per order (section 6).
- **Objective, per order:** `(1 − c) · (price − food_cost − delivery) − c · (base − price)`,
  where `c` = cannibalisation (share of drop orders that would have happened anyway at full price; default 0.55).
- Constraints: lowest rung ≥ food cost; top rung ≤ 1.15 × the cluster's 75th-percentile budget; rungs ≤ capacity.
- Grid search over first-rung sizes {3, 5, 8, 10, 15, 20} × discounts {5…30%} × {single, double rung}.
  If the best expected incremental contribution is ≤ 0, the drop is marked **not worth running**.

The test "optimizer refuses pure cannibalisation" asserts that with `c = 1` no ladder is recommended.

## 4. Empty Plate diagnosis (`lib/engine/ai.ts`)

Funnel per drop: reach (distinct students with a same-category craving within ±90 min of the drop window) →
joined → checkout started → completed. Stage rates are compared with reference rates (priors: join 30%,
start 85%, complete 80%). Causes: insufficient demand, threshold too high, price above budget, timing
mismatch, weak offer appeal, post-unlock drop-off, checkout friction. Each cause has a severity, the evidence
and a fix. A counterfactual threshold is the largest `m` with `P(Bin(reach, observed join rate) ≥ m) ≥ 0.7`.

## 5. Privacy (`lib/engine/domain.ts`)

- Restaurant- and student-facing counts are **distinct students**, at most one craving per (student, category, hour), so sensitivity = 1.
- k-anonymity: buckets with true count < k (5) are suppressed.
- Laplace mechanism: `count + Laplace(0, 1/ε)`, with ε = 1.0. Released values are clamped to ≥ k so that noise doesn't hint at small counts (post-processing, so it doesn't weaken DP).
- Noise is seeded by `hash(salt, bucket, hour)`. Repeated queries within an hour return the same value, which blocks averaging attacks. Note that the overall privacy budget across many distinct buckets and hours is **not** formally accounted. That is a known limitation for a production system.
- Cluster row IDs are stripped before anything reaches a restaurant.

## 6. Pickup-pod economics (`lib/engine/domain.ts`)

`riders = ceil(n / 12)`, `cost = (riders · ₹40 + (n − riders) · ₹4) / n`. Every input is an assumption, labelled in the UI.

## 7. Incrementality (`lib/engine/domain.ts`)

- Assignment: `hash53(salt:user_id) mod 100 < 10` (cyrb53 hash) puts a student in the holdout. This is deterministic, random with respect to behaviour, and not self-selected.
- Holdout students never see drops (the API returns an empty list with an explanation).
- Estimate: difference in mean completed orders per student over 28 days (all channels, zero-order students included), with a Welch standard error and a normal-approximation 95% CI.
- Incremental GMV = incremental orders × average CrowdDrop order value (CI propagated linearly).
- Limitations: a small holdout gives a wide CI; there may be spillover (holdout students hear about drops from friends); a normal approximation for count data. A real pilot should pre-register the holdout size via a power calculation.

## 8. Class-Gap Windows (`lib/engine/domain.ts`)

30-minute windows. `load = cravings in window / (sum of partner capacity per slot × 0.25)`. The 0.25 is an
assumption about the share of capacity available for Pulse-driven orders (`WINDOW_CAPACITY_SHARE`). We suggest
at most 2 windows that are inside the student's own free slots and have load < 0.55, lowest load first.

## 9. CrowdDrop correctness (`lib/engine/api.ts`)

Each request runs to completion before the next (single-threaded JavaScript), so a join can't overshoot capacity
or double-unlock. One completed order per (drop, student) is enforced. Price protection is applied once, when the
drop closes (`protection_credit = 0` guard). The lifecycle tick runs on every request and every 10 s in the browser.
