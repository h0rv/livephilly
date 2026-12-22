import { GoogleCloudAuthPlugin } from "3d-tiles-renderer/core/plugins";
import { TilesRenderer } from "3d-tiles-renderer/three";
import { GLTFExtensionsPlugin, TileCompressionPlugin, TilesFadePlugin } from "3d-tiles-renderer/three/plugins";
import { Matrix4, Vector3, type PerspectiveCamera, type WebGLRenderer } from "three";
import { DRACOLoader } from "three/addons/loaders/DRACOLoader.js";

const RAD = Math.PI / 180, LON = -75.1636, LAT = 39.9526, KX = 111320 * Math.cos(LAT * RAD), KZ = 111132, GEOID = -33.9;
export const DATUM = 11.5;

export function placement(ellipsoid: TilesRenderer["ellipsoid"]) {
  const frame = ellipsoid.getEastNorthUpFrame(LAT * RAD, LON * RAD, GEOID + DATUM, new Matrix4()).invert();
  const at = (lon: number, lat: number) => ellipsoid.getCartographicToPosition(lat * RAD, lon * RAD, GEOID + DATUM, new Vector3()).applyMatrix4(frame);
  const sx = (0.02 * KX) / at(LON + 0.02, LAT).x, sy = (0.02 * KZ) / at(LON, LAT + 0.02).y;
  return new Matrix4().makeScale(sx, 1, sy).multiply(new Matrix4().makeRotationX(-Math.PI / 2)).multiply(frame);
}

export async function streamCity(key: string, camera: PerspectiveCamera, renderer: WebGLRenderer) {
  const tiles = new TilesRenderer(), draco = new DRACOLoader().setDecoderPath(`${import.meta.env.BASE_URL}draco/`);
  tiles.registerPlugin(new GoogleCloudAuthPlugin({ apiToken: key, autoRefreshToken: true, useRecommendedSettings: true }));
  tiles.registerPlugin(new GLTFExtensionsPlugin({ dracoLoader: draco }));
  tiles.registerPlugin(new TileCompressionPlugin());
  tiles.registerPlugin(new TilesFadePlugin());
  tiles.setCamera(camera); tiles.setResolutionFromRenderer(camera, renderer);
  tiles.group.matrixAutoUpdate = false; tiles.group.matrix.copy(placement(tiles.ellipsoid)); tiles.group.updateMatrixWorld(true);
  const badge = document.createElement("div"), sources = document.createElement("span");
  badge.id = "google"; badge.innerHTML = '<b translate="no">Google Maps</b>'; badge.append(sources);
  let last = 0;
  const step = (now: number) => {
    camera.updateMatrixWorld(); tiles.setResolutionFromRenderer(camera, renderer); tiles.update();
    if (now - last < 500) return;
    last = now; sources.textContent = tiles.getAttributions().filter((a) => a.type === "string").map((a) => String(a.value)).join("; ");
  };
  await new Promise<void>((ok, no) => {
    const timer = setTimeout(() => stop(new Error("Google tiles timed out")), 15e3);
    const pump = setInterval(() => step(performance.now()), 50);
    const stop = (e?: Error) => { clearTimeout(timer); clearInterval(pump); if (e) { tiles.dispose(); draco.dispose(); no(e); } else ok(); };
    tiles.addEventListener("load-model", () => stop());
    tiles.addEventListener("load-error", (e) => { if (!e.tile) stop(e.error); });
  });
  document.body.append(badge);
  return { group: tiles.group, step };
}
