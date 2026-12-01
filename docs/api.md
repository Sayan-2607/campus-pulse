# API reference

Base URL `https://YOUR-APP.vercel.app/api/v1` (or `http://localhost:3000/api/v1`). These are **Campus Pulse's own endpoints**, not Swiggy APIs.

The website calls the same handler in-browser by default; this HTTP route keeps state in memory per serverless instance.

Demo authentication: send `X-Demo-User: <user id>` (for example `s001`, `u_r01`, `admin`). This is not production auth; replace it with Swiggy SSO/OAuth.

| Method | Path | Role | Purpose |
|---|---|---|---|
| GET | `/health` | public | DB / AI / MCP status |
| GET | `/demo/personas` | public | demo accounts |
| GET | `/campus` | public | zones, restaurants, categories, privacy params |
| GET | `/me` | any | profile, preferences, points |
| PUT | `/me/preferences` | student | budget, diet, class-gap `free_slots` |
| POST | `/intents` | student | post a craving → returns k-anonymous "similar students" |
| GET | `/intents/trends?hours=24` | any | privacy-protected demand by category / hour / budget / zone |
| GET | `/intents/radar` | student | my active cravings with similar-student counts |
| GET | `/drops?scope=live\|ended\|all` | any | drops with computed price, next rung, pod economics (empty for holdout) |
| POST | `/drops` | restaurant | create (and optionally publish) a drop. Validates ladder, capacity, food-cost floor |
| GET | `/drops/{id}` | any | drop view (+ funnel for non-students) |
| POST | `/drops/{id}/publish` | restaurant | draft → active |
| POST | `/drops/{id}/join` | student | join (free, not an order) |
| POST | `/drops/{id}/leave` | student | leave (not allowed after ordering) |
| POST | `/drops/{id}/checkout/start` | student | simulated checkout preview (records funnel stage) |
| POST | `/checkout/simulate` | student | `{drop_id}` → simulated order + points |
| GET | `/student/rewards` · `/student/orders` · `/student/windows?meal=lunch\|dinner` | student | PulsePass, orders, Class-Gap Windows |
| GET | `/restaurant/analytics` | restaurant | stats, drop funnels, private demand, learnings |
| GET | `/restaurant/opportunities` | restaurant | Pulse Bids: clusters + optimised ladders |
| GET | `/admin/analytics` | admin | KPIs, truth funnel, incrementality, learnings |
| GET | `/admin/intelligence` | admin | clusters (24 h) + forecasts with backtests |
| POST | `/admin/tick` | admin | run lifecycle transitions now |
| GET | `/integration/status` | public | MCP mode, discovered tools, integrated vs simulated |
| POST | `/demo/drops/{id}/fill?n=6` | public | synthetic accounts join (for recordings) |
| POST | `/demo/reset` | public | recreate the synthetic dataset |

Error codes: 400 validation · 401 no or unknown demo user · 403 wrong role, holdout, or non-participant checkout ·
404 not found · 409 business-rule conflicts (already joined, not unlocked, deadline passed, capacity full) ·
500 unexpected error.

## Example

```bash
A=http://localhost:3000/api/v1
curl -H 'X-Demo-User: s001' -H 'Content-Type: application/json' -X POST $A/intents \
  -d '{"category":"biryani","budget":160,"diet":"nonveg","preferred_at":"13:00","zone_id":"kp_north"}'
curl -H 'X-Demo-User: s001' -X POST $A/drops/drop_live_01/join
curl -X POST "$A/demo/drops/drop_live_01/fill?n=6"
curl -H 'X-Demo-User: s001' -H 'Content-Type: application/json' -X POST $A/checkout/simulate -d '{"drop_id":"drop_live_01"}'
```
