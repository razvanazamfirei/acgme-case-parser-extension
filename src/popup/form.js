/**
 * Form manipulation and data handling
 */

import { normalizeTechnique } from "../shared/anesthesia.js";
import {
  isNeuraxialBlockAnesthesia,
  isPeripheralBlockAnesthesia,
  resolveNeuraxialBlockadeSiteSelections,
  resolvePeripheralBlockadeSiteSelections,
} from "../shared/blockade-sites.js";
import { formatCaseDate } from "../shared/dates.js";
import { DOM } from "./constants.js";
import { State } from "./state.js";
import { UI } from "./ui.js";

const aliases = {
  airway: {
    "oral ett": "ETT",
    lma: "Supraglottic Airway",
    "double lumen tube": "DLT",
  },
  vascular: { "pulmonary artery catheter": "PA Catheter" },
  monitoring: { "electrophysiologic mon": "Neuromonitoring" },
  procedureCategory: {
    "cesarean del": "Cesarean Delivery",
    "vaginal del": "Vaginal Delivery",
  },
};

function canonicalValue(field, value) {
  const key = value.toLowerCase();
  const names = aliases[field];
  return names && Object.hasOwn(names, key) ? names[key].toLowerCase() : key;
}

function startsWithToken(text, prefix) {
  return text.startsWith(prefix) && /[\s.()-]/.test(text.charAt(prefix.length));
}

// "on" and "with" do not tell one option from another.
function words(text) {
  const all = text.toLowerCase().match(/[a-z0-9]+/g) ?? [];
  return all.filter((word) => word !== "on" && word !== "with");
}

// The one option a reworded label can mean, or undefined.
function closestOption(options, label) {
  const labelWords = words(label);
  const sameWords = options.filter(
    ({ value }) =>
      words(value).sort().join(" ") === [...labelWords].sort().join(" "),
  );
  if (sameWords.length === 1) return sameWords[0];

  const candidates = options.filter(({ value }) => {
    const option = value.toLowerCase();
    if (startsWithToken(option, label)) return true;
    if (!startsWithToken(label, option)) return false;
    // "ETT nasal RAE" is not a plain ETT: "nasal" belongs to another option.
    const extra = labelWords.filter((word) => !words(option).includes(word));
    return !options.some((other) =>
      words(other.value).some((word) => extra.includes(word)),
    );
  });
  return candidates.length === 1 ? candidates[0] : undefined;
}

const CARDIAC_CATEGORIES = ["Cardiac with CPB", "Cardiac without CPB"];

// Selections that a category usually has and the import does not list.
function categoryDefaults(caseData, category) {
  if (caseData.isStandalone) return {};
  if (CARDIAC_CATEGORIES.includes(category) && State.settings.cardiacAutoFill)
    return {
      vascularAccess:
        "Arterial Catheter; Central Venous Catheter; PA Catheter; Ultrasound Guided",
      monitoring: "TEE",
    };
  if (category === "Intrathoracic non-cardiac" && !caseData.airway)
    return { airway: "DLT" };
  return {};
}

export const Form = {
  renderedCase: null,
  renderedFields: null,
  unmapped: {},

  reset() {
    this.renderedCase = null;
    this.renderedFields = null;
    this.unmapped = {};
  },

  // Save only corrections. A blank control can also mean an unsupported import.
  saveCurrent() {
    const row = State.getCurrentCase();
    if (State.operation || !row || row !== this.renderedCase) return false;
    const fields = this.readFields();
    let changed = false;
    for (const [key, value] of Object.entries(fields)) {
      if (value === this.renderedFields[key]) continue;
      row[key] = value;
      row.edited = { ...row.edited, [key]: true };
      delete this.unmapped[key];
      // Any of these can be the procedure that was not recognized.
      if (["anesthesia", "airway", "vascularAccess"].includes(key)) {
        delete this.unmapped.unknownProcedure;
        delete row.unknownProcedure;
      }
      changed = true;
    }
    this.renderedFields = fields;
    return changed;
  },

  setSelect(selectId, value) {
    const select = UI.get(selectId);
    if (!select || !value) {
      if (select) {
        select.value = "";
      }
      return { type: "none", original: value };
    }

    const options = [...select.options].filter((opt) => opt.value);

    const valueLower = canonicalValue(selectId, value);
    const caseInsensitive = options.find(
      (opt) => opt.value.toLowerCase() === valueLower,
    );
    if (caseInsensitive) {
      select.value = caseInsensitive.value;
      return {
        type: "exact",
        original: value,
        matched: caseInsensitive.value,
      };
    }

    // Recognize e.g. "d. 12–65" without guessing a technique or ASA code.
    const partial =
      selectId === DOM.anesthesia || selectId === DOM.asa
        ? undefined
        : closestOption(options, valueLower);
    if (partial) {
      select.value = partial.value;
      return { type: "partial", original: value, matched: partial.value };
    }

    select.value = "";
    return { type: "none", original: value };
  },

  setCheckboxGroup(name, valuesString) {
    const checkboxes = [...document.querySelectorAll(`input[name="${name}"]`)];
    const matchInfo = { exact: [], partial: [], unmatched: [] };

    checkboxes.forEach((cb) => {
      cb.checked = false;
    });

    if (!valuesString) {
      return { type: "none", matches: matchInfo };
    }

    const values = valuesString
      .split(";")
      .map((v) => v.trim())
      .filter(Boolean);

    // Resolve each value to at most one checkbox. Selecting every checkbox that
    // merely shares a substring would make "Nasal ETT" also tick "ETT", which
    // logs the case as both a nasal and an oral intubation.
    for (const original of values) {
      const value = canonicalValue(name, original);
      const exact = checkboxes.find((cb) => cb.value.toLowerCase() === value);
      if (exact) {
        exact.checked = true;
        matchInfo.exact.push({ original, matched: exact.value });
        continue;
      }

      const partial = closestOption(checkboxes, value);
      if (partial) {
        partial.checked = true;
        matchInfo.partial.push({ original, matched: partial.value });
      } else {
        matchInfo.unmatched.push(original);
      }
    }

    const hasPartial = matchInfo.partial.length > 0;
    const hasExact = matchInfo.exact.length > 0;

    return {
      type: hasPartial ? "partial" : hasExact ? "exact" : "none",
      matches: matchInfo,
    };
  },

  getCheckboxGroup(name) {
    return [...document.querySelectorAll(`input[name="${name}"]`)]
      .filter((cb) => cb.checked)
      .map((cb) => cb.value)
      .join("; ");
  },

  setRadioGroup(name, value) {
    const radios = [...document.querySelectorAll(`input[name="${name}"]`)];
    const match = radios.find((radio) => radio.value === value);
    const selected = match || radios.find((radio) => radio.value === "");
    for (const radio of radios) radio.checked = radio === selected;
    return Boolean(match);
  },

  getRadioGroup(name) {
    const radios = document.querySelectorAll(`input[name="${name}"]`);
    return [...radios].find((radio) => radio.checked)?.value ?? "";
  },

  populate(caseData) {
    if (!caseData) {
      return;
    }

    // Clear all match badges first
    UI.clearMatchBadges();

    UI.get(DOM.caseId).value = caseData.caseId || "";
    UI.get(DOM.date).value = caseData.date || "";
    UI.get(DOM.attending).value = caseData.attending || "";
    UI.get(DOM.comments).value = caseData.comments || "";

    this.unmapped = {};
    // Sessions saved before 1.5.4 keep the imported DPE label.
    const anesthesia = normalizeTechnique(caseData.anesthesia);
    for (const [key, label, value] of [
      [DOM.ageCategory, "Age", caseData.ageCategory],
      [DOM.asa, "ASA", caseData.asa],
      [DOM.anesthesia, "Anesthesia type", anesthesia],
      [DOM.procedureCategory, "Procedure category", caseData.procedureCategory],
    ]) {
      const match = this.setSelect(key, value);
      UI.showMatchBadge(key, match);
      if (value && match.type === "none")
        this.unmapped[key] = `${label} (${value})`;
    }
    if (caseData.unknownProcedure)
      this.unmapped.unknownProcedure = `Procedure (${caseData.unknownProcedure})`;

    const row = { ...caseData, anesthesia: UI.get(DOM.anesthesia).value };
    const neuraxial = resolveNeuraxialBlockadeSiteSelections(row);
    const peripheral = resolvePeripheralBlockadeSiteSelections(row);
    const defaults = categoryDefaults(
      caseData,
      UI.get(DOM.procedureCategory).value,
    );
    for (const [name, key, label, values, extra = []] of [
      ["airway", "airway", "Airway", caseData.airway],
      [
        "vascular",
        "vascularAccess",
        "Vascular access",
        caseData.vascularAccess,
      ],
      ["monitoring", "monitoring", "Monitoring", caseData.monitoring],
      [
        "neuraxialBlockadeSite",
        "neuraxialBlockadeSite",
        "Neuraxial site",
        neuraxial.selectedTypes.join("; "),
        neuraxial.unmappedTokens,
      ],
      [
        "peripheralNerveBlockadeSite",
        "peripheralNerveBlockadeSite",
        "Peripheral site",
        peripheral.selectedTypes.join("; "),
        peripheral.mappedToOther,
      ],
    ]) {
      // A field the user edited keeps exactly what they left ticked.
      const usual = caseData.edited?.[key] ? "" : defaults[key];
      const { matches } = this.setCheckboxGroup(
        name,
        [values, usual].filter(Boolean).join("; "),
      );
      const unknown = [...matches.unmatched, ...extra];
      if (unknown.length)
        this.unmapped[key] = `${label} (${unknown.join("; ")})`;
    }

    for (const [key, label] of [
      ["difficultAirway", "Difficult airway"],
      ["lifeThreateningPathology", "Life-threatening pathology"],
    ]) {
      const value = caseData[key] || "";
      if (!this.setRadioGroup(key, value) && value)
        this.unmapped[key] = `${label} (${value})`;
    }

    this.apply5ELogic(caseData);
    this.syncBlockadeSiteVisibility();
    this.renderedCase = caseData;
    this.renderedFields = this.readFields();
    UI.hideSection(DOM.validationSummary);
    if (UI.get(DOM.validationSummary) && Object.keys(this.unmapped).length)
      UI.showValidation(this.validate());
    this.updateStatusBadge();
  },

  apply5ELogic(caseData) {
    const isFiveE = caseData.asa?.toString().toUpperCase() === "5E";
    if (
      State.settings.auto5EPathology &&
      isFiveE &&
      !Object.hasOwn(caseData, "lifeThreateningPathology")
    ) {
      this.setRadioGroup("lifeThreateningPathology", "Non-Trauma");
    }
  },

  updateStatusBadge() {
    const status = State.getCaseStatus(State.currentIndex);
    const badge = UI.get(DOM.caseStatus);
    badge.className = `status-badge ${status}`;
    badge.textContent = UI.capitalize(status);
  },

  readFields() {
    const anesthesia = UI.get(DOM.anesthesia).value;

    return {
      caseId: UI.get(DOM.caseId).value,
      date: UI.get(DOM.date).value,
      attending: UI.get(DOM.attending).value,
      ageCategory: UI.get(DOM.ageCategory).value,
      asa: UI.get(DOM.asa).value,
      anesthesia,
      airway: this.getCheckboxGroup("airway"),
      procedureCategory: UI.get(DOM.procedureCategory).value,
      vascularAccess: this.getCheckboxGroup("vascular"),
      monitoring: this.getCheckboxGroup("monitoring"),
      neuraxialBlockadeSite: this.getCheckboxGroup("neuraxialBlockadeSite"),
      peripheralNerveBlockadeSite: this.getCheckboxGroup(
        "peripheralNerveBlockadeSite",
      ),
      difficultAirway: this.getRadioGroup("difficultAirway"),
      lifeThreateningPathology: this.getRadioGroup("lifeThreateningPathology"),
      comments: UI.get(DOM.comments).value,
    };
  },

  getData() {
    const fields = this.readFields();
    if (!isNeuraxialBlockAnesthesia(fields.anesthesia))
      fields.neuraxialBlockadeSite = "";
    if (!isPeripheralBlockAnesthesia(fields.anesthesia))
      fields.peripheralNerveBlockadeSite = "";
    return {
      ...fields,
      isStandaloneLine: Boolean(State.getCurrentCase()?.isStandaloneLine),
      date: formatCaseDate(fields.date) || fields.date,
      institution: State.settings.defaultInstitution,
      defaultAttending: State.settings.defaultAttending,
      showWarnings: State.settings.showWarnings,
    };
  },

  validate() {
    const missing = [];
    const warnings = [];
    const data = this.readFields();
    const current =
      this.renderedCase === State.getCurrentCase() ? this.renderedCase : null;
    const review = [];
    if (current) {
      for (const [key, label] of Object.entries(this.unmapped)) {
        if (
          key === "neuraxialBlockadeSite" &&
          !isNeuraxialBlockAnesthesia(data.anesthesia)
        )
          continue;
        if (
          key === "peripheralNerveBlockadeSite" &&
          !isPeripheralBlockAnesthesia(data.anesthesia)
        )
          continue;
        review.push(label);
      }
    }
    if (!data.caseId.trim()) missing.push("Case ID");
    if (!formatCaseDate(data.date)) missing.push("Valid date (M/D/YYYY)");
    if (!data.attending.trim() && !State.settings.defaultAttending)
      warnings.push("Attending");
    if (!data.ageCategory) warnings.push("Age");
    if (!data.asa) warnings.push("ASA");
    if (current?.isStandaloneLine) {
      const hasCatheter = data.vascularAccess
        .split("; ")
        .some((value) =>
          [
            "Arterial Catheter",
            "Central Venous Catheter",
            "PA Catheter",
          ].includes(value),
        );
      if (!hasCatheter) missing.push("Vascular catheter");
    } else if (!data.anesthesia) {
      warnings.push("Anesthesia Type");
    }
    if (!data.procedureCategory) {
      warnings.push("Procedure Category");
    }

    return {
      isValid: missing.length === 0,
      review,
      missing,
      warnings,
      hasWarnings: warnings.length > 0 || review.length > 0,
    };
  },

  syncBlockadeSiteVisibility() {
    const anesthesia = UI.get(DOM.anesthesia)?.value || "";
    const showNeuraxial = isNeuraxialBlockAnesthesia(anesthesia);
    const showPeripheral = isPeripheralBlockAnesthesia(anesthesia);

    if (showNeuraxial) {
      UI.showSection(DOM.neuraxialBlockadeSection);
    } else {
      UI.hideSection(DOM.neuraxialBlockadeSection);
    }

    if (showPeripheral) {
      UI.showSection(DOM.peripheralBlockadeSection);
    } else {
      UI.hideSection(DOM.peripheralBlockadeSection);
    }
  },
};
