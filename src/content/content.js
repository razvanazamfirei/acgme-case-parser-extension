// ACGME Case Entry Form Filler
// Maps standardized output from Python case-parser to ACGME form codes

import { anesthesiaTechniques } from "../shared/anesthesia.js";
import {
  NEURAXIAL_BLOCKADE_SITE_AREA,
  normalizeBlockadeSiteText,
  OTHER_PERIPHERAL_NERVE_BLOCKADE_SITE,
  PERIPHERAL_NERVE_BLOCKADE_SITE_AREA,
  resolveNeuraxialBlockadeSiteSelections,
  resolvePeripheralBlockadeSiteSelections,
} from "../shared/blockade-sites.js";
import { formatCaseDate } from "../shared/dates.js";

// Patient age category mapping
const AGE_MAP = {
  a: "30",
  b: "31",
  c: "32",
  d: "33",
  e: "34",
};

// ASA Status codes
const ASA_MAP = {
  1: "156628",
  2: "156632",
  3: "156634",
  4: "156636",
  5: "156630",
  6: "156631",
  "1E": "156629",
  "2E": "156633",
  "3E": "156635",
  "4E": "156637",
  "5E": "156626",
};

// Anesthesia type codes
const ANESTHESIA_MAP = {
  GA: "1256330",
  MAC: "156641",
  Spinal: "1256331",
  Epidural: "1256332",
  "PNB Continuous": "156647",
  "PNB Single": "156648",
};

// Airway device codes (from Python tool output)
const AIRWAY_MAP = {
  "Oral ETT": "156654",
  ETT: "156654", // Alias for backwards compatibility
  "Nasal ETT": "156655",
  "Supraglottic Airway": "1256333",
  LMA: "1256333", // Alias for backwards compatibility
  Mask: "156650",
  DLT: "1256336",
  "Double Lumen Tube": "1256336",
};

// Laryngoscopy codes
const LARYNGOSCOPY_MAP = {
  "Direct Laryngoscope": "1256334",
  "Video Laryngoscope": "1256335",
  "Flexible Bronchoscopic": "2298046",
};

// Procedure category codes (matching Python tool output)
const PROCEDURE_CAT_MAP = {
  "Cardiac with CPB": "156681",
  "Cardiac without CPB": "156682",
  "Procedures on major vessels (endovascular)": "156685",
  "Procedures on major vessels (open)": "156684",
  "Intracerebral (endovascular)": "156688",
  "Intracerebral Vascular (open)": "156687",
  "Intracerebral Nonvascular (open)": "156689",
  "Cesarean Delivery": "156692",
  "Cesarean del": "156692", // Alias from case-parser output
  "Vaginal Delivery": "156690",
  "Vaginal del": "156690", // Alias from case-parser output
  "Intrathoracic non-cardiac": "156683",
  "Other (procedure cat)": null, // Explicitly handled
  // Unqualified categories — mapped to open/nonvascular defaults
  Intracerebral: "156689", // -> Intracerebral Nonvascular (open)
  "Procedures Major Vessels": "156684", // -> Procedures on major vessels (open)
};

// Vascular access codes (matching Python tool output)
const VASCULAR_MAP = {
  "Arterial Catheter": "1256338",
  "Central Venous Catheter": "1256339",
  "PA Catheter": "156700",
  "Pulmonary Artery Catheter": "156700",
  "Ultrasound Guided": "156693",
};

// Monitoring codes (matching Python tool output)
const MONITORING_MAP = {
  TEE: "156707",
  Neuromonitoring: "156708",
  "Electrophysiologic mon": "156708",
  "CSF Drain": "1256341",
};

// Difficult Airway Management codes
const DIFFICULT_AIRWAY_MAP = {
  Anticipated: "148",
  Unanticipated: "149",
};

// Life-Threatening Pathology codes
const LIFE_THREATENING_PATHOLOGY_MAP = {
  "Non-Trauma": "46",
  Trauma: "134",
};

// Institution IDs
const INSTITUTION_MAP = {
  CHOP: "12763",
  "Penn Hospital": "12771",
  HUP: "12748",
  PPMC: "12871",
};

// This script runs in an isolated world, so page globals (caseEntryApp, jQuery)
// are unreachable. Field discovery must go through the DOM only.
function getFieldId(type) {
  if (type === "caseId") {
    // Try multiple approaches to find the Case ID field
    // 1. Look for input with maxlength="25" within parent of "Case ID" label (most reliable)
    const labels = document.querySelectorAll("label.form-label");
    for (const label of labels) {
      if (label.textContent.includes("Case ID")) {
        const container = label.parentElement;
        if (container) {
          const input = container.querySelector(
            'input[type="text"][maxlength="25"]',
          );
          if (input?.id) {
            return input.id;
          }
        }
      }
    }

    // 2. Try partial ID match (more flexible)
    const byPartialId = document.querySelector('input[id^="71291"]');
    if (byPartialId) {
      return byPartialId.id;
    }

    // 3. Fallback: first input with maxlength="25"
    const el = document.querySelector('input[type="text"][maxlength="25"]');
    return el ? el.id : null;
  }

  if (type === "date") {
    // 1. Look for input within ProcedureDate class (most reliable)
    const procedureDateDiv = document.querySelector(".ProcedureDate");
    if (procedureDateDiv) {
      const input = procedureDateDiv.querySelector('input[type="text"]');
      if (input?.id) {
        return input.id;
      }
    }

    // 2. Try partial ID match
    const byPartialId = document.querySelector('input[id^="5b1ce"]');
    if (byPartialId) {
      return byPartialId.id;
    }

    // 3. Fallback to old selector
    const el = document.querySelector('input[id^="5b1c"]');
    return el ? el.id : null;
  }

  return null;
}

function setSelectValue(selectId, value) {
  const select = document.getElementById(selectId);
  if (!select || select.matches(":disabled")) {
    console.warn("Select not found:", selectId);
    return false;
  }

  // Assigning an unknown value would blank the select.
  if (
    ![...select.options].some(
      (option) => option.value === value && !option.matches(":disabled"),
    )
  ) {
    return false;
  }
  select.value = value;
  select.dispatchEvent(new Event("change", { bubbles: true }));
  return select.value === value;
}

function setInputValue(inputId, value) {
  const input = document.getElementById(inputId);
  if (!input || input.matches(":disabled") || input.readOnly) {
    console.warn("Input not found:", inputId);
    return false;
  }
  input.value = value;
  input.dispatchEvent(new Event("input", { bubbles: true }));
  input.dispatchEvent(new Event("change", { bubbles: true }));
  return true;
}

function checkProcedure(codeId) {
  const input = document.getElementById(String(codeId));
  if (!input || input.matches(":disabled")) {
    console.warn("Input element not found:", codeId);
    return false;
  }
  if (!input.checked) {
    input.click();
  }
  return input.checked;
}

function checkRadioProcedure(codeId) {
  const radio = document.getElementById(`CaseTypes_${codeId}`);
  if (!radio || radio.matches(":disabled")) {
    console.warn("Radio button not found:", `CaseTypes_${codeId}`);
    return false;
  }
  if (!radio.checked) {
    radio.click();
  }
  return radio.checked;
}

const selectedCodes = [
  ".cbprocedureid:checked",
  ...[
    ...Object.values(DIFFICULT_AIRWAY_MAP),
    ...Object.values(LIFE_THREATENING_PATHOLOGY_MAP),
  ].map((code) => `#CaseTypes_${code}:checked`),
].join(", ");

function uncheckAllProcedures() {
  document.querySelectorAll(".cbprocedureid:checked").forEach((cb) => {
    if (cb.checked) cb.click();
  });
  // Case type radios are separate from the procedure checkboxes.
  for (const code of [
    ...Object.values(DIFFICULT_AIRWAY_MAP),
    ...Object.values(LIFE_THREATENING_PATHOLOGY_MAP),
  ]) {
    const radio = document.getElementById(`CaseTypes_${code}`);
    if (radio?.checked) {
      radio.checked = false;
      radio.dispatchEvent(new Event("change", { bubbles: true }));
    }
  }
  return !document.querySelector(selectedCodes);
}

function getBlockadeSiteOptionsByType(areaLabel) {
  const optionsByType = new Map();
  const options = document.querySelectorAll(
    `input.cbprocedureid[data-area="${areaLabel}"]`,
  );

  for (const option of options) {
    const optionType = normalizeBlockadeSiteText(
      option.getAttribute("data-type") || "",
    );
    if (!optionType || optionsByType.has(optionType)) {
      continue;
    }
    optionsByType.set(optionType, option);
  }

  return optionsByType;
}

function fillBlockadeSiteSelections(
  area,
  field,
  label,
  selectedTypes,
  selectCode,
) {
  if (!selectedTypes.length) return;
  const options = getBlockadeSiteOptionsByType(area);
  for (const type of new Set(selectedTypes)) {
    const option = options.get(normalizeBlockadeSiteText(type));
    selectCode(option?.id, `${field}:${type}`, `${label} ${type}`);
  }
}

// Split "Last, First Middle". Accents, punctuation and spaces inside the last
// name do not count, so "O'Connor-Bailey" is the same as "OConnor Bailey".
function parseName(text, knownLast = "") {
  const plain = text
    .normalize("NFD")
    .replace(/[^\p{L}\p{N}\s.,]/gu, "")
    .toLowerCase()
    .trim();
  const comma = plain.indexOf(",");
  const parts = plain
    .slice(comma + 1)
    .split(/[\s.,]+/)
    .filter(Boolean);
  let last;
  if (comma >= 0) {
    last = plain.slice(0, comma).replace(/[\s.]/g, "");
  } else {
    last = parts.shift() || "";
    // An unpunctuated export may spell a compound roster surname as two words.
    while (parts.length > 1 && knownLast.startsWith(last + parts[0]))
      last += parts.shift();
  }
  return {
    last,
    first: parts[0] || "",
    middle: parts[1] || "",
    given: parts.join(" "),
  };
}

function isInitialFor(initial, name) {
  return initial.length === 1 && name.startsWith(initial);
}

function nameMatch(name, option) {
  const candidate = parseName(option);
  const requested = parseName(name, candidate.last);
  if (!requested.last || !requested.first || requested.last !== candidate.last)
    return null;
  if (requested.given === candidate.given) return "exact";
  const a = requested.middle;
  const b = candidate.middle;
  if (a && b && a !== b && !isInitialFor(a, b) && !isInitialFor(b, a))
    return null;
  if (requested.first === candidate.first) return "name-match";
  if (
    isInitialFor(requested.first, candidate.first) ||
    isInitialFor(candidate.first, requested.first)
  )
    return "initial-match";
  return null;
}

function findAttendingId(name, returnAllMatches = false) {
  const matches = [];
  for (const { value, text } of getAttendingOptions()) {
    const matchType = nameMatch(name, text);
    if (matchType) matches.push({ value, text, matchType });
  }
  if (returnAllMatches) return matches;
  for (const matchType of ["exact", "name-match", "initial-match"]) {
    const found = matches.filter((m) => m.matchType === matchType);
    if (found.length === 1) return found[0].value;
    if (found.length > 1) return null;
  }
  return null;
}

// Get available attending options for display
function getAttendingOptions() {
  const select = document.getElementById("Attendings");
  if (!select) {
    return [];
  }

  const options = [];
  for (const opt of select.options) {
    if (opt.value && opt.value !== "") {
      options.push({ value: opt.value, text: opt.text });
    }
  }
  return options;
}

// Age and comments that this script entered. A second fill on the same page
// clears them when the new case has none, but keeps values typed in ACGME.
const previousValues = new WeakMap();

function clearPreviousValue(element) {
  if (element && previousValues.get(element) === element.value) {
    element.value = "";
    element.dispatchEvent(new Event("change", { bubbles: true }));
    previousValues.delete(element);
  }
}

// ACGME ignores its own checks on a second click, so each page may send only
// one case. Going back to a sent page keeps this value.
let caseSent = false;
const ALREADY_SENT =
  "This ACGME page already sent a case. Open a new case form, then try again.";

let lastFill = null;
const NEW_CASE_REQUIRED =
  "Open a new ACGME case form before filling or submitting.";

function isInsertAction(action) {
  if (!action?.trim()) return false;
  try {
    const url = new URL(action, document.baseURI);
    return (
      url.origin === location.origin &&
      /^\/ads\/CaseLogs\/CaseEntry\/Insert\/?$/i.test(url.pathname)
    );
  } catch {
    return false;
  }
}

function newCaseIdField() {
  if (!/^\/ads\/CaseLogs\/CaseEntry\/(New|Insert)\/?$/i.test(location.pathname))
    return null;
  const field = document.getElementById(getFieldId("caseId"));
  const form = field?.form;
  if (
    form?.method.toLowerCase() !== "post" ||
    !isInsertAction(form.getAttribute("action"))
  )
    return null;
  return field;
}

function sameDay(a, b) {
  const normalize = (value) => formatCaseDate(value).replace(/\b0(?=\d)/g, "");
  const day = normalize(a);
  return day !== "" && day === normalize(b);
}

// Check the requested controls after page-side change handlers run, and
// again before clicking. A successful click alone does not establish state.
function verifyFill({ form, caseId, date, codes, values }) {
  const idField = document.getElementById(getFieldId("caseId"));
  const dateField = document.getElementById(getFieldId("date"));
  if (
    idField?.form !== form ||
    idField.readOnly ||
    idField.matches(":disabled") ||
    idField.value !== caseId
  )
    return "The case ID in ACGME changed or is unavailable. Fill the case again.";
  if (
    dateField?.form !== form ||
    dateField.readOnly ||
    dateField.matches(":disabled") ||
    !sameDay(dateField.value, date)
  )
    return "The date in ACGME changed or is unavailable. Fill the case again.";
  for (const [id, value] of values) {
    const control = document.getElementById(id);
    if (
      control?.form !== form ||
      control.matches(":disabled") ||
      control.value !== value ||
      control.selectedOptions?.[0]?.matches(":disabled")
    )
      return `Check ${id} in ACGME before submitting.`;
  }
  for (const [id, label] of codes) {
    const input = document.getElementById(id);
    if (input?.form !== form || !input.checked || input.matches(":disabled"))
      return `Check ${label} in ACGME before submitting.`;
  }
  for (const input of document.querySelectorAll(selectedCodes)) {
    if (!codes.has(input.id))
      return "Unexpected procedure selection in ACGME. Fill the case again.";
  }
  return null;
}

function fillCase(caseData) {
  confirmedField = null;
  lastFill = null;
  const result = { success: false, filled: [], warnings: [], errors: [] };
  const fail = (error) => {
    result.errors.push(error);
    return result;
  };
  if (caseSent) return fail(ALREADY_SENT);
  const form = newCaseIdField()?.form;
  if (!form) return fail(NEW_CASE_REQUIRED);
  const { caseId, date, anesthesia } = caseData;
  if (!caseId?.trim() || !formatCaseDate(date))
    return fail("A case ID and valid date are required.");
  const vascular = tokens(caseData.vascularAccess);
  if (
    caseData.isStandaloneLine &&
    !vascular.some((item) => VASCULAR_MAP[item] && item !== "Ultrasound Guided")
  )
    return fail("A standalone line requires a vascular catheter.");

  const codes = new Map();
  const values = new Map();
  const warn = (text) => {
    if (caseData.showWarnings !== false) result.warnings.push(text);
  };
  const record = (selected, field, label) => {
    if (selected) result.filled.push(field);
    else fail(`Could not set ${label} in ACGME`);
  };
  const selectCode = (id, field, label, radio = false) => {
    const selected =
      id && (radio ? checkRadioProcedure(id) : checkProcedure(id));
    if (selected) codes.set(radio ? `CaseTypes_${id}` : id, label);
    record(selected, field, label);
  };
  const selectValue = (id, value, field, label) => {
    const selected = value && setSelectValue(id, value);
    if (selected) values.set(id, value);
    record(selected, field, label);
    return selected;
  };

  if (!uncheckAllProcedures())
    return fail("Could not clear previous procedures. Open a fresh case form.");
  record(setInputValue(getFieldId("caseId"), caseId), "caseId", "the case ID");
  record(setInputValue(getFieldId("date"), date), "date", "the date");

  if (caseData.institution) {
    const id = INSTITUTION_MAP[caseData.institution] || caseData.institution;
    selectValue(
      "Institutions",
      id,
      "institution",
      `institution ${caseData.institution}`,
    );
  }

  const requested = caseData.attending;
  const matched = requested && findAttendingId(requested);
  const fallback =
    caseData.defaultAttending &&
    !matched &&
    findAttendingId(caseData.defaultAttending);
  const attending = matched || fallback || findAttendingId("FACULTY, FACULTY");
  if (attending) {
    if (selectValue("Attendings", attending, "attending", "attending")) {
      const text =
        document.getElementById("Attendings").selectedOptions[0].text;
      if (!matched) {
        warn(
          `No single match for attending "${requested || "(none)"}", used ${fallback ? "default " : ""}${text}`,
        );
      } else if (nameMatch(requested, text) === "initial-match") {
        warn(`Attending "${requested}" matched to "${text}"`);
      }
    }
  } else {
    setSelectValue("Attendings", "");
    const message = "Could not set attending - no matching option found";
    if (requested || caseData.defaultAttending) fail(message);
    else warn(message);
  }

  const age = document.getElementById("PatientTypes");
  if (caseData.ageCategory) {
    const ageId = AGE_MAP[caseData.ageCategory.charAt(0).toLowerCase()];
    if (selectValue("PatientTypes", ageId, "age", "age"))
      previousValues.set(age, ageId);
  } else {
    clearPreviousValue(age);
    warn(
      `Age not set. ACGME has "${age?.selectedOptions[0]?.text.trim() || "none"}"`,
    );
  }

  const comments = document.getElementById("Comments");
  if (caseData.comments === "") {
    clearPreviousValue(comments);
  } else if (caseData.comments) {
    document.getElementById("commentsContainer")?.classList.add("show");
    const written = setInputValue("Comments", caseData.comments);
    record(written, "comments", "comments");
    if (written) {
      previousValues.set(comments, caseData.comments);
      values.set("Comments", caseData.comments);
    }
  }

  if (caseData.asa)
    selectCode(
      ASA_MAP[String(caseData.asa).toUpperCase()],
      "asa",
      `ASA ${caseData.asa}`,
    );
  if (anesthesia) {
    const start = result.errors.length;
    for (const technique of anesthesiaTechniques(anesthesia)) {
      const id = ANESTHESIA_MAP[technique];
      if (id && checkProcedure(id)) codes.set(id, technique);
      else fail(`Could not set ${technique} in ACGME`);
    }
    if (result.errors.length === start) result.filled.push("anesthesia");
  }

  const neuraxial = resolveNeuraxialBlockadeSiteSelections(caseData);
  fillBlockadeSiteSelections(
    NEURAXIAL_BLOCKADE_SITE_AREA,
    "neuraxialBlockadeSite",
    "neuraxial block site",
    neuraxial.selectedTypes,
    selectCode,
  );
  if (neuraxial.unmappedTokens.length)
    warn(
      `Could not map neuraxial block site for: ${neuraxial.unmappedTokens.join(", ")}`,
    );
  const peripheral = resolvePeripheralBlockadeSiteSelections(caseData);
  fillBlockadeSiteSelections(
    PERIPHERAL_NERVE_BLOCKADE_SITE_AREA,
    "peripheralBlock",
    "peripheral block site",
    peripheral.selectedTypes,
    selectCode,
  );
  if (peripheral.mappedToOther.length)
    warn(
      `Mapped peripheral block site to "${OTHER_PERIPHERAL_NERVE_BLOCKADE_SITE}" for: ${peripheral.mappedToOther.join(", ")}`,
    );

  for (const item of tokens(caseData.airway)) {
    const scope = LARYNGOSCOPY_MAP[item] ? "laryngoscopy" : "airway";
    selectCode(
      LARYNGOSCOPY_MAP[item] || AIRWAY_MAP[item],
      `${scope}:${item}`,
      item,
    );
  }
  const category = caseData.procedureCategory;
  if (category && category !== "Other (procedure cat)")
    selectCode(PROCEDURE_CAT_MAP[category], "procedureCategory", category);
  for (const item of vascular)
    selectCode(VASCULAR_MAP[item], `vascular:${item}`, item);
  for (const item of tokens(caseData.monitoring))
    selectCode(MONITORING_MAP[item], `monitoring:${item}`, item);
  for (const [key, map] of [
    ["difficultAirway", DIFFICULT_AIRWAY_MAP],
    ["lifeThreateningPathology", LIFE_THREATENING_PATHOLOGY_MAP],
  ]) {
    const value = caseData[key];
    if (value) selectCode(map[value], `${key}:${value}`, value, true);
  }

  if (result.errors.length) return result;
  const fill = { form, caseId, date, anesthesia, codes, values };
  const error = verifyFill(fill);
  if (error) return fail(error);
  result.success = true;
  result.fillId = crypto.randomUUID();
  lastFill = { ...fill, fillId: result.fillId };
  return result;
}

function tokens(value) {
  return (value || "")
    .split(";")
    .map((item) => item.trim())
    .filter(Boolean);
}

const FORM_ERRORS =
  ".field-validation-error, .validation-summary-errors, #clienterrors .alert-danger";
const SAVE_ERRORS = `${FORM_ERRORS}, .alert-danger`;

function visibleMessages(selector) {
  const messages = new Set();
  for (const el of document.querySelectorAll(selector)) {
    if (
      el.closest("[hidden], [aria-hidden=true]") ||
      !el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })
    )
      continue;
    // biome-ignore lint/performance/useDomNodeTextContent: Hidden child text must not confirm a save.
    const text = el.innerText.trim();
    if (text) messages.add(text);
  }
  return [...messages];
}

function getVisibleErrors() {
  return visibleMessages(FORM_ERRORS);
}

async function submitCase({ fillId, caseId, date, anesthesia }) {
  const refuse = (message) => ({ success: false, errors: [message] });
  if (caseSent) return refuse(ALREADY_SENT);
  const form = newCaseIdField()?.form;
  if (!form) return refuse(NEW_CASE_REQUIRED);
  if (
    !lastFill ||
    lastFill.form !== form ||
    lastFill.fillId !== fillId ||
    lastFill.caseId !== caseId ||
    !sameDay(lastFill.date, date) ||
    lastFill.anesthesia !== anesthesia
  ) {
    return refuse(
      "The ACGME form changed. Fill this case again before submitting.",
    );
  }
  const error = verifyFill(lastFill);
  if (error) return refuse(error);

  const submitBtn =
    form.querySelector("#submitButton") ||
    form.querySelector("#btnSave") ||
    form.querySelector('button[type="submit"], input[type="submit"]');
  if (!submitBtn) return refuse("Submit button not found.");
  if (
    submitBtn.form !== form ||
    submitBtn.type !== "submit" ||
    submitBtn.matches(":disabled, [aria-disabled=true]") ||
    (submitBtn.hasAttribute("formaction") &&
      !isInsertAction(submitBtn.getAttribute("formaction"))) ||
    (submitBtn.hasAttribute("formmethod") &&
      submitBtn.getAttribute("formmethod").toLowerCase() !== "post")
  ) {
    return refuse("The ACGME Submit button is not available.");
  }

  // Clear old errors so only new ones count. ACGME writes field errors into
  // the list inside its summary, so keep that list.
  for (const el of document.querySelectorAll(FORM_ERRORS)) {
    (el.querySelector("ul") ?? el).replaceChildren();
  }

  lastFill = null;
  caseSent = true;
  submitBtn.click();

  // An accepted case makes ACGME load another page, which ends this script. The
  // popup then asks that page for the result with "submitOutcome".
  for (let waited = 0; waited < 60000; waited += 250) {
    await new Promise((resolve) => setTimeout(resolve, 250));
    const errors = getVisibleErrors();
    if (errors.length > 0) {
      console.warn("Validation errors detected after submit:", errors);
      caseSent = false;
      return { success: false, errors };
    }
  }

  return {
    success: false,
    unconfirmed: true,
    errors: ["ACGME did not respond within a minute."],
  };
}

function isSaveConfirmation(text) {
  // A dismiss button and a separate heading can be part of the rendered text.
  const message = text
    .replace(/\s+/g, " ")
    .replace(/^×\s*|\s*×$/g, "")
    .replace(/^success[!:.]\s*/i, "");
  return (
    /^(?:successfully )?saved(?: successfully)?[.!]?$/i.test(message) ||
    /^(?:the |your )?case(?: log| entry)? (?:has been |was )?(?:successfully )?(?:saved|created|added|submitted|inserted|recorded)(?: successfully)?[.!]?$/i.test(
      message,
    )
  );
}

function hasSaveBanner() {
  return visibleMessages(".alert-success").some(isSaveConfirmation);
}

// ACGME hides its banner after three seconds. At document_end, remember a
// visible confirmation only for the fresh, empty field on this page.
let confirmedField = null;
function captureSaveBanner() {
  if (!hasSaveBanner() || visibleMessages(SAVE_ERRORS).length) return;
  const field = newCaseIdField();
  if (field && !field.value) confirmedField = field;
}

captureSaveBanner();
window.addEventListener("pagehide", () => {
  confirmedField = null;
});

// The page that follows a submit reports what happened to the case.
function submitOutcome(caseId) {
  if (caseSent) return { pending: true };
  const errors = visibleMessages(SAVE_ERRORS);
  const field = newCaseIdField();
  const confirmed =
    hasSaveBanner() || (field === confirmedField && field?.value === "");
  if (errors.length && !confirmed && field?.value === caseId)
    return { success: false, errors };
  // The form can be ready before the banner. Let the popup keep polling.
  if (!errors.length && field && (!field.value || field.value === caseId))
    return confirmed ? { success: true } : { pending: true };

  return {
    success: false,
    unconfirmed: true,
    errors: errors.length
      ? errors
      : ["The page does not match the submitted case."],
  };
}

if (import.meta.env.MODE === "test") {
  globalThis.__CONTENT_TEST_API__ = {
    getFieldId,
    setSelectValue,
    setInputValue,
    checkProcedure,
    checkRadioProcedure,
    uncheckAllProcedures,
    findAttendingId,
    getAttendingOptions,
    fillCase,
    captureSaveBanner,
    submitCase,
    submitOutcome,
    getVisibleErrors,
    handleMessage,
    resetCaseSentForTests: () => {
      confirmedField = null;
      caseSent = false;
      lastFill = null;
    },
  };
}

// Handles messages from the popup. Returning true keeps the message channel
// open so sendResponse can be called asynchronously.
function handleMessage(message, _sender, sendResponse) {
  if (message.action === "fillCase") {
    try {
      const result = fillCase(message.data);
      sendResponse({ success: true, result });
    } catch (error) {
      console.error("Error filling case:", error);
      sendResponse({ success: false, errors: [error.message] });
    }
    return true;
  }

  if (message.action === "submitCase") {
    submitCase(message)
      .then((result) => sendResponse(result))
      .catch((error) => {
        console.error("Error submitting case:", error);
        sendResponse({
          success: false,
          unconfirmed: caseSent,
          errors: [error.message],
        });
      });
    return true;
  }

  if (message.action === "submitOutcome") {
    sendResponse(submitOutcome(message.caseId));
    return true;
  }

  if (message.action === "getAttendingOptions") {
    try {
      const options = getAttendingOptions();
      sendResponse({ success: true, options });
    } catch (error) {
      console.error("Error getting attending options:", error);
      sendResponse({ success: false, errors: [error.message] });
    }
    return true;
  }

  return false; // Not our message
}

chrome.runtime.onMessage.addListener(handleMessage);

console.log("ACGME Case Submitter content script loaded.");
