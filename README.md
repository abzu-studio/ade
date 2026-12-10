# Adê

[![CI](https://github.com/abzu-studio/ade/actions/workflows/ci.yml/badge.svg)](https://github.com/abzu-studio/ade/actions/workflows/ci.yml)
[![Latest release](https://img.shields.io/github/v/release/abzu-studio/ade)](https://github.com/abzu-studio/ade/releases/latest)
[![License: AGPL-3.0](https://img.shields.io/github/license/abzu-studio/ade)](LICENSE)

Adê keeps attendance for groups that meet often: choirs, clubs, youth groups, teams and
congregations. It tracks people, groups, periods, events and volunteering, and turns them into
participation percentages and PDF documents. What sets it apart is that the rules run in the browser,
so marking a whole roster is instant, and a fair draw fills volunteering seats giving priority to
whoever has helped least.

![Adê: today's attendance on desktop and phone](docs/media/hero.webp)

## Highlights

- **Instant.** The rules run in the browser and only what changed travels to the server.
- **Fair.** The volunteering draw favours whoever has completed the fewest, with ties by lot.
- **Accountable.** Every change is logged by row and can be undone from History.
- **Private.** Viewers never receive emails, phones or notes; the server enforces it.
- **Keyboard-first.** `⌘K` searches everything and `G` plus a letter jumps to any section.
- **Bilingual.** Spanish and English throughout.

## Tour

**Light and dark.** Two editions share every rule; the dot-matrix screen stays black in both.

![Light and dark editions](docs/media/editions.webp)

**Events.** The season at a glance: what is ahead, by component and by status, then each month's
events with their roster and attendance.

![Events](docs/media/events.webp)

**Volunteering.** Its own section, apart from events. People sign up as interested and the draw fills
free seats. Completing a volunteering only counts toward attendance when someone credits it by hand.

![Volunteering](docs/media/volunteering.webp)

**Participation.** Attendance per person, filtered by period, group, component, category or event,
the same numbers the PDF documents use.

![Participation](docs/media/participation.webp)

**On the phone.** The same web, rearranged for one hand: today's numbers, the events list and roll
call from the door of the room.

![Adê on phones](docs/media/phone.webp)

| | |
|---|---|
| ![Roll call](docs/media/event.webp) | ![People](docs/media/people.webp) |
| **Roll call.** Mark present, absent or excused per person, with notes. | **People.** Everyone with their groups and their record. |
| ![History](docs/media/history.webp) | ![Command palette](docs/media/palette.webp) |
| **History.** Every change, who made it and when, ready to undo. | **Search.** `⌘K` finds any person, event or section. |

How it works inside is in [ARCHITECTURE.md](ARCHITECTURE.md).

## Install

Requirements: a web host with **PHP 8.3** and HTTPS. **MySQL or MariaDB** is optional at first and
recommended for real use (CI tests MySQL 8). Node is not needed on the server.

1. Download the latest `ade-vX.Y.Z.zip` from [Releases](https://github.com/abzu-studio/ade/releases/latest).
2. Unzip it into the web folder and, to protect the first account, leave a one-time code beside it:

```bash
cd ~/public_html/attendance          # your web folder
unzip ~/ade-vX.Y.Z.zip
openssl rand -hex 8 > setup.code     # the first visit asks for this code
```

**First steps.** Open the site, type the code from `setup.code` and create the first admin; then
delete `setup.code`. Create a space, add people and groups, and create the first event. Shortcuts:
`⌘K` search, `G H` today, `G E` events, `G V` volunteering, `G P` people, `G A` participation,
`G D` documents, `N` new item on the current page, `/` search the page, `⌘Z` undo.

**Update.** Unzip the new release over the old one. Data lives outside the web folder, so updating
never touches it, and it is safe to repeat.

**Uninstall.** Delete the web folder, `~/ade-data`, `~/ade-backups` and, if you used one, the
database. Nothing else is installed.

### Try it locally

Node 22, no database needed:

```bash
npm install
npm run seed-demo        # a fictional demo space in ./demo-data
npm run demo             # http://127.0.0.1:8787
```

`npm run dev` runs the server and Vite with reload on http://localhost:5173. Local runs have no
accounts; `ADE_GATE=login` or `ADE_GATE=setup` previews the sign-in screens.

## Configuration

A new installation keeps its data in one JSON file in `~/ade-data`. Moving to MySQL takes one file
and one click:

```php
<?php // ~/ade-data/mysql.pending.php (load db/schema.sql into the database first)
return ['dsn' => 'mysql:host=localhost;dbname=ade;charset=utf8mb4', 'user' => 'ade', 'password' => '…'];
```

Then an admin presses **Data → MySQL**: the data is imported, read back and compared, and only then
does the file become `mysql.php`.

| Module | Adds |
|---|---|
| MySQL (`~/ade-data/mysql.php`) | Row-level writes with versions, a per-row change log and many editors at once |
| Daily backup (`php backup_mysql.php` from a cron job) | A compressed SQL dump per day, kept 30 days |
| `ADE_DATA` | Another folder for the data, accounts and sessions |
| `ADE_SOURCE_URL` (build time) | The "Source" link of a modified copy |

## Maintenance

```bash
php backup_mysql.php                                   # dump the database now (also the daily cron job)
gunzip -c ade-mysql-YYYY-MM-DD.sql.gz | mysql <database>   # restore a dump
```

**Data → Export** downloads the whole space as a file that **Import** can merge back. To leave MySQL,
rename `mysql.php` back to `mysql.pending.php` (changes made in MySQL since the move stay there).

## Documentation

- [Architecture](ARCHITECTURE.md): domain, sync, storage, accounts and tests.
- [Web rules](docs/web-rules.md): the design and engineering rules every change follows.
- [Changelog](CHANGELOG.md).

## Releases

A new version ships every Monday when there were changes, versioned with [SemVer](https://semver.org)
(a minor version per week, a patch for urgent fixes). Each [release](https://github.com/abzu-studio/ade/releases)
carries its notes and the production package. A release never deploys: each installation decides when
to update.

## Contributing

Read [CONTRIBUTING.md](CONTRIBUTING.md) and the [Code of Conduct](CODE_OF_CONDUCT.md); report
vulnerabilities privately as [SECURITY.md](SECURITY.md) describes. Every screenshot here uses fictional
demo data (`npm run seed-demo`).

## License

[AGPL-3.0](LICENSE): use it, change it and offer it as a service, as long as you publish your changes
under the same license (the web links to its own source code). Fonts: [Geist and Geist Mono](https://vercel.com/font)
and [Doto](https://fonts.google.com/specimen/Doto), under the SIL Open Font License. Icons by
[Lucide](https://lucide.dev) (ISC), PDFs by [pdf-lib](https://pdf-lib.js.org) (MIT) and animation by
[Motion](https://motion.dev) (MIT).

Built by Enki · Abzu Studio
