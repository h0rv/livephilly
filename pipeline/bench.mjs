// Run after building. Use the same Chrome, viewport, time and camera path for each run.
import { chromium } from 'playwright-core';
import { preview } from 'vite';

const server = await preview({ preview: { port: 4299, strictPort: true } });
const browser = await chromium.launch({ channel: 'chrome' });
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  const session = await page.context().newCDPSession(page);
  await session.send('Network.enable');
  await session.send('Network.setBlockedURLs', { urls: ['https://*'] });
  const errors = [];
  let requests = 0, bytes = 0;
  page.on('pageerror', error => errors.push(error.message));
  page.on('response', response => {
    if (!response.url().includes('/photo/packed/')) return;
    requests++;
    bytes += Number(response.headers()['content-length'] ?? 0);
    if (!response.ok()) errors.push(`${response.status()} ${response.url()}`);
  });
  await page.goto('http://localhost:4299/?feeds=off&t=2026-10-30T16:30:00-04:00&wx=clear');
  await page.waitForFunction(() => window.__lp?.ready);
  for (const [phase, duration] of [['startup', 12000], ['settle', 16000], ['skyline', 6000], ['flight', 5500], ['cityhall', 9000]]) {
    const stats = await page.evaluate(async ({ phase, duration }) => {
      if (phase === 'flight') window.__lp.fly('cityhall', 5000);
      const times = [];
      const frame = () => new Promise(resolve => requestAnimationFrame(resolve));
      const start = await frame();
      let last = start;
      while (last - start < duration) {
        const now = await frame();
        times.push(now - last);
        last = now;
      }
      times.sort((a, b) => a - b);
      return {
        fps: Math.round(times.length * 1000 / (last - start)),
        p95ms: Math.round(times[Math.floor(times.length * 0.95)]),
        renderWidth: document.querySelector('#scene').width,
        remaining: window.__lp.photoLeft,
        prefetch: window.__lp.prefetch,
      };
    }, { phase, duration });
    console.log(phase, { ...stats, requests, tileMB: Math.round(bytes / 1e6) });
  }
  if (!requests || errors.length) throw new Error(`Tile requests: ${requests}. ${errors.join('; ')}`);
} finally {
  await browser.close();
  server.httpServer.close();
}
