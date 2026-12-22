import { createReadStream, existsSync, readFileSync } from "node:fs";
import { defineConfig, type Plugin } from "vite";
const proxy = {
  "/api/phl": { target: "https://www.phl.org", changeOrigin: true, rewrite: () => "/drupalbin/flight-feed/airit.xml" },
  "/api/adsb": { target: "https://api.adsb.lol", changeOrigin: true, rewrite: (p: string) => p.replace("/api/adsb", "") },
};
const localPhoto: Plugin = {
  name: "local-photo",
  apply: "serve",
  configureServer(server) {
    server.middlewares.use("/photo", (req, res, next) => {
      const file = `data/photo${req.url}`;
      if (!/^\/(city\.json|ground\.bin|roads\.bin|city\/[0-7]+-\d+\.bin)$/.test(req.url ?? "") || !existsSync(file)) { res.statusCode = 404; res.end(); return; }
      res.setHeader("Content-Type", file.endsWith("json") ? "application/json" : "application/octet-stream");
      createReadStream(file).on("error", next).pipe(res);
    });
  },
};
// Export only the masks and transit data used by the saved city.
const cityAssets: Plugin = {
  name: "city-assets",
  apply: "build",
  generateBundle() {
    for (const fileName of [
      "data/routes.json", "data/subway.json", "data/region.json",
      "data/ground.bin", "data/trees.bin", "data/lamps.bin", "data/streets.bin", "data/rivers.bin",
    ]) {
      this.emitFile({ type: "asset", fileName, source: readFileSync(`public/${fileName}`) });
    }
    this.emitFile({ type: "asset", fileName: "share.jpg", source: readFileSync("src/share.jpg") });
  },
};
export default defineConfig({
  plugins: [localPhoto, cityAssets],
  build: { copyPublicDir: false },
  server: { port: 5190, strictPort: true, proxy },
  preview: { port: 4190, proxy },
  worker: { format: "es" },
});
