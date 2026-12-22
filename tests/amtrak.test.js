import { afterEach, expect, test } from "bun:test";
import { Live, along } from "../src/live";

const fetchOriginal = globalThis.fetch;
afterEach(() => { globalThis.fetch = fetchOriginal; });

const train = {
  trainID: "55", trainNum: "55", trainState: "Active", routeName: "Vermonter",
  destName: "Washington", velocity: 0, heading: "SE", lat: 39.957241, lon: -75.179735,
};

function report(overrides = {}) {
  globalThis.fetch = async () => Response.json({ "55": [{ ...train, ...overrides }] });
}

test("the 30th Street consist stays on the lower level corridor, west of the river", async () => {
  const live = new Live(new Map());
  report();
  await live.amtrak();
  const v = live.vehicles.get("a55");
  expect(v.path.id).toBe("nec-reverse");
  for (let offset = 0; offset <= 240; offset += 10) {
    const [x] = along(v.path, v.s - offset);
    expect(x).toBeLessThan(-1490);
    expect(x).toBeGreaterThan(-1580);
  }
});

test("a fix in the Schuylkill is not snapped to a SEPTA bridge", async () => {
  const live = new Live(new Map([["TRE", { paths: [{ p: [-1300, -380, -1100, -280], s: [0, 223.6] }] }]]));
  report({ lat: 39.95557, lon: -75.17767 });
  await live.amtrak();
  expect(live.vehicles.get("a55").path).toBeNull();
});

test("an active listing cannot keep a stale platform fix alive", async () => {
  const live = new Live(new Map());
  report();
  await live.amtrak();
  expect(live.vehicles.has("a55")).toBe(true);
  report({ lastValTS: new Date(Date.now() - 20 * 60_000).toISOString() });
  await live.amtrak();
  expect(live.vehicles.has("a55")).toBe(false);
});
