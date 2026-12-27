# Extension Architecture

## Overview

The extension has two runtime surfaces:

1. Popup app (`src/popup/*`)
2. Content script (`src/content/content.js`)

Popup manages file parsing, review state, and user actions.
Content script performs DOM mapping/filling on ACGME pages.

## Modules

### Popup (`src/popup/`)

- `app.js`: bootstrap + event wiring
- `constants.js`: IDs, storage keys, enums, URL pattern
- `state.js`: in-memory session state
- `storage.js`: persistence layer for local/sync storage
- `excel.js`: spreadsheet parsing and column mapping
- `form.js`: popup form populate/read/validation
- `navigation.js`: case navigation and counters
- `settings.js`: settings read/write and UI sync
- `ui.js`: common UI helpers and status rendering
- `acgme.js`: bridge between popup and content script messaging
- `index.html`, `popup.css`: popup UI

### Content Script

- `src/content/content.js`:
  - maps case values to ACGME control IDs
  - applies fill actions
  - optionally clicks the Submit button
  - responds to popup messages

## Data Flow

1. User uploads Excel file in popup
2. `excel.js` parses rows into case objects
3. `state.js` stores cases and status
4. User clicks Fill or Submit
5. `acgme.js` sends case payload to `content.js`
6. `content.js` verifies the form and returns a unique ID for a successful fill
7. For Submit, the popup persists Review, rechecks the row and sends the fill ID
8. The content script rechecks the form, clicks Submit and reports validation errors
9. After navigation the popup checks the new form for a rejection and records the result

## Runtime Interface

For strict parser-input and messaging contracts, see:

- `INTERFACE.md`

## Storage

- `chrome.storage.local`:
  - loaded cases
  - active case index
  - per-case status
- `chrome.storage.sync`:
  - user settings

## Reliability Rules

- Only the latest verified fill on the same new-case form can submit.
- A return to the entry form without a rejection counts as Submitted. Beast
  Mode continues without waiting for a success message. An interrupted
  submission stays in Review to prevent an automatic retry.
- An omitted optional field can generate a warning. A requested selection that
  cannot be applied blocks submission.
