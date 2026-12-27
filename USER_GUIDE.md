# ACGME Case Submitter User Guide

Version: `1.6.2`

## 1. What this extension does

ACGME Case Submitter helps you import standardized case log spreadsheets and
fill the ACGME Case Entry form on:

- `https://apps.acgme.org/ads/CaseLogs/CaseEntry/*`

## 2. Compliance and authorization

- This extension is **not affiliated with, endorsed by, or sponsored by ACGME**.
- You must use it only with authorized ADS credentials and institutional
  approval.
- You are responsible for the following:
  - `https://www.acgme.org/about/legal/terms-of-use`
  - `https://apps.acgme.org/ads/` (including ADS-specific policies)
- ACGME Terms include restrictions on unauthorized access and use of automated
  tools to monitor/copy site content. Obtain institutional and/or ACGME
  approval before using automation features.
- This guide is the operational documentation, not legal advice.
- No disclaimer can guarantee compliance by itself. Your account rights,
  institution policy, and ACGME terms control permitted use.
- For repository-level compliance language, see `wiki/Compliance-and-Disclaimers.md`.

## 3. Requirements

- Google Chrome 116 or later
- Access to ACGME Case Entry
- Spreadsheet file in `.xlsx`, `.xls`, or `.csv` format with required columns

Required columns for the main case log:

- `Case ID`
- `Case Date`
- `Supervisor`
- `Age`
- `Original Procedure`
- `ASA Physical Status`
- `Anesthesia Type`
- `Procedure Category`

Optional columns:

- `Airway Management`
- `Specialized Vascular Access`
- `Specialized Monitoring Techniques`

Separate OB, block, and procedure files use `Procedure Name` instead of
`Anesthesia Type`. For these files, `Age` and `Primary Block` are optional;
the other required columns above still apply. The extension detects this layout
from the headers when format metadata is absent, including CSV uploads. You do
not need to add an `Anesthesia Type` column to a standalone export.

## 4. Installation

### Option A: Install from Chrome Web Store (recommended)

1. Open the extension listing in the Chrome Web Store.
2. Click `Add to Chrome`.
3. Confirm installation.
4. Pin the extension from the Chrome toolbar for quick access.

### Option B: Install unpacked from this repository

1. Open a terminal in the repository.
2. Build the extension:

```bash
bun install
bun run build
```

3. Open `chrome://extensions`.
4. Enable `Developer mode`.
5. Click `Load unpacked`.
6. Select the repository `dist/` folder.

## 5. First-time setup

1. Navigate to the ACGME Case Entry page and keep that tab open.
2. Click the extension icon in the Chrome toolbar.
3. Click the gear icon to open settings.
4. Optionally set:

- Default Institution
- Default Attending
- Auto-submit delay
- Cardiac autofill and 5E options

5. Click `Save Settings`.

![Settings](assets/screenshots/02-settings.png)

## 6. Load your case file

1. In the popup, click `Choose Excel File`.
2. Select your `.xlsx`, `.xls`, or `.csv` file.
3. Confirm the case counter appears, and the first case loads.

![Upload](assets/screenshots/01-upload.png)

## 7. Review and process each case

1. Use `Previous`, `Next`, or `Jump to` to navigate.
2. Review and adjust any field values before submission.
3. Choose one action:

- `Fill Form`: fills fields on the ACGME page only
- `Submit`: fills then submits after configured delay
- `Skip`: marks the case as skipped and moves to next pending case.

![Case Review](assets/screenshots/03-review.png)

Your edits stay with the row when you move between cases or reopen the popup.
Rows with the same case ID remain separate. With `Pending only` checked, `Jump to`
shows the open row and all pending rows. Case controls lock while the extension
fills or submits a case, including during the submission delay. Wait for the
result before editing another row.

Fill Form and Submit require a case ID and a valid date. For a standalone line,
also select the catheter under Vascular Access. Anesthesia can stay blank.
Ultrasound guidance alone does not identify the catheter.

Open a new ACGME case form. The extension refuses to fill an edit page. It
stops if ACGME changes the ID or date, leaves previous procedures selected,
or cannot apply a requested selection. These checks apply even when warnings
are off. Review the message and open a fresh form before trying again.

The popup lists other blank or unrecognized values, but they do not stop a
submission. An unrecognized value is not entered in ACGME. A blank age keeps the
age shown on the ACGME form, which starts at 12 to 65 years.

On cardiac cases the popup ticks TEE and the usual lines for you. Untick any that
do not apply. An intrathoracic case without an airway gets DLT the same way.

The attending's last name must match. Accents, spaces and punctuation within
the last name are ignored. An initial can match a full given name. Different
full first or middle names do not match. A blank or ambiguous name, or one
with no match, uses your default attending or `FACULTY, FACULTY`.

`Submitted` means the extension sent the case and ACGME returned to the
entry form without reporting a rejection. The extension does not verify that
ACGME saved the record.

An interrupted submission stays in `Review` to prevent a duplicate. Clear
`Pending only` to find those rows under `Jump to`. Check your ACGME case list
and press `Skip` if the case is there or `Submit` if it is missing.

For a documented combined spinal-epidural, select `CSE (Spinal + Epidural)`.
The extension checks Spinal and Epidural on the same case and leaves the
separate CSE box clear. Use `GA + CSE` when the case also includes general
anesthesia.

For a dural puncture epidural, use `Epidural` or `GA + Epidural`. Older files
and saved sessions with a DPE label use these selections automatically.
The extension checks the selections before submission and pauses Beast Mode
if they do not match the case.

![Action Status](assets/screenshots/04-actions.png)

## 8. BEAST mode (bulk processing)

Use `START BEAST MODE` to auto-process all pending cases.

Behavior:

- Moves to the next pending case even when ACGME shows no success message.
- If ACGME rejects a case, correct it and press `CONTINUE BEAST MODE` to retry.
- If the entry form becomes unavailable or another case appears, Beast Mode
  pauses. Return to a new case form and press `CONTINUE BEAST MODE` to move
  on without resending the interrupted case.
- Lists attending matches, a blank age and values that were not entered when the
  run ends.
- Stop cancels cases that are still waiting to submit. A submission already
  sent to ACGME can still finish.
- The Stop button stays available during the submission delay.
- If cases still need review when the run ends, the popup lists their row
  numbers, case IDs and dates.
- Clicking the ACGME page or another window closes the popup and stops the batch.
  Reopen the popup and start again. Only pending cases are sent. A case that was
  being saved is marked `Review`.

## 9. Troubleshooting

### Progress could not be saved

The extension does not submit a case while Chrome cannot save your progress. The
warning clears after Chrome saves the session successfully. If Chrome could not
load the previous session or settings, reopen the popup before starting another
batch.

### Popup says, “Navigate to ACGME Case Entry page first.”

- Make sure the active tab is on:
  `https://apps.acgme.org/ads/CaseLogs/CaseEntry/*`

### “Content script not loaded” message

- Refresh the ACGME page
- Reopen the extension popup and retry

### Missing columns error during upload

- Verify exact header names against section 3
- Remove extra header rows above the real column header row

### Attending not found

- Confirm exact `LASTNAME, FIRSTNAME` format
- Set a Default Attending in settings

## 10. Data and privacy

- Files are parsed locally in your browser popup.
- Settings and session progress are stored in Chrome storage.
- The extension uses no external API calls or telemetry.

See `PRIVACY.md` for details.

## 11. Export this guide to PDF

Example with Pandoc:

```bash
pandoc USER_GUIDE.md -o USER_GUIDE.pdf
```

If you want embedded images in the PDF, run the command from the repository root
so relative image paths resolve correctly.
