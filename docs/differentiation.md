# Positioning: why Campus Pulse is not "another discount app"

**One-line pitch:** Campus Pulse helps Swiggy find campus orders that would otherwise never happen, and it
proves which ones really are new.

## The three claims we defend at the finale

1. **Demand-first.** Most food-tech features act after intent becomes an order. Campus Pulse captures intent
   (cravings) earlier and turns it into supply decisions (Pulse Bids).
2. **Economically honest.** The offer optimizer maximises *incremental* contribution, net of cannibalisation,
   food cost and delivery. It will refuse to recommend a drop that only subsidises existing demand.
3. **Measured, not asserted.** A randomised holdout and a confidence interval separate "GMV through the
   feature" from "GMV caused by the feature".

## Mechanisms judges won't have seen together

- **Elastic ladder + never-regret pricing:** this removes the reason to wait before checking out, which is a known weakness of threshold-based group deals.
- **Diet-safe clustering:** veg and non-veg demand are never merged into one offer (the DBSCAN chaining fix).
- **Class-Gap Windows:** off-peak nudges tied to timetables, not generic time slots.
- **Privacy by construction:** k-anonymity, Laplace noise and anti-averaging seeding. Restaurants never see a student.
- **Empty Plate:** failed drops produce a diagnosis and a counterfactual threshold, so the system learns.

## Anticipated questions

| Question | Answer |
|---|---|
| "Isn't this just group buying?" | The group mechanic is one of eight parts. The differentiators are demand-first clustering, the incrementality objective and holdout measurement. |
| "Won't discounts burn money?" | The optimizer penalises cannibalisation explicitly and marks negative-contribution drops "not worth running". |
| "Are these numbers real?" | No. All data is synthetic, and the seeder plants a known lift to validate the estimator. Real numbers come from the KIIT pilot. |
| "What does MCP actually do here?" | This build runs in simulation mode; the planned read-only boundary is in `mcp-integration.md`. Ordering and payment are never called. |
| "Privacy?" | Aggregates only, k=5, ε=1 Laplace noise; no per-student data leaves the core. |
| "Why will students come back?" | PulsePass, cheaper group prices, and price protection. Validate with the research-plan questions on repeat use. |
