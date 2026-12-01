// Server-side HTTP API on Vercel: same engine, exposed at /api/v1/*.
// State is in-memory per serverless instance (it resets on cold start). It's handy for curl/judges;
// the website itself uses the in-browser engine by default so its data never vanishes.
import { NextRequest, NextResponse } from "next/server";
import { Engine } from "@/lib/engine/api";

export const dynamic = "force-dynamic";

const g = globalThis as unknown as { __cpEngine?: Engine };
const engine = () => (g.__cpEngine ??= new Engine(undefined, undefined, "server"));

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "Content-Type, X-Demo-User",
  "Access-Control-Allow-Methods": "GET, POST, PUT, OPTIONS",
};

async function handler(req: NextRequest, ctx: { params: Promise<{ path: string[] }> }) {
  const { path } = await ctx.params;
  let body: unknown;
  if (req.method !== "GET") {
    const text = await req.text();
    try {
      body = text ? JSON.parse(text) : undefined;
    } catch {
      return NextResponse.json({ error: "invalid JSON" }, { status: 400, headers: CORS });
    }
  }
  const res = await engine().handle({
    method: req.method,
    path: "/" + path.join("/"),
    query: Object.fromEntries(req.nextUrl.searchParams),
    userId: req.headers.get("x-demo-user"),
    body,
  });
  return NextResponse.json(res.body, { status: res.status, headers: CORS });
}

export { handler as GET, handler as POST, handler as PUT };
export async function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: CORS });
}
