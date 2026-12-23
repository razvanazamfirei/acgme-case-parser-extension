/**
 * Loads local target.html (if present) and runs fillCase — verification only.
 */
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { beforeEach, describe, expect, it } from "vitest";
import "../../src/content/content.js";

const root = join(dirname(fileURLToPath(import.meta.url)), "../..");
const targetPath = join(root, "target.html");

const contentTestApi = globalThis.__CONTENT_TEST_API__;
const { fillCase, getFieldId } = contentTestApi ?? {};

describe.skipIf(!existsSync(targetPath))(
  "target.html fillCase integration",
  () => {
    beforeEach(() => {
      history.replaceState({}, "", "/ads/CaseLogs/CaseEntry/New");
      const html = readFileSync(targetPath, "utf8");
      document.documentElement.innerHTML = html;
    });

    it("resolves case id and date fields", () => {
      expect(getFieldId("caseId")).toBe(
        "71291aeec5a9d7383731151a615f5f0d3418ffdea0630e0b8dfab7161a5854b8",
      );
      expect(getFieldId("date")).toBe(
        "5b1ce523d862b284baf78d6c3d9a600a957dbf929d880ddc9256ac5e8dd02b54",
      );
    });

    it.each([
      ["CSE", false, true, true],
      ["GA; CSE", true, true, true],
      ["GA; Epidural", true, false, true],
      ["Epidural", false, false, true],
      ["Spinal", false, true, false],
      ["GA", true, false, false],
    ])(
      "fills only the expected techniques for %s on the ACGME snapshot",
      (anesthesia, ga, spinal, epidural) => {
        const result = fillCase({
          caseId: "VERIFY-001",
          date: "5/17/2026",
          anesthesia,
        });
        expect(result.success).toBe(true);
        expect(document.getElementById("1256331").checked).toBe(spinal);
        expect(document.getElementById("1256332").checked).toBe(epidural);
        expect(document.getElementById("156646").checked).toBe(false);
        expect(document.getElementById("156757").checked).toBe(false);
        expect(document.getElementById("1256330").checked).toBe(ga);
      },
    );

    it("refuses the form when it saves over an existing case", () => {
      const { form } = document.getElementById(getFieldId("caseId"));
      form.setAttribute("action", "/ads/CaseLogs/CaseEntry/Edit/1");
      expect(
        fillCase({ caseId: "VERIFY-001", date: "5/17/2026", anesthesia: "GA" })
          .success,
      ).toBe(false);
      expect(document.getElementById("1256330").checked).toBe(false);
    });

    it("fills the mapped selections and clears them between cases", () => {
      fillCase({
        caseId: "VERIFY-001",
        date: "5/17/2026",
        asa: "6",
        airway: "LMA",
        vascularAccess: "PA Catheter",
        monitoring: "Neuromonitoring",
        lifeThreateningPathology: "Trauma",
        difficultAirway: "Anticipated",
      });
      const ids = [
        "156631",
        "1256333",
        "156700",
        "156708",
        "CaseTypes_134",
        "CaseTypes_148",
      ];
      for (const id of ids)
        expect(document.getElementById(id).checked).toBe(true);
      fillCase({
        caseId: "VERIFY-001",
        date: "5/17/2026",
        anesthesia: "GA",
        airway: "Double Lumen Tube",
      });
      for (const id of ids)
        expect(document.getElementById(id).checked).toBe(false);
      expect(document.getElementById("1256336").checked).toBe(true);
    });

    it("fills a representative case on real ACGME DOM snapshot", () => {
      const result = fillCase({
        caseId: "VERIFY-001",
        date: "5/17/2026",
        attending: "Augoustides, Yianni",
        ageCategory: "d",
        institution: "HUP",
        asa: "3",
        anesthesia: "GA",
        airway: "Oral ETT",
        procedureCategory: "Cardiac without CPB",
        vascularAccess: "Arterial Catheter",
        monitoring: "TEE",
        comments: "Verification run | Block: lumbar",
        showWarnings: true,
      });

      expect(result.errors).toEqual([]);
      expect(result.filled).toContain("caseId");
      expect(result.filled).toContain("date");
      expect(result.filled).toContain("institution");
      expect(result.filled).toContain("attending");
      expect(result.filled).toContain("age");
      expect(result.filled).toContain("asa");
      expect(result.filled).toContain("anesthesia");

      const caseIdField = getFieldId("caseId");
      expect(document.getElementById(caseIdField).value).toBe("VERIFY-001");
      expect(document.getElementById("156634").checked).toBe(true);
      expect(document.getElementById("1256330").checked).toBe(true);
      expect(document.getElementById("156654").checked).toBe(true);
      expect(document.getElementById("Institutions").value).toBe("12748");
      expect(document.getElementById("PatientTypes").value).toBe("33");
      expect(document.getElementById("Comments").value).toContain(
        "Verification",
      );
    });
  },
);
