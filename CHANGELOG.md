# Chrome Extension Changelog

## Unreleased

- Beast Mode and Submit count the case as Submitted when ACGME returns to the
  entry form without a rejection. Beast Mode continues automatically even if
  ACGME never displays a success banner. Interrupted submissions stay in Review
  to prevent duplicate entries.

## 1.6.0 - 2026-12-23

- Combined spinal-epidural cases select Spinal and Epidural together. Cases
  imported as `GA; CSE` also retain GA. The extension checks these selections
  before submitting a case.
- Dural puncture epidurals select Epidural alone or GA and Epidural when
  both are documented. Older files and saved sessions with a DPE label use
  these selections automatically.
- CSV imports preserve names in both UTF-8 and Latin-1.
- Case IDs retain leading zeros. Importing an older CSV again can change an ID
  that used to lose them, for example `123` becomes `00123`. Excel imports use
  the workbook's date system, and timestamps keep the calendar day shown in the
  source.
- Rows without a case ID are counted in the import message.
- The popup recognizes PA catheters, LMA, double-lumen tubes, electrophysiologic
  monitoring and ASA 6. A spinal level alongside a named peripheral block no
  longer adds an extra Other site.
- Corrections stay with their row across navigation and session restores. The
  popup reports storage failures and flags imported values that need review.
- Submit honors validation errors. Standalone line procedures require a
  catheter selection and can leave anesthesia blank.
- A case counts as submitted only when the next ACGME page confirms the save
  without conflicting errors. A blank form alone leaves the case in Review.
- Editing and navigation lock during a fill or submission. The extension
  verifies the form, ID, date and requested selections again before clicking.
- Review notices list row numbers and dates for repeated IDs. Status messages
  are announced through a polite live region.
- Clear Session also removes recovery data left by version 1.5.2.
- Changing ASA preserves manually selected pathology.
- A case that ACGME did not confirm is marked Review, also when the popup closes
  during the save. Beast Mode does not send it again.
- Submitting a case that is not pending asks first. The extension refuses ACGME
  pages that edit an existing case.
- Beast Mode pauses only when a case cannot be submitted or its save is not
  confirmed. Attending matches, a blank age and unrecognized values are listed
  when the run ends.
- Attending matches keep surname boundaries and allow true initials. Conflicting
  full names and ambiguous matches use the default or `FACULTY, FACULTY`.
- The popup shows the cardiac extras and the intrathoracic DLT as ticked boxes.
  Unticking one keeps it out of ACGME, also in Beast Mode. DLT is added only when
  no airway is documented, and standalone procedures get none of these defaults.
- Labels edited by hand, such as `ETT (Nasal)`, select the option they describe.
  Labels that could mean several options are listed as not entered.
- Choosing a second file while the first is loading keeps the second. The import
  message names optional columns that the file does not have.
- Stopping Beast Mode cancels delayed submissions. The extension checks the
  case ID before submitting and records each response against the original row.

## 1.5.3 - 2026-12-22

- Rolled back to the 1.5.1 toolbar popup and Beast Mode after reports of batch submission and window issues in 1.5.2.
- Cases marked Review in 1.5.2 stay out of Beast Mode. Check those cases in ACGME before retrying them.

## 1.5.2 - 2026-12-21

### Fixed

- A save is marked submitted only when Last 5 Cases shows a new record for the selected resident. A shared resident list, an unmatched attending, and `FACULTY, FACULTY` no longer click Save.
- Session writes are ordered, so an older snapshot cannot return a reviewed case to pending or restore a cleared session.
- Imported dates keep their calendar day, unmatched radios do not keep the previous case's choice, and parser aliases for delivery type and ASA 6 reach the popup.
- The case window preserves pulmonary artery catheters, supraglottic airways, double lumen tubes and electrophysiologic monitoring through form entry.
- A spinal level listed alongside a peripheral block no longer adds a second peripheral site under Other.
- The Attending field suggests unique names from the connected ACGME tab. Automatic submission stops if the configured default selects the generic faculty placeholder.
- Standalone arterial lines and PA catheters require a vascular selection. Other cases with an empty anesthesia type pause before automatic submission and remain available for manual review.

## 1.5.1 - 2026-09-24

### Fixed

- Detect standalone OB, block, and procedure exports from their headers when
  format metadata is absent, avoiding a false missing `Anesthesia Type` error
  for CSVs and copied worksheets.
- Map standalone `PA catheter` procedures to `Pulmonary Artery Catheter`.

### Changed

- Updated Biome to 2.5.14 and refreshed build and test dependencies.
- Popup footer version is now derived from `chrome.runtime.getManifest().version`
  instead of hardcoded HTML text
- File upload controls were restyled so the filename display and choose button
  use a cohesive, consistent visual style
- Release docs and `scripts/release/bump.js` were updated to remove
  now-unneeded `src/popup/index.html` version replacement

## 1.3.3 - 2026-02-22

### Changed

- Version bump to `1.3.3` across `package.json`, `manifest.json`,
  `src/popup/index.html`, and `USER_GUIDE.md`
- Updated `biome.json` schema to `2.4.3` to match CI/runtime tooling
- Normalized `manifest.json` formatting to satisfy Biome checks in release CI
- Updated `SHAREABLE_GUIDE.md` version line to `1.3.3`

## 1.3.2 - 2026-02-22

### Added

- `SHAREABLE_GUIDE.md` with a simple step-by-step guide and screenshots for
  sharing with end users
- `RELEASING.md` with a Bun-first release process
- `scripts/release/bump.js` for `major`/`minor`/`patch` version bumps
- `.github/workflows/release.yml` for tag-triggered GitHub Releases
- Comprehensive wiki source pages in `wiki/`
- `scripts/wiki/publish.sh` to sync repository wiki pages to GitHub Wiki

### Changed

- Version bump to `1.3.2` across `package.json`, `manifest.json`,
  `src/popup/index.html`, and `USER_GUIDE.md`
- Repository docs now use Bun commands consistently (`bun install`, `bun run ...`)
- Package metadata/license changed to Apache 2.0 (`Apache-2.0`)
- `package:zip` and release scripts now use Bun-based version/command flow
- Documentation links updated to remove references to deleted
  `ACGME_COMPLIANCE.md`
- Wiki screenshot paths updated from `docs/screenshots` to
  `assets/screenshots`

### Removed

- `CHROME_STORE_PUBLISHING_AND_USAGE_GUIDE.md`

## 1.1.0 - 2026-02-11

### Added

- Explicit `icons` block in manifest for Chrome Web Store packaging clarity
- `PRIVACY.md` for submission-ready privacy disclosure
- `package:zip` script for one-step distributable packaging

### Changed

- Manifest permissions are reduced to the least privilege:
  - removed unused `scripting`
  - removed broad `activeTab`
  - host scope narrowed to the Case Entry URL path only
- Popup fill flow now enables Submit only after a successful fill.
- Submit status is now validated before marking cases as submitted
- Release workflow now builds from `chrome-extension/` directly
- Documentation rewritten to match the actual Vite + CRX build and modular source layout.

### Removed

- Unused `manifest.config.ts`
- Unused `src/popup/confirmation.js` and related stale state flag
