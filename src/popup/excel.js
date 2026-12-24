/**
 * Excel file parsing
 */

import { normalizeTechnique } from "../shared/anesthesia.js";
import { formatCaseDate } from "../shared/dates.js";
import {
  EXPECTED_COLUMNS,
  OPTIONAL_COLUMNS,
  REQUIRED_COLUMNS,
  STANDALONE_EXPECTED_COLUMNS,
  STANDALONE_OPTIONAL_COLUMNS,
  STANDALONE_REQUIRED_COLUMNS,
} from "./constants.js";

// Maps standalone "Procedure Name" values to caseData fields
const STANDALONE_PROCEDURE_MAP = {
  "Intubation complex": { anesthesia: "GA", airway: "Oral ETT" },
  "Intubation routine": { anesthesia: "GA", airway: "Oral ETT" },
  LMA: { anesthesia: "GA", airway: "LMA" },
  "Arterial line": { vascularAccess: "Arterial Catheter" },
  "PA catheter": { vascularAccess: "Pulmonary Artery Catheter" },
  "Epidural Blood Patch": { anesthesia: "Epidural" },
  Epidural: { anesthesia: "Epidural" },
  CSE: { anesthesia: "CSE" },
  "GA; CSE": { anesthesia: "GA; CSE" },
  "GA; Epidural": { anesthesia: "GA; Epidural" },
  Spinal: { anesthesia: "Spinal" },
  "Peripheral nerve block": { anesthesia: "PNB Single" },
};

// Normalized (lowercase) lookup built once to handle source casing differences
const STANDALONE_PROCEDURE_MAP_LOWER = Object.fromEntries(
  Object.entries(STANDALONE_PROCEDURE_MAP).map(([k, v]) => [
    k.toLowerCase(),
    v,
  ]),
);

const METADATA_SHEET_NAMES = new Set(["_meta", "info"]);

export function readWorkbook(file, data) {
  if (file.name?.toLowerCase().endsWith(".csv")) {
    // Keep IDs as text, even when they look like numbers or dates.
    let text;
    try {
      text = new TextDecoder("utf-8", { fatal: true }).decode(data);
    } catch {
      return XLSX.read(data, { type: "array", raw: true });
    }
    return XLSX.read(text, { type: "string", raw: true });
  }
  return XLSX.read(data, { type: "array" });
}

const hasValue = (row) => row.some((cell) => String(cell ?? "").trim());

const withoutIdWarning = (count) =>
  `Rows without a Case ID were not loaded: ${count}`;

export const Excel = {
  async parseFile(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();

      reader.onload = (e) => {
        try {
          const data = new Uint8Array(e.target.result);
          const workbook = readWorkbook(file, data);
          resolve(this.parseWorkbook(workbook).result);
        } catch (err) {
          reject(err);
        }
      };

      reader.onerror = () => reject(new Error("Failed to read file"));
      reader.readAsArrayBuffer(file);
    });
  },

  parseWorkbook(workbook) {
    const meta = this.readMeta(workbook);
    const sheetName = this.findDataSheetName(workbook);
    if (!sheetName) throw new Error("No data sheet found");
    const sheet = workbook.Sheets[sheetName];
    const rows = XLSX.utils.sheet_to_json(sheet, { header: 1 });
    if (rows.length < 2) throw new Error("File has no data rows");

    const result = this.parseRows(rows, meta, {
      sheet,
      date1904: workbook.Workbook?.WBProps?.date1904,
    });
    return { result, headers: rows[0] };
  },

  readMeta(workbook) {
    const metaSheetName =
      workbook.SheetNames.find((name) => name === "_meta") ||
      workbook.SheetNames.find((name) => this.isMetadataSheetName(name));
    const metaSheet = metaSheetName ? workbook.Sheets[metaSheetName] : null;
    if (!metaSheet) {
      return { version: "1", formatType: undefined };
    }

    const rows = XLSX.utils.sheet_to_json(metaSheet, { header: 1 });
    const meta = {};
    for (let i = 1; i < rows.length; i++) {
      const row = rows[i];
      if (row?.[0] && row[1] !== undefined) {
        const key = this.normalizeMetaKey(row[0]);
        if (key) {
          meta[key] = String(row[1]);
        }
      }
    }

    return {
      version: meta.version || "1",
      formatType: meta.format_type?.trim().toLowerCase() || undefined,
    };
  },

  isMetadataSheetName(name) {
    return METADATA_SHEET_NAMES.has(
      String(name || "")
        .trim()
        .toLowerCase(),
    );
  },

  normalizeMetaKey(key) {
    return String(key || "")
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "_")
      .replace(/^_+|_+$/g, "");
  },

  findDataSheetName(workbook) {
    const sheetNames = workbook.SheetNames || [];
    const caseLogSheet = sheetNames.find(
      (name) =>
        String(name || "")
          .trim()
          .toLowerCase() === "caselog",
    );
    if (caseLogSheet) {
      return caseLogSheet;
    }

    return sheetNames.find((name) => !this.isMetadataSheetName(name));
  },

  parseRows(rows, meta = {}, options) {
    // CSVs and copied worksheets may lose the workbook's format metadata.
    const headers = Array.from(rows[0], (h) =>
      String(h || "")
        .trim()
        .toLowerCase(),
    );
    const formatType =
      meta.formatType ||
      (headers.includes("procedure name") &&
      !headers.includes("anesthesia type")
        ? "standalone"
        : "caselog");

    const result =
      formatType === "standalone"
        ? this.parseStandaloneRows(rows, options)
        : this.parseCaselogRows(rows, options);
    return { ...result, formatType };
  },

  parseCaselogRows(rows, { sheet, date1904 } = {}) {
    const headers = Array.from(rows[0], (h) => String(h || "").trim());
    const mappingResult = this.mapColumns(
      headers,
      EXPECTED_COLUMNS,
      REQUIRED_COLUMNS,
      OPTIONAL_COLUMNS,
    );
    if (mappingResult.missingRequired.length > 0) {
      throw new Error(
        `Missing required columns: ${mappingResult.missingRequired.join(", ")}`,
      );
    }

    const colIndex = mappingResult.colIndex;
    const cases = [];
    let withoutId = 0;

    for (let i = 1; i < rows.length; i++) {
      const row = rows[i];
      if (!row || row.length === 0) {
        continue;
      }

      let airwayStr = this.getString(row, colIndex["Airway Management"]);
      let difficultAirway = "";
      if (airwayStr) {
        const airwayTokens = airwayStr.split(";").map((t) => t.trim());
        if (airwayTokens.some((t) => t === "Difficult Airway")) {
          difficultAirway = "Unanticipated";
          airwayStr = airwayTokens
            .filter((t) => t !== "Difficult Airway")
            .join("; ");
        }
      }

      const caseData = {
        caseId: this.caseIdText(row, colIndex["Case ID"], sheet, i),
        date: this.formatDate(row[colIndex["Case Date"]], date1904),
        attending: this.getString(row, colIndex.Supervisor),
        ageCategory: this.getString(row, colIndex.Age),
        comments: this.getString(row, colIndex["Original Procedure"]),
        asa: this.getString(row, colIndex["ASA Physical Status"]),
        anesthesia: normalizeTechnique(
          this.getString(row, colIndex["Anesthesia Type"]),
        ),
        airway: airwayStr,
        difficultAirway: difficultAirway,
        procedureCategory: this.getString(row, colIndex["Procedure Category"]),
        vascularAccess: this.getString(
          row,
          colIndex["Specialized Vascular Access"],
        ),
        monitoring: this.getString(
          row,
          colIndex["Specialized Monitoring Techniques"],
        ),
      };

      if (caseData.caseId) {
        cases.push(caseData);
      } else if (hasValue(row)) {
        withoutId++;
      }
    }

    if (withoutId > 0) mappingResult.warnings = [withoutIdWarning(withoutId)];

    return { cases, mappingResult };
  },

  parseStandaloneRows(rows, { sheet, date1904 } = {}) {
    const headers = Array.from(rows[0], (h) => String(h || "").trim());
    const mappingResult = this.mapColumns(
      headers,
      STANDALONE_EXPECTED_COLUMNS,
      STANDALONE_REQUIRED_COLUMNS,
      STANDALONE_OPTIONAL_COLUMNS,
    );
    if (mappingResult.missingRequired.length > 0) {
      throw new Error(
        `Missing required columns: ${mappingResult.missingRequired.join(", ")}`,
      );
    }

    const colIndex = mappingResult.colIndex;
    const cases = [];
    const unknownProcedures = new Set();
    let withoutId = 0;

    for (let i = 1; i < rows.length; i++) {
      const row = rows[i];
      if (!row || row.length === 0) {
        continue;
      }

      const procedureName = normalizeTechnique(
        this.getString(row, colIndex["Procedure Name"]),
      );
      const primaryBlock = this.getString(row, colIndex["Primary Block"]);
      const procedureNameLower = procedureName.toLowerCase();
      const knownProcedure = Object.hasOwn(
        STANDALONE_PROCEDURE_MAP_LOWER,
        procedureNameLower,
      );
      const procedureFields = knownProcedure
        ? STANDALONE_PROCEDURE_MAP_LOWER[procedureNameLower]
        : {};

      let comments = this.getString(row, colIndex["Original Procedure"]);
      if (primaryBlock) {
        comments = comments
          ? `${comments} | Block: ${primaryBlock}`
          : `Block: ${primaryBlock}`;
      }

      const caseData = {
        caseId: this.caseIdText(row, colIndex["Case ID"], sheet, i),
        date: this.formatDate(row[colIndex["Case Date"]], date1904),
        attending: this.getString(row, colIndex.Supervisor),
        ageCategory: this.getString(row, colIndex.Age),
        comments,
        primaryBlock,
        isStandalone: true,
        isStandaloneLine: Boolean(procedureFields.vascularAccess),
        asa: this.getString(row, colIndex["ASA Physical Status"]),
        anesthesia: procedureFields.anesthesia || "",
        airway: procedureFields.airway || "",
        difficultAirway: "",
        procedureCategory: this.getString(row, colIndex["Procedure Category"]),
        vascularAccess: procedureFields.vascularAccess || "",
        monitoring: "",
      };

      if (!caseData.caseId) {
        if (hasValue(row)) withoutId++;
        continue;
      }
      if (procedureName && !knownProcedure) {
        unknownProcedures.add(procedureName);
        caseData.unknownProcedure = procedureName;
      }
      cases.push(caseData);
    }

    const warnings = [];
    if (unknownProcedures.size > 0) {
      warnings.push(
        `Unknown procedure names (fields left blank): ${[...unknownProcedures].join(", ")}`,
      );
    }
    if (withoutId > 0) warnings.push(withoutIdWarning(withoutId));
    if (warnings.length > 0) mappingResult.warnings = warnings;

    return { cases, mappingResult };
  },

  mapColumns(headers, expectedCols, requiredCols, optionalCols) {
    const colIndex = {};
    const mapped = [];
    const missing = [];
    const missingRequired = [];
    const missingOptional = [];

    expectedCols.forEach((col) => {
      const idx = headers.findIndex(
        (h) => h.toLowerCase() === col.toLowerCase(),
      );
      if (idx === -1) {
        missing.push(col);
        if (requiredCols.includes(col)) {
          missingRequired.push(col);
        } else if (optionalCols.includes(col)) {
          missingOptional.push(col);
        }
      } else {
        colIndex[col] = idx;
        mapped.push(col);
      }
    });

    return {
      colIndex,
      mapped,
      missing,
      missingRequired,
      missingOptional,
    };
  },

  getString(row, idx) {
    if (idx === undefined || idx === null) {
      return "";
    }
    const val = row[idx];
    if (val === null || val === undefined) {
      return "";
    }
    return String(val).trim();
  },

  caseIdText(row, index, sheet, rowNumber) {
    const raw = this.getString(row, index);
    if (!sheet?.["!ref"] || typeof row[index] !== "number") return raw;

    // Array offsets are relative to the first used cell in the sheet.
    const start = XLSX.utils.decode_range(sheet["!ref"]).s;
    const address = XLSX.utils.encode_cell({
      r: start.r + rowNumber,
      c: start.c + index,
    });
    const display = sheet[address]?.w?.trim();
    // Reject rounded and scientific display formats. Only restore padding.
    return /^0\d+$/.test(display) &&
      display === raw.padStart(display.length, "0")
      ? display
      : raw;
  },

  formatDate(value, date1904) {
    // Keep invalid input visible for correction in the popup.
    return formatCaseDate(value, date1904) || String(value || "").trim();
  },
};
