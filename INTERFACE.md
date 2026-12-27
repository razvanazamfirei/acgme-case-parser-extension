# Interface Contract

This document defines the application interface between:

- upstream case-parser exports (spreadsheet input),
- popup runtime model,
- content-script form-filling API.

## Contract Version

- Version: `2.0`
- Status: active

## Input Spreadsheet Contract

The extension reads workbook metadata from `_meta` when present, otherwise from
`Info` when present. Supported metadata sheet names are matched after trimming
and case-normalizing the sheet name. It then reads the `CaseLog` sheet when
available, falling back to the first non-metadata sheet, and maps columns by
header name (case-insensitive, whitespace-trimmed). If no non-metadata sheet
exists, the file load fails with an error.

### Format Detection

An optional metadata sheet (preferably `_meta`, with `Info` supported as a
fallback) controls parsing behaviour. Its first row is treated as a header and
is ignored. Subsequent rows contain key-value pairs in columns A and B:

| Key           | Values                  | Default               |
| ------------- | ----------------------- | --------------------- |
| `format_type` | `caselog`, `standalone` | Detected from headers |
| `version`     | string                  | `1`                   |

Metadata keys are trimmed and case-normalized before lookup, and non-alphanumeric
separators are normalized to underscores. This means the parser treats
`format_type`, `format type`, and `Format Type` as the same key
(`format_type`), and likewise accepts `version` and `Version` for `version`.

The `format_type` value is trimmed and case-normalized before use, so values
like `Caselog` and `Standalone` are accepted. If `format_type` is missing or
blank (including CSV files and workbooks without metadata), headers determine
the format: `Procedure Name` without `Anesthesia Type` selects `standalone`;
otherwise the parser uses `caselog`. Explicit format metadata takes precedence.
The `version` defaults to `1`.

### Caselog Format (`format_type: caselog`)

Required columns:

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

Behavior:

- Missing required columns: file load fails with an error.
- Missing optional columns: file loads; those values are treated as empty.
- Additional columns: ignored.

### Standalone Procedure Format (`format_type: standalone`)

Used for OB, nerve block, and other procedure records uploaded separately from
the main case log. These files use `Procedure Name` instead of `Anesthesia Type`.

Required columns:

- `Case ID`
- `Case Date`
- `Supervisor`
- `Original Procedure`
- `ASA Physical Status`
- `Procedure Category`
- `Procedure Name`

Optional columns:

- `Age`
- `Primary Block`

Behavior:

- `Procedure Name` is looked up case-insensitively in the procedure map below to
  derive `anesthesia`, `airway`, and `vascularAccess`. Unrecognized names are
  collected and reported as a warning; their fields are left blank.
- If `Primary Block` is non-empty, it is appended to `Original Procedure` as
  `"<original> | Block: <block>"` (or `"Block: <block>"` when the original
  procedure is blank). The result is stored in `comments`.
- If `Age` is present, it is preserved as `ageCategory`; otherwise
  `ageCategory` is set to `""`.
- Missing required columns: file load fails with an error.
- Missing optional columns: file loads; those values are treated as empty.
- Additional columns: ignored.

`Procedure Name` canonical values and their mappings:

| `Procedure Name`         | `anesthesia`   | `airway`   | `vascularAccess`            |
| ------------------------ | -------------- | ---------- | --------------------------- |
| `Intubation complex`     | `GA`           | `Oral ETT` |                             |
| `Intubation routine`     | `GA`           | `Oral ETT` |                             |
| `LMA`                    | `GA`           | `LMA`      |                             |
| `Arterial line`          |                |            | `Arterial Catheter`         |
| `PA catheter`            |                |            | `Pulmonary Artery Catheter` |
| `Epidural Blood Patch`   | `Epidural`     |            |                             |
| `Epidural`               | `Epidural`     |            |                             |
| `GA; Epidural`           | `GA; Epidural` |            |                             |
| `CSE`                    | `CSE`          |            |                             |
| `GA; CSE`                | `GA; CSE`      |            |                             |
| `Spinal`                 | `Spinal`       |            |                             |
| `Peripheral nerve block` | `PNB Single`   |            |                             |

## Accepted Value Sets

`Procedure Category` (canonical values):

- `Cardiac with CPB`
- `Cardiac without CPB`
- `Procedures on major vessels (endovascular)`
- `Procedures on major vessels (open)`
- `Intracerebral (endovascular)`
- `Intracerebral Vascular (open)`
- `Intracerebral Nonvascular (open)`
- `Cesarean Delivery`
- `Vaginal Delivery`
- `Intrathoracic non-cardiac`
- `Other (procedure cat)`

`ASA Physical Status`:

- `1`, `2`, `3`, `4`, `5`, `6`, `1E`, `2E`, `3E`, `4E`, `5E`

`Anesthesia Type`:

- `GA`, `MAC`, `Spinal`, `Epidural`, `GA; Epidural`, `CSE`, `GA; CSE`, `PNB Continuous`, `PNB Single`
- `CSE` selects Spinal and Epidural together. `GA; CSE` also selects GA.
  The dedicated CSE checkbox stays clear. Both combinations use one entry.
- Both import formats and saved sessions accept `DPE` and `Dural puncture epidural`
  as aliases for `Epidural`. A `GA;` prefix keeps GA selected. These labels
  never select Spinal.

Multi-value fields:

- `Airway Management`, `Specialized Vascular Access`, and
  `Specialized Monitoring Techniques` use `;`-delimited values.
- The popup resolves each token separately. It accepts the following aliases.

| Imported token              | Popup value           |
| --------------------------- | --------------------- |
| `Oral ETT`                  | `ETT`                 |
| `LMA`                       | `Supraglottic Airway` |
| `Double Lumen Tube`         | `DLT`                 |
| `Pulmonary Artery Catheter` | `PA Catheter`         |
| `Electrophysiologic mon`    | `Neuromonitoring`     |

The popup also accepts `Cesarean del` and `Vaginal del` as delivery categories.

## Popup Runtime Model

Each spreadsheet row is normalized to a case object regardless of input format:

```json
{
  "caseId": "...",
  "date": "M/D/YYYY",
  "attending": "...",
  "ageCategory": "...",
  "comments": "...",
  "asa": "...",
  "anesthesia": "...",
  "airway": "...",
  "difficultAirway": "...",
  "procedureCategory": "...",
  "vascularAccess": "...",
  "monitoring": "..."
}
```

Format-specific notes:

- **Caselog**: all fields populated from columns; `difficultAirway` is set to
  `"Unanticipated"` when `"Difficult Airway"` appears in `Airway Management`
  (the token is stripped from `airway`).
- **Standalone**: `ageCategory` is populated from `Age` when present and `""`
  otherwise; `monitoring` is always `""`; `anesthesia`, `airway`, and
  `vascularAccess` are derived from `Procedure Name`; `comments` combines
  `Original Procedure` and `Primary Block`; `difficultAirway` is always `""`.

Standalone arterial line and PA catheter rows set `isStandaloneLine`. They
require a catheter selection and allow blank anesthesia. Unrecognized procedure
names remain in `unknownProcedure` until the user selects a technique, airway or
catheter. Every standalone row sets `isStandalone`, which turns off the cardiac
and intrathoracic defaults in the popup.

When the user changes a field, the popup sets that field to `true` in the row's
`edited` object. Category defaults do not apply to an edited field. The content
script adds no defaults and fills in only what it receives.

The importer preserves CSV case IDs as text. For numeric Excel cells it uses
the displayed ID only when the formatting adds leading zeros. Repeated IDs
retain independent row positions, edits and statuses.

Dates use `M/D/YYYY` with optional zero padding. Excel serial numbers use the
workbook's 1900 or 1904 calendar. ISO timestamps keep their written calendar
day. Invalid dates remain visible for correction.

The importer omits `neuraxialBlockadeSite`, `peripheralNerveBlockadeSite` and
`lifeThreateningPathology`; the popup then derives them. Once present, the value
is final and `""` means none.

Each row has one status:

| Status      | Meaning                                              |
| ----------- | ---------------------------------------------------- |
| `pending`   | Not sent. Beast Mode submits only these rows.        |
| `submitted` | ACGME accepted the case.                             |
| `skipped`   | The user skipped the case.                           |
| `review`    | Sent, but the popup does not know if ACGME saved it. |

The popup saves `review` before it sends a case and replaces it once the outcome
is known.

## Popup <-> Content Script Message API

### `fillCase`

The popup sends the displayed selections after validation. Only a new case form
on the `New` or `Insert` route with an explicit same-origin POST to the Case
Entry `Insert` path is eligible.

```json
{
  "action": "fillCase",
  "data": {
    "caseId": "CASE-001",
    "date": "1/15/2024",
    "attending": "TEST, ONE",
    "ageCategory": "d",
    "asa": "2",
    "anesthesia": "CSE",
    "neuraxialBlockadeSite": "Lumbar",
    "peripheralNerveBlockadeSite": "",
    "airway": "",
    "procedureCategory": "",
    "vascularAccess": "",
    "isStandaloneLine": false,
    "monitoring": "",
    "difficultAirway": "",
    "lifeThreateningPathology": "",
    "comments": "",
    "institution": "CHOP",
    "defaultAttending": "",
    "showWarnings": true
  }
}
```

Every fill invalidates the previous fill ID, including a failed attempt.
The outer `success` indicates whether the handler ran. Only a successful
`result` includes an opaque, single-use `fillId`.

```json
{
  "success": true,
  "result": {
    "success": true,
    "fillId": "<opaque ID>",
    "filled": [
      "caseId",
      "date",
      "institution",
      "attending",
      "age",
      "asa",
      "anesthesia",
      "neuraxialBlockadeSite:Lumbar"
    ],
    "warnings": [],
    "errors": []
  }
}
```

A failed fill returns `result.success: false` and a list of errors. Handler
exceptions return `{ "success": false, "errors": ["..."] }` directly.
A missing ID or date, an uncleared procedure, or a failed requested selection
blocks submission even with warnings off. A standalone line must include a
catheter. Ultrasound guidance alone is insufficient.

### `submitCase`

```json
{
  "action": "submitCase",
  "fillId": "<opaque ID>",
  "caseId": "CASE-001",
  "date": "1/15/2024",
  "anesthesia": "CSE"
}
```

The popup allows one operation at a time. It checks for row and value changes
after the delay and again after saving Review. The content script requires
the last successful fill on the same form. It rechecks the destination,
editable case ID and date, supplied values and procedure selections immediately
before clicking. Date comparison allows zero padding.

A rejected request or visible validation failure returns
`{ "success": false, "errors": ["..."] }`. A timeout or exception after the
click adds `"unconfirmed": true`. Navigation closes the message channel and
the popup asks the next page for the outcome.

### `submitOutcome`

```json
{ "action": "submitOutcome", "caseId": "CASE-001" }
```

The popup checks every 250 ms for up to one minute, or three seconds after the
tab stops loading. The content script also checks at `document_end` in case
ACGME hides the banner before the first poll. An early confirmation applies
only to the same empty field and expires on fill or navigation. Each poll
checks for visible errors. A timeout, another case ID or conflicting messages
leave the row in Review and pause Beast Mode.

| Page state                                                                                     | Response                                                       |
| ---------------------------------------------------------------------------------------------- | -------------------------------------------------------------- |
| The submitted page is still open or the new form is awaiting confirmation                      | `{ "pending": true }`                                          |
| New-case form with an observed save confirmation, no visible errors and a blank or matching ID | `{ "success": true }`                                          |
| The same ID with visible errors and no confirmation                                            | `{ "success": false, "errors": ["..."] }`                      |
| Anything else                                                                                  | `{ "success": false, "unconfirmed": true, "errors": ["..."] }` |

### `getAttendingOptions`

Request:

```json
{ "action": "getAttendingOptions" }
```

Response:

```json
{ "success": true, "options": ["..."] }
```

## Parser Compatibility

The caselog format contract matches the case-parser standardized output headers
produced by the companion `case-parser` tool (see its `domain.py` module).

The standalone format is produced by the same tool when exporting individual
procedures (e.g., nerve blocks) as a separate sheet with metadata identifying
`format_type: standalone`.

As long as those headers remain unchanged, the extension input interface remains
compatible.
