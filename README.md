# Adê

Adê is a web for event attendance and volunteering: events, people, groups, periods, components,
participation, PDF documents and a change history, plus volunteering with a fair draw. It runs on any
PHP 8 + MySQL host; Abzu Studio's own instance is https://ade.abzustudio.com.

- `src/core`: the domain, rules, volunteer draw, sync and data file codec. No interface code.
- `php`: the production API (PHP 8 + MySQL): reads by role, row-level writes with versions, accounts.
- `src/server`: a small Node server for local use, without accounts.
- `src/web`: the React interface, in Spanish and English.
- `tests`: rules, volunteer draw and PDF tests.

More in [ARCHITECTURE.md](ARCHITECTURE.md).

## Run it

```bash
npm install
npm test
npm run build
npm start            # http://127.0.0.1:8787, data in ./data
```

`npm run seed-demo` writes a fictional space to `./demo-data`; `npm run demo` serves it.
`npm run dev` runs the server and Vite with reload on http://localhost:5173.
Local runs have no accounts; `ADE_GATE=login|setup` previews the sign-in screens.

Environment: `PORT` (8787), `HOST` (127.0.0.1), `ADE_DATA` (the data folder), `ADE_SOURCE_URL` (the
source link a modified copy shows, at build time).

## Data

Data lives in MySQL: one row per thing (people, events, attendance, volunteering…), keyed by
`(space_id, id)`, with foreign keys and a `changes` log (`db/schema.sql`).

- The browser runs the rules and sends only what changed (`diffSpace` in `src/core/sync.ts`).
  `POST /api/v2/spaces/<id>/changes` applies it in one transaction: 409 with the stale rows if someone
  saved first, 422 if a field or a cross-row rule fails, and every changed row goes into `changes`.
- `GET /api/v2/spaces/<id>` returns the space with each row's version. A `viewer` never receives
  emails, phones or notes. Only admins and editors write, and every POST carries `X-Ade: 1`.
- The connection lives outside the web root in `<ade-data>/mysql.php` (`dsn`, `user`, `password`).
  Without it, Adê runs on a JSON file (`api.php`), the starting point of a new installation; Data →
  MySQL moves it over (`npm run mysql:sql`, `npm run mysql:dry-run` and `scripts/mysql-*.sh` test that path).

Export in Data downloads the whole space (data format v2; older v1 files still load).

## Volunteering

Volunteering is its own section. Each volunteering has seats; people sign up as interested and the
draw (`src/core/draw.ts`) fills free seats giving priority to whoever has completed the fewest
(overall, in a category, or category then overall), with ties decided by lot. Completed volunteering
never adds attendance by itself; a person can be credited by hand to a category (`creditCategoryId`),
which counts as one present in that category, its component and overall.

## Publish on a PHP host

```bash
npm run release      # vite build, then copies the PHP API into dist/
```

Upload the contents of `dist/` to the site's web folder, replacing what is there. Data and accounts
live outside the web root in `~/ade-data` (or `ADE_DATA`), so a deploy never touches them.

## Screenshots

<p><img src="docs/screens/oro/oro-blanca.jpg" alt="Adê, white edition" width="420"> <img src="docs/screens/oro/oro-negra.jpg" alt="Adê, black edition" width="420"></p>

## Releases and license

Adê is an Abzu Studio product licensed under the [AGPL-3.0](LICENSE): you may use it, change it and
offer it as a service, as long as you publish your changes under the same license (the web links to
its source code). Read [CONTRIBUTING.md](CONTRIBUTING.md) and [SECURITY.md](SECURITY.md).

A new version ships every Monday: the "Weekly release" Action (`.github/workflows/weekly-release.yml`)
runs the tests, bumps the version, writes [CHANGELOG.md](CHANGELOG.md), tags `vX.Y.Z` and publishes
the GitHub release with the production package (`dist/` with the PHP API) attached. If there were no
commits that week, nothing ships. It can also be run by hand (Actions → Weekly release → Run workflow)
for an urgent fix (`patch`). A release never deploys: each installation decides when to update.

Built by Enki · Abzu Studio
