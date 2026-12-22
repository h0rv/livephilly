# Live Philly

[Open Live Philly](https://livephilly.horv.co/) to see Philadelphia in 3D with transit, bikes, weather and daylight. The browser loads the saved Google Earth city directly from static files. No application server, API key or folder selection is needed.

## Run locally

The repository contains the viewer, transit schedules and map masks. The saved city is a separate input. Put the following files in `data/photo/` before starting the viewer:

* `city.json` lists all chunks, detail levels and imagery credits.
* `city/` holds the binary packs named in the index.
* `ground.bin` and `roads.bin` place vehicles on the photographed streets.

```sh
bun install --frozen-lockfile
bun run dev
```

Open `http://localhost:5190`. The dev server reads the original packs without copying them. It also proxies the aircraft and airport board feeds, which are unavailable on the static site.

## Publish

```sh
bun run build
bunx vite preview
```

`pipeline/export.mjs` checks each indexed pack against its recorded size and copies every level into `dist/photo/`. The export splits packs over 24 MiB into parts that the browser reassembles before decoding. It never copies the capture cache. The full build needs about 5.2 GB of space.

The browser requests tiles around the camera view. During a flight it loads a base mesh at the destination and waits until arrival to choose finer detail. Tile URLs include a hash of the file contents. Cloudflare tells browsers they can reuse these files for a year without checking again. The index still revalidates on each visit.

Run `node pipeline/bench.mjs` after a build to measure frame rate, frame times and tile requests in Chrome. It uses a 1280 by 720 viewport and a fixed flight from the skyline to City Hall. It blocks external feeds so changes in live data do not affect the comparison. The reported render width shows when the viewer reduced resolution to keep up.

Run `bun run deploy` from a machine with the saved city and Cloudflare access. Wrangler builds the site and publishes `dist/` to Cloudflare Workers Static Assets. There is no Worker script. GitHub Pages only redirects the old link to the full site and preserves the query string. Pushing to `main` updates that redirect, not the city files.

## Sources

The viewer displays the imagery credits from the saved index. Google Earth and Vexcel Imaging US, Inc. supplied the current imagery. Parks, trees and street lights use City of Philadelphia data. The water mask uses the US Census Bureau's 2024 TIGER/Line area water files for Philadelphia and Camden counties.

Amtrak trains follow the [Amtrak GTFS feed](https://content.amtrak.com/content/gtfs/GTFS.zip). `src/amtrak.json` contains the Philadelphia sections of shapes 349 and 106 from the December 21, 2026 feed. The western approach ends at 30th Street, where the train reverses. The viewer shows a position marker instead of guessing the path of a train that has no matching track. It ignores Amtrak fixes older than ten minutes.

SEPTA provides bus, trolley and Regional Rail positions. The subway, El, PATCO, Atlantic City Line and River LINE follow timetables. Amtraker, Indego, Open Meteo, USGS and NOAA provide other live data. The time slider changes daylight, season and subway schedules. Other live vehicles stay at their current positions.

`bun run data` refreshes the masks and transit data. It requires Python 3 and uv. The original photo capture scripts reference a separate `../isophilly` checkout. They are not part of the build or deployment.
