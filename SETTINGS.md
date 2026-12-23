# Settings

Open settings from the gear icon in the popup header.

## Default Institution

- Type: select
- Values: `CHOP`, `HUP`, `PPMC`, `Penn Hospital`
- Used when filling the ACGME institution field

## Default Attending

- Type: text (`LASTNAME, FIRSTNAME`)
- Used when case-level attending cannot be matched
- Final fallback remains `FACULTY, FACULTY` if available in ACGME dropdown

## Auto-submit Delay

- Type: range (`0` to `2` seconds)
- Delay between fill completion and submit click

## Auto-fill Cardiac Case Extras

When enabled, the popup ticks the usual selections on cardiac cases, next to
the ones in your file:

- TEE
- Arterial catheter
- Central venous catheter
- PA catheter
- Ultrasound guidance

Untick any that do not apply. The popup keeps your change for that case and
sends only what is ticked.

## Auto-check Non-Trauma For ASA 5E

When enabled, ASA `5E` defaults to `Non-Trauma` until you choose a pathology.
Changing ASA clears only an automatic default. Your manual choice stays with
the case, including an explicit blank.

## Show Warnings

Controls warnings for attending initials, defaults and unrecognized values.
A failed requested selection always blocks submission, even with warnings off.

## Compliance Reminder

Settings do not replace your responsibility to comply with ACGME and ADS terms:

- `https://www.acgme.org/about/legal/terms-of-use`
- `https://apps.acgme.org/ads/`

## Persistence

- Session state: `chrome.storage.local`
- Settings: `chrome.storage.sync`

## Keyboard Shortcuts

- `ArrowLeft`: previous case
- `ArrowRight`: next case
