# Adê architecture

Adê keeps a group's attendance: events, people, groups, periods, components, participation,
volunteering, PDF documents and a change history.

```
browser (React 19 + Vite)                       PHP server (production)
┌──────────────────────────────────┐            ┌──────────────────────────────────────┐
│ App.tsx · views/ (lazy)          │  /api/v2   │ v2.php: reads with per-role access   │
│ engine.ts ── runs src/core ──────┼──────────▶ │ write_mysql.php: row-level writes    │
│ (the rules run here)             │  changes   │   with versions → 409 if one won     │
│ pdf.ts (lazy, pdf-lib)           │            │ auth.php: accounts and sessions      │
└──────────────────────────────────┘            │ api.php: earlier JSON file (read-only│
                                                │   archive) and JSON mode w/o MySQL   │
                                                └──────────────────────────────────────┘
```

## Layers

- **`src/core`**: domain (`domain.ts`), rules (`rules.ts`), volunteer draw (`draw.ts`), sync
  (`sync.ts`) and data format (`codec.ts`, v2 with conversion from v1). No interface.
- **`src/web/engine.ts`**: runs the rules in the browser and sends the server only what changed.
- **`php/`**: production. `v2.php` reads from MySQL by role (a viewer never receives emails, phones or
  notes), `write_mysql.php` writes rows with versions, `auth.php` handles accounts and sessions,
  `backup_mysql.php` dumps the database. Without `mysql.php` the web runs in JSON mode (`api.php`),
  which is also where a new installation starts before moving to MySQL (Data view).
- **`src/server`**: Node server for local use only, without accounts.
- **`src/web/views`**: one view per section; all but the overview load when opened.

## Principles

- The rules run where the person is; the server checks permissions, versions and cross-row rules.
- Optimistic writes: each change carries the version it read; if another tab saved first, 409.
- Every POST requires `X-Ade: 1`; HttpOnly `ade_sid` cookie; there is always at least one admin.
- A new space's time zone is the one of the device that creates it.

## Tests

- `npm test`: rules, draw and PDF.
- `scripts/mysql-*.sh`: the PHP API against MySQL (engine, round trip, dry run and cutover from
  JSON); CI runs them with the data from `npm run seed-demo`.
- `npm run size-check`: the initial-load budget.

## Releases

Automatic weekly release (`.github/workflows/weekly-release.yml`); see [CHANGELOG.md](CHANGELOG.md).
