# KIIT validation plan, and how results plug into the product

Full questionnaire, interview guides and sampling quotas are in the team's competition document. This file
maps each research output to a **product parameter**, so the research changes the code rather than only the slides.

| Research output | Product parameter | Where |
|---|---|---|
| Typical budget distribution (Q4) | budget scale `B_SCALE`, ladder budget cap | `lib/engine/ai.ts` |
| Reasonable group size (Q12) | first-rung candidates `{3,5,8,10,15,20}` | `lib/engine/ai.ts` |
| Abandonment due to total price (Q8) | `p_checkout` prior, "checkout friction" reference rate | `lib/engine/ai.ts` |
| Interest in individual-pay group offers (Q11) | join-model prior `(a, b)` | `lib/engine/ai.ts` |
| Willingness to shift time window (Q13) | Class-Gap suggestion threshold (load < 0.55) | `lib/engine/domain.ts` |
| Restaurant max extra capacity (restaurant interviews) | `capacity_per_slot`, `WINDOW_CAPACITY_SHARE` | `lib/engine/seed.ts`, `lib/engine/api.ts` |
| Restaurant margin / food cost | `food_cost_ratio` (food-cost floor) | `lib/engine/seed.ts` |
| "Would they have ordered anyway?" (interviews) | cannibalisation `c` | `lib/engine/ai.ts` |

## CrowdDrop A/B concept test

Run on this prototype with clearly hypothetical offers (no money collected):

- Version A: a standard single-restaurant offer (a one-rung ladder with min = 2).
- Version B: an elastic ladder with price protection.

Measure intent-to-join, checkout-preview opens and comprehension (a post-task question: "Is joining an order?").
Joins, leaves, checkout starts and completions are already recorded per drop.

## Decision rule (from the proposal)

If CrowdDrop interest is strong but interest in craving signals is weak, prioritise the transaction experience
and keep the AI layer minimal. The forecast "skill vs naive" metric gives the AI side the same treatment: if it
doesn't beat the baseline on real data, ship the baseline.

## Pilot sizing note

With a 10% holdout and about 200 students, the 95% CI on lift is wide (about ±0.6 orders/student on synthetic
data). Before the pilot, run a power calculation using the observed variance of orders per student, and set
`HOLDOUT_PCT` (`lib/engine/seed.ts`) or the pilot size accordingly.
