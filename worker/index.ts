const FEEDS: Record<string, { url: string; age: number; type: string }> = {
  "/api/adsb/v2/point/39.94/-75.17/12": { url: "https://api.adsb.lol/v2/point/39.94/-75.17/12", age: 10, type: "application/json" },
  "/api/phl": { url: "https://www.phl.org/drupalbin/flight-feed/airit.xml", age: 240, type: "text/xml" },
};
type Ctx = { waitUntil(p: Promise<unknown>): void };

export default {
  async fetch(request: Request, _env: unknown, ctx: Ctx): Promise<Response> {
    const feed = FEEDS[new URL(request.url).pathname];
    if (!feed) return new Response("Not found", { status: 404 });
    if (request.method !== "GET") return new Response("Method not allowed", { status: 405 });
    const cache = (caches as unknown as { default: Cache }).default, key = new Request(feed.url), hit = await cache.match(key);
    if (hit) return hit;
    const r = await fetch(feed.url, { signal: AbortSignal.timeout(15e3) }).catch(() => null);
    if (!r?.ok) return new Response("Feed unavailable", { status: 502, headers: { "Cache-Control": "no-store" } });
    const out = new Response(r.body, { headers: { "Content-Type": feed.type, "Cache-Control": `public, max-age=${feed.age}` } });
    ctx.waitUntil(cache.put(key, out.clone()));
    return out;
  },
};
