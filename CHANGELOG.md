# Chrome Extension Changelog

## Unreleased

- Combined spinal-epidural (CSE) and dural puncture epidural (DPE) cases
  select Spinal and Epidural together. Cases imported as `GA; CSE` or
  `GA; DPE` also retain GA. The extension checks these selections before
  submitting a case.

## 1.5.3 - 2026-12-22

- Rolled back to the 1.5.1 toolbar popup and Beast Mode after reports of batch submission and window issues in 1.5.2.
- Cases marked Review in 1.5.2 stay out of Beast Mode. Check those cases in ACGME before retrying them.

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
