# Swiggy MCP integration boundary

Swiggy publishes MCP servers for Food, Instamart and Dineout (Food: `https://mcp.swiggy.com/food`) over
Streamable HTTP, authenticated with OAuth.

**This deployment runs in simulation mode.** It does not contact any Swiggy system. The Analyst → Swiggy MCP tab
and `GET /api/v1/integration/status` say so explicitly.

## Planned boundary for a pilot

1. `initialize` → `notifications/initialized` → `tools/list`, using the OAuth token from Swiggy's consent flow.
2. Discover tool names at runtime; hardcode none.
3. Allow only read-only tools: names starting `search_` / `get_` that contain none of the words order, checkout, cart,
   pay, book, cancel, update, add, remove, apply, place, confirm, create, delete or reserve (whole-word match).
4. Never call ordering, cart or payment tools. A real order would hand the student to Swiggy's own authorised checkout.

| Capability | Status here |
|---|---|
| Restaurant discovery / menus | simulated (synthetic restaurants) |
| Cart, coupons, order placement, payment | never called; checkout simulated |
| Delivery allocation / tracking | not used; pickup-pod economics are modelled assumptions |
| Swiggy order history | not accessed |
