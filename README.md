# Live Philly

[Open Live Philly](https://h0rv.github.io/livephilly/) to see Philadelphia in 3D with transit, bikes, weather and daylight.

The site runs in the browser. It opens with an OpenStreetMap model unless you configure Google Maps. To use a saved city, click **Open saved city** and select `data/photo`. The browser checks the index and reads tiles from `city/` in batches as you move. Files stay on your device. The folder must also contain `city.json`, `ground.bin` and `roads.bin`. You do not need `cache/`.

## Run the static site

```sh
bun install --frozen-lockfile
bun run pages
bunx vite preview --base /livephilly/
```

Pushes to `main` publish `dist/` through GitHub Actions. To stream Google Photorealistic 3D Tiles directly from the browser, enable the Map Tiles API and set the repository variable `VITE_GOOGLE_TILES_KEY`. Run the Pages workflow again. Visitors can see the key. Restrict it to the Map Tiles API and the deployed website, and set a quota. Without a valid key the site uses the included map.

The building and ground files in `public/osm/` are adapted from [OpenStreetMap contributors](https://www.openstreetmap.org/copyright) under the [ODbL](https://opendatacommons.org/licenses/odbl/1-0/). The model uses a [BBBike Philadelphia extract](https://download.bbbike.org/osm/bbbike/Philadelphia/) and Overpass data. The pipeline simplifies outlines, estimates missing heights and packs the geometry into binary files. The static site does not include City imagery, the saved Google tiles, the aircraft feed or the airport board.

## Optional local City model

```sh
bun install
bun run data    # downloads City, OSM and SEPTA sources, then builds public/data
bun run dev     # http://localhost:5190
```

`bun run data` also reads the City Hall mesh from `../golph-driving/public/data/city-hall.json`.

URL options: `?view=skyline|cityhall|bridge|parkway|rowhouses|station|stadiums`, `&t=2026-10-30T16:30:00-04:00`, `&wx=clear|cloud|rain|snow|fog`.

## What is real and what is illustrated

| Part | Source |
| --- | --- |
| Building outlines and heights, curbs, parks, trees with species and trunk size, street lights | City of Philadelphia |
| Tower shapes and spires, water | OpenStreetMap |
| Buses, trolleys, Regional Rail | SEPTA live positions, drawn along the published route shape |
| Subway and El | SEPTA timetable. No live positions are published. Dates outside the timetable reuse its weekday pattern |
| Amtrak, bikes, aircraft, weather | Amtraker, Indego, adsb.lol, Open-Meteo |
| Sun and moon | Calculated for the chosen time |
| Windows, wall and roof colors, which lights are on, leaf timing | Illustrated |
| Ben Franklin Bridge | Modeled by hand from its main dimensions |

Ground is flat. The time slider changes light, season and subway. Other vehicles always show their current live positions.

Keep the City model local until you confirm redistribution rights. The Pages workflow builds from a clean checkout without those files.

## Imagery

- `node pipeline/terrain.mjs` makes `terrain.bin` (ground height) and `roads.bin` (height along every route) from the USGS 3D Elevation Program, which is public domain. The public build should use these, not anything measured from Google imagery.
- The development server reads existing tiles from `data/photo`. The original capture scripts depend on a separate `../isophilly` checkout. Neither the tiles nor the cache go into Git.
- Open data city: City of Philadelphia footprints and 2025 aerial photo, with Camden buildings and piers from OpenStreetMap. Resolve City imagery terms before publishing.
- PATCO, the Atlantic City Line and the River LINE follow timetables. They are not live positions.

## Optional Cloudflare hosting for the local model

`bun run build`, then `wrangler dev` runs the public site locally on Cloudflare's runtime. The browser loads every feed itself except planes and the airport board, which `worker/index.ts` passes along. Without the worker (GitHub Pages) those two are missing and the rest works.

Set `VITE_GOOGLE_TILES_KEY` in `.env.local` to stream Google Photorealistic 3D Tiles. Without a key, or if Google refuses, the open-data city shows. In dev, add `?city=stream`. The key ends up in the page, so restrict it to the site's domain and set a daily quota.
