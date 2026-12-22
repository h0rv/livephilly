import type { Pack } from "./tile.worker";

const CACHE = "livephilly-packed-v1";
export const tileCache = typeof caches === "undefined" ? Promise.resolve(null) : caches.open(CACHE).catch(() => null);
type Connection = { saveData?: boolean; type?: string; effectiveType?: string };

// Fetch compressed packs without decoding them or allocating GPU textures. The
// worker opens these same content-addressed responses when the camera needs them.
export function prefetchCity(tiers: Pack[][], distance: (pack: Pack) => number) {
  const mode = new URLSearchParams(location.search).get("prefetch");
  const connection = (navigator as Navigator & { connection?: Connection }).connection;
  const limited = connection?.type === "cellular" || /2g|3g/.test(connection?.effectiveType ?? "") || matchMedia("(pointer: coarse)").matches;
  const stats = { total: 0, cached: 0, failed: 0, active: 0, stopped: "" };
  let foreground = true;
  if (mode !== "off" && !connection?.saveData) void start().catch(() => { stats.stopped = "Storage unavailable"; });

  async function start() {
    const cache = await tileCache;
    if (!cache) return;
    const run = async () => {
      const existing = new Set((await cache.keys()).map(r => new URL(r.url).pathname));
      const estimate = await navigator.storage?.estimate().catch(() => null);
      const free = (estimate?.quota ?? 0) - (estimate?.usage ?? 0);
      const queue: string[] = [];
      let required = 0;
      for (const [level, packs] of tiers.entries()) {
        if (mode !== "all" && (level > 1 || (level && (mode === "base" || limited)))) break;
        for (const pack of packs) {
          if (mode !== "all" && level && distance(pack) > 2000) break;
          const path = `/photo/packed/${pack.file}`;
          const parts = pack.parts ? Array.from({ length: pack.parts }, (_, i) => `${path}.${i}`) : [path];
          const missing = parts.filter(url => !existing.has(url));
          if (missing.length) {
            const size = pack.transfer ?? pack.bytes;
            if (free && required + size > free * 0.85) continue;
            required += size;
            queue.push(...missing);
          }
          stats.total += parts.length;
          stats.cached += parts.length - missing.length;
        }
      }
      if (!queue.length) return;
      let cursor = 0;
      let finish!: () => void;
      const done = new Promise<void>(resolve => { finish = resolve; });
      const save = async (url: string) => {
        try {
          const response = await fetch(url, { priority: "low", signal: AbortSignal.timeout(90000) });
          if (!response.ok) throw new Error(String(response.status));
          await cache.put(url, response);
          stats.cached++;
        } catch (error) {
          stats.failed++;
          if (error instanceof DOMException && error.name === "QuotaExceededError") stats.stopped = "Storage full";
        }
      };
      function pump() {
        if (cursor === queue.length || stats.stopped || document.hidden) {
          if (!stats.active) finish();
          return;
        }
        const limit = foreground ? 1 : limited ? 2 : 5;
        while (cursor < queue.length && stats.active < limit) {
          stats.active++;
          void save(queue[cursor++]!).finally(() => { stats.active--; pump(); });
        }
      }
      pump();
      await done;
    };
    // A second tab can read the same responses. It should not duplicate the queue.
    if (navigator.locks) await navigator.locks.request(CACHE, run);
    else await run();
    if (document.hidden && !stats.stopped) {
      document.addEventListener("visibilitychange", () => {
        stats.total = stats.cached = 0;
        void start().catch(() => { stats.stopped = "Storage unavailable"; });
      }, { once: true });
    }
  }
  return { stats, prioritizeView(busy: boolean) { foreground = busy; } };
}
