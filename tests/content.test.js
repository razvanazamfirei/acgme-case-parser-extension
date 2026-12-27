import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Excel } from "../src/popup/excel.js";
import "../src/content/content.js";

const contentTestApi = globalThis.__CONTENT_TEST_API__;

if (!contentTestApi) {
  throw new Error(
    "Expected __CONTENT_TEST_API__ to be available in test mode.",
  );
}

const {
  captureSaveBanner,
  checkProcedure,
  checkRadioProcedure,
  fillCase,
  findAttendingId,
  getAttendingOptions,
  getFieldId,
  getVisibleErrors,
  handleMessage,
  resetCaseSentForTests,
  setInputValue,
  setSelectValue,
  submitCase,
  submitOutcome,
  uncheckAllProcedures,
} = contentTestApi;

beforeEach(resetCaseSentForTests);

// content.js registers its listener at import time, and Vitest clears mock call
// history before each test, so this has to be read here at module scope.
const registeredListener =
  chrome.runtime.onMessage.addListener.mock.calls.at(-1)?.[0];

// ---------------------------------------------------------------------------
// Full ACGME form DOM helper
// ---------------------------------------------------------------------------

function buildFormDOM() {
  history.replaceState({}, "", "/ads/CaseLogs/CaseEntry/New");
  document.body.innerHTML = `
    <form action="/ads/CaseLogs/CaseEntry/Insert" method="post">
    <div id="case-id-container">
      <label class="form-label">Case ID Label
        <div><!-- label wrapper --></div>
      </label>
      <input type="text" maxlength="25" id="caseIdInput" />
    </div>
    <div class="ProcedureDate">
      <input type="text" id="dateInput" />
    </div>
    <select id="Institutions">
      <option value="">Select</option>
      <option value="12763">CHOP</option>
      <option value="12771">Penn Hospital</option>
    </select>
    <select id="Attendings">
      <option value="">Select attending</option>
      <option value="100">SMITH, JOHN</option>
      <option value="101">JONES, MARY A</option>
      <option value="102">FACULTY, FACULTY</option>
      <option value="103">BROWN, ALICE B</option>
    </select>
    <select id="PatientTypes">
      <option value="30">Adult</option>
      <option value="31">Child</option>
      <option value="32">Infant</option>
      <option value="33">Neonate</option>
      <option value="34">Premature</option>
    </select>
    <div id="commentsContainer">
      <textarea id="Comments"></textarea>
    </div>
    <!-- ASA -->
    <input type="checkbox" class="cbprocedureid" id="156628" />
    <input type="checkbox" class="cbprocedureid" id="156629" />
    <input type="checkbox" class="cbprocedureid" id="156632" />
    <input type="checkbox" class="cbprocedureid" id="156633" />
    <input type="checkbox" class="cbprocedureid" id="156634" />
    <input type="checkbox" class="cbprocedureid" id="156635" />
    <input type="checkbox" class="cbprocedureid" id="156636" />
    <input type="checkbox" class="cbprocedureid" id="156637" />
    <input type="checkbox" class="cbprocedureid" id="156630" />
    <input type="checkbox" class="cbprocedureid" id="156626" />
    <input type="checkbox" class="cbprocedureid" id="156631" />
    <!-- Anesthesia -->
    <input type="checkbox" class="cbprocedureid" id="1256330" />
    <input type="checkbox" class="cbprocedureid" id="156641" />
    <input type="checkbox" class="cbprocedureid" id="1256331" />
    <input type="checkbox" class="cbprocedureid" id="1256332" />
    <input type="checkbox" class="cbprocedureid" id="156646" />
    <input type="checkbox" class="cbprocedureid" id="156647" />
    <input type="checkbox" class="cbprocedureid" id="156648" />
    <!-- Airway -->
    <input type="checkbox" class="cbprocedureid" id="156654" />
    <input type="checkbox" class="cbprocedureid" id="156655" />
    <input type="checkbox" class="cbprocedureid" id="1256333" />
    <input type="checkbox" class="cbprocedureid" id="156650" />
    <input type="checkbox" class="cbprocedureid" id="1256336" />
    <!-- Laryngoscopy -->
    <input type="checkbox" class="cbprocedureid" id="1256334" />
    <input type="checkbox" class="cbprocedureid" id="1256335" />
    <input type="checkbox" class="cbprocedureid" id="2298046" />
    <!-- Procedure category -->
    <input type="checkbox" class="cbprocedureid" id="156681" />
    <input type="checkbox" class="cbprocedureid" id="156682" />
    <input type="checkbox" class="cbprocedureid" id="156685" />
    <input type="checkbox" class="cbprocedureid" id="156684" />
    <input type="checkbox" class="cbprocedureid" id="156688" />
    <input type="checkbox" class="cbprocedureid" id="156687" />
    <input type="checkbox" class="cbprocedureid" id="156689" />
    <input type="checkbox" class="cbprocedureid" id="156692" />
    <input type="checkbox" class="cbprocedureid" id="156690" />
    <input type="checkbox" class="cbprocedureid" id="156683" />
    <!-- Vascular access -->
    <input type="checkbox" class="cbprocedureid" id="1256338" />
    <input type="checkbox" class="cbprocedureid" id="1256339" />
    <input type="checkbox" class="cbprocedureid" id="156700" />
    <input type="checkbox" class="cbprocedureid" id="156693" />
    <!-- Monitoring -->
    <input type="checkbox" class="cbprocedureid" id="156707" />
    <input type="checkbox" class="cbprocedureid" id="156708" />
    <input type="checkbox" class="cbprocedureid" id="1256341" />
    <!-- Peripheral Nerve Blockade Site -->
    <input type="checkbox" class="cbprocedureid" id="n100" data-area="Neuraxial Blockade Site (Optional)" data-type="Caudal" />
    <input type="checkbox" class="cbprocedureid" id="n101" data-area="Neuraxial Blockade Site (Optional)" data-type="Cervical" />
    <input type="checkbox" class="cbprocedureid" id="n102" data-area="Neuraxial Blockade Site (Optional)" data-type="Lumbar" />
    <input type="checkbox" class="cbprocedureid" id="n103" data-area="Neuraxial Blockade Site (Optional)" data-type="T 1-7" />
    <input type="checkbox" class="cbprocedureid" id="n104" data-area="Neuraxial Blockade Site (Optional)" data-type="T 8-12" />
    <!-- Peripheral Nerve Blockade Site -->
    <input type="checkbox" class="cbprocedureid" id="1911477" data-area="Peripheral Nerve Blockade Site (Optional)" data-type="Adductor Canal" />
    <input type="checkbox" class="cbprocedureid" id="156730" data-area="Peripheral Nerve Blockade Site (Optional)" data-type="Ankle" />
    <input type="checkbox" class="cbprocedureid" id="156734" data-area="Peripheral Nerve Blockade Site (Optional)" data-type="Axillary" />
    <input type="checkbox" class="cbprocedureid" id="1911478" data-area="Peripheral Nerve Blockade Site (Optional)" data-type="Erector Spinae Plane" />
    <input type="checkbox" class="cbprocedureid" id="156735" data-area="Peripheral Nerve Blockade Site (Optional)" data-type="Femoral" />
    <input type="checkbox" class="cbprocedureid" id="156732" data-area="Peripheral Nerve Blockade Site (Optional)" data-type="Infraclavicular" />
    <input type="checkbox" class="cbprocedureid" id="156731" data-area="Peripheral Nerve Blockade Site (Optional)" data-type="Interscalene" />
    <input type="checkbox" class="cbprocedureid" id="156737" data-area="Peripheral Nerve Blockade Site (Optional)" data-type="Lumbar Plexus" />
    <input type="checkbox" class="cbprocedureid" id="156739" data-area="Peripheral Nerve Blockade Site (Optional)" data-type="Paravertebral" />
    <input type="checkbox" class="cbprocedureid" id="156729" data-area="Peripheral Nerve Blockade Site (Optional)" data-type="Popliteal" />
    <input type="checkbox" class="cbprocedureid" id="1911476" data-area="Peripheral Nerve Blockade Site (Optional)" data-type="Quadratus Lumborum" />
    <input type="checkbox" class="cbprocedureid" id="156738" data-area="Peripheral Nerve Blockade Site (Optional)" data-type="Retrobulbar" />
    <input type="checkbox" class="cbprocedureid" id="156740" data-area="Peripheral Nerve Blockade Site (Optional)" data-type="Saphenous" />
    <input type="checkbox" class="cbprocedureid" id="156736" data-area="Peripheral Nerve Blockade Site (Optional)" data-type="Sciatic" />
    <input type="checkbox" class="cbprocedureid" id="156733" data-area="Peripheral Nerve Blockade Site (Optional)" data-type="Supraclavicular" />
    <input type="checkbox" class="cbprocedureid" id="1911475" data-area="Peripheral Nerve Blockade Site (Optional)" data-type="Transverse Abdominal Plane" />
    <input type="checkbox" class="cbprocedureid" id="1256340" data-area="Peripheral Nerve Blockade Site (Optional)" data-type="Other - peripheral nerve blockade site" />
    <!-- Difficult Airway -->
    <input type="radio" id="CaseTypes_148" name="difficultAirway" value="148" />
    <input type="radio" id="CaseTypes_149" name="difficultAirway" value="149" />
    <!-- Life-Threatening Pathology -->
    <input type="radio" id="CaseTypes_46" name="lifeThreateningPathology" value="46" />
    <input type="radio" id="CaseTypes_134" name="lifeThreateningPathology" value="134" />
    <!-- Errors -->
    <div id="clienterrors"></div>
    <button type="submit" id="submitButton">Submit</button>
    </form>
  `;
  document
    .querySelector("form")
    .addEventListener("submit", (event) => event.preventDefault());
}

function prepareSubmission(data = {}) {
  const row = { caseId: "A", date: "1/15/2024", anesthesia: "GA", ...data };
  const result = fillCase(row);
  expect(result.success, result.errors.join(", ")).toBe(true);
  return {
    caseId: row.caseId,
    date: row.date,
    anesthesia: row.anesthesia,
    fillId: result.fillId,
  };
}

function checked(id) {
  return document.getElementById(id)?.checked ?? false;
}

// ---------------------------------------------------------------------------
// getFieldId
// ---------------------------------------------------------------------------

describe("getFieldId", () => {
  beforeEach(() => {
    document.body.innerHTML = "";
  });

  describe("caseId", () => {
    it("finds via label.form-label containing 'Case ID' > parent > input[maxlength=25]", () => {
      document.body.innerHTML = `
        <div id="container">
          <label class="form-label">Case ID</label>
          <input type="text" maxlength="25" id="caseIdViaLabel" />
        </div>`;
      expect(getFieldId("caseId")).toBe("caseIdViaLabel");
    });

    it("falls back to input[id^='71291']", () => {
      document.body.innerHTML = `<input type="text" id="712910001" />`;
      expect(getFieldId("caseId")).toBe("712910001");
    });

    it("falls back to first input[type=text][maxlength=25]", () => {
      document.body.innerHTML = `<input type="text" maxlength="25" id="fallbackInput" />`;
      expect(getFieldId("caseId")).toBe("fallbackInput");
    });

    it("returns null when nothing is found", () => {
      expect(getFieldId("caseId")).toBeNull();
    });
  });

  describe("date", () => {
    it("finds via .ProcedureDate > input[type=text]", () => {
      document.body.innerHTML = `
        <div class="ProcedureDate">
          <input type="text" id="dateViaClass" />
        </div>`;
      expect(getFieldId("date")).toBe("dateViaClass");
    });

    it("falls back to input[id^='5b1ce']", () => {
      document.body.innerHTML = `<input type="text" id="5b1ceABC" />`;
      expect(getFieldId("date")).toBe("5b1ceABC");
    });

    it("falls back to input[id^='5b1c']", () => {
      document.body.innerHTML = `<input type="text" id="5b1c0001" />`;
      expect(getFieldId("date")).toBe("5b1c0001");
    });

    it("returns null when nothing is found", () => {
      expect(getFieldId("date")).toBeNull();
    });
  });

  it("returns null for unknown field type", () => {
    expect(getFieldId("unknownField")).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// setSelectValue
// ---------------------------------------------------------------------------

describe("setSelectValue", () => {
  beforeEach(() => {
    document.body.innerHTML = `
      <select id="mySelect">
        <option value="">Empty</option>
        <option value="opt1">Option 1</option>
        <option value="opt2">Option 2</option>
      </select>`;
  });

  it("sets the value and dispatches change event", () => {
    const listener = vi.fn();
    document.getElementById("mySelect").addEventListener("change", listener);
    const ok = setSelectValue("mySelect", "opt1");
    expect(ok).toBe(true);
    expect(document.getElementById("mySelect").value).toBe("opt1");
    expect(listener).toHaveBeenCalled();
  });

  it("returns false when select element does not exist", () => {
    expect(setSelectValue("nonexistent", "val")).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// setInputValue
// ---------------------------------------------------------------------------

describe("setInputValue", () => {
  beforeEach(() => {
    document.body.innerHTML = `<input type="text" id="myInput" value="" />`;
  });

  it("sets value and dispatches input and change events", () => {
    const inputListener = vi.fn();
    const changeListener = vi.fn();
    const el = document.getElementById("myInput");
    el.addEventListener("input", inputListener);
    el.addEventListener("change", changeListener);
    const ok = setInputValue("myInput", "hello");
    expect(ok).toBe(true);
    expect(el.value).toBe("hello");
    expect(inputListener).toHaveBeenCalled();
    expect(changeListener).toHaveBeenCalled();
  });

  it("returns false when input does not exist", () => {
    expect(setInputValue("nonexistent", "val")).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// checkProcedure / checkRadioProcedure / uncheckAllProcedures
// ---------------------------------------------------------------------------

describe("checkProcedure", () => {
  beforeEach(() => {
    document.body.innerHTML = `<input type="checkbox" class="cbprocedureid" id="12345" />`;
  });

  it("clicks checkbox when unchecked and returns true", () => {
    const cb = document.getElementById("12345");
    expect(cb.checked).toBe(false);
    expect(checkProcedure("12345")).toBe(true);
    expect(cb.checked).toBe(true);
  });

  it("skips click when already checked and returns true", () => {
    const cb = document.getElementById("12345");
    cb.checked = true;
    const clickSpy = vi.spyOn(cb, "click");
    expect(checkProcedure("12345")).toBe(true);
    expect(clickSpy).not.toHaveBeenCalled();
  });

  it("returns false when element not found", () => {
    expect(checkProcedure("99999")).toBe(false);
  });
});

describe("checkRadioProcedure", () => {
  beforeEach(() => {
    document.body.innerHTML = `
      <input type="radio" id="CaseTypes_42" name="testGroup" value="42" />`;
  });

  it("clicks radio when unchecked and returns true", () => {
    const r = document.getElementById("CaseTypes_42");
    expect(r.checked).toBe(false);
    expect(checkRadioProcedure("42")).toBe(true);
    expect(r.checked).toBe(true);
  });

  it("skips click when already checked", () => {
    const r = document.getElementById("CaseTypes_42");
    r.checked = true;
    const clickSpy = vi.spyOn(r, "click");
    checkRadioProcedure("42");
    expect(clickSpy).not.toHaveBeenCalled();
  });

  it("returns false when radio not found", () => {
    expect(checkRadioProcedure("9999")).toBe(false);
  });
});

describe("uncheckAllProcedures", () => {
  it("unchecks all checked .cbprocedureid checkboxes", () => {
    document.body.innerHTML = `
      <input type="checkbox" class="cbprocedureid" id="a" checked />
      <input type="checkbox" class="cbprocedureid" id="b" checked />
      <input type="checkbox" class="cbprocedureid" id="c" />`;
    uncheckAllProcedures();
    expect(document.getElementById("a").checked).toBe(false);
    expect(document.getElementById("b").checked).toBe(false);
    expect(document.getElementById("c").checked).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// findAttendingId
// ---------------------------------------------------------------------------

describe("findAttendingId", () => {
  beforeEach(() => {
    document.body.innerHTML = `
      <select id="Attendings">
        <option value="">Select</option>
        <option value="100">SMITH, JOHN</option>
        <option value="101">JONES, MARY A</option>
        <option value="102">FACULTY, FACULTY</option>
        <option value="103">BROWN, ALICE B</option>
        <option value="104">LEE, DAVID CHARLES</option>
      </select>`;
  });

  it("returns null when Attendings select is missing", () => {
    document.body.innerHTML = "";
    expect(findAttendingId("SMITH, JOHN")).toBeNull();
  });

  it("finds exact match (normalized)", () => {
    expect(findAttendingId("SMITH, JOHN")).toBe("100");
  });

  it("matches last name + first name", () => {
    expect(findAttendingId("JONES, MARY")).toBe("101");
  });

  it("handles middle initial vs full middle name flexibility", () => {
    // LEE, DAVID CHARLES — input provides just "DAVID C"
    expect(findAttendingId("LEE, DAVID C")).toBe("104");
  });

  it("matches when middle name is exactly equal in the name-match branch", () => {
    document.body.innerHTML = `
      <select id="Attendings">
        <option value="201">JONES, MARY A MD</option>
      </select>`;
    expect(findAttendingId("JONES, MARY A")).toBe("201");
  });

  it("returns null when name is ambiguous (multiple close matches)", () => {
    // Add a second JONES to make it ambiguous
    document.body.innerHTML = `
      <select id="Attendings">
        <option value="101">JONES, MARY A</option>
        <option value="105">JONES, MARY B</option>
      </select>`;
    // Both have exact last+first "JONES, MARY" but differ in middle initial.
    // This should remain ambiguous and resolve to null.
    expect(findAttendingId("JONES, MARY")).toBeNull();
  });

  it("returns null when exact normalized name appears multiple times", () => {
    document.body.innerHTML = `
      <select id="Attendings">
        <option value="301">SMITH, JOHN</option>
        <option value="302">SMITH, JOHN</option>
      </select>`;
    expect(findAttendingId("SMITH, JOHN")).toBeNull();
  });

  it("returns all matches when returnAllMatches=true", () => {
    const matches = findAttendingId("SMITH, JOHN", true);
    expect(Array.isArray(matches)).toBe(true);
    expect(matches.length).toBeGreaterThan(0);
    expect(matches[0].value).toBe("100");
  });

  it("returns empty array when returnAllMatches=true and select missing", () => {
    document.body.innerHTML = "";
    expect(findAttendingId("SMITH", true)).toEqual([]);
  });

  it("returns null when select has only empty-value options", () => {
    document.body.innerHTML = `
      <select id="Attendings">
        <option value="">Please select</option>
      </select>`;
    expect(findAttendingId("SMITH, JOHN")).toBeNull();
  });

  it("matches via initial when input first name is an initial of option first name", () => {
    // "SMITH, J" → initial-match for "SMITH, JOHN"; also covers neither-has-middle-name path
    document.body.innerHTML = `
      <select id="Attendings">
        <option value="100">SMITH, JOHN</option>
      </select>`;
    expect(findAttendingId("SMITH, J")).toBe("100");
  });

  it("matches when input has middle name but option has none", () => {
    // "SMITH, JOHN JR" → name-match for "SMITH, JOHN" (input middle present, option middle absent)
    document.body.innerHTML = `
      <select id="Attendings">
        <option value="100">SMITH, JOHN</option>
      </select>`;
    expect(findAttendingId("SMITH, JOHN JR")).toBe("100");
  });

  it("does not match when option has no first name and isInitialFor receives empty string", () => {
    // Option "SMITH" has no first name; isInitialFor is called with empty string → returns false
    document.body.innerHTML = `
      <select id="Attendings">
        <option value="200">SMITH</option>
      </select>`;
    expect(findAttendingId("SMITH, J")).toBeNull();
  });

  it("returns null for a last name alone", () => {
    document.body.innerHTML = `
      <select id="Attendings">
        <option value="300">LEE, ANNA</option>
        <option value="301">LEE, BRIAN</option>
      </select>`;
    expect(findAttendingId("LEE")).toBeNull();
  });

  it.each([
    ["HERNANEZ, CARLOS", "HERNANDEZ, CARLOS"],
    ["CHEN, LI", "CHENG, LI"],
    ["LI, NA", "LIN, A"],
    ["LEE, ANA CHARLES", "LEE, ANA CHRISTOPHER"],
    ["SMITH, JACK", "SMITH, JOHN"],
    ["MIRANDA, JAMES", "MIRANDA, JIM"],
    ["O'Connor Bailey, Seb", "O'CONNOR-BAILEY, SEBASTIAN"],
    ["DE LA CRUZ, MARIA", "DE LA CRUZ, ANA"],
    ["VAN DYKE, ANN", "VAN HORN, ANN"],
  ])("does not accept %s for %s", (name, option) => {
    document.body.innerHTML = `<select id="Attendings"><option value="1">${option}</option></select>`;
    expect(findAttendingId(name)).toBeNull();
  });

  it.each([
    ["OCONNOR BAILEY SEBASTIAN", "O'CONNOR-BAILEY, SEBASTIAN"],
    ["MU\u00d1OZ, ANA", "MUNOZ, ANA B"],
    ["DE LA CRUZ, MARIA", "DELACRUZ, MARIA T"],
    ["SMITH, J.P.", "SMITH, JOHN PAUL"],
    ["SMITH JOHN A", "SMITH, JOHN"],
  ])("accepts %s for %s", (name, option) => {
    document.body.innerHTML = `<select id="Attendings"><option value="1">${option}</option></select>`;
    expect(findAttendingId(name)).toBe("1");
  });
});

// ---------------------------------------------------------------------------
// getAttendingOptions
// ---------------------------------------------------------------------------

describe("getAttendingOptions", () => {
  it("returns options with value", () => {
    document.body.innerHTML = `
      <select id="Attendings">
        <option value="">Select</option>
        <option value="100">SMITH, JOHN</option>
      </select>`;
    const opts = getAttendingOptions();
    expect(opts).toHaveLength(1);
    expect(opts[0].value).toBe("100");
    expect(opts[0].text).toBe("SMITH, JOHN");
  });

  it("returns empty array when select not found", () => {
    document.body.innerHTML = "";
    expect(getAttendingOptions()).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// getVisibleErrors
// ---------------------------------------------------------------------------

describe("getVisibleErrors", () => {
  it("returns empty array when no error elements exist", () => {
    document.body.innerHTML = "";
    expect(getVisibleErrors()).toEqual([]);
  });

  it("collects visible field-validation-error text", () => {
    document.body.innerHTML = `
      <span class="field-validation-error">Date is required</span>`;
    expect(getVisibleErrors()).toEqual(["Date is required"]);
  });

  it("deduplicates identical error messages", () => {
    document.body.innerHTML = `
      <span class="field-validation-error">Same error</span>
      <span class="validation-summary-errors">Same error</span>`;
    expect(getVisibleErrors()).toEqual(["Same error"]);
  });
});

// ---------------------------------------------------------------------------
// fillCase
// ---------------------------------------------------------------------------

describe("fillCase", () => {
  beforeEach(() => {
    buildFormDOM();
  });

  const baseCase = {
    caseId: "CASE-001",
    date: "1/15/2024",
    attending: "SMITH, JOHN",
    ageCategory: "a",
    comments: "Hip replacement",
    asa: "2",
    anesthesia: "GA",
    airway: "Oral ETT",
    difficultAirway: "",
    procedureCategory: "Cardiac with CPB",
    vascularAccess: "",
    monitoring: "",
    institution: "",
    defaultAttending: "",
    showWarnings: true,
  };

  it("returns success=true for a valid case fill", () => {
    // Set up the field IDs that getFieldId needs to find
    const container = document.createElement("div");
    const label = document.createElement("label");
    label.className = "form-label";
    label.textContent = "Case ID";
    const inp = document.createElement("input");
    inp.type = "text";
    inp.maxLength = 25;
    inp.id = "testCaseIdField";
    container.appendChild(label);
    container.appendChild(inp);
    document.body.appendChild(container);

    const result = fillCase({ ...baseCase });
    expect(result.success).toBe(true);
  });

  it("fills attending and records it in filled", () => {
    const result = fillCase({ ...baseCase });
    expect(result.filled).toContain("attending");
  });

  it("uses default attending when case attending not found", () => {
    const result = fillCase({
      ...baseCase,
      attending: "NONEXISTENT DOCTOR",
      defaultAttending: "FACULTY, FACULTY",
    });
    expect(result.filled).toContain("attending");
  });

  it("falls back to FACULTY, FACULTY when both attending and default fail", () => {
    const result = fillCase({
      ...baseCase,
      attending: "MISSING PERSON",
      defaultAttending: "ALSO MISSING",
    });
    // FACULTY, FACULTY is in the Attendings select (value "102")
    expect(result.filled).toContain("attending");
  });

  it("records warning when using FACULTY, FACULTY fallback", () => {
    const result = fillCase({
      ...baseCase,
      attending: "NOBODY HERE",
      defaultAttending: "",
      showWarnings: true,
    });
    expect(result.warnings.some((w) => w.includes("FACULTY"))).toBe(true);
  });

  it("records warning when using default attending", () => {
    const result = fillCase({
      ...baseCase,
      attending: "NOTFOUND",
      defaultAttending: "FACULTY, FACULTY",
      showWarnings: true,
    });
    expect(result.warnings).toContain(
      'No single match for attending "NOTFOUND", used default FACULTY, FACULTY',
    );
  });

  it.each(["SMITH, J", "SMITH J."])(
    "selects an attending written differently and says so: %s",
    (attending) => {
      const result = fillCase({ ...baseCase, ageCategory: "d", attending });
      expect(document.getElementById("Attendings").value).toBe("100");
      expect(result.warnings).toEqual([
        `Attending "${attending}" matched to "SMITH, JOHN"`,
      ]);
    },
  );

  it("uses FACULTY for a last name that is not in the list", () => {
    const result = fillCase({ ...baseCase, attending: "SMIT, JOHN" });
    expect(document.getElementById("Attendings").value).toBe("102");
    expect(result.warnings).toContain(
      'No single match for attending "SMIT, JOHN", used FACULTY, FACULTY',
    );
  });

  it("adds no note for an exact attending", () => {
    const result = fillCase({ ...baseCase, ageCategory: "d" });
    expect(result.warnings).toEqual([]);
  });

  it("does not choose between two attendings that match equally well", () => {
    const select = document.getElementById("Attendings");
    select.insertAdjacentHTML(
      "beforeend",
      '<option value="104">SMITH, JAMES</option>',
    );
    const result = fillCase({ ...baseCase, attending: "SMITH, J" });
    expect(select.value).toBe("102");
    expect(result.warnings).toContain(
      'No single match for attending "SMITH, J", used FACULTY, FACULTY',
    );
  });

  it("does not keep the previous attending when nothing matches", () => {
    const select = document.getElementById("Attendings");
    fillCase(baseCase);
    expect(select.value).toBe("100");
    select.querySelector('[value="102"]').remove();
    fillCase({ ...baseCase, attending: "NOBODY HERE" });
    expect(select.value).toBe("");
  });

  it("names the age ACGME will use when the case has none", () => {
    const result = fillCase({ ...baseCase, ageCategory: "" });
    expect(result.filled).not.toContain("age");
    expect(result.warnings).toContain('Age not set. ACGME has "Adult"');
  });

  it("reports a field that ACGME does not offer", () => {
    document.getElementById("156632").remove();
    const result = fillCase({ ...baseCase, asa: "2" });
    expect(result.filled).not.toContain("asa");
    expect(result.success).toBe(false);
    expect(result.errors).toContain("Could not set ASA 2 in ACGME");
  });

  it("refuses the edit page of an existing case", () => {
    const form = document.querySelector("form");
    form.setAttribute("action", "/ads/CaseLogs/CaseEntry/Update/1");
    const result = fillCase({ ...baseCase });
    expect(result.success).toBe(false);
    expect(document.getElementById("Attendings").value).toBe("");
    form.setAttribute("action", "/ads/CaseLogs/CaseEntry/Insert");
    expect(fillCase({ ...baseCase }).success).toBe(true);
  });

  it.each([
    ["Edit/123", null, "post"],
    ["Edit/123", "/ads/CaseLogs/CaseEntry/Insert", "post"],
    ["New", null, "post"],
    ["New", "", "post"],
    ["New", "Insert", "get"],
    ["New", "https://other.example/ads/CaseLogs/CaseEntry/Insert", "post"],
    ["New", "Insert/123", "post"],
  ])(
    "leaves unsafe forms untouched on %s with action %s and method %s",
    (path, action, method) => {
      history.replaceState({}, "", `/ads/CaseLogs/CaseEntry/${path}`);
      const form = document.querySelector("form");
      if (action === null) form.removeAttribute("action");
      else form.setAttribute("action", action);
      form.method = method;
      const input = document.getElementById("caseIdInput");
      input.value = "Original";
      expect(fillCase(baseCase).success).toBe(false);
      expect(input.value).toBe("Original");
    },
  );

  it.each(["caseIdInput", "dateInput"])(
    "requires a usable %s and reads it back after page handlers",
    (id) => {
      const input = document.getElementById(id);
      const row = { ...baseCase, showWarnings: false };
      input.disabled = true;
      expect(fillCase(row).success).toBe(false);
      input.disabled = false;
      input.readOnly = true;
      expect(fillCase(row).success).toBe(false);
      input.readOnly = false;
      input.addEventListener("change", () => {
        input.value = "1/1/2001";
      });
      expect(fillCase(row).success).toBe(false);
      input.remove();
      expect(fillCase(row).success).toBe(false);
    },
  );

  it.each([{ caseId: " " }, { date: "2/30/2024" }])(
    "blocks invalid required data %o",
    (data) => {
      expect(fillCase({ ...baseCase, ...data }).success).toBe(false);
    },
  );

  it("allows harmless date padding", () => {
    const dateInput = document.getElementById("dateInput");
    dateInput.addEventListener("change", () => {
      dateInput.value = "01/05/2024";
    });
    expect(fillCase({ ...baseCase, date: "1/5/2024" }).success).toBe(true);
  });

  it.each(["disabled", "cancelled"])(
    "refuses to carry over a previous procedure if reset is %s",
    (mode) => {
      const previous = document.getElementById("156641");
      previous.checked = true;
      if (mode === "disabled") previous.disabled = true;
      else
        previous.addEventListener("click", (event) => event.preventDefault());
      const result = fillCase({ ...baseCase, showWarnings: false });
      expect(result.success).toBe(false);
      expect(result.errors[0]).toContain("clear");
      expect(checked("1256330")).toBe(false);
    },
  );

  it.each([
    ["1256330", {}],
    ["Institutions", { institution: "CHOP" }],
    ["PatientTypes", {}],
    ["n102", { anesthesia: "Spinal", neuraxialBlockadeSite: "Lumbar" }],
    ["CaseTypes_46", { lifeThreateningPathology: "Non-Trauma" }],
    [
      "156700",
      { isStandaloneLine: true, anesthesia: "", vascularAccess: "PA Catheter" },
    ],
  ])(
    "blocks a missing or disabled selection %s with warnings off",
    (id, fields) => {
      const row = { ...baseCase, ...fields, showWarnings: false };
      const el = document.getElementById(id);
      el.disabled = true;
      expect(fillCase(row).success).toBe(false);
      el.remove();
      expect(fillCase(row).success).toBe(false);
    },
  );

  it.each(["", "Ultrasound Guided"])(
    "requires a catheter even when vascular access is '%s'",
    (vascularAccess) => {
      const result = fillCase({
        ...baseCase,
        isStandaloneLine: true,
        anesthesia: "",
        vascularAccess,
      });
      expect(result.success).toBe(false);
      expect(result.errors[0]).toContain("catheter");
    },
  );

  it("sets age category select", () => {
    fillCase({ ...baseCase, ageCategory: "b" });
    expect(document.getElementById("PatientTypes").value).toBe("31");
  });

  it("checks ASA checkbox", () => {
    fillCase({ ...baseCase, asa: "1" });
    expect(checked("156628")).toBe(true);
  });

  it("checks emergency ASA variant", () => {
    fillCase({ ...baseCase, asa: "2E" });
    expect(checked("156633")).toBe(true);
  });

  it("checks anesthesia type checkbox", () => {
    fillCase({ ...baseCase, anesthesia: "MAC" });
    expect(checked("156641")).toBe(true);
  });

  it("checks airway device checkbox", () => {
    fillCase({ ...baseCase, airway: "Nasal ETT" });
    expect(checked("156655")).toBe(true);
  });

  it("keeps explicit parser values even with cardiac defaults off", () => {
    fillCase({
      ...baseCase,
      asa: "6",
      airway: "Double Lumen Tube",
      vascularAccess: "Pulmonary Artery Catheter",
      monitoring: "Electrophysiologic mon",
    });
    for (const id of ["156631", "1256336", "156700", "156708"])
      expect(checked(id)).toBe(true);
  });

  it("clears the previous case's radios, comments, and age on a second fill", () => {
    fillCase({
      ...baseCase,
      difficultAirway: "Anticipated",
      lifeThreateningPathology: "Trauma",
    });
    expect(checked("CaseTypes_148")).toBe(true);
    expect(checked("CaseTypes_134")).toBe(true);
    fillCase({ ...baseCase, ageCategory: "", comments: "" });
    expect(checked("CaseTypes_148")).toBe(false);
    expect(checked("CaseTypes_134")).toBe(false);
    expect(document.getElementById("Comments").value).toBe("");
    expect(document.getElementById("PatientTypes").value).toBe("");
  });

  it("preserves page defaults and manual changes on blank input", () => {
    const age = document.getElementById("PatientTypes");
    const comments = document.getElementById("Comments");
    age.value = "33";
    fillCase({ ...baseCase, ageCategory: "" });
    expect(age.value).toBe("33");
    comments.value = "Manual correction";
    fillCase({ ...baseCase, comments: "" });
    expect(comments.value).toBe("Manual correction");
  });

  it("respects cleared sites even when the original comments remain", () => {
    fillCase({
      ...baseCase,
      anesthesia: "PNB Single",
      peripheralNerveBlockadeSite: "",
      comments: "Block: Femoral",
    });
    expect(checked("156735")).toBe(false);
    fillCase({
      ...baseCase,
      anesthesia: "Epidural",
      neuraxialBlockadeSite: "",
      comments: "Block: Lumbar",
    });
    expect(checked("n102")).toBe(false);
  });

  it("handles ETT alias for Oral ETT", () => {
    fillCase({ ...baseCase, airway: "ETT" });
    expect(checked("156654")).toBe(true);
  });

  it("handles LMA alias for Supraglottic Airway", () => {
    fillCase({ ...baseCase, airway: "LMA", anesthesia: "GA" });
    expect(checked("1256333")).toBe(true);
  });

  it("handles Mask airway", () => {
    fillCase({ ...baseCase, airway: "Mask" });
    expect(checked("156650")).toBe(true);
  });

  it("handles DLT airway", () => {
    fillCase({ ...baseCase, airway: "DLT" });
    expect(checked("1256336")).toBe(true);
  });

  it("checks laryngoscopy type alongside airway device", () => {
    fillCase({ ...baseCase, airway: "Oral ETT; Video Laryngoscope" });
    expect(checked("156654")).toBe(true);
    expect(checked("1256335")).toBe(true);
  });

  it("ticks only what the popup sent, without defaults of its own", () => {
    const { filled } = fillCase({
      ...baseCase,
      asa: "5E",
      airway: "",
      procedureCategory: "Cardiac with CPB",
      vascularAccess: "Arterial Catheter",
    });
    expect(
      filled.filter((field) =>
        /^(airway|vascular|monitoring|life)/.test(field),
      ),
    ).toEqual(["vascular:Arterial Catheter"]);
    for (const id of ["156707", "1256339", "156693", "156700", "CaseTypes_46"])
      expect(checked(id)).toBe(false);
  });

  it("checks procedure category", () => {
    fillCase({ ...baseCase, procedureCategory: "Cardiac without CPB" });
    expect(checked("156682")).toBe(true);
  });

  it("skips procedure category for 'Other (procedure cat)'", () => {
    fillCase({
      ...baseCase,
      procedureCategory: "Other (procedure cat)",
    });
    // No cardiac codes should be checked
    expect(checked("156681")).toBe(false);
    expect(checked("156682")).toBe(false);
  });

  it("checks vascular access", () => {
    fillCase({ ...baseCase, vascularAccess: "Central Venous Catheter" });
    expect(checked("1256339")).toBe(true);
  });

  it("checks monitoring", () => {
    fillCase({ ...baseCase, monitoring: "Neuromonitoring" });
    expect(checked("156708")).toBe(true);
  });

  it("checks CSF Drain monitoring", () => {
    fillCase({ ...baseCase, monitoring: "CSF Drain" });
    expect(checked("1256341")).toBe(true);
  });

  it("checks difficult airway radio", () => {
    fillCase({ ...baseCase, difficultAirway: "Anticipated" });
    expect(document.getElementById("CaseTypes_148").checked).toBe(true);
  });

  it("checks unanticipated difficult airway radio", () => {
    fillCase({ ...baseCase, difficultAirway: "Unanticipated" });
    expect(document.getElementById("CaseTypes_149").checked).toBe(true);
  });

  it("checks explicit life-threatening pathology", () => {
    fillCase({ ...baseCase, lifeThreateningPathology: "Trauma" });
    expect(document.getElementById("CaseTypes_134").checked).toBe(true);
  });

  it("sets institution via INSTITUTION_MAP", () => {
    const result = fillCase({ ...baseCase, institution: "CHOP" });
    expect(result.filled).toContain("institution");
  });

  it("expands commentsContainer if it lacks show class", () => {
    const container = document.getElementById("commentsContainer");
    container.classList.remove("show");
    fillCase({ ...baseCase, comments: "Test comment" });
    expect(container.classList.contains("show")).toBe(true);
  });

  it("skips comments when commentsContainer already has show class", () => {
    document.getElementById("commentsContainer").classList.add("show");
    const result = fillCase({ ...baseCase, comments: "Comment" });
    expect(result.filled).toContain("comments");
  });

  it("handles alias procedure categories (Cesarean del)", () => {
    fillCase({
      ...baseCase,
      procedureCategory: "Cesarean del",
    });
    expect(checked("156692")).toBe(true);
  });

  it("handles alias procedure categories (Vaginal del)", () => {
    fillCase({
      ...baseCase,
      procedureCategory: "Vaginal del",
    });
    expect(checked("156690")).toBe(true);
  });

  it("handles alias Intracerebral procedure category", () => {
    fillCase({
      ...baseCase,
      procedureCategory: "Intracerebral",
    });
    expect(checked("156689")).toBe(true);
  });

  it("handles multi-item vascular access (semicolon-separated)", () => {
    fillCase({
      ...baseCase,
      vascularAccess: "Arterial Catheter; Ultrasound Guided",
    });
    expect(checked("1256338")).toBe(true);
    expect(checked("156693")).toBe(true);
  });

  it("handles multi-item monitoring (semicolon-separated)", () => {
    fillCase({ ...baseCase, monitoring: "TEE; Neuromonitoring" });
    expect(checked("156707")).toBe(true);
    expect(checked("156708")).toBe(true);
  });

  it("handles empty airway token gracefully", () => {
    const result = fillCase({ ...baseCase, airway: "" });
    expect(result.success).toBe(true);
  });

  it("skips empty segments in semicolon-separated airway", () => {
    // Trailing semicolon produces an empty token — triggers the !item return
    const result = fillCase({ ...baseCase, airway: "Nasal ETT;" });
    expect(result.success).toBe(true);
    expect(checked("156655")).toBe(true);
  });

  it("skips empty segments in semicolon-separated monitoring", () => {
    // Trailing semicolon produces an empty token — triggers the !item return
    const result = fillCase({ ...baseCase, monitoring: "Neuromonitoring;" });
    expect(result.success).toBe(true);
    expect(checked("156708")).toBe(true);
  });

  it("blocks when no attending matches and FACULTY fallback is absent", () => {
    // Remove FACULTY, FACULTY from DOM so facultyId lookup returns null
    const select = document.getElementById("Attendings");
    const facultyOpt = Array.from(select.options).find(
      (o) => o.text === "FACULTY, FACULTY",
    );
    if (facultyOpt) select.removeChild(facultyOpt);

    const result = fillCase({
      ...baseCase,
      attending: "NOBODY KNOWN",
      defaultAttending: "",
      showWarnings: true,
    });
    expect(result.success).toBe(false);
    expect(result.errors.some((w) => w.includes("no matching option"))).toBe(
      true,
    );
  });

  it("does not add warning for attending when showWarnings=false and it matches", () => {
    const result = fillCase({
      ...baseCase,
      attending: "SMITH, JOHN",
      showWarnings: false,
    });
    expect(result.warnings).toHaveLength(0);
  });

  it.each([
    ["CSE", false, true, true],
    ["GA; CSE", true, true, true],
    ["GA; Epidural", true, false, true],
    ["DPE", false, false, true],
    ["GA; DPE", true, false, true],
    ["Spinal", false, true, false],
    ["Epidural", false, false, true],
    ["GA", true, false, false],
  ])(
    "selects the individual anesthesia techniques for %s",
    (anesthesia, ga, spinal, epidural) => {
      fillCase({ ...baseCase, anesthesia: "CSE" });
      document.getElementById("156646").checked = true;
      const result = fillCase({ ...baseCase, anesthesia });
      expect(result.success).toBe(true);
      expect(result.filled).toContain("anesthesia");
      expect(checked("1256330")).toBe(ga);
      expect(checked("1256331")).toBe(spinal);
      expect(checked("1256332")).toBe(epidural);
      expect(checked("156646")).toBe(false);
    },
  );

  it.each(["CSE", "GA; CSE", "GA; Epidural", "Epidural"])(
    "blocks a partial %s fill even with warnings turned off",
    (anesthesia) => {
      document.getElementById("1256332").remove();
      const result = fillCase({
        ...baseCase,
        anesthesia,
        showWarnings: false,
      });
      expect(result.success).toBe(false);
      expect(result.filled).not.toContain("anesthesia");
      expect(result.errors[0]).toContain("Epidural");
    },
  );

  it.each([
    ["GA; Epidural", "1256331"],
    ["Epidural", "1256331"],
    ["CSE", "1256330"],
  ])(
    "blocks an unexpected checkbox for %s before saving",
    async (anesthesia, id) => {
      const request = prepareSubmission({ ...baseCase, anesthesia });
      document.getElementById(id).checked = true;
      const click = vi.spyOn(document.getElementById("submitButton"), "click");
      expect((await submitCase(request)).success).toBe(false);
      expect(click).not.toHaveBeenCalled();
    },
  );

  it("rechecks both CSE components just before submission", async () => {
    const request = prepareSubmission({ ...baseCase, anesthesia: "CSE" });
    document.getElementById("1256331").checked = false;
    const click = vi.spyOn(document.getElementById("submitButton"), "click");
    const result = await submitCase(request);
    expect(result.success).toBe(false);
    expect(result.errors[0]).toContain("Spinal");
    expect(click).not.toHaveBeenCalled();
  });

  it("refuses a second combined label or a missing GA component before saving", async () => {
    const request = prepareSubmission({ ...baseCase, anesthesia: "GA; CSE" });
    const click = vi.spyOn(document.getElementById("submitButton"), "click");
    document.getElementById("156646").checked = true;
    expect((await submitCase(request)).success).toBe(false);
    document.getElementById("156646").checked = false;
    document.getElementById("1256330").checked = false;
    expect((await submitCase(request)).success).toBe(false);
    expect(click).not.toHaveBeenCalled();
  });

  it("blocks unknown anesthesia type", () => {
    const result = fillCase({ ...baseCase, anesthesia: "UNKNOWN_TYPE" });
    expect(result.success).toBe(false);
  });

  it("blocks unknown ASA", () => {
    const result = fillCase({ ...baseCase, asa: "9" });
    expect(result.success).toBe(false);
  });

  it("handles PNB Single anesthesia", () => {
    fillCase({ ...baseCase, anesthesia: "PNB Single" });
    expect(checked("156648")).toBe(true);
  });

  it("handles PNB Continuous anesthesia", () => {
    fillCase({ ...baseCase, anesthesia: "PNB Continuous" });
    expect(checked("156647")).toBe(true);
  });

  it("maps standalone Block comments to peripheral block site checkbox", () => {
    fillCase({
      ...baseCase,
      anesthesia: "PNB Single",
      comments: "Procedure | Block: Adductor canal block",
    });
    expect(checked("1911477")).toBe(true);
  });

  it("maps multiple standalone block entries from comments", () => {
    fillCase({
      ...baseCase,
      anesthesia: "PNB Single",
      comments: "Procedure | Block: Femoral nerve block, Sciatic nerve block",
    });
    expect(checked("156735")).toBe(true);
    expect(checked("156736")).toBe(true);
  });

  it("queries peripheral block options once per fill", () => {
    const querySelectorAllSpy = vi.spyOn(document, "querySelectorAll");

    fillCase({
      ...baseCase,
      anesthesia: "PNB Single",
      comments: "Procedure | Block: Femoral nerve block, Sciatic nerve block",
    });

    const peripheralOptionCalls = querySelectorAllSpy.mock.calls.filter(
      ([selector]) =>
        selector ===
        'input.cbprocedureid[data-area="Peripheral Nerve Blockade Site (Optional)"]',
    );

    expect(peripheralOptionCalls).toHaveLength(1);
    querySelectorAllSpy.mockRestore();
  });

  it("fills explicit peripheral blockade site selections", () => {
    fillCase({
      ...baseCase,
      anesthesia: "PNB Single",
      peripheralNerveBlockadeSite: "Femoral; Sciatic",
      comments: "Procedure | Block: Adductor canal block",
    });

    expect(checked("156735")).toBe(true);
    expect(checked("156736")).toBe(true);
    expect(checked("1911477")).toBe(false);
  });

  it("fills explicit neuraxial blockade site selections", () => {
    fillCase({
      ...baseCase,
      anesthesia: "Spinal",
      neuraxialBlockadeSite: "Lumbar",
    });

    expect(checked("n102")).toBe(true);
  });

  it("maps unknown standalone block terms to Other peripheral site", () => {
    const result = fillCase({
      ...baseCase,
      anesthesia: "PNB Single",
      comments: "Procedure | Block: Brachial plexus block",
      showWarnings: true,
    });
    expect(checked("1256340")).toBe(true);
    expect(
      result.warnings.some((w) =>
        w.includes("Other - peripheral nerve blockade site"),
      ),
    ).toBe(true);
  });

  it("blocks a missing peripheral block selection even when warnings are off", () => {
    console.warn.mockClear();
    document.getElementById("1911477")?.remove();

    const result = fillCase({
      ...baseCase,
      anesthesia: "PNB Single",
      comments: "Procedure | Block: Adductor canal block",
      showWarnings: false,
    });

    expect(result.warnings).toEqual([]);
    expect(result.success).toBe(false);
    expect(result.errors[0]).toContain("peripheral block site");
    expect(console.warn).not.toHaveBeenCalled();
  });

  it("maps standalone Block comments to neuraxial site for neuraxial anesthesia", () => {
    const result = fillCase({
      ...baseCase,
      anesthesia: "Spinal",
      comments: "Procedure | Block: Lumbar",
      showWarnings: true,
    });
    expect(checked("n102")).toBe(true);
    expect(result.warnings).toEqual([]);
  });

  it("prefers explicit primaryBlock field when provided", () => {
    fillCase({
      ...baseCase,
      anesthesia: "PNB Single",
      comments: "Procedure | Block: Adductor canal block",
      primaryBlock: "Sciatic nerve block",
    });
    expect(checked("156736")).toBe(true);
    expect(checked("1911477")).toBe(false);
  });

  it("uses parseStandaloneRows primaryBlock output before conflicting comments", () => {
    const standaloneHeaders = [
      "Case ID",
      "Case Date",
      "Supervisor",
      "Age",
      "Original Procedure",
      "ASA Physical Status",
      "Procedure Category",
      "Procedure Name",
      "Primary Block",
    ];
    const standaloneRow = [
      "CASE-SA-100",
      "7/1/2023",
      "SMITH, JOHN",
      "a",
      "Procedure",
      "2",
      "Other (procedure cat)",
      "Peripheral nerve block",
      "Sciatic nerve block",
    ];
    const { cases } = Excel.parseStandaloneRows([
      standaloneHeaders,
      standaloneRow,
    ]);

    fillCase({
      ...baseCase,
      ...cases[0],
      comments: "Procedure | Block: Adductor canal block",
    });

    expect(cases[0].primaryBlock).toBe("Sciatic nerve block");
    expect(checked("156736")).toBe(true);
    expect(checked("1911477")).toBe(false);
  });

  it("handles Spinal anesthesia", () => {
    fillCase({ ...baseCase, anesthesia: "Spinal" });
    expect(checked("1256331")).toBe(true);
  });

  it("handles Direct Laryngoscope in airway", () => {
    fillCase({ ...baseCase, airway: "Direct Laryngoscope" });
    expect(checked("1256334")).toBe(true);
  });

  it("handles Flexible Bronchoscopic laryngoscopy", () => {
    fillCase({ ...baseCase, airway: "Flexible Bronchoscopic" });
    expect(checked("2298046")).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// submitCase
// ---------------------------------------------------------------------------

describe("submitCase", () => {
  let request;
  beforeEach(() => {
    vi.useFakeTimers();
    buildFormDOM();
    request = prepareSubmission();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it.each([true, false])(
    "invalidates the old request on a second fill, success=%s",
    async (valid) => {
      const next = fillCase({
        caseId: "A",
        date: valid ? request.date : "",
        anesthesia: "GA",
        comments: "SECOND",
      });
      expect(next.success).toBe(valid);
      expect(next.fillId).not.toBe(request.fillId);
      const click = vi.spyOn(document.getElementById("submitButton"), "click");
      expect((await submitCase(request)).success).toBe(false);
      expect(click).not.toHaveBeenCalled();
    },
  );

  it.each([
    ["form", "action", "Update/1"],
    ["form", "method", "get"],
    ["#submitButton", "type", "reset"],
    ["#submitButton", "formmethod", "get"],
    ["#submitButton", "formaction", "Update/1"],
  ])("rechecks %s %s before clicking", async (selector, attribute, value) => {
    const click = vi.spyOn(document.getElementById("submitButton"), "click");
    document.querySelector(selector).setAttribute(attribute, value);
    expect((await submitCase(request)).success).toBe(false);
    expect(click).not.toHaveBeenCalled();
  });

  it("will not submit a replacement form with identical controls", async () => {
    const form = document.querySelector("form");
    form.replaceWith(form.cloneNode(true));
    const click = vi.spyOn(document.getElementById("submitButton"), "click");
    expect((await submitCase(request)).success).toBe(false);
    expect(click).not.toHaveBeenCalled();
  });

  it("rejects a button owned by another form", async () => {
    const button = document.getElementById("submitButton");
    // happy-dom resolves the parent over the button's explicit form owner.
    vi.spyOn(button, "form", "get").mockReturnValue(
      document.createElement("form"),
    );
    const click = vi.spyOn(button, "click");
    expect((await submitCase(request)).success).toBe(false);
    expect(click).not.toHaveBeenCalled();
  });

  it("ignores buttons outside the case form", async () => {
    const button = document.getElementById("submitButton");
    document.body.prepend(button);
    const click = vi.spyOn(button, "click");
    expect((await submitCase(request)).success).toBe(false);
    expect(click).not.toHaveBeenCalled();
  });

  it.each([
    ["dateInput", "value", "01/01/2001"],
    ["dateInput", "disabled", true],
    ["1256330", "checked", false],
    ["156641", "checked", true],
    ["Attendings", "value", "100"],
  ])("rechecks %s.%s after filling", async (id, key, value) => {
    const click = vi.spyOn(document.getElementById("submitButton"), "click");
    document.getElementById(id)[key] = value;
    expect((await submitCase(request)).success).toBe(false);
    expect(click).not.toHaveBeenCalled();
  });

  it("rechecks the catheter before submitting a line with blank anesthesia", async () => {
    const line = prepareSubmission({
      isStandaloneLine: true,
      anesthesia: "",
      asa: "2",
      vascularAccess: "PA Catheter",
    });
    expect(checked("156700")).toBe(true);
    document.getElementById("156700").checked = false;
    const click = vi.spyOn(document.getElementById("submitButton"), "click");
    const outcome = await submitCase(line);
    expect(outcome.errors[0]).toContain("PA Catheter");
    expect(click).not.toHaveBeenCalled();
  });

  it("rejects a changed case ID before clicking Submit", async () => {
    const click = vi.spyOn(document.getElementById("submitButton"), "click");
    document.getElementById("caseIdInput").value = "B";
    const result = await submitCase(request);
    expect(result.success).toBe(false);
    expect(result.errors[0]).toContain("case ID");
    expect(click).not.toHaveBeenCalled();
  });

  it("clicks Submit once and never reports success itself", async () => {
    const click = vi.spyOn(document.getElementById("submitButton"), "click");
    const promise = submitCase(request);
    await vi.advanceTimersByTimeAsync(1000);
    expect(submitOutcome("A")).toEqual({ pending: true });
    expect(fillCase({ caseId: "B" }).errors[0]).toContain("already sent");
    expect((await submitCase(request)).errors[0]).toContain("already sent");
    await vi.runAllTimersAsync();
    expect(await promise).toMatchObject({ success: false, unconfirmed: true });
    expect(click).toHaveBeenCalledTimes(1);
  });

  it("returns error when no submit button found", async () => {
    document.getElementById("submitButton").remove();
    const result = await submitCase(request);
    expect(result.success).toBe(false);
    expect(result.errors[0]).toContain("Submit button not found");
  });

  it("does not count a click on a disabled button", async () => {
    document.getElementById("submitButton").disabled = true;
    const result = await submitCase(request);
    expect(result).toEqual({
      success: false,
      errors: ["The ACGME Submit button is not available."],
    });
  });

  it("returns errors the page shows after the click and allows another try", async () => {
    const message = "At least 1 selection is required.";
    document.getElementById("submitButton").addEventListener("click", () =>
      setTimeout(() => {
        document.getElementById("clienterrors").innerHTML =
          `<div class="alert alert-danger">${message}</div>`;
      }, 100),
    );
    const promise = submitCase(request);
    await vi.runAllTimersAsync();
    expect(await promise).toEqual({ success: false, errors: [message] });
    expect(
      fillCase({ caseId: "A", date: "1/15/2024", anesthesia: "GA" }).success,
    ).toBe(true);
  });

  it("does not blame a new submit for errors left from the last one", async () => {
    document.body.insertAdjacentHTML(
      "beforeend",
      `<span class="field-validation-error">Old error</span>
       <div class="validation-summary-errors"><ul><li>Old error</li></ul></div>`,
    );
    const promise = submitCase(request);
    await vi.runAllTimersAsync();
    expect((await promise).unconfirmed).toBe(true);
    expect(
      document.querySelector(".validation-summary-errors ul"),
    ).not.toBeNull();
  });

  it("finds button via fallback selectors", async () => {
    document.getElementById("submitButton").removeAttribute("id");
    const btn = document.querySelector('button[type="submit"]');
    const clickSpy = vi.spyOn(btn, "click");
    const promise = submitCase(request);
    await vi.runAllTimersAsync();
    await promise;
    expect(clickSpy).toHaveBeenCalled();
  });
});

describe("submitOutcome", () => {
  const show = (caseId, alert = "") => {
    buildFormDOM();
    document.getElementById("caseIdInput").value = caseId;
    document.body.insertAdjacentHTML("beforeend", alert);
    return submitOutcome("A");
  };
  const danger = '<div class="alert alert-danger">Refused</div>';

  it("trusts the ACGME success banner", () => {
    expect(show("", '<div class="alert alert-success">Saved</div>')).toEqual({
      success: true,
    });
  });

  it("reports the errors of a refused case", () => {
    expect(show("A", danger)).toEqual({ success: false, errors: ["Refused"] });
  });

  const saved =
    '<div class="alert alert-success">Case saved successfully.</div>';
  it.each([
    "Case saved successfully.",
    "×  Case saved successfully.",
    "<strong>Success!</strong><br>Your case was saved.",
    "Case\n  has been saved successfully!",
  ])("accepts a visible case save confirmation: %s", (message) => {
    expect(show("", `<div class="alert-success">${message}</div>`)).toEqual({
      success: true,
    });
  });

  it("checks the same page again when the save banner arrives late", () => {
    expect(show("")).toEqual({ pending: true });
    document.body.insertAdjacentHTML("beforeend", saved);
    expect(submitOutcome("A")).toEqual({ success: true });
  });

  function dismissBanner(alert = saved) {
    show("", alert);
    captureSaveBanner();
    document.querySelector(".alert-success").hidden = true;
  }

  it("remembers a visible confirmation dismissed before the first poll", () => {
    dismissBanner();
    expect(submitOutcome("A")).toEqual({ success: true });
  });

  it("does not cache an initially hidden or conflicting banner", () => {
    dismissBanner('<div class="alert-success" hidden>Saved</div>');
    expect(submitOutcome("A")).toEqual({ pending: true });
    dismissBanner(saved + danger);
    document.querySelector(".alert-danger").remove();
    expect(submitOutcome("A")).toEqual({ pending: true });
  });

  it("still checks for errors after the banner disappears", () => {
    dismissBanner();
    document.body.insertAdjacentHTML("beforeend", danger);
    expect(submitOutcome("A").unconfirmed).toBe(true);
  });

  it("does not reuse a confirmation after navigation, form replacement or a new fill", () => {
    dismissBanner();
    window.dispatchEvent(new Event("pagehide"));
    expect(submitOutcome("A")).toEqual({ pending: true });
    dismissBanner();
    buildFormDOM();
    expect(submitOutcome("A")).toEqual({ pending: true });
    dismissBanner();
    prepareSubmission();
    document.getElementById("caseIdInput").value = "";
    expect(submitOutcome("A")).toEqual({ pending: true });
  });

  it("ignores a hidden success alert when a case was refused", () => {
    expect(
      show("A", `<div class="alert-success" hidden>Saved</div>${danger}`),
    ).toEqual({ success: false, errors: ["Refused"] });
  });

  it.each([
    ["a blank form", "", ""],
    [
      "a hidden message",
      "",
      '<div class="alert-success" style="display:none">Saved</div>',
    ],
    [
      "an unrelated success",
      "",
      '<div class="alert-success">Settings saved</div>',
    ],
    ["an empty message", "", '<div class="alert-success"></div>'],
    ["a hidden parent", "", `<div style="visibility:hidden">${saved}</div>`],
    ["a transparent message", "", `<div style="opacity:0">${saved}</div>`],
    ["an unrelated action", "", '<div class="alert-success">Added</div>'],
    [
      "a template",
      "",
      '<div class="alert-success">Success! Template saved.</div>',
    ],
    [
      "a partial failure",
      "",
      '<div class="alert-success">Case saved with errors</div>',
    ],
    ["the same case without a message", "A", ""],
  ])(
    "keeps waiting on %s without confirming the save",
    (_name, caseId, alert) => {
      expect(show(caseId, alert)).toEqual({ pending: true });
    },
  );

  it.each([
    ["a different ID", "B", ""],
    ["another case's success", "B", saved],
    ["a contradictory result", "A", saved + danger],
    ["a new form with an error", "", danger],
  ])("leaves %s unconfirmed", (_name, caseId, alert) => {
    expect(show(caseId, alert)).toMatchObject({
      success: false,
      unconfirmed: true,
    });
  });

  it("does not accept an edit page's save confirmation", () => {
    buildFormDOM();
    history.replaceState({}, "", "/ads/CaseLogs/CaseEntry/Edit/123");
    document.body.insertAdjacentHTML("beforeend", saved);
    expect(submitOutcome("A").unconfirmed).toBe(true);
  });

  it("leaves a page without the case form unconfirmed", () => {
    document.body.innerHTML = "<h1>Sign in</h1>";
    expect(submitOutcome("A").unconfirmed).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// Message listener (captured from addListener mock)
// ---------------------------------------------------------------------------

describe("chrome.runtime.onMessage listener", () => {
  beforeEach(() => {
    buildFormDOM();
  });

  it("is the handler content.js registered with chrome.runtime", () => {
    expect(registeredListener).toBe(handleMessage);
  });

  it("handles fillCase action and calls sendResponse with result", () => {
    const sendResponse = vi.fn();
    const caseData = {
      caseId: "A",
      date: "1/15/2024",
      attending: "",
      ageCategory: "",
      comments: "",
      asa: "",
      anesthesia: "",
      airway: "",
      difficultAirway: "",
      procedureCategory: "",
      vascularAccess: "",
      monitoring: "",
      institution: "",
      defaultAttending: "",
      showWarnings: false,
    };
    const keepOpen = handleMessage(
      { action: "fillCase", data: caseData },
      {},
      sendResponse,
    );
    expect(keepOpen).toBe(true);
    expect(sendResponse).toHaveBeenCalledWith({
      success: true,
      result: expect.objectContaining({ success: true }),
    });
  });

  it("handles fillCase action when fillCase throws", () => {
    const sendResponse = vi.fn();
    // Pass undefined as data to trigger an error inside fillCase
    handleMessage({ action: "fillCase", data: undefined }, {}, sendResponse);
    expect(sendResponse).toHaveBeenCalledWith(
      expect.objectContaining({ success: false }),
    );
  });

  it("handles submitCase action asynchronously", async () => {
    vi.useFakeTimers();
    const sendResponse = vi.fn();
    handleMessage(
      { action: "submitCase", ...prepareSubmission() },
      {},
      sendResponse,
    );
    await vi.runAllTimersAsync();
    expect(sendResponse).toHaveBeenCalled();
    vi.useRealTimers();
  });

  it.each([
    { caseId: "B", anesthesia: "GA" },
    { date: "1/16/2024" },
    { fillId: undefined },
    { caseId: "A", anesthesia: "CSE" },
  ])("checks the case the popup names before submitting: %o", async (sent) => {
    const request = prepareSubmission();
    const click = vi.spyOn(document.getElementById("submitButton"), "click");
    const sendResponse = vi.fn();
    handleMessage(
      { action: "submitCase", ...request, ...sent },
      {},
      sendResponse,
    );
    await vi.waitFor(() =>
      expect(sendResponse).toHaveBeenCalledWith(
        expect.objectContaining({ success: false }),
      ),
    );
    expect(click).not.toHaveBeenCalled();
  });

  it("handles getAttendingOptions action", () => {
    const sendResponse = vi.fn();
    const keepOpen = handleMessage(
      { action: "getAttendingOptions" },
      {},
      sendResponse,
    );
    expect(keepOpen).toBe(true);
    expect(sendResponse).toHaveBeenCalledWith(
      expect.objectContaining({ success: true, options: expect.any(Array) }),
    );
  });

  it("returns false for unknown action", () => {
    const sendResponse = vi.fn();
    const result = handleMessage({ action: "unknownAction" }, {}, sendResponse);
    expect(result).toBe(false);
    expect(sendResponse).not.toHaveBeenCalled();
  });

  it("handles submitCase rejection by sending error response", async () => {
    vi.useFakeTimers();
    const btn = document.getElementById("submitButton");
    btn.click = () => {
      throw new Error("click failed");
    };
    const sendResponse = vi.fn();
    handleMessage(
      { action: "submitCase", ...prepareSubmission() },
      {},
      sendResponse,
    );
    await vi.runAllTimersAsync();
    expect(sendResponse).toHaveBeenCalledWith(
      expect.objectContaining({ success: false, unconfirmed: true }),
    );
    vi.useRealTimers();
  });

  it("handles getAttendingOptions error by sending error response", () => {
    const select = document.getElementById("Attendings");
    Object.defineProperty(select, "options", {
      get() {
        throw new Error("options error");
      },
      configurable: true,
    });
    const sendResponse = vi.fn();
    handleMessage({ action: "getAttendingOptions" }, {}, sendResponse);
    expect(sendResponse).toHaveBeenCalledWith(
      expect.objectContaining({ success: false }),
    );
  });
});
