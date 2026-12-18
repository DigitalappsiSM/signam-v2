# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this is

SIGNAM V2 is a browser-based web app that operates the screen-programming flow between
**Liverpool** and **Admira CSM**: import and validate the Liverpool campaign calendar,
maintain an editable catalog of Admira screens, cross campaigns against active screens,
**consolidate by resolution**, and generate the **Admira programming CSVs**. It also covers
operational tracking, low-occupancy alerts, a load dashboard, and per-campaign PPTX evidence
export. Two integrations live in **separate collections** that never touch the Liverpool↔Admira
flow: **Ekon** (ERP import + Ekon↔Liverpool reconciliation) and the **multiretailer Digital
operation** (La Comer / Chedraui `COPETE DIGITAL`, tracked without Admira/CSV/witnesses). All
business logic runs client-side; Firebase provides Auth/Firestore/Storage/Functions/Hosting.

Note: the repository (README, code comments, UI copy, domain terms) is written in **Spanish**.
Match the existing language when writing comments, UI strings, and commit messages.

## Commands

```bash
npm install
npm run dev            # Vite dev server → http://localhost:5173
npm run build          # tsc --noEmit (typecheck) + vite build
npm run typecheck      # tsc --noEmit only
npm run lint           # ESLint, --max-warnings=0 (zero warnings allowed)
npm run lint:fix       # ESLint with --fix
npm run format         # Prettier --write over src (run before committing)
npm run format:check   # Prettier --check (CI uses this; must pass)
npm run test           # Vitest run (once)
npm run test:watch     # Vitest watch mode
npm run test:coverage  # Vitest with v8 coverage
npm run emulators      # Firebase Emulator Suite
```

Run a single test file or a single test by name:

```bash
npx vitest run src/domain/csv.test.ts
npx vitest run -t "consolida por resolución"
```

**Before committing, the full gate is:** `npm run format:check && npm run lint && npm run typecheck && npm run test && npm run build`.
CI (`.github/workflows/ci.yml`) runs exactly this on every push to `main` and every PR, plus a separate Cloud Functions build.

**Docs-drift guard.** On pull requests CI also runs `scripts/check-docs-freshness.mjs`, which **fails the build**
when a PR touches load-bearing code (domain rules, the Admira CSV, the Quividi commercial report, Ekon, Digital,
access control) without touching the document that specifies it. The mapping code→doc lives in that script's
`RULES`, with a colocated `*.test.mjs`. This exists because the documentation here is not decorative: `CLAUDE.md`
is loaded into every AI session and `AGENTS.md` is the authoritative spec, so code that drifts from them leaves
false instructions in circulation — which already happened once, with the report's extrapolation rules. The guard
cannot judge whether the prose is *correct*, only that someone opened the right file. If a change genuinely alters
nothing documented, put `[skip-docs]` in the PR body; it stays on the record.

Cloud Functions live in `functions/` with their **own** `package.json`/`tsconfig`:

```bash
cd functions && npm install && npm run build
```

Requires Node.js >= 20. Import `src/` via the `@/` alias (maps to `src/`, configured in both `vite.config.ts` and `tsconfig.json`). TypeScript is `strict` with `noUnusedLocals`, `noUnusedParameters`, and `noUncheckedIndexedAccess` on.

## Architecture

Layered so that domain rules stay framework-free and independently testable:

- **`src/domain/`** — Pure, framework-free models and rules with no React/Firebase imports. This is the
  authoritative implementation of the confirmed business rules (support classification, campaign naming,
  consolidation key, Admira CSV serialization, master headers). Re-exported through `src/domain/index.ts`.
  Changes here almost always have colocated `*.test.ts` and can affect CSV output — treat carefully.
- **`src/modules/`** — One folder per UI section, each a self-contained feature (page component + colocated
  pure helpers + tests). Business logic lives in plain `.ts` modules next to the page (e.g.
  `consolidation/consolidate.ts`, `liverpool-import/campaignParse.ts`, `operational-tracking/businessDays.ts`)
  so it is unit-testable without rendering. Modules: `dashboard`, `liverpool-import`, `admira-catalog`,
  `ekon-import`, `campaigns`, `consolidation`, `reconciliation`, `low-occupancy`, `operational-tracking`,
  `exports`, `audit`, `auth`, `users`, `store-directory`, plus the Digital multiretailer trio `digital-import`
  (catorcena EKON import), `digital-operations` (external tracking + retailer/support catalog) and
  `digital-dashboard` (its isolated metrics panel).
- **`src/domain/ekon/`** — Pure Ekon integration domain (parser, normalization, periods, stable identity,
  diff/states, campaign-type Ratio classification, circuit↔support mapping, reconciliation, CSV fallback).
  Imported via `@/domain/ekon` (kept out of the main `@/domain` barrel to avoid name clashes). See the
  **Integración Ekon** section of `AGENTS.md` before changing it.
- **`src/domain/digital-operations/`** — Pure Digital multiretailer domain (parser, normalization, stable
  identity, diff/states, periods/catorcenas, retailer/support catalog, conflicts, three-check tracking,
  dashboard aggregates). Imported via `@/domain/digital-operations`. See the **Operación Digital
  multirretailer** section of `AGENTS.md` before changing it.
- **`src/services/`** — External adapters (Firebase, environment). `firebase.ts` initializes lazily and only
  if `VITE_FIREBASE_*` env vars are present; without config the app boots in **degraded mode** (UI works, panel
  reports missing config — never invent credentials). One service file per Firestore collection
  (`campaigns.ts`, `screens.ts`, `campaignEkonLinks.ts`, `campaignOperationalTracking.ts`,
  `dateResolutions.ts`, `storeDirectory.ts`, `ekonImports.ts`, `ekonAssignments.ts`, `ekonRevisions.ts`, and the isolated
  `digital*.ts` set — `digitalCatalog.ts`, `digitalImportBatches.ts`, `digitalImportResolutions.ts`,
  `digitalPlacementRows.ts`, `digitalRevisions.ts`, `digitalOperationalItems.ts`,
  `digitalOperationalTracking.ts`, `digitalReportExports.ts`; the last uses Cloud Storage under
  `digital-imports/`).
- **`src/app/`** — App composition: routing (`App.tsx`), route/nav metadata (`routes.ts`), UI permission
  matrix (`permissions.ts`), theme (`theme.ts`), and `providers/AuthProvider.tsx`.
- **`functions/src/`** — Cloud Functions grouped by concern (`imports`, `consolidation`, `exports`, `users`,
  `audit`). Structure is established; most business logic is still stubbed for later iterations.

**Data flow for imports/exports is client-side**: Excel is parsed in the browser (`xlsx`/`exceljs`),
diffed against stored state, the user confirms, then only accepted changes are written to Firestore
(see `services/campaigns.ts` → batched writes). Heavy generators (`pptxgenjs`, ECharts) are loaded via
**dynamic import** into their own chunks.

**Access control has two layers:** `src/app/permissions.ts` is a UI-only matrix (show/hide). The
**source of truth is `firestore.rules` / `storage.rules`**, keyed off custom-claim roles
(`request.auth.token.role`: `admin`, `operator`, `viewer`). If you change client permissions, update the
rules files too — hiding buttons is not access control. Exception, UI-only by decision: the Quividi
technical Excel («Datos completos», `quividi.reportExcel`) is admin/operator only; viewer and
commercial see it disabled with a notice and keep the PDF (both are built client-side from the
same server report, so there is no server mirror). Note the app is pre-launch: rules currently permit
any authenticated user to write to most collections; role enforcement will be tightened before release.

## Domain invariants — do not change without a documented decision

`AGENTS.md` is the authoritative, detailed spec of these rules; read it before touching domain/consolidation/CSV
logic. The load-bearing ones:

- **Master headers** (`src/domain/constants.ts`): order and literal text are authoritative. The definitive
  header is `TIPO DE PASES`; the legacy `Pases` structure is **reported**, never silently corrected.
- **Consolidation key** is `Campaña + RESOLUCION` (`consolidationKey.ts`). Do **not** split by circuit, support,
  `ARTICULOS`, or `TIPO DE PASES`.
- **Admira campaign name**: `<Campaña>_ <ARTICULOS>` (space after `_`), multiple articles joined with a
  space-plus-space separator, deduped in order of appearance (`campaignName.ts`). Canonical example, generated
  by the code itself and pinned by `src/tests/docsInvariants.test.ts`: `Nike Verano_ ARTICULO 1 + ARTICULO 2`.
- **Admira CSV** (`csv.ts`): Admira ignores the first column, so **column A is a guard column** — empty in data
  rows, header `LIVERPOOL` in `A1`. Real columns start at B; row 1 is
  `LIVERPOOL,ARTICULOS,BRANDS,CENTROS,CIRCUITO,RESOLUCION,RETAILERS,Tipo de Pases`. `RETAILERS` is constant
  `LIVERPOOL`. The written header labels the last column `Tipo de Pases`, but the internal row key and master
  header stay `TIPO DE PASES`. RFC 4180 escaping, UTF-8 with optional BOM.
- **InStore Media supports** (`MUPPI'S`, `PENDON`): **consolidate and generate CSV** like any support (catalog lookup
  via `MUPPI'S`→`MEGA MUPI DIGITAL`, `PENDON`→`BANNER DIGITAL`; low-occupancy analysis still excludes them). When
  Mupi/Pendón come **without store detail**, stores are taken from the linked **Ekon** campaign
  (`consolidation/instoreEkon.ts`, same rule as Quividi's effective scope); no link/batch/stores ⇒ blocked with an
  issue, never expanded to all stores. Reconciliation (`domain/ekon/supportMapping.ts`) reads them through the
  same alias. See `AGENTS.md`.
- **ISM screens** (`TIPO DE pantallas` containing `ISM`) go into the CSV like any other screen; their exclusion
  was a temporary placeholder before the Admira catalog existed and has been removed. Consolidation never drops
  a screen silently — every exclusion leaves an issue. Low occupancy keeps its own ISM filter.
- **SIGNAM metadata** (`active`, `createdAt`, `version`, …) is stored **separately** from original master fields
  and is never exported inside the master.
- **Campaign ↔ Ekon** (`campaignEkonLinks/{campaignId}`, many-to-one) and **operational tracking**
  (`campaignOperationalTracking/{campaignId}`) are separate collections keyed by the persistent
  `campaign.id` (the `campaigns` doc id), so two homonymous flights track independently. Legacy docs keyed by
  `nameKey`/`campaignIdentity` are copied idempotently to the canonical `campaignId`; `campaignIdentity` is a
  comparison fingerprint only, never a persistent key. Calendar import never touches these collections, and
  they never modify the imported campaign.
- **Manual campaigns** (`origin: 'manual'`): samplings / provider campaigns Liverpool won't upload. Same as any
  campaign (consolidates, Admira CSV, Quividi) and **always has operational tracking**, created atomically with it.
  `origin` and `tipo` are independent; `tipo` is a closed list (`Institucional`, `Proveedor`, `Sampling`) and
  `Sampling` classifies as Proveedor. The calendar diff never deactivates or auto-pairs a pending manual: rows that
  resemble one are offered for **adoption** (`reason: 'manual'`, `manualCampaign.ts`), always human-confirmed; adopting
  keeps the `campaignId`. See `AGENTS.md`.
- **Ekon integration and Digital multiretailer operation** live in their own isolated collection sets
  (`ekon*` / `digital*`) that **never** write to `campaigns`, `screens`, `campaignEkonLinks`, consolidations,
  CSV exports or Liverpool tracking. Reconciliation only **compares**, never corrects; a Digital import never
  touches the Liverpool↔Admira flow. See `AGENTS.md` (**Integración Ekon**, **Operación Digital
  multirretailer**) before changing either.
- **Chedraui OUT camera health** shares the Liverpool table and hourly OTS
  criteria for 11:00–22:00 using the linked locations in network 3365. Odoo
  tickets go to Chedraui. Admin/operator can report a latest closed-day
  measurement incident from the table. The scheduled job opens an incident
  after four hours without communication, and both paths share the same
  ticket state. See AGENTS.md for the complete rules.
- **Liverpool camera tickets**: reconcile by stable SIGNAM point using the current Odoo stage and closure timestamp.
  See **Punto SIGNAM estable + tickets Odoo** in `AGENTS.md` for the recovery window, triggers and retry rules.
- **Quividi ingestion**: 14 series (the five operational + `viewers_apc` finest, `compass`,
  `extrapolated_ots`/`_watchers`, `footfall` 1h/finest, `retail_analytics_footfall` 1h/finest/`_aggregated`;
  business decision 2026-10-19 after Quividi asked to cut exports — the rest are no longer requested, stored
  data is kept). Daily ingestion reads D-1 in Mexico City as **one export per series for the whole network**
  (`locations=a,b,c`; `finest` in groups of 20, one day), split into per-location partitions by `location_id`
  (`planBatchExports`); it also retries any not-complete day of the previous seven, never re-downloading a
  complete day. Five operational series have their own priority task queue. Reports and health read
  closed-day source partitions only. Missing partitions are queued grouped per series and the caller gets a
  retryable preparation message; never fall back to re-exporting an entire flight or 28-day window. A day
  saved while its camera had not reported past its end (`last_seen`, compared against the freshest location
  because it carries no timezone) stays `provisional`; `historyLateDataRecheck` re-reads it only after that
  camera's `last_seen` advances (confirmed twice, max five re-reads, 60 days), and a changed day invalidates
  campaign snapshots via `quividiHistoryLateData`. Today's four
  exports have a shared one-hour network cache, separate from finalized history;
  retain the actual capture time and refresh final snapshots after D-1 closes.
  All queues and live calls share two transactional export slots, one reserved
  for operational work, with per-partition leases against overlapping work.
  Archive ranges skip completed days and split missing segments to at most seven
  days. HTTP 403 has a per-location capability cooldown (six hours operational, seven days archive); a batch
  rejected by one location is split per location; transient failed exports
  stay retryable. Backend-only audit records source/range/series/polls/outcome.
  Health and commercial rollups use yesterday in Mexico, never UTC. See
  `AGENTS.md` and `docs/QUIVIDI_INGESTION.md` for operation and rollout checks.
- **Quividi has two separate layers.** The **technical Excel** keeps measurement as it was recorded (per camera, in
  the «Quividi · sin modificar» block of «Detalle Soportes»/«Demografía», `quividiPublishedDetail.ts`) and shows the
  published figure beside it with a one-line rationale; it never presents an estimate as measured. The **commercial PDF** (`quividiBrandReport.ts` → `quividiCampaignPdf.ts`) does estimate, and its
  figure covers **only support formats that had measurement** during the flight; formats with no camera at all stay
  out of the OTS and are reported as additional reach. Within that measurable circuit it extrapolates **per format**,
  each with its own average OTS per measured pair-day — a single circuit-wide average would make a video wall inherit
  a mupi's performance. **Before that**, whatever a camera that did measure failed to report is filled with **that same
  store + format + camera's own average** (`quividiGapFill.ts`, same rule for Mupis and Banners), evaluated **hour by
  hour** inside the 10:00–22:00 window (÷ 16 in a 06:00–22:00 window such as Chedraui OUT), and — **Chedraui OUT only**
  (`fillsFromFirstReading`, `retailerLabel: 'Chedraui'`) — **only from that camera's first reading on**: days before it
  go to the format average and count for that store in «Tiendas TOP» (decision 2026-12, Mérida Caucel; Liverpool keeps
  filling the whole grid, unchanged): the average is the window total of its **complete** days (12/12 h) of the same
  type — weekdays (Mon–Fri) or weekend (Sat–Sun) — falling back to all complete days, then to measured days; each
  missing hour is worth that average **÷ 12** (flat split, explicit business decision — keep it simple); a day with no
  hours gets the full average. Pairs with 2+ cameras are filled **camera by camera** (per-camera hourly
  `cameraReadings` on every 2+ camera pair, schema v10) and **then** combined like the backend: zone split sums, the
  rest takes the highest × `publishedFactor` (an estimate only counts where it beats the sister's measurement); a
  zone-split face/floor with no camera (`BANNER DIGITAL`, Insurgentes Mupi) copies its sister day by day.
  The PDF shows **no dwell time** and never prints the acronym «OTS»: it labels the same figure **«impactos»** (label
  only; the Excel keeps OTS and dwell time). **Every PDF figure reconciles with the cover**: daily/weekly evolution sums it; «Tiendas TOP» lists at most **10** stores
  then «Demás universo de tiendas (N tiendas)» + «Total de la campaña» (`brandTopStores`; the PDF never says a store has
  no camera); the hourly chart's 100 % is the cover (measured and filled hours in their hour via `estimatedHours`,
  extrapolation spread by the format's hourly profile); measured demographics are scaled per pair-day to the published
  10–22 h watchers (`demographicScale`). The Excel audit sheet section 12 lists, per store, what was computed with the
  format average (`brandFormatAverageAssignments`, server list `coverage.unmappedPairs`). The PDF shows filled values exactly like measured ones; only the Excel marks them (yellow + note in
  «Auditoría de cifras» section 11 and «Detalle Soportes»), splitting `measuredOts` + `filledOts` + `extrapolatedOts`. Averages divide by **measured** pair-days, never the full grid: missing days entering the
  numerator as zero deflate the average that then fills the rest, a bias that grows with flight length. While the
  campaign is still running, that grid is capped at the last **complete** measured day (`effectiveEndDate`/
  `measuredPeriodDays`), never the contracted end date: a future day that hasn't happened yet is not a measurement
  gap and must not be projected forward. The server cutoff (`measurementCutoff`, Mexico City time) goes to yesterday
  before 10:00, includes today as an **incomplete day** from 10:00 to 22:00, and counts today as complete after
  22:00; the incomplete day adds **only measured OTS** (never extrapolated, kept out of the per-pair-day and daily
  averages) and is labelled «Día incompleto, medido hasta HH:MM» only where its date appears (never on the cover).
  Snapshots are reused only while the cutoff is unchanged — at most 1 h with an incomplete day. The Excel's **«Auditoría de cifras»** sheet reconstructs that figure step by step from the *same pure
  functions*, so sheet and report cannot disagree. **Multi-camera pairs** are combined at the data source
  (`functions/src/quividi/cameraCombination.ts`, shared by the daily and hourly Cloud Functions so Excel and PDF
  can't diverge): zone-split pairs (the **Insurgentes Mupi** only — two floors — and any `BANNER DIGITAL` support) always
  sum; every other multi-camera pair takes the **highest** reading (no averaging; the 1,000-OTS threshold only feeds the camera-gap alert). **Published
  figures are duplicated** (`publishedValue`/`duplicatesPublishedValue`, `SINGLE_CAMERA_DUPLICATION_FACTOR = 2`)
  for 1-camera pairs and for 2-camera pairs outside zone-split (highest reading × 2, or the one that reported × 2),
  except the **Polanco Mupi** (`isSingleScreenPair`: a single screen, published as measured; the applied factor travels
  as `publishedFactor`). Today only Mupis and Banners have cameras:
  most circuits are actually 2 screens at the same site, so OTS/effective OTS/watchers are doubled — dwell/
  attention time are not (they're per-person averages, not counts), though they weight double when averaged across
  stores. This is a business assumption applied to 100%-measured data, not gap-filling, so it's deliberately
  separate from extrapolation. Raw (`ots`/`effectiveOts`/`watchers`) and published (`publishedOts`/…) values both
  survive on every row; watchers, the gender × age profile and dwell/attention time follow the same camera rule (dwell/attention come from the camera with the most watchers outside zone-split, `combineCameraAverageSeconds`), and demographics are
  extrapolated like OTS (`brandDemographics`: format average watchers × measured profile for missing days and
  camera-less supports). The commercial PDF (`quividiBrandReport.ts`) reads `published*` everywhere it feeds the
  published figure, while the technical Excel (`quividiCampaignExcel.ts`) keeps reading the raw fields — its
  definition of "measured as recorded" doesn't change. Exception: the Excel's
  commercial sheets («Dashboard Ejecutivo», «Tiendas», «Días y Horarios», «Evolución
  Diaria», «Detalle Horario»; `quividiExecutiveDashboard.ts`) show the **same figure as
  the PDF** (10–22 h, gap fill, duplication, per-format extrapolation) from the same pure
  functions, so they reconcile with «Tiendas TOP» and the cover; unlike the PDF they mark
  the estimated part («*», measured/estimated columns, «Relleno» rows). The audit sheet's per-store table and its dedicated
  «Duplicación de la cifra (1 y 2 cámaras)» section (`brandSingleCameraDuplication`) make the raw-vs-published gap explicit.
  See `AGENTS.md` and `docs/QUIVIDI_PHASE_1.md` before touching any of it.
- **Calendar ↔ Ekon support confirmation** (`campaigns/supportOverride.ts`, `campaignSupportOverrides/{campaignId}`):
  with an Ekon link, the calendar's support is compared **store by store** against the Ekon circuit. Dates are not
  compared: only period-overlapping assignments count. A mismatch shows a **visual-only** warning in Campaigns and
  Operational tracking. An admin/operator confirms **Usar Ekon** or **Mantener calendario** with a mandatory reason
  and an append-only history. «Usar Ekon» replaces the calendar supports that have stores. Each circuit maps to the
  support the Admira catalog has active at that store, and the user picks when there are several. The decision lives
  outside `campaigns`, so it survives reimports. It is applied **before** Ekon resolution/`consolidate` in every
  consumer (CSV, tracking, dashboard, reporting) and server-side before `buildEffectiveSupportPairs` (Quividi). If
  the calendar or Ekon changes after confirmation, the decision keeps applying and the warning returns as «Revisar».
  See `AGENTS.md`.
- **Campaign status** (`Activa`/`En pausa`/`Cancelada`/`Duplicada`, plus derived `Retirada del calendario`)
  lives in the tracking doc with mandatory reason + append-only history; its effects on alerts, Dashboard,
  load, consolidation/CSV, low occupancy and Quividi come **only** from `STATUS_EFFECTS` in
  `campaigns/campaignStatus.ts` (paused stays in CSV/Quividi; cancelled/duplicate leave everything). See
  `AGENTS.md` (**Estados de campaña**).
- **Store directory** (`storeDirectory/{storeNumber}`, domain `src/domain/stores/` via `@/domain/stores`): the single
  source of store location (address, CP, state, zone, GPS). It is outside the master, CSV and consolidation; saving it
  never writes `screens`. The Admira catalog only reads it by `Numero de Tienda`. CP of another state is reported and
  kept, never corrected; manual coordinates are not overwritten by imports; stores are never deleted. See `AGENTS.md`
  (**Directorio de tiendas**).
- **Control Center** (Panel `/`): single view (no tabs) with a Mexico map — campaigns **on air today** counted as
  **distinct campaigns** (never campaign × store/support; brands blue / Liverpool institutional pink), open Odoo
  tickets + Quividi camera alerts, audiences — above the unchanged tracking traffic light, priorities, statuses and
  load. The map only evaluates directory stores with at least one **active** Admira screen. Every Panel detail opens
  in the translucent floating `GlassDialog`, never inline. Tickets/cameras come from the read-only `controlCenter-overview` callable,
  open to all four roles including `commercial`. See `AGENTS.md` (**Centro de Control**).
- **Guadalajara Galerías exception**: only store 78 + `VIDEO WALL CRIUS` (`GUADALAJARA_GALERIAS_EXCEPTION`).
- **Calendar ↔ catalog mapping**: cross on `Numero de Tienda` + `NORMALIZACION LIVERPOOL` (`calendarSupport`).
- Prefer **deactivating** screens over physical deletion (deletion exists but loses history; don't delete
  screens already referenced by exports).
- Dates are civil dates (no timezone offset), displayed `dd/mm/aaaa`.

If a decision that could change the data model or CSV output is missing, **ask before assuming it**.

## Conventions

- Keep the modular architecture — never collapse into a monolithic `index.html`. New business logic goes in a
  pure `.ts` module with a colocated `*.test.ts`, kept out of React components where possible.
- `.env` is gitignored; only `.env.example` is versioned. Never commit secrets, service accounts, or private keys.
- Tests use synthetic/anonymized fixtures — no real enterprise files (`Calendario de Campañas ISM.xlsx`,
  `MAESTRO.xlsx`) are committed.
- Stack: React 18 + TypeScript + Vite + React Router; Vitest + Testing Library (jsdom); ESLint flat config + Prettier;
  Apache ECharts (lazy). `git origin` should point to `DigitalappsiSM/signam-v2`.

## Further reading

- `AGENTS.md` — full domain invariants and working rules (read before domain/CSV changes).
- `README.md` — feature overview, scripts, env vars, Firebase/roles, emulator ports.
- `docs/SETUP.md` — Firebase project setup, env, emulators, roles.
- `src/modules/low-occupancy/README.md` — low-occupancy (Ratio 1 / Ratio 3) details.

## Odoo incident SLA

Resolution is the primary SLA metric. First response and the existing global
result remain separate. Each type uses explicitly named policies or recognized
Odoo target stages; ambiguous policies are not assigned. Missing data stays
missing. Percentages use passed / (passed + failed) per type, excluding cancelled,
ongoing and missing results. Late first response does not penalize resolution.
Native Odoo results preserve calendars, access-permission pauses and reopened
state history. See AGENTS.md and docs/ODOO_INCIDENTS.md.


## Campaigns loading and performance

`CampaignsPage` renders after base reads and legacy migrations, without waiting for
Ekon scope or Quividi availability. Ekon-dependent exports stay disabled during scope
loading. The table uses 50-row client pages; counts and bulk Excel cover all filtered
campaigns. Consolidation/Ekon scope is limited to the queried period plus all same-name
flights to preserve the existing `Campaign + RESOLUTION` consolidation rule. Base
Firestore reads still include the historical data needed by duplicate/state dialogs;
there is no date-schema migration. `useCampaignAvailability` fetches only eligible
campaigns on the visible page and caches results for the mounted module; refresh,
campaign writes, status changes and Ekon edits invalidate coverage. Failed coverage is
retryable and is not interpreted as no coverage. The server batches campaign/link reads,
shares catalog indices and pending Ekon reads, and limits processing to eight concurrent
campaigns. See the **Vista de Campañas** rule in `AGENTS.md`.

El rol KAM consulta sus campañas de Importación Digital en Mis campañas.
La asignación se administra por correo verificado y Comercial de Ekon.
Ver la sección Mis campañas y rol KAM de AGENTS.md para las reglas de acceso.
