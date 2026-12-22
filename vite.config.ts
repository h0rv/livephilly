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
// A local checkout may also contain private imagery and City model files.
const pagesAssets: Plugin = {
  name: "pages-assets",
  apply: "build",
  generateBundle() {
    for (const fileName of [
      "data/routes.json", "data/subway.json", "data/region.json", "data/roads.bin", "data/terrain.bin",
      "osm/buildings.bin", "osm/ground.bin",
      "draco/draco_decoder.js", "draco/draco_decoder.wasm", "draco/draco_wasm_wrapper.js",
    ]) {
      this.emitFile({ type: "asset", fileName, source: readFileSync(`public/${fileName}`) });
    }
  },
};
export default defineConfig(({ mode }) => ({
  plugins: [localPhoto, mode === "pages" && pagesAssets],
  build: { copyPublicDir: mode !== "pages" },
  server: { port: 5190, strictPort: true, proxy },
  preview: { port: 4190, proxy },
  worker: { format: "es" },
}));
