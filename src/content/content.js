// ACGME Case Entry Form Filler
// Maps standardized output from Python case-parser to ACGME form codes

import fuzzysort from "fuzzysort";
import {
  NEURAXIAL_BLOCKADE_SITE_AREA,
  normalizeBlockadeSiteText,
  OTHER_PERIPHERAL_NERVE_BLOCKADE_SITE,
  PERIPHERAL_NERVE_BLOCKADE_SITE_AREA,
  resolveNeuraxialBlockadeSiteSelections,
  resolvePeripheralBlockadeSiteSelections,
} from "../shared/blockade-sites.js";
import { getRecentCases, selectedResidentIds } from "./submission.js";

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
  CSE: "156646",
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
  if (
    !select ||
    select.disabled ||
    ![...select.options].some((option) => option.value === String(value))
  ) {
    console.warn("Select or option not found:", selectId);
    return false;
  }

  select.value = value;
  select.dispatchEvent(new Event("change", { bubbles: true }));
  return true;
}

function sameInputValue(inputId, actual, expected) {
  if (actual === expected) return true;
  if (inputId !== getFieldId("date")) return false;
  const normalize = (value) => value?.replace(/\b0+(\d)/g, "$1");
  return normalize(actual) === normalize(expected);
}

function setInputValue(inputId, value) {
  const input = document.getElementById(inputId);
  if (!input || input.disabled || input.readOnly) {
    console.warn("Input not found or not editable:", inputId);
    return false;
  }
  const expected = String(value);
  input.value = expected;
  input.dispatchEvent(new Event("input", { bubbles: true }));
  input.dispatchEvent(new Event("change", { bubbles: true }));
  return sameInputValue(inputId, input.value, expected);
}

function checkProcedure(codeId) {
  const input = document.getElementById(String(codeId));
  if (!input || input.disabled) {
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
  if (!radio || radio.disabled) {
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
  return !document.querySelector(".cbprocedureid:checked");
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

  if (!option || option.disabled) {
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

// Use fuzzysort for fuzzy matching (vendored in bundle).
// Scores are 0 (worst) to 1 (exact match). fuzzysort already discards names
// whose characters do not all appear in order, so these gates only have to
// reject weak and ambiguous matches.
const MIN_FUZZY_SCORE = 0.35;
const MIN_FUZZY_MARGIN = 0.15;

function normalizeAttending(text) {
  return text.toLowerCase().replace(/[.,]/g, " ").replace(/\s+/g, " ").trim();
}

// Attending lookup with high-confidence matching only
function findAttendingId(name, returnAllMatches = false) {
  const select = document.getElementById("Attendings");
  if (!select) {
    return returnAllMatches ? [] : null;
  }

  const nameNormalized = normalizeAttending(name);
  const matches = [];
  let exactMatchCount = 0;

  // Extract name parts (expecting "Last, First Middle" but tolerant of spacing)
  const nameParts = nameNormalized.split(/\s+/).filter(Boolean);
  const lastName = nameParts[0] || "";
  const firstName = nameParts[1] || "";
  const middleName = nameParts[2] || "";

  // Helper to check if a name part could be an initial for another
  const isInitialFor = (initial, fullName) => {
    if (!initial || !fullName) {
      return false;
    }
    return initial.length === 1 && fullName.startsWith(initial);
  };

  for (const opt of select.options) {
    if (!opt.value || opt.value === "") {
      continue;
    }
    const optText = opt.text;
    const optNormalized = normalizeAttending(optText);
    const optParts = optNormalized.split(/\s+/).filter(Boolean);
    const optLastName = optParts[0] || "";
    const optFirstName = optParts[1] || "";
    const optMiddleName = optParts[2] || "";

    // Exact match (normalized)
    if (optNormalized === nameNormalized) {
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

  // Prioritize exact matches, then name matches, then initial matches
  const exactMatches = matches.filter((m) => m.matchType === "exact");
  if (exactMatches.length === 1) {
    return exactMatches[0].value;
  }

  const nameMatches = matches.filter((m) => m.matchType === "name-match");
  if (nameMatches.length === 1) {
    return nameMatches[0].value;
  }

  const initialMatches = matches.filter((m) => m.matchType === "initial-match");
  if (initialMatches.length === 1) {
    return initialMatches[0].value;
  }

  // Fallback: Try fuzzy matching. Match against the normalized option text so
  // punctuation differences ("SMITH, JOHN" vs "smith john") do not cost score.
  const options = Array.from(select.options)
    .filter((opt) => opt.value && opt.value !== "")
    .filter((opt) => {
      const [candidateLast, candidateFirst, candidateMiddle] =
        normalizeAttending(opt.text).split(" ");
      if (candidateLast !== lastName) return true;
      if (
        firstName.length > 1 &&
        candidateFirst?.length > 1 &&
        firstName !== candidateFirst
      )
        return false;
      return !(
        middleName.length > 1 &&
        candidateMiddle?.length > 1 &&
        middleName !== candidateMiddle
      );
    })
    .map((opt) => ({
      value: opt.value,
      text: opt.text,
      normalized: normalizeAttending(opt.text),
    }));

  if (options.length === 0) {
    return null;
  }

  // fuzzysort scores run 0 (worst) to 1 (exact). Search below the accept
  // threshold so a near-tie runner-up is still visible to the margin check.
  const results = fuzzysort.go(nameNormalized, options, {
    key: "normalized",
    threshold: MIN_FUZZY_SCORE - MIN_FUZZY_MARGIN,
    limit: 5, // Only consider top 5 matches
  });

  if (results.length === 0) {
    return null;
  }

  const topMatch = results[0];

  if (topMatch.score < MIN_FUZZY_SCORE) {
    return null;
  }

  // Refuse to guess when the runner-up is nearly as good a match
  if (
    results.length > 1 &&
    topMatch.score - results[1].score < MIN_FUZZY_MARGIN
  ) {
    return null;
  }

  console.log(
    `Fuzzy match found: "${name}" -> "${topMatch.obj.text}" (${(topMatch.score * 100).toFixed(1)}%)`,
  );
  return topMatch.obj.value;
}

function getAttendingOptions(suggestionsOnly = false) {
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
  if (!suggestionsOnly) return options;
  // The case window stores a name, so it cannot distinguish duplicate names.
  const unique = new Map();
  for (const option of options) {
    const key = normalizeAttending(option.text);
    if (!key || key === "faculty faculty") continue;
    unique.set(key, unique.has(key) ? null : option);
  }
  return [...unique.values()].filter(Boolean);
}

const NEW_CASE_REQUIRED =
  "Open a new ACGME case entry form in the connected tab, then try again.";

function isNewCaseForm() {
  if (!/^\/ads\/CaseLogs\/CaseEntry\/(New|Insert)\/?$/i.test(location.pathname))
    return false;
  const form = document.getElementById(getFieldId("caseId"))?.form;
  if (form?.method.toLowerCase() !== "post") return false;
  const action = new URL(form.action, location.href);
  return (
    action.origin === location.origin &&
    action.pathname.toLowerCase() === "/ads/caselogs/caseentry/insert"
  );
}

function fillCase(caseData) {
  // Check the actual form action again here: the tab can navigate after readiness.
  if (!isNewCaseForm())
    return {
      success: false,
      filled: [],
      warnings: [],
      errors: [NEW_CASE_REQUIRED],
    };
  const shouldWarn = caseData.showWarnings !== false;

  const result = {
    success: true,
    filled: [],
    warnings: [],
    errors: [],
  };

  // Clear every case-specific field, including radios that cannot be toggled off by click.
  if (!uncheckAllProcedures()) {
    return {
      ...result,
      success: false,
      errors: [
        "Could not clear a previous selection. Open a fresh ACGME case entry form.",
      ],
    };
  }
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
  for (const id of [getFieldId("caseId"), getFieldId("date"), "Comments"]) {
    const input = id && document.getElementById(id);
    if (input && !setInputValue(id, "") && input.value)
      result.errors.push(`Could not clear previous value: ${id}`);
  }
  for (const id of ["Attendings", "PatientTypes"]) {
    const select = document.getElementById(id);
    if (select) {
      select.value = "";
      select.dispatchEvent(new Event("change", { bubbles: true }));
    }
  }

  // Set Case ID
  const caseIdField = getFieldId("caseId");
  if (caseIdField && caseData.caseId) {
    if (setInputValue(caseIdField, caseData.caseId)) {
      result.filled.push("caseId");
    }
  }

  // Set Date
  const dateField = getFieldId("date");
  if (dateField && caseData.date) {
    if (setInputValue(dateField, caseData.date)) {
      result.filled.push("date");
    }
  }

  // Set Institution
  if (caseData.institution) {
    const instId =
      INSTITUTION_MAP[caseData.institution] || caseData.institution;
    if (setSelectValue("Institutions", instId)) {
      result.filled.push("institution");
    }
  }

  // Set Attending with improved lookup
  let attendingSet = false;
  let attendingAmbiguous = false;
  if (caseData.attending) {
    const matches = findAttendingId(caseData.attending, true);
    const exact = matches.filter((match) => match.matchType === "exact");
    if (exact.length > 1) {
      attendingAmbiguous = true;
      result.errors.push(
        `Attending "${caseData.attending}" matches more than one person.`,
      );
    } else if (
      exact.length === 1 &&
      setSelectValue("Attendings", exact[0].value)
    ) {
      result.filled.push("attending");
      attendingSet = true;
    } else if (exact.length === 0) {
      const nonExact = matches.filter((match) => match.matchType !== "exact");
      if (
        nonExact.length === 1 &&
        setSelectValue("Attendings", nonExact[0].value)
      ) {
        result.filled.push("attending");
        if (shouldWarn) {
          result.warnings.push(
            `Attending "${caseData.attending}" not found exactly, used "${nonExact[0].text}"`,
          );
        }
        attendingSet = true;
      } else {
        const attId = findAttendingId(caseData.attending);
        if (attId && setSelectValue("Attendings", attId)) {
          result.filled.push("attending");
          attendingSet = true;
        }
      }
    }
  }

  // Use default attending if not set
  if (!attendingSet && !attendingAmbiguous && caseData.defaultAttending) {
    const attId = findAttendingId(caseData.defaultAttending);
    if (attId) {
      if (setSelectValue("Attendings", attId)) {
        result.filled.push("attending");
        if (shouldWarn) {
          result.warnings.push(
            `Used default attending: ${caseData.defaultAttending}`,
          );
        }
        attendingSet = true;
      }
    }
  }

  // FACULTY is visible for review, but it is not the requested attending.
  if (!attendingSet && !attendingAmbiguous) {
    const facultyId = findAttendingId("FACULTY, FACULTY");
    if (facultyId && setSelectValue("Attendings", facultyId)) {
      if (shouldWarn) {
        result.warnings.push(
          `Attending "${caseData.attending || "(none)"}" not found, used FACULTY, FACULTY`,
        );
      }
      result.errors.push(
        `Attending "${caseData.attending || "(none)"}" was not matched. FACULTY, FACULTY was selected and the case was not submitted.`,
      );
    } else if (shouldWarn) {
      result.warnings.push(
        "Could not set attending - no matching option found",
      );
    }
  }

  // Set Patient Age
  if (caseData.ageCategory) {
    const ageKey = caseData.ageCategory.charAt(0).toLowerCase();
    const ageId = AGE_MAP[ageKey];
    if (ageId) {
      if (setSelectValue("PatientTypes", ageId)) {
        result.filled.push("age");
      }
    }
  }

  // Set Comments
  if (caseData.comments) {
    const commentsContainer = document.getElementById("commentsContainer");
    if (commentsContainer && !commentsContainer.classList.contains("show")) {
      commentsContainer.classList.add("show");
    }
    if (setInputValue("Comments", caseData.comments)) {
      result.filled.push("comments");
    }
  }

  // Set ASA Status
  if (caseData.asa) {
    const asaCode = ASA_MAP[caseData.asa.toString().toUpperCase()];
    if (asaCode) {
      console.log("Checking ASA:", caseData.asa, "-> code", asaCode);
      if (checkProcedure(asaCode)) {
        result.filled.push("asa");
      }
    }
  }

  // Set Anesthesia Type
  if (caseData.anesthesia) {
    const code = ANESTHESIA_MAP[caseData.anesthesia];
    if (code) {
      console.log("Checking Anesthesia:", caseData.anesthesia, "-> code", code);
      if (checkProcedure(code)) {
        result.filled.push("anesthesia");
      }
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
  if (neuraxialBlockadeSelection.unmappedTokens.length > 0 && shouldWarn) {
    result.warnings.push(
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
  if (peripheralBlockadeSelection.mappedToOther.length > 0 && shouldWarn) {
    result.warnings.push(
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
        if (checkProcedure(AIRWAY_MAP[item])) {
          result.filled.push(`airway:${item}`);
        }
      }

      // Check laryngoscopy type
      if (LARYNGOSCOPY_MAP[item]) {
        console.log(
          "Checking Laryngoscopy:",
          item,
          "-> code",
          LARYNGOSCOPY_MAP[item],
        );
        if (checkProcedure(LARYNGOSCOPY_MAP[item])) {
          result.filled.push(`laryngoscopy:${item}`);
        }
      }
    });
  }

  // Set Procedure Category
  const procCat = caseData.procedureCategory;
  if (procCat && procCat !== "Other (procedure cat)") {
    const code = PROCEDURE_CAT_MAP[procCat];
    if (code) {
      console.log("Checking Procedure Cat:", procCat, "-> code", code);
      if (checkProcedure(code)) {
        result.filled.push("procedureCategory");
      }
    }
  }

  // Determine if cardiac case for auto-checks
  const isCardiac =
    procCat === "Cardiac with CPB" || procCat === "Cardiac without CPB";

  // Check if cardiac auto-fill is enabled (default true for backwards compatibility)
  const cardiacAutoFill = caseData.cardiacAutoFill !== false;

  // For cardiac cases, optionally auto-check standard monitoring/access
  if (isCardiac && cardiacAutoFill) {
    console.log(
      "Cardiac case - auto-checking TEE, arterial, central, ultrasound, PA catheter",
    );

    // Only add items not already in the data
    const existingVascular = (caseData.vascularAccess || "").toLowerCase();
    const existingMonitoring = (caseData.monitoring || "").toLowerCase();

    // Each entry is skipped when the case data already specifies it
    const cardiacDefaults = [
      ["cardiac:TEE", MONITORING_MAP.TEE, !existingMonitoring.includes("tee")],
      [
        "cardiac:Arterial",
        VASCULAR_MAP["Arterial Catheter"],
        !existingVascular.includes("arterial"),
      ],
      [
        "cardiac:Central",
        VASCULAR_MAP["Central Venous Catheter"],
        !existingVascular.includes("central"),
      ],
      [
        "cardiac:Ultrasound",
        VASCULAR_MAP["Ultrasound Guided"],
        !existingVascular.includes("ultrasound"),
      ],
      [
        "cardiac:PA",
        VASCULAR_MAP["PA Catheter"],
        !existingVascular.includes("pa catheter") &&
          !existingVascular.includes("pulmonary artery"),
      ],
    ];

    for (const [fieldKey, code, shouldCheck] of cardiacDefaults) {
      if (shouldCheck && checkProcedure(code)) {
        result.filled.push(fieldKey);
      }
    }
  }

  // Intrathoracic cases: default to DLT only when no airway device was imported.
  const isThoracic = procCat === "Intrathoracic non-cardiac";
  if (isThoracic && !(caseData.airway || "").trim()) {
    if (checkProcedure(AIRWAY_MAP.DLT)) {
      result.filled.push("thoracic:DLT");
    }
  }

  // Always check vascular access from data (for both cardiac and non-cardiac)
  if (caseData.vascularAccess) {
    caseData.vascularAccess.split(";").forEach((item) => {
      item = item.trim();
      if (item && VASCULAR_MAP[item]) {
        console.log("Checking Vascular:", item, "-> code", VASCULAR_MAP[item]);
        if (checkProcedure(VASCULAR_MAP[item])) {
          result.filled.push(`vascular:${item}`);
        }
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
        if (checkProcedure(MONITORING_MAP[item])) {
          result.filled.push(`monitoring:${item}`);
        }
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
      if (checkRadioProcedure(code)) {
        result.filled.push(`difficultAirway:${caseData.difficultAirway}`);
      }
    }
  }

  // Set Life-Threatening Pathology
  // Auto-check Non-Trauma for 5E cases if setting enabled
  const isFiveE =
    caseData.asa && caseData.asa.toString().toUpperCase() === "5E";
  let pathologyToCheck = caseData.lifeThreateningPathology;

  if (
    caseData.auto5EPathology !== false &&
    isFiveE &&
    !Object.hasOwn(caseData, "lifeThreateningPathology")
  ) {
    pathologyToCheck = "Non-Trauma";
    if (shouldWarn) {
      result.warnings.push(
        "Automatically checked Non-Trauma Life-Threatening Pathology for 5E case",
      );
    }
  }

  if (pathologyToCheck) {
    const code = LIFE_THREATENING_PATHOLOGY_MAP[pathologyToCheck];
    if (code) {
      console.log(
        "Checking Life-Threatening Pathology:",
        pathologyToCheck,
        "-> code",
        code,
      );
      if (checkRadioProcedure(code)) {
        result.filled.push(`lifeThreateningPathology:${pathologyToCheck}`);
      }
    }
  }

  const requiredFields = ["caseId", "date", "attending"];
  for (const [input, field] of [
    ["ageCategory", "age"],
    ["institution", "institution"],
    ["asa", "asa"],
    ["anesthesia", "anesthesia"],
    ["comments", "comments"],
  ]) {
    if (caseData[input]) requiredFields.push(field);
  }
  if (procCat && procCat !== "Other (procedure cat)")
    requiredFields.push("procedureCategory");
  for (const [input, field] of [
    ["airway", "airway"],
    ["vascularAccess", "vascular"],
    ["monitoring", "monitoring"],
    ["difficultAirway", "difficultAirway"],
    ["lifeThreateningPathology", "lifeThreateningPathology"],
  ]) {
    for (const value of (caseData[input] || "")
      .split(";")
      .map((item) => item.trim())
      .filter(Boolean)) {
      const prefix =
        input === "airway" && LARYNGOSCOPY_MAP[value] ? "laryngoscopy" : field;
      requiredFields.push(`${prefix}:${value}`);
    }
  }
  for (const value of neuraxialBlockadeSelection.selectedTypes)
    requiredFields.push(`neuraxialBlockadeSite:${value}`);
  for (const value of peripheralBlockadeSelection.selectedTypes)
    requiredFields.push(`peripheralBlock:${value}`);
  if (neuraxialBlockadeSelection.unmappedTokens.length)
    result.errors.push(
      `Could not map neuraxial block site: ${neuraxialBlockadeSelection.unmappedTokens.join(", ")}`,
    );
  for (const field of requiredFields) {
    if (!result.filled.includes(field))
      result.errors.push(`Could not fill required field: ${field}`);
  }
  result.success = result.errors.length === 0;
  return result;
}

function getVisibleErrors() {
  // jQuery unobtrusive validation field errors and summary, plus Bootstrap
  // danger alerts added by appendAlert() (used for "At least 1 selection is
  // required" and other client-side errors on this form).
  const errorEls = document.querySelectorAll(
    ".field-validation-error, .validation-summary-errors, #clienterrors .alert-danger",
  );
  const errors = [];
  for (const el of errorEls) {
    const text = el.textContent.trim();
    if (text && el.offsetParent !== null) {
      errors.push(text);
    }
  }
  return [...new Set(errors)];
}

function getSubmitButton() {
  const button = document.getElementById("submitButton");
  const form = document.getElementById(getFieldId("caseId"))?.form;
  if (button?.type !== "submit" || !form || button.form !== form) return null;
  return button;
}

function isBlankNewCase() {
  if (!/^\/ads\/CaseLogs\/CaseEntry\/New\/?$/i.test(location.pathname))
    return false;
  const caseId = document.getElementById(getFieldId("caseId"))?.value.trim();
  const date = (document.getElementById(getFieldId("date"))?.value || "")
    .replace(/[_\s/]/g, "")
    .trim();
  return !caseId && !date;
}

async function submitCase(expectedCase) {
  if (!isNewCaseForm())
    return { success: false, attempted: false, errors: [NEW_CASE_REQUIRED] };
  const residents = selectedResidentIds();
  if (residents.length !== 1 || residents[0] !== expectedCase?.residentId) {
    return {
      success: false,
      attempted: false,
      errors: [
        "The selected resident changed. Check the resident in ACGME and fill the case again.",
      ],
    };
  }
  const attendings = document.getElementById("Attendings");
  const selected = attendings?.options[attendings.selectedIndex];
  if (selected && normalizeAttending(selected.text) === "faculty faculty") {
    return {
      success: false,
      attempted: false,
      errors: ["Choose a named attending before automatic submission."],
    };
  }
  if (
    ["caseId", "date"].some((field) => {
      const inputId = getFieldId(field);
      return !sameInputValue(
        inputId,
        document.getElementById(inputId)?.value,
        expectedCase[field],
      );
    })
  ) {
    return {
      success: false,
      attempted: false,
      errors: [
        "The ACGME form changed since it was filled. Fill the case again.",
      ],
    };
  }
  const submitBtn = getSubmitButton();

  if (!submitBtn) {
    console.error("Submit button not found");
    console.log("Available buttons:", document.querySelectorAll("button"));
    return {
      success: false,
      attempted: false,
      errors: ["Submit button not found."],
    };
  }

  if (
    submitBtn.disabled ||
    submitBtn.matches(":disabled") ||
    submitBtn.getAttribute("aria-disabled") === "true"
  ) {
    return {
      success: false,
      attempted: false,
      errors: ["Submit button is disabled."],
    };
  }
  submitBtn.click();
  console.log("Submit button clicked");

  // A click is only an attempt. The popup verifies a new server-side case after navigation.
  await new Promise((resolve) => setTimeout(resolve, 500));

  // Visible errors can predate this click. They are context, not proof that
  // the request was rejected; only a pre-click refusal is safe to retry.
  return {
    success: false,
    attempted: true,
    uncertain: true,
    errors: getVisibleErrors(),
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
    getVisibleErrors,
    handleMessage,
  };
}

// Handles messages from the popup. Returning true keeps the message channel
// open so sendResponse can be called asynchronously.
function handleMessage(message, _sender, sendResponse) {
  if (message.action === "getPageState") {
    if (
      document.getElementById(getFieldId("caseId"))?.form &&
      !isNewCaseForm()
    ) {
      sendResponse({
        success: false,
        ready: false,
        blocked: true,
        errors: [NEW_CASE_REQUIRED],
      });
      return true;
    }
    const ready = [
      getFieldId("caseId"),
      getFieldId("date"),
      "Attendings",
    ].every((id) => {
      const field = document.getElementById(id);
      return field && !field.matches(":disabled");
    });
    const button = getSubmitButton();
    const pageReady = Boolean(
      isNewCaseForm() &&
        ready &&
        button &&
        !button.matches(":disabled") &&
        button.getAttribute("aria-disabled") !== "true",
    );
    sendResponse({
      success: true,
      ready: pageReady,
      blank: pageReady && isBlankNewCase(),
    });
    return true;
  }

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

  if (message.action === "getRecentCases") {
    getRecentCases()
      .then((result) => sendResponse({ success: true, ...result }))
      .catch((error) =>
        sendResponse({ success: false, errors: [error.message] }),
      );
    return true;
  }

  if (message.action === "submitCase") {
    submitCase(message.data)
      .then((result) => sendResponse(result))
      .catch((error) => {
        console.error("Error submitting case:", error);
        sendResponse({
          success: false,
          uncertain: true,
          errors: [error.message],
        });
      });
    return true;
  }

  if (message.action === "getAttendingOptions") {
    try {
      const options = getAttendingOptions(message.suggestionsOnly);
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
