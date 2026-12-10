# Changelog

Adê ships a version every week (on Mondays). Each version follows [SemVer](https://semver.org/):
the weekly release bumps the middle number (1.1.0, 1.2.0…); an urgent fix bumps the last one (1.1.1)
and a change that breaks something for existing users, the first one (2.0.0). The weekly release
writes this file from the commits; new versions go on top.

## [1.0.0] · 2026-12-10

First public version of Adê, Abzu Studio's attendance web, licensed under the AGPL-3.0.

- Events, people, groups, periods and components, with each person's participation percentage.
- Volunteering as its own section: seats, interested people and a draw that favours whoever has taken part least.
- PDF documents and a change history with undo.
- Accounts with roles (admin, editor, viewer); viewers never see emails, phones or notes.
- Data in MySQL with row-level writes and versions, daily backups and full export.
- "Aparato" design in white and black editions, in Spanish and English, installable on the home screen.
- A Source link on the sign-in screen and in Settings (AGPL-3.0 section 13).
