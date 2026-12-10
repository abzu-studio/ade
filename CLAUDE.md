# CLAUDE.md: Adê handover

The owner (J) writes in Spanish; reply to J in Spanish. Everything public in this repository (code,
comments, docs, commits, PRs, release notes) is in English; the interface stays bilingual. This file
sums up what is needed to carry on without earlier conversations. **There are no secrets here**: it
only says where they live.

**Abzu Studio web rules**: [docs/web-rules.md](docs/web-rules.md) govern every change (minimum weight,
nothing hardcoded, every change removes what it replaces, glass only on controls, CI, weekly releases, pull requests titled `area: what changes` with one
label and merged with rebase by whoever opened them, commits authored by `abzu-studio`).
Public repository under the AGPL-3.0: never write operational or customer data here.

## What it is

Adê is the website, and only the website: the old Mac app is retired and needs no compatibility. It
keeps event attendance, people, groups, periods, components, participation, documents (PDF) and
history. Live at **https://ade.abzustudio.com**.

- Repository: `github.com/abzu-studio/ade` (formerly `ade-web`). `abzu-studio` is a GitHub **user**
  account, not an organization.

## Architecture

- **The rules run in the browser.** `src/core` (domain, rules, draw, sync, codec) is the domain, with
  no interface code. `src/web/engine.ts` runs it on the client and sends only what changed.
- **Production is PHP + MySQL** (`php/v2.php` reads by role, `php/write_mysql.php` writes rows with
  versions and re-checks cross-row rules, 409 if someone saved first, 422 if a rule fails). Without
  `<ade-data>/mysql.php`, `php/api.php` runs the earlier JSON mode (optimistic writes with the file's
  SHA-256, 409 on conflict); that is where a new installation starts. All POSTs require `X-Ade: 1`.
- `src/server` (Node): local use only. Writes atomically and has no accounts.
- `src/web`: React 19 + Vite interface, in Spanish and English (`copy.ts`). Views in `src/web/views`,
  lazy-loaded except the overview.
- Data on the server (outside the web root, never served): `/home/<user>/ade-data/` with `mysql.php`,
  `users.json`, `sessions/`, the archived `workspace.json` and `.htaccess` (`Require all denied`).
- Data format v2 (`SCHEMA_VERSION`). v1 files are converted on read. "Export" (Data view) downloads
  the whole file. Importing merges; if both sides changed the same space, both versions stay until one
  is chosen in History.
- Source link (`SourceLink` in `brand.tsx`, on the sign-in screen and in Settings): AGPL-3.0 section
  13; URL from package.json `repository` or `ADE_SOURCE_URL`.

## Accounts, roles and sign-in

- `php/auth.php`: users in `users.json` with `password_hash`, HttpOnly `ade_sid` session cookie (30
  days, SameSite=Lax) and attempt limits.
- Roles: `admin` (people + data), `editor` (data), `viewer` (read-only; the server rejects their
  POSTs and never sends them emails, phones or notes). There must always be at least one admin.
- First run: if `users.json` is empty, the first visit creates the admin, but only with the one-time
  code in `php/setup.code` (never committed).
- Temporary passwords (Access view → ↻): 18 random characters from an unambiguous alphabet, in groups
  of 6. The button is disabled on your own row and asks for confirmation, and the server refuses to
  change your own password that way. This once locked the owner out.

## Volunteering

Its own section, separate from Events (`src/web/views/Volunteering.tsx`). Each volunteering has
seats; people sign up as interested and the draw (`src/core/draw.ts`) fills free seats giving
priority to whoever has the fewest completed volunteering (overall, in a category or both), ties by
lot. Completing a volunteering does **not** mark attendance; it only counts toward the % if a category
is picked by hand ("Counts toward", `creditCategoryId`): one present in that category, its component
and overall.

## MySQL

Production runs on MySQL. The earlier history stays archived in the JSON and the new change log
started on the day of the move; a `viewer` never sees emails, phones or notes. `workspace.json` stays
as a read-only archive (Data → Earlier history) and `api.php` no longer accepts writes once
`mysql.php` exists. Accounts are still in `users.json`. Rollback: rename `ade-data/mysql.php` to
`mysql.pending.php` (anything saved to MySQL afterwards would not be in the JSON). Tests:
`scripts/mysql-roundtrip.sh`, `scripts/mysql-engine-test.sh`, `scripts/mysql-dry-run.sh` and
`scripts/mysql-cutover-test.sh` (need a local MariaDB/MySQL; CI runs them).

## "Aparato" design

Flat modules, a black dot-matrix screen and flat keys with a pilot light. Two editions, **white**
(`blanca`) and **black** (`negra`) (`data-ed`), share every rule; only the tokens in
`src/web/styles.css` change. The screen is always black.

| Token | Value | Role |
|---|---|---|
| `--sig` | `#F2A900` | Gold of the adê (the crown; the circumflex crowns the mark). Action, focus, accent. Text on it: `--sig-ink` `#141415` |
| `--sig-line` | `#9A6B00` | Brass for outlines and small text on light (in black = `--sig`) |
| `--abzu` | `#2152C8` (black `#4C7DFF`) | Lapis blue of the abzu water, in the animated background (`Backdrop.tsx`) under the gold crests |
| `--P` | `#12C2B2` | Present (teal) |
| `--A` | `#E5336E` | Absent (raspberry) |
| `--E` | `#8F8CF0` | Excused (periwinkle, far from the gold) |
| `--bg` / `--mod` / `--ink` | `#F1F1EF` / `#FFFFFF` / `#141415` (white) | Base |

Background and glass: `src/web/field.ts` draws the abzu field (WebGL2, two passes: water per dot
cell, then dots) and, only while it moves (`html.glass`), liquid glass under the page title's keys
(`.title .actions .key`): the gold key tinted gold, others clear, swelling once when pressed. Still with
"Reduce motion"; a device that cannot keep up goes `html.quiet`; without WebGL2 the page stays flat.

Fonts: Geist (interface), Geist Mono, Doto (dot matrix). README screenshots in `docs/media/` (fictional demo data).

## Local development

```bash
npm install
npm test               # rules, volunteer draw and PDF tests
npm run typecheck
npm run seed-demo      # fictional space in ./demo-data
npm run build && PORT=8788 ADE_DATA=demo-data npx tsx src/server/main.ts   # preview at http://localhost:8788
npm run dev            # Vite with reload on :5173 + API on :8787
```

If 8787 is busy, the preview uses **8788**. The local server serves `dist/` and has no accounts:
whoever uses the machine signs in as the "Local" admin. `ADE_GATE=login` or `ADE_GATE=setup` previews
the sign-in screens locally. `vite build` in an iCloud-synced folder can take minutes; if it stalls at
0 % CPU, kill it and run it again.

## Operations

The operational data of Abzu Studio's instance (hosting, accounts, database, IP, cron, deploys,
backups, git accounts) **never goes in this public repository**: it lives in the project's private
notes. Summary without sensitive data:
- Production on PHP 8 + MySQL hosting. `npm run release` leaves the web and the PHP API in `dist/`;
  upload its contents to the web folder, delete old `assets/index-*` and check sign-in. A deploy never
  touches `~/ade-data` or the backups.
- Daily backups of the database (`backup_mysql.php`, 30 days) and of `ade-data`; plus "Export" in Data.
- Always get J's explicit OK before deploying to production.
