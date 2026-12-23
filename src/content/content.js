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

function anesthesiaSelectionError(anesthesia) {
  const techniques = anesthesiaTechniques(anesthesia);
  if (!techniques.includes("Epidural")) return null;
  for (const technique of ["GA", "Spinal", "Epidural"]) {
    const input = document.getElementById(ANESTHESIA_MAP[technique]);
    if (techniques.includes(technique)) {
      if (!input?.checked || input.matches(":disabled"))
        return `${anesthesia} requires ${technique}. Check the anesthesia selections in ACGME before submitting.`;
    } else if (input?.checked) {
      return `Unexpected ${technique} selection for ${anesthesia}. Check ACGME before submitting.`;
    }
  }
  if (document.getElementById("156646")?.checked)
    return "Clear the separate CSE checkbox in ACGME before submitting.";
  return null;
}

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
  if (!select) {
    console.warn("Select not found:", selectId);
    return false;
  }

  // Assigning an unknown value would blank the select.
  if (![...select.options].some((option) => option.value === value)) {
    return false;
  }
  select.value = value;
  select.dispatchEvent(new Event("change", { bubbles: true }));
  return true;
}

function setInputValue(inputId, value) {
  const input = document.getElementById(inputId);
  if (!input) {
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
  if (!input) {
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
  if (!radio) {
    console.warn("Radio button not found:", `CaseTypes_${codeId}`);
    return false;
  }
  if (!radio.checked) {
    radio.click();
  }
  return radio.checked;
}

function uncheckAllProcedures() {
  document.querySelectorAll(".cbprocedureid:checked").forEach((cb) => {
    cb.click();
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

function checkBlockadeSite(
  areaLabel,
  typeLabel,
  optionsByType = null,
  warningLabel = "blockade site",
  shouldWarn = true,
) {
  const targetType = normalizeBlockadeSiteText(typeLabel);
  const option =
    optionsByType?.get(targetType) ||
    getBlockadeSiteOptionsByType(areaLabel).get(targetType);

  if (!option) {
    if (shouldWarn) {
      console.warn(`${warningLabel} checkbox not found:`, typeLabel);
    }
    return false;
  }

  if (!option.checked) {
    option.click();
  }

  return option.checked;
}

function fillBlockadeSiteSelections({
  areaLabel,
  warningLabel,
  fieldKey,
  selectedTypes,
  result,
  shouldWarn,
}) {
  if (selectedTypes.length === 0) {
    return [];
  }

  const optionsByType = getBlockadeSiteOptionsByType(areaLabel);
  const unmatched = [];
  const filledTypes = new Set();

  for (const typeLabel of selectedTypes) {
    if (filledTypes.has(typeLabel)) {
      continue;
    }

    if (
      checkBlockadeSite(
        areaLabel,
        typeLabel,
        optionsByType,
        warningLabel,
        shouldWarn,
      )
    ) {
      filledTypes.add(typeLabel);
      result.filled.push(`${fieldKey}:${typeLabel}`);
    } else {
      unmatched.push(typeLabel);
    }
  }

  if (unmatched.length > 0 && shouldWarn) {
    result.warnings.push(
      `Could not check ${warningLabel} for: ${unmatched.join(", ")}`,
    );
  }

  return unmatched;
}

// Split "Last, First Middle". Accents, punctuation and spaces inside the last
// name do not count, so "O'Connor-Bailey" is the same as "OConnor Bailey".
function parseName(text) {
  const plain = text
    .normalize("NFD")
    .replace(/[^\p{L}\p{N}\s.,]/gu, "")
    .toLowerCase()
    .trim();
  const lastEnd = plain.search(plain.includes(",") ? "," : /\s|$/);
  const [first = "", middle = ""] = plain
    .slice(lastEnd)
    .split(/[\s.,]+/)
    .filter(Boolean);
  return {
    full: plain.replace(/[\s.,]/g, ""),
    last: plain.slice(0, lastEnd).replace(/[\s.]/g, ""),
    first,
    middle,
  };
}

// Attending lookup by last name and first name or initial
function findAttendingId(name, returnAllMatches = false) {
  const select = document.getElementById("Attendings");
  if (!select) {
    return returnAllMatches ? [] : null;
  }

  const {
    full,
    last: lastName,
    first: firstName,
    middle: middleName,
  } = parseName(name);
  const matches = [];
  let exactMatchCount = 0;

  // Helper to check if a name part could be an initial for another
  const isInitialFor = (initial, fullName) => {
    if (!initial || !fullName) {
      return false;
    }
    return fullName.startsWith(initial.charAt(0));
  };

  for (const opt of select.options) {
    if (!opt.value || opt.value === "") {
      continue;
    }
    const {
      full: optFull,
      last: optLastName,
      first: optFirstName,
      middle: optMiddleName,
    } = parseName(opt.text);

    // Exact match, apart from punctuation
    if (optFull === full) {
      matches.push({ value: opt.value, text: opt.text, matchType: "exact" });
      exactMatchCount += 1;
      if (!returnAllMatches && exactMatchCount > 1) {
        return null;
      }
      continue;
    }

    // Check for last name + first name match (with middle name/initial flexibility)
    if (lastName && firstName && optLastName === lastName) {
      // First name exact match
      const firstNameMatch = optFirstName === firstName;

      // Check middle name scenarios
      let middleNameMatch = false;
      if (!middleName && !optMiddleName) {
        // Neither has middle name
        middleNameMatch = true;
      } else if (middleName && optMiddleName) {
        // Both have middle names - check if one is initial of other
        if (middleName === optMiddleName) {
          middleNameMatch = true;
        } else if (
          isInitialFor(middleName, optMiddleName) ||
          isInitialFor(optMiddleName, middleName)
        ) {
          middleNameMatch = true;
        }
      } else if (middleName && !optMiddleName) {
        // Input has middle name but option doesn't - still match
        middleNameMatch = true;
      } else if (!middleName && optMiddleName) {
        // Option has middle name but input doesn't - still match
        middleNameMatch = true;
      }

      // Check if first name could be initial match
      let firstInitialMatch = false;
      if (
        !firstNameMatch &&
        (isInitialFor(firstName, optFirstName) ||
          isInitialFor(optFirstName, firstName))
      ) {
        firstInitialMatch = true;
      }

      if ((firstNameMatch || firstInitialMatch) && middleNameMatch) {
        matches.push({
          value: opt.value,
          text: opt.text,
          matchType: firstNameMatch ? "name-match" : "initial-match",
        });
      }
    }
  }

  if (returnAllMatches) {
    return matches;
  }

  // Use the closest kind of match, but only when one attending fits it. A
  // looser match must not decide between people who fit a closer one.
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

function pageError() {
  if (caseSent) return ALREADY_SENT;
  const form = document.getElementById(getFieldId("caseId"))?.form;
  const action = form?.getAttribute("action");
  if (action && !/\/caseentry\/insert\b/i.test(action))
    return "This ACGME page edits an existing case. Open a new case form, then try again.";
  return null;
}

function fillCase(caseData) {
  const shouldWarn = caseData.showWarnings !== false;

  const result = {
    success: true,
    filled: [],
    warnings: [],
    errors: [],
  };

  const error = pageError();
  if (error) return { ...result, success: false, errors: [error] };

  const warn = (text) => {
    if (shouldWarn) result.warnings.push(text);
  };
  const record = (selected, field, label) => {
    if (selected) result.filled.push(field);
    else warn(`Could not set ${label} in ACGME`);
  };

  // Clear previous selections
  uncheckAllProcedures();

  // Set Case ID
  const caseIdField = getFieldId("caseId");
  if (caseData.caseId) {
    record(
      setInputValue(caseIdField, caseData.caseId),
      "caseId",
      "the case ID",
    );
  }

  // Set Date
  const dateField = getFieldId("date");
  if (caseData.date) {
    record(setInputValue(dateField, caseData.date), "date", "the date");
  }

  // Set Institution
  if (caseData.institution) {
    const instId =
      INSTITUTION_MAP[caseData.institution] || caseData.institution;
    record(
      setSelectValue("Institutions", instId),
      "institution",
      `institution ${caseData.institution}`,
    );
  }

  // Set Attending with improved lookup
  let attendingSet = false;
  if (caseData.attending) {
    const attId = findAttendingId(caseData.attending);
    if (attId && setSelectValue("Attendings", attId)) {
      result.filled.push("attending");
      attendingSet = true;
      const match = findAttendingId(caseData.attending, true).find(
        ({ value }) => value === attId,
      );
      if (match.matchType === "initial-match") {
        const { text } =
          document.getElementById("Attendings").selectedOptions[0];
        warn(`Attending "${caseData.attending}" matched to "${text}"`);
      }
    }
  }

  // Use default attending if not set
  if (!attendingSet && caseData.defaultAttending) {
    const attId = findAttendingId(caseData.defaultAttending);
    if (attId) {
      if (setSelectValue("Attendings", attId)) {
        result.filled.push("attending");
        warn(
          `No single match for attending "${caseData.attending || "(none)"}", used default ${caseData.defaultAttending}`,
        );
        attendingSet = true;
      }
    }
  }

  // Fall back to FACULTY, FACULTY if still not set
  if (!attendingSet) {
    const facultyId = findAttendingId("FACULTY, FACULTY");
    if (facultyId) {
      if (setSelectValue("Attendings", facultyId)) {
        result.filled.push("attending");
        warn(
          `No single match for attending "${caseData.attending || "(none)"}", used FACULTY, FACULTY`,
        );
      }
    } else {
      // Do not leave the previous case's attending selected.
      setSelectValue("Attendings", "");
      warn("Could not set attending - no matching option found");
    }
  }

  // Set Patient Age
  const age = document.getElementById("PatientTypes");
  const ageId = AGE_MAP[caseData.ageCategory?.charAt(0).toLowerCase()];
  if (ageId && setSelectValue("PatientTypes", ageId)) {
    previousValues.set(age, ageId);
    result.filled.push("age");
  } else {
    clearPreviousValue(age);
    warn(
      `Age not set. ACGME has "${age?.selectedOptions[0]?.text.trim() || "none"}"`,
    );
  }

  // Set Comments
  const commentsArea = document.getElementById("Comments");
  if (caseData.comments === "") {
    clearPreviousValue(commentsArea);
  } else if (caseData.comments) {
    const commentsContainer = document.getElementById("commentsContainer");
    if (commentsContainer && !commentsContainer.classList.contains("show")) {
      commentsContainer.classList.add("show");
    }
    if (commentsArea) {
      commentsArea.value = caseData.comments;
      previousValues.set(commentsArea, caseData.comments);
      result.filled.push("comments");
    }
  }

  // Set ASA Status
  if (caseData.asa) {
    const asaCode = ASA_MAP[caseData.asa.toString().toUpperCase()];
    if (asaCode) {
      console.log("Checking ASA:", caseData.asa, "-> code", asaCode);
      record(checkProcedure(asaCode), "asa", `ASA ${caseData.asa}`);
    }
  }

  // Set Anesthesia Type
  if (caseData.anesthesia) {
    const techniques = anesthesiaTechniques(caseData.anesthesia);
    const selected = techniques.map((technique) => {
      const code = ANESTHESIA_MAP[technique];
      return code && checkProcedure(code);
    });
    const error = anesthesiaSelectionError(caseData.anesthesia);
    if (error) {
      result.success = false;
      result.errors.push(error);
    } else {
      record(selected.every(Boolean), "anesthesia", caseData.anesthesia);
    }
  }

  const neuraxialBlockadeSelection =
    resolveNeuraxialBlockadeSiteSelections(caseData);
  fillBlockadeSiteSelections({
    areaLabel: NEURAXIAL_BLOCKADE_SITE_AREA,
    warningLabel: "neuraxial block site",
    fieldKey: "neuraxialBlockadeSite",
    selectedTypes: neuraxialBlockadeSelection.selectedTypes,
    result,
    shouldWarn,
  });
  if (neuraxialBlockadeSelection.unmappedTokens.length > 0) {
    warn(
      `Could not map neuraxial block site for: ${neuraxialBlockadeSelection.unmappedTokens.join(", ")}`,
    );
  }

  const peripheralBlockadeSelection =
    resolvePeripheralBlockadeSiteSelections(caseData);
  fillBlockadeSiteSelections({
    areaLabel: PERIPHERAL_NERVE_BLOCKADE_SITE_AREA,
    warningLabel: "peripheral block site",
    fieldKey: "peripheralBlock",
    selectedTypes: peripheralBlockadeSelection.selectedTypes,
    result,
    shouldWarn,
  });
  if (peripheralBlockadeSelection.mappedToOther.length > 0) {
    warn(
      `Mapped peripheral block site to "${OTHER_PERIPHERAL_NERVE_BLOCKADE_SITE}" for: ${peripheralBlockadeSelection.mappedToOther.join(", ")}`,
    );
  }

  // Set Airway Management (semicolon-separated from Python tool)
  if (caseData.airway) {
    caseData.airway.split(";").forEach((item) => {
      item = item.trim();
      if (!item) {
        return;
      }

      // Check airway device
      if (AIRWAY_MAP[item]) {
        console.log(
          "Checking Airway device:",
          item,
          "-> code",
          AIRWAY_MAP[item],
        );
        record(checkProcedure(AIRWAY_MAP[item]), `airway:${item}`, item);
      }

      // Check laryngoscopy type
      if (LARYNGOSCOPY_MAP[item]) {
        console.log(
          "Checking Laryngoscopy:",
          item,
          "-> code",
          LARYNGOSCOPY_MAP[item],
        );
        record(
          checkProcedure(LARYNGOSCOPY_MAP[item]),
          `laryngoscopy:${item}`,
          item,
        );
      }
    });
  }

  // Set Procedure Category
  const procCat = caseData.procedureCategory;
  if (procCat && procCat !== "Other (procedure cat)") {
    const code = PROCEDURE_CAT_MAP[procCat];
    if (code) {
      console.log("Checking Procedure Cat:", procCat, "-> code", code);
      record(checkProcedure(code), "procedureCategory", procCat);
    }
  }

  // Set Vascular Access
  if (caseData.vascularAccess) {
    caseData.vascularAccess.split(";").forEach((item) => {
      item = item.trim();
      if (item && VASCULAR_MAP[item]) {
        console.log("Checking Vascular:", item, "-> code", VASCULAR_MAP[item]);
        record(checkProcedure(VASCULAR_MAP[item]), `vascular:${item}`, item);
      }
    });
  }

  // Set Monitoring
  if (caseData.monitoring) {
    caseData.monitoring.split(";").forEach((item) => {
      item = item.trim();
      if (!item) {
        return;
      }

      if (MONITORING_MAP[item]) {
        console.log(
          "Checking Monitoring:",
          item,
          "-> code",
          MONITORING_MAP[item],
        );
        record(
          checkProcedure(MONITORING_MAP[item]),
          `monitoring:${item}`,
          item,
        );
      }
    });
  }

  // Set Difficult Airway Management
  if (caseData.difficultAirway) {
    const code = DIFFICULT_AIRWAY_MAP[caseData.difficultAirway];
    if (code) {
      console.log(
        "Checking Difficult Airway:",
        caseData.difficultAirway,
        "-> code",
        code,
      );
      record(
        checkRadioProcedure(code),
        `difficultAirway:${caseData.difficultAirway}`,
        `difficult airway ${caseData.difficultAirway}`,
      );
    }
  }

  // Set Life-Threatening Pathology
  const pathologyToCheck = caseData.lifeThreateningPathology;
  if (pathologyToCheck) {
    const code = LIFE_THREATENING_PATHOLOGY_MAP[pathologyToCheck];
    if (code) {
      console.log(
        "Checking Life-Threatening Pathology:",
        pathologyToCheck,
        "-> code",
        code,
      );
      record(
        checkRadioProcedure(code),
        `lifeThreateningPathology:${pathologyToCheck}`,
        `life-threatening pathology ${pathologyToCheck}`,
      );
    }
  }

  console.log("Case fill complete:", result);
  return result;
}

const FORM_ERRORS =
  ".field-validation-error, .validation-summary-errors, #clienterrors .alert-danger";

function getVisibleErrors(selector = FORM_ERRORS) {
  // jQuery unobtrusive validation field errors and summary, plus Bootstrap
  // danger alerts added by appendAlert() (used for "At least 1 selection is
  // required" and other client-side errors on this form).
  const errors = [];
  for (const el of document.querySelectorAll(selector)) {
    const text = el.textContent.trim();
    if (text && el.offsetParent !== null) {
      errors.push(text);
    }
  }
  return [...new Set(errors)];
}

async function submitCase(anesthesia, caseId) {
  const blocked = pageError();
  if (blocked) return { success: false, errors: [blocked] };
  if (
    caseId &&
    document.getElementById(getFieldId("caseId"))?.value !== caseId
  ) {
    return {
      success: false,
      errors: [
        "The case ID in ACGME changed. Review the case before submitting.",
      ],
    };
  }
  const error = anesthesiaSelectionError(anesthesia);
  if (error) return { success: false, errors: [error] };
  // Primary selector matches the actual ACGME submit button id; fallbacks
  // are kept in case the page structure changes.
  const submitBtn =
    document.getElementById("submitButton") ||
    document.getElementById("btnSave") ||
    document.querySelector('button[type="submit"]') ||
    document.querySelector('input[type="submit"]') ||
    document.querySelector(".btn-save") ||
    document.querySelector('[onclick*="Save"]') ||
    document.querySelector('[onclick*="save"]');

  if (!submitBtn) {
    console.error("Submit button not found");
    console.log("Available buttons:", document.querySelectorAll("button"));
    return { success: false, errors: ["Submit button not found."] };
  }

  if (submitBtn.disabled) {
    return {
      success: false,
      errors: ["The ACGME Submit button is not available."],
    };
  }

  // Clear old errors so only new ones count. ACGME writes field errors into
  // the list inside its summary, so keep that list.
  for (const el of document.querySelectorAll(FORM_ERRORS)) {
    (el.querySelector("ul") ?? el).replaceChildren();
  }

  console.log("Found submit button:", submitBtn);
  caseSent = true;
  submitBtn.click();
  console.log("Submit button clicked");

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

// The page that follows a submit reports what happened to the case.
function submitOutcome(caseId) {
  if (caseSent) return { pending: true };
  if (document.querySelector(".alert-success")) return { success: true };

  const field = document.getElementById(getFieldId("caseId"));
  const errors = getVisibleErrors(`${FORM_ERRORS}, .alert-danger`);
  if (field?.value === caseId && errors.length)
    return { success: false, errors };
  if (field && field.value !== caseId && !errors.length)
    return {
      success: true,
      warnings: ["ACGME opened a new form without confirming the save"],
    };
  return {
    success: false,
    unconfirmed: true,
    errors: errors.length
      ? errors
      : ["ACGME did not show whether it saved the case."],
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
    submitCase,
    submitOutcome,
    getVisibleErrors,
    handleMessage,
    resetCaseSentForTests: () => {
      caseSent = false;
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
    submitCase(message.anesthesia, message.caseId)
      .then((result) => sendResponse(result))
      .catch((error) => {
        console.error("Error submitting case:", error);
        sendResponse({ success: false, errors: [error.message] });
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
