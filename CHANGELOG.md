# Changelog

## 2026-12-17

<!-- pr:118 fix/bulk-actions-grid-in-modal - amandajane-mo -->
- `_bulk_actions`: form actions list the basket items in the form's notice (open for up to 5 items, folded beyond), so users can check what they are changing.
- `_bulk_actions`: a grid on a page that opens in a modal is reopened after its form action is submitted or cancelled, and its basket opens if anything is left in it. Before, Knack's one-modal-at-a-time rule closed the grid and basket when the form opened, and users landed on the parent page afterwards.

## 2026-12-15

<!-- pr:116 feat/hide-empty-grid-columns-by-header - amandajane-mo -->
- `hideEmptyGridColumns` now also takes header text, so it can hide empty columns with no field behind them (page links, action links), e.g. `hideEmptyGridColumns('view_1', ['Survey Form'])`. Field ids work as before. A visible icon or image (an icon-only link) counts as a value, so its column stays.
- New test: `tests/hideEmptyGridColumns.test.cjs`.

<!-- pr:117 fix/search-select-double-save - amandajane-mo -->
- `renderInteractiveTable`: a `search-select` pick now commits once. After typing in the search, picking an option, Enter or Tab also fired the input's native `change` event, so `onChange` ran twice for one pick (GAP-Track's price table added each typed pick twice). `closeEditor` now runs once per editor.
- `renderInteractiveTable`: pressing Escape in a `search-select` after typing now cancels the edit. Before, the `change` event that followed still committed the cell (blank), firing `onChange`.

## 2026-12-11

<!-- pr:115 claude/project-thread-pyyek8 - CSWinnall -->
- `_bulk_actions`: the basket now keeps selections across pages, searches and filters. Ticking, unticking or select-all only changes the rows on the current page.
- `_bulk_actions`: each tick runs the basket sync once, however many times the grid has re-rendered. Shift-click range select now updates the current grid's basket.
- `_bulk_actions`: ticked rows on the current page show their latest label in the basket.
- `_bulk_actions`: form actions' `dataCallback` gets `sourceRecord` for basket items ticked on another page.
- New test: `tests/bulkActionBasketSelection.test.cjs`.

## 2026-12-07

<!-- pr:114 fix/shared-api-rate-gate - CSWinnall -->
- `KnackAPI` instances now share one request-rate gate. Every attempt made through `_runRetriedRequest` (GET, write, upload and retry) waits for a slot. The default is 8 a second, released one every 125 ms, which leaves room for requests Knack and KTL send themselves. Before, each instance had its own 9-a-second write limit and GETs were not limited.
- A 429 on any instance pauses every instance's requests for the retry delay. The pause is at least 1 s (or the `Retry-After` time) and at most that client's `retry429MaxDelayMs` (default 20000).
- In a hidden tab, where browsers fire timers about once a second, a late timer lets out the requests it missed. It still allows no more than 8 in any one second.
- After a 429 pause, the first request released is always a single one, even in a hidden tab.
- A 429 whose `Retry-After` is longer than the client's `retry429MaxDelayMs` now fails at once, with the requested wait in `error.retryAfterMs`. Before, the client slept the full `Retry-After` (e.g. an hour for the daily plan limit) before retrying. A shorter `Retry-After` is still waited out and retried.
- `options.timeout` is documented as counting network time only: time waiting in the write queue or for a gate slot is not included.
- New `KnackAPI.setSharedRatePerSecond(n)` changes the shared rate straight away. It takes a whole number of at least 1 and throws on anything else.
- The gate uses the monotonic clock (`performance.now`), so changing the computer's clock can't release requests early or stall the gate.
- New test: `tests/knackApiRateGate.test.cjs`.

## 2026-12-02

<!-- pr:112 fix/copybody-skip-checkbox-column - amandajane-mo -->
- `_copybody` no longer copies KTL's row-selection checkbox column (bulk edit, `_ebo`, `_bulk_actions`), so selecting rows doesn't add a blank first column to the paste.

## 2026-11-27

<!-- pr:113 feat/sheet-import - CSWinnall -->
- New `KnackSheetImport`, a step-by-step wizard that imports a CSV or Excel sheet into Knack records through Add-form views: choose the context, match columns to fields (saved as a template per choice), fill in fields not in the sheet, check each row, then import. Connection fields are matched to existing records or created first, e.g. a Property before its Job.
- Date fields follow the field's format: a date-only field gets the date, a date-and-time field gets the date and time (24-hour or am/pm), and a time-only field gets the time. Times are read from text ("14:05", "2pm", "9.30 am", "noon"), Excel serials and Excel dates. A date with no time (or midnight) is written as the date only.
- `SheetImportCore` holds the parsing, matching and value conversion with no DOM, so it can be tested on its own.
- While an import runs, closing or reloading the tab asks first. Failed rows can have their values corrected on the result step and be retried; anything already created for a row is reused. A saved template that can't be read, or holds wrongly shaped values, is cleaned and the user is warned.
- New test: `tests/sheetImport.test.cjs`.

## 2026-11-18

<!-- pr:111 fix/version-refresh-reload-loop - CSWinnall -->
- `createVersionRefreshController` no longer reloads a user on an old version until the iframe has saved their new version. Before, a failed save still reloaded the page, and the iframe's auto-refresh then reloaded it again about once a minute.
- Each page now reloads at most once per target version: the stored state records when the browser first saw the target (`targetSeenAt`), and only a page loaded before that (`performance.timeOrigin`) reloads. Each tab also records in `sessionStorage` the target it reloaded for, so a clock moved backwards cannot restart the loop. The stored target is no longer cleared on reload, so every tab open in that browser at the time reloads once, including a tab whose iframe only reports the save made by another tab.
- Stored state is now `{ targetVersion, targetSeenAt, userVersion }`. `lastReloadedTarget` and `lastReloadedAt`, and the `recentReloadWindowMs` option, are gone. State written by an older version (no `targetSeenAt`) is upgraded the next time the target is announced.
- `syncUserVersion` must resolve to the saved version string, or `undefined` or `true` to mean the target was saved. A custom `syncUserVersion` with no `syncUserVersionFieldId` logs a console warning, since it would never run. `resetState()` also clears the tab's reloaded-target marker. Anything else (`''`, which the default returns when it cannot find the view, field or scene, `false`, `null`) now counts as a failed save, not a success.
- Without a `syncUserVersionFieldId`, the iframe no longer calls `syncUserVersion` at all. A refresh message the app posts itself then reloads the page once without waiting for a save.
- The save gate uses the user version this window's own iframe reported, so another tab's stale iframe cannot block or trigger it.
- New test: `tests/versionRefreshController.test.cjs`, and an `npm test` script.
- Spot in-app changelog: entry #61, Spot version 1.3.8 (Development until `PROD_PINNED_VERSION` is bumped).

## 2026-10-28

<!-- pr:110 fix/chosen-listeners-coexist - amandajane-mo -->
- `addInputEventListener` no longer drops earlier listeners on a Chosen select or timepicker. Each listener now runs, as native listeners already do. Registering a callback with the same code on the same element again still replaces it, so re-renders don't stack duplicates, and `.off('change.ktl_chosen')` still removes them all.

## 2026-10-27

<!-- pr:109 fix/copybody-same-cell-line-breaks - CSWinnall -->
- `_copybody` on table and search views now keeps multi-line cells in one Excel cell, instead of spilling each line onto a new row and pushing later columns down.
- Hidden columns are no longer included in the copy.
- A cell holding exactly one link pastes into Excel as a hyperlink.

<!-- pr:108 fix/form-display-value-unticked - amandajane-mo -->
- `getFormFieldDisplayValue` now returns `''` for a radio or checkbox field with nothing ticked, instead of the first option's value.

## 2026-10-20

<!-- pr:107 chore/rerelease-for-jsdelivr - amandajane-mo -->
- Re-release v1.17.10's bundle as a new patch tag, because jsDelivr serves a copy of v1.17.10 that fails SRI.

## 2026-10-19

<!-- pr:106 feat/mqt-bulk-mode - amandajane-mo -->
- `_mqt` accepts an optional `[bulk]` group after the target list, e.g. `_mqt=[On App, Bookable], [bulk, On App]`. A bare `[bulk]` enables every `_mqt` column; listing headers or field ids limits it.
- With bulk mode on, row checkboxes are added (existing KTL checkboxes are reused, and the KTL bulk-ops toolbar is not enabled). Clicking a bulk-enabled cell with rows ticked sets the opposite of the clicked cell's value on the ticked rows plus the clicked row, after a confirmation, skipping rows already at that value.
- Quick-toggle queue keys are now unique within one millisecond, and choice values keep the field's array/string shape.
- New doc: `docs/multi-choice-quick-toggle.md`.

## 2026-10-18

<!-- pr:105 feat/apply-view-filters-in-place - amandajane-mo -->
- Add `applyKnackViewFilters` to filter or search a view in place without re-rendering the scene.
- `applyMenuLinkFilters` now keeps other views' page/search/filter params in the URL hash.

## 2026-10-16

<!-- pr:104 fix/rerelease-wait-get-value-keys - amandajane-mo -->
- Re-release of the `waitGetValueFromDetail` key fix from v1.17.7, whose jsDelivr file fails the loader's SRI check. Use v1.17.8 or later.

## 2026-10-15

<!-- pr:103 fix/wait-get-value-keys - amandajane-mo -->
- `waitGetValueFromDetail` now returns each value of a multi-field call under both the ID as passed (`407`, `'2336'`) and its `field_` key (`field_407`). This fixes callers that read numeric keys, which broke in v1.14.2, and keeps `field_` key reads working.
- Single-field calls are unchanged.

## 2026-10-01

<!-- pr:101 Hide-Empty-Cols-by-Field - amandajane-mo -->
- Added `hideEmptyGridColumns(viewId, fieldIds)` to hide table columns that have no data in any row.

## 2026-09-28

<!-- pr:100 update-truncateColumnsInGrid-to-keyword - amandajane-mo -->
- Add configurable, expandable column previews through the `_trunk` keyword.
- Preserve basic formatting and clickable links in collapsed previews, including partially displayed link labels.
- Retain original content nodes and attached handlers when expanding.
- Handle asynchronous content changes without duplicate controls or duplicated Knack connection metadata.
- Add keyboard-accessible toggles, Unicode-aware character limits and observer cleanup when views are removed.
- Document keyword setup, direct calls and JavaScript content-update behaviour.

## 2026-09-25

<!-- pr:99 feat/interactive-table-row-class - CSWinnall -->
- **When it runs:** on every full re-render (`setData`, an appended row, a regroup). A single cell edit only redraws that cell, so an app that wants a change to restyle the row should apply it with `setData`.
- **What it's given:** a copy of the row. Errors are logged and treated as no class.
- **Compatibility:** fully backwards compatible. The default is `null`, which adds no class.
- **Wiki:** new "Row classes" section in `Interactive Table.md`. I also removed an empty duplicate "Editable rules" heading.

## 2026-09-24

<!-- pr:98 fix/knack-api-sort-params - CSWinnall -->
- `KnackAPI.buildSorters` sent sorts as `sort[0][field]=…&sort[0][direction]=…`. Knack's records API doesn't recognise that form and **silently ignores it**, so the view's own sort applies instead.
- **How it was found (Powderpigs Brain):** a request with `sorters: [{ field: 'field_1660', direction: 'desc' }]` and `rows: 1` against an oldest-first log view. Every save got back the class's *oldest* log row (#257 of 18) instead of the newest. The logged request URL showed `sort%5B0%5D%5Bfield%5D=field_1660&sort%5B0%5D%5Bdirection%5D=desc`.
- Knack documents a single sort as `sort_field` + `sort_order` ([Knack sorting reference](https://docs.knack.com/reference/sorting)).

## 2026-09-23

<!-- pr:97 fix/knack-api-errors-and-date-target-format - CSWinnall -->
- `KnackAPI` errors now include messages from Knack's `{ "errors": [...] }` response bodies, joined with `; ` and suffixed with the field key when present, e.g. `API error 400: Date Student Created: invalid date (field_12)`. `requestError.body` is unchanged.
- `_handleResponse` uses the same message extraction.
- `KnackValueResolver.toRequestValue` accepts an optional `targetKey`. For `date_time` fields it reads the target field's `format.date_format` / `format.time_format` and builds the value from `_raw.date` (always mm/dd/yyyy) plus hours/minutes/am_pm: `HH:MM` for military time, `h:mmam/pm` otherwise, date only for "Ignore Time", time only for "Ignore Date".
- New `KnackValueResolver.toDateTimeRequestValueForFormat(rawValue, targetFormat)` helper for the same formatting without a field lookup.
- Callers that pass no `targetKey` keep the existing behaviour. Date ranges (`_raw.to`) and non-object values fall back to the existing path.

<!-- pr:96 fix-release-race - CSWinnall -->
- Releases are no longer cut when only the build manifest changed.
- Fix release runs failing when two PRs are merged close together.

<!-- pr:95 eslint-runtime-globals - CSWinnall -->
- Apps can now lint against the knack-functions globals of the version their live Knack app loads, via `collectKnackFunctionsGlobals` and a new `knackFunctionsGlobals` option on `knackBrowserAppPreset`.

<!-- pr:94 notify-spot - CSWinnall -->
- Notify Spot, as well as GAP-Track, when a new knack-functions tag is released.

<!-- pr:93 repo-hygiene - CSWinnall -->
- Stop committing `node_modules/`; install dependencies with `npm ci` / `npm install`.
- `npm run build` now works on Windows as well as Linux/CI.

<!-- pr:92 eslint-config - CSWinnall -->
- Ship the shared Knack ESLint preset as `knack-functions/eslint`, with the knack-functions globals auto-generated from source on every build.
- Release a new tag when the ESLint preset changes, and notify consuming app repos of each new tag.

<!-- pr:91 All-Validation-for-Bulk-Actions - amandajane-mo -->
- Added optional per-action validation callbacks for _bulk_actions. Added silent disabled states for pending asynchronous validation. Preserved custom row styles when _ebo bulk editing is enabled. Documented validation callback parameter order and behaviour

## 2026-09-22

<!-- pr:90 Fix-ktlBulkEdit-overiding-row-styles - amandajane-mo -->
- Fix KTL bulk-edit selection overwriting custom row colours

## 2026-09-04

<!-- pr:88 fix/modal-navigation-controls - amandajane-mo -->
- Keep modal scroll-to-top and close controls within the visible viewport on narrow screens.
- Reuse existing modal controls across repeated renders to prevent duplicates.
- Position controls against the active modal and update their position when the window or visual viewport changes.
- Add accessible labels and titles to the modal controls.
- Allow a corrected multi-form submission to complete successfully after an earlier validation failure.
- Preserve the existing submit-event and MutationObserver outcome handling.

## 2026-08-18

<!-- pr:87 File-Carosel - amandajane-mo -->
- Add a reusable file carousel for Knack table file and image fields.
- Add shared source-object and scene-aware rendered-view lookup helpers.

## 2026-08-14

<!-- pr:86 feature/copy-view-body - CSWinnall -->
- Views can now offer a headerless copy-to-clipboard action through the `_copybody` keyword.

## 2026-08-06

<!-- pr:85 Update-waitGetValue - amandajane-mo -->
- `waitGetValueFromDetail` now accepts raw and prefixed Knack view and field IDs.

## 2026-08-04

<!-- pr:84 Date-Time-Function - amandajane-mo -->
- New fnc getSubmitButton

## 2026-07-29

<!-- pr:83 feature/shared-time-picker - CSWinnall -->
- Apps can now attach an accessible shared time picker without relying on the browser-native control.

## 2026-07-24

<!-- pr:82 feature/interactive-table-row-actions - CSWinnall -->
- Interactive tables can provide a reusable row-remove action while leaving record persistence to the consuming app.
- Bulk form replication now validates created-record IDs and handles rendered field data more reliably.

## 2026-07-15

<!-- pr:80 fix/race-condition-in-version-control - CSWinnall -->
- prevent version control from entering repeated refresh loops while a user-version sync is still in progress
- make pending version-refresh state reset cleanly once a reload is about to happen

## 2026-07-14

<!-- pr:79 fix/knack-functions-mqt-no-inline-edit - CSWinnall -->
- make shared mqt quick toggles respect PSA no-inline-edit cells

<!-- pr:78 feature/knack-functions-mqt-toggle - CSWinnall -->
- Add an _mqt quick-toggle helper for two-option multiple-choice fields in knack-functions
- Route quick-toggle record updates through the shared Knack API client

## 2026-07-09

<!-- pr:77 feature/asset-progress-and-html-formatting - CSWinnall -->
- improve shared Knack asset upload handling with progress callbacks and shared retry logic
- add a formatted HTML-to-text helper for report and summary style output
- align field wrapper lookup with normalised Knack field ids

## 2026-07-01

<!-- pr:76 fix/bulk-form-replication-guards - CSWinnall -->
- Bulk form replication now only includes visible writable form controls.
- Create and update replication now share the submit-event payload path for safer no-data and blank-field handling.

## 2026-06-30

<!-- pr:75 feature/add-uk-postcode-normaliser - CSWinnall -->
- add a reusable UK postcode normaliser to the shared Knack helper library
- expand the helper output with outcode, inward, unit, sectorCompact, and isFullPostcode

## 2026-06-19

<!-- pr:74 fix/multi-form-coordinator-destroy-cleanup - CSWinnall -->
- Fix multi-form coordinator teardown so coordinated submit cleanup no longer throws when a stored cleanup callback is registered

<!-- pr:73 feature/knack-functions-escape-html-helper - CSWinnall -->
- Add a shared HTML escaping helper for safe text interpolation in generated markup

## 2026-06-18

<!-- pr:72 Fix-updateOptions - amandajane-mo -->
- Fix updateOptions so it no longer overwrites existing input values

## 2026-06-12

<!-- pr:71 knack-functions/use-format-options - CSWinnall -->
- improved shared Knack choice option resolution to use `fieldMeta.format.options`
- prevented empty cached choice option arrays from masking later-available metadata
- kept the change limited to `knackFunctions.js` without generated artifact updates, per repo instructions

## 2026-06-11

<!-- pr:69 normaliseViewMap - CSWinnall -->
- Add `normaliseViewMap` helper to `knackNavigator` to normalise configured view maps and return the first valid view id for each key.

<!-- pr:68 feat/knack-functions-changes-2026-06-11 - CSWinnall -->
- Added: `getFieldChoiceOptions(fieldKey)` helper that returns ordered, deduplicated choice labels from field metadata.
- Exposed: helper on public `api` and `KnackBulkActions` (bindings added in `knackFunctions.js`).
- Fix: `updateOptions` now sets `data-placeholder` on the `<select>`, updates any placeholder `<option>`, updates Chosen visible display (single and multi), and retries briefly to handle Chosen initialization.
- Refactor: enable listeners for add-option button now remove themselves after first interaction; one-time `mousedown` handler simplified; JSDoc added.

## 2026-06-05

<!-- pr:67 Fix-Update-Button-Colour - amandajane-mo -->
- Fix Update Button Colour

## 2026-06-04

<!-- pr:66 copilot/knack-functions-2026-06-03 - CSWinnall -->
- Bulk action form replication can now run a configured success callback after submitted or replicated records complete.
- Success callback failures are surfaced through the bulk action error reporting path without blocking the main replication flow.
- Connection reference resolution now uses the Knack record `id` value consistently for connection ids and metadata.

<!-- pr:65 Fix-hasValue-for-connection-selects-in-hide-required-fields - amandajane-mo -->
- fixed bug with initialiseConditionalRequiredFieldVisibility

## 2026-05-28

<!-- pr:64 copilot/refresh-hold-events - CSWinnall -->
- add shared refresh hold and release controls to the version refresh controller
- support global hold and release events so app code can defer forced reloads around async work
- keep the targeted event contract strict with detail.holdId, with detail.all available for release-all cleanup

<!-- pr:63 fix/multi-form-submit-coordinator-close - CSWinnall -->
- Improve `MultiFormSubmissionCoordinator` so it only auto-submits managed views that are active in the current rendered flow, allowing the same coordinator to handle standalone and coordinated submit paths.
- Wait for the manual form's confirmed submit outcome before settling and use the shared modal close helper so configured modal closes fire reliably after successful coordinated submits.

## 2026-05-25

<!-- pr:62 feat/scene-trail-navigation - CSWinnall -->
- Add scene trail helpers to Knack navigator

## 2026-05-18

<!-- pr:61 Fix/multi-form-submit-lifecycle-hooks - CSWinnall -->
- Added lifecycle callbacks to MultiFormSubmissionCoordinator so apps can hook into coordinated submit start, completion, failure, and settled states.

## 2026-05-15

<!-- pr:60 Update-updateDateFields - amandajane-mo -->
- Update updateDateFields

## 2026-05-14

<!-- pr:59 feature/gap-menu-button-filters - CSWinnall -->
- Added support for explicit rule keys and custom trigger-to-rule mapping.
- Enabled ^GpplyMenuLinkFilters for non-anchor controls while preserving active-state handling.
- Needed by GAP-Track Jobs Issued Works Status pills.

## 2026-05-07

<!-- pr:58 feature/shared-version-refresh-controller - CSWinnall -->
- Added a reusable version refresh controller to knack-functions for iframe-driven app version sync and safe deferred refresh.
- Added shared version indicator rendering and controller helpers for cached record handling, target-version lookup, and refresh-state management.
- Simplified Spot integration by moving generic version-control behaviour into shared library code.

## 2026-05-06

<!-- pr:57 fix/bulk-action-selectable-rows - CSWinnall -->
- add a reusable conditional required-field visibility helper for Knack forms in `knackFunctions.js`
- detect required fields from Knack view metadata, rendered required markers, and required form controls
- hide empty required fields while preserving restore state for display and disabled controls
- reapply visibility rules on delegated form input events and before submit
- support configuration hooks for enablement checks, value detection, visibility target resolution, excluded fields, and event wiring

<!-- pr:56 hasRecordValue - amandajane-mo -->
- Added recordHasValue(), a shared Knack record helper that checks whether a raw or formatted record field value contains meaningful data across strings, arrays, objects, dates, booleans, and numbers.

## 2026-05-05

<!-- pr:55 Fix/bulk-action-selectable-rows - CSWinnall -->
- Excluded summary, subtotal, aggregate, grouped, and no-data grid rows from bulk-action row selection helpers.
- Removed bulk-action checkboxes from non-record rows before syncing checkbox state and basket contents.
- Updated bulk-action selected-ID and master-checkbox calculations to operate only on selectable record rows.

<!-- pr:54 update-date-handling-on-RIT - amandajane-mo -->
- Update date handling on RIT

## 2026-04-28

<!-- pr:53 Fix/zero-field-bulk-update-payload - CSWinnall -->
- Fix zero-field bulk update replication

## 2026-04-23

<!-- pr:51 feat/add-raw-fiel-map - CSWinnall -->
- add `normalizeRawFieldMap(fieldMap)` to `KnackNavigator`
- return a field map with each field id converted to its `_raw` companion key using the existing raw-field normalisation logic
- support app code that wants to pre-normalise raw field maps once at the boundary instead of repeating per-field `_raw` conversion

## 2026-04-21

<!-- pr:50 Updates-to-Knack-Navigator-and-fix-for-bulk-actions-bug - CSWinnall -->
- Added shared view-column index and selector helpers so apps can target table columns reliably, including columns affected by runtime DOM changes. Fixed bulk actions for update forms that rely on Knack record rules instead of visible form inputs. Added automatic rule-driven payload generation for bulk action update forms, including support for record-copy, current user, current date, and literal rule values. Prevented bulk form replication from failing when an update form has no visible editable fields but can still be resolved from form metadata and record rules.

## 2026-04-20

<!-- pr:49 feat/viewCachesForHeaders&Widths - CSWinnall -->
- feat: add view column metadata resolution and caching methods

## 2026-04-15

<!-- pr:48 add-clear-button-to-irt - CSWinnall -->
- Added optional clear button support to `renderInteractiveTable`, with configurable button text and CSS classes, rendered in a right-aligned toolbar above the table.
- Added `onClear` and `controller.clear()` support so apps can clear interactive table rows from either the UI or code and run follow-up logic after the table is reset.
- Added configurable clear confirmation support with `confirmOnClear` and `clearConfirmMessage`, defaulting to a confirmation step before rows are cleared.
- Updated the clear confirmation flow to use the shared `showConfirmationDialog` helper instead of the browser confirm dialog.
- Improved `showConfirmationDialog` so unstyled calls render as a centred modal overlay by default instead of appearing as unstyled page content.
- Documented the interactive table clear-button and clear-confirmation configuration in the interactive table wiki.

## 2026-04-10

<!-- pr:47 Updates-to-Knack-API-and-and-confirmation-dialog-on-submit - CSWinnall -->
- Adds API usage tracking and rate-limit inspection tools

## 2026-04-02

<!-- pr:46 Updates-to-irt - CSWinnall -->
- Improves child record retrieval and connection ID extraction

## 2026-03-30

<!-- pr:45 fix-changelog - amandajane-mo -->
- Changelog Fixed the build-and-tag workflow so generated changelog and dist commits push cleanly to main, only falling back to a rebase with autostash if the branch moved underneath the workflow run.
- Updated the changelog workflow to prefer ## Changelog over ## Summary when reading merged PR descriptions.
- Fixed changelog parsing so paragraph-style text under ## Changelog is preserved as multiple entries instead of only keeping the first paragraph.
- Updated changelog markers to include the PR number, branch name, and author while keeping visible changelog bullets free of repeated author suffixes.
- Corrected the PR 44 changelog entry so it captures the full shipped changes from PRs 43 and 44.

<!-- pr:44 Fix-build-and-tag - amandajane-mo -->
- Added a pull request template with Summary, Changelog, and Testing sections, and updated the merge workflow to copy reviewed PR changelog text into `CHANGELOG.md` instead of relying on in-branch changelog edits.
- Fixed the build-and-tag workflow so generated changelog and dist commits push cleanly to `main`, only falling back to a rebase with autostash if the branch moved underneath the workflow run.
- Updated interactive tables so column headers can render trusted HTML for custom labels, tooltips, and directional indicators instead of forcing escaped plain text.
- Documented the shared interactive table helper with usage examples, configuration options, editable rules, date and select behaviour, and auto-append row support.
- Improved multi-form submission handling so `MultiFormSubmissionCoordinator` treats `knack-form-submit` as the primary success signal, which prevents false timeouts when a form submits successfully without leaving a persistent success message in the DOM.
- Kept the existing DOM-based success, error, and invalid-input checks as fallback outcome detection for multi-form submission monitoring.
- Added a fallback global `errorHandler` so apps that do not configure one still log the original error context instead of throwing a secondary `ReferenceError` during form submission failures.
- Added `fadeFormConfirmation`, which fades and removes Knack form confirmation messages after a configurable delay without requiring extra app-specific CSS.
- Improved `_rtp` popup redirect handling so modal views can redirect on submit or close, support `_rtp=false` to disable close redirects, and support `scene_1234` exclusions when a specific scene should suppress the redirect.
