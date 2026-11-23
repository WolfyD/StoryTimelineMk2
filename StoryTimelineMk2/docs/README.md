# StoryTimelineMk2 — Project Documentation

Generated 2026-09-11 by a multi-agent documentation sweep. Each file is verified against the
code it documents, with `file.cs:123`-style references throughout.

## Contents

| # | File | Covers |
|---|------|--------|
| 01 | [01-architecture.md](01-architecture.md) | The two hosts (WinForms + WebView2, and the browser server), the ten pages and their windows, startup, where data lives (config, data root, logs, isolation env vars), build/run/test/release, repo layout |
| 02 | [02-database.md](02-database.md) | Full schema, ER relationships, per-repo API reference, importer, migration summary |
| 03 | [03-bridge-protocol.md](03-bridge-protocol.md) | The frontend↔backend message contract on both hosts: wire format, dispatcher, every data and host action with payload/response shapes, pushes, the browser server (StoryTimeline.Server), quirks |
| 04 | [04-windows-host.md](04-windows-host.md) | Startup, window inventory and singletons, pre-warming, lifecycles, BorderlessFormBase (drag/resize, maximize vs fullscreen), WebView2 setup, window state persistence |
| 05 | [05-frontend-pages.md](05-frontend-pages.md) | Each of the ten pages: layout, state, interactions, modals, data flow on load; the map ↔ cast-window protocol; the Archive's session trash |
| 06 | [06-frontend-components.md](06-frontend-components.md) | All ~34 components: props/emits/slots contracts, usage map, TimelineCanvas deep-dive |
| 07 | [07-store-and-utils.md](07-store-and-utils.md) | timelineStore, types/models, layout math, Konva node builders, filter/relative rules, calendar math |
| 08 | [08-domain-concepts.md](08-domain-concepts.md) | TimelineItem TypeIds, custom calendars, LOD ladder, layout presets, filter system, hidden ranges, glossary |
| 09 | [09-testing.md](09-testing.md) | Test pyramid, run commands, bridge-mock and e2e-real (CDP) strategies, coverage map |
| 10 | [10-migrations.md](10-migrations.md) | `PRAGMA user_version` schema migrations for both databases: runner, pre-migration backup, how to add a step, importer flow |
| 11 | [11-installer.md](11-installer.md) | The WPF setup/uninstall program: how the app payload gets in, the page flow, what install and uninstall do, versioning |

> **Note:** the older lowercase docs in this folder (`architecture.md`, `bridge-api.md`,
> `data-model.md`, `development.md`, `frontend.md`, `overview.md`) predate this set and are
> wrong in places (three entry points, a `settings.html` that no longer exists, bugs long fixed).
> Everything still true in them is in the numbered docs. Prefer the numbered docs.

Also here: `audit-2026-09-26-code-quality.md` and `audit-2026-09-26-robustness.md` (two audits
from 2026-09-26), `audit-2026-11-23.md` (what is still broken after the redesign, and the plan
of work) and `feature-world-locations-maps.md` (the design note the map feature was
built from).

## The redesign (2026-10)

The record of the UI/UX redesign and the code pass that came with it, in [redesign/](redesign/).
They were written in a sandbox beside the repo, so paths such as `AISandbox\…` and "the worktree"
in them are history. The before and after screenshots they point at are not in the repo.

| File | What |
|------|------|
| [redesign/ux-audit.md](redesign/ux-audit.md) | What was wrong with the UI/UX and why: nine root causes, per-window notes |
| [redesign/design-direction.md](redesign/design-direction.md) | The ten rules that came out of it, what landed, the per-window proposals not yet done, and the answered questions |
| [redesign/decisions.md](redesign/decisions.md) | Every decision with its reason and how it was verified, D-1 onwards. New decisions are appended here |
| [redesign/findings.md](redesign/findings.md) | Bugs found on the way that wait for a call before they are fixed |
| [redesign/themes-proposal.md](redesign/themes-proposal.md) | The proposal the app themes were built from |
| [redesign/code-refactor.md](redesign/code-refactor.md) | The code pass: what landed by theme, how it was verified, and what is next on the backend and the frontend |
| [redesign/audit/code-backend.md](redesign/audit/code-backend.md) | The raw backend audit the code pass worked from, each item marked with what became of it |

## Companion documents (repo root)

- **[../AUDIT_FINDINGS.md](../AUDIT_FINDINGS.md)** — full codebase audit: ~120 findings across
  database, bridge/host, pages, components, FE↔BE contract, and styling, with severities and fixes.
- **[../CHANGES.md](../CHANGES.md)** — every change applied during the overnight session
  (all low-risk bug fixes; nothing committed).
- **[../CLAUDE.md](../CLAUDE.md)** — working conventions for AI-assisted development.
