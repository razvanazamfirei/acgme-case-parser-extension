import { Buffer } from "node:buffer";
import fs from "node:fs";
import vm from "node:vm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Excel } from "../src/popup/excel.js";

// Exercise the same XLSX bundle and FileReader path as a real file upload.
const sandbox = {};
vm.runInNewContext(fs.readFileSync("public/xlsx.min.js", "utf8"), sandbox);
const xlsx = sandbox.XLSX;

const headers = [
  "Case ID",
  "Case Date",
  "Supervisor",
  "Age",
  "Original Procedure",
  "ASA Physical Status",
  "Procedure Category",
  "Procedure Name",
  "Primary Block",
  "Unmatched Primary Block (Original)",
];

const exports = [
  {
    name: "prior epidural label",
    procedure: "DPE",
    category: "Vaginal Delivery",
    block: "Lumbar",
    anesthesia: "Epidural",
    vascularAccess: "",
  },
  {
    name: "mixed epidural",
    procedure: "GA; Dural puncture epidural",
    category: "Vaginal Delivery",
    block: "Lumbar",
    anesthesia: "GA; Epidural",
    vascularAccess: "",
  },
  {
    name: "mixed cse",
    procedure: "GA; Combined spinal-epidural",
    category: "Vaginal Delivery",
    block: "Lumbar",
    anesthesia: "GA; CSE",
    vascularAccess: "",
  },
  {
    name: "cse",
    procedure: "CSE",
    category: "Vaginal Delivery",
    block: "Lumbar",
    anesthesia: "CSE",
    vascularAccess: "",
  },
  {
    name: "combined",
    procedure: "Combined spinal-epidural",
    category: "Vaginal Delivery",
    block: "Lumbar",
    anesthesia: "CSE",
    vascularAccess: "",
  },
  {
    name: "ob",
    procedure: "Epidural",
    category: "Vaginal Delivery",
    block: "Lumbar",
    anesthesia: "Epidural",
    vascularAccess: "",
  },
  {
    name: "blocks",
    procedure: "Peripheral nerve block",
    category: "Other (procedure cat)",
    block: "Adductor canal",
    anesthesia: "PNB Single",
    vascularAccess: "",
  },
  {
    name: "procedures",
    procedure: "PA catheter",
    category: "Other (procedure cat)",
    block: "",
    anesthesia: "",
    vascularAccess: "Pulmonary Artery Catheter",
  },
];

beforeEach(() => {
  vi.stubGlobal("XLSX", xlsx);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe.each(exports)("$name file uploads", (record) => {
  it.each([
    "xlsx with metadata",
    "xlsx without metadata",
    "xlsx with version only",
    "csv",
  ])("imports %s with the standalone export columns", async (format) => {
    const worksheet = xlsx.utils.aoa_to_sheet([
      headers,
      [
        "TEST-001",
        "9/1/2026",
        "Test Attending",
        "d. >= 12 yr. and < 65 yr.",
        "Test procedure",
        "2",
        record.category,
        record.procedure,
        record.block,
        "",
      ],
    ]);
    const workbook = xlsx.utils.book_new();
    xlsx.utils.book_append_sheet(workbook, worksheet, "CaseLog");
    if (
      format === "xlsx with metadata" ||
      format === "xlsx with version only"
    ) {
      const meta = xlsx.utils.aoa_to_sheet([
        ["key", "value"],
        ["version", "2"],
        ["format_type", format === "xlsx with metadata" ? "standalone" : ""],
      ]);
      xlsx.utils.book_append_sheet(workbook, meta, "_meta");
    }

    const bookType = format === "csv" ? "csv" : "xlsx";
    const file = new File(
      [new Uint8Array(xlsx.write(workbook, { type: "array", bookType }))],
      `Test_${record.name}.${bookType}`,
    );
    const { cases, mappingResult } = await Excel.parseFile(file);

    expect(cases).toEqual([
      expect.objectContaining({
        caseId: "TEST-001",
        date: "9/1/2026",
        attending: "Test Attending",
        ageCategory: "d. >= 12 yr. and < 65 yr.",
        asa: "2",
        procedureCategory: record.category,
        anesthesia: record.anesthesia,
        vascularAccess: record.vascularAccess,
        primaryBlock: record.block,
        comments: record.block
          ? `Test procedure | Block: ${record.block}`
          : "Test procedure",
      }),
    ]);
    expect(mappingResult.missingRequired).toEqual([]);
    expect(mappingResult.warnings).toBeUndefined();
  });
});

it.each(["utf8", "latin1"])("preserves names in %s CSVs", async (encoding) => {
  const csv = [
    headers.join(","),
    "TEST-1,9/1/2026,Müller,Adult,Test,2,Other,Epidural,Lumbar,",
  ].join("\r\n");
  const file = new File([Buffer.from(csv, encoding)], "standalone.csv");
  const { cases } = await Excel.parseFile(file);
  expect(cases[0]).toMatchObject({
    attending: "Müller",
    anesthesia: "Epidural",
  });
});

it.each([
  ["MAC", "MAC"],
  ["CSE", "CSE"],
  ["GA; CSE", "GA; CSE"],
  ["Combined spinal–epidural", "CSE"],
  ["ga ; combined spinal epidural", "GA; CSE"],
  ["dpe", "Epidural"],
  ["Dural-puncture epidural (DPE)", "Epidural"],
  ["GA; DPE", "GA; Epidural"],
  ["GA; Dural puncture epidural", "GA; Epidural"],
  ["GA; Epidural", "GA; Epidural"],
  ["Epidural", "Epidural"],
  ["No DPE", "No DPE"],
])("imports %s from the Anesthesia Type column", async (input, expected) => {
  const worksheet = xlsx.utils.aoa_to_sheet([
    [
      "Case ID",
      "Case Date",
      "Supervisor",
      "Age",
      "Original Procedure",
      "ASA Physical Status",
      "Anesthesia Type",
      "Procedure Category",
    ],
    [
      "TEST-002",
      "9/1/2026",
      "Test Attending",
      "Adult",
      "Test",
      "2",
      input,
      "Other",
    ],
  ]);
  const file = new File(
    [xlsx.utils.sheet_to_csv(worksheet)],
    "Test_all_cases.csv",
  );
  const { cases, formatType } = await Excel.parseFile(file);
  expect(formatType).toBe("caselog");
  expect(cases[0]).toMatchObject({ caseId: "TEST-002", anesthesia: expected });
});

it.each(["standalone", "caselog"])(
  "preserves padded numeric IDs and 1904 dates in offset %s sheets",
  async (format) => {
    const columns = headers.map((column) =>
      format === "caselog" && column === "Procedure Name"
        ? "Anesthesia Type"
        : column,
    );
    const sheet = xlsx.utils.aoa_to_sheet([]);
    xlsx.utils.sheet_add_aoa(
      sheet,
      [
        columns,
        [42, 43844.75, "Test", "d", "", "2", "Other", "Epidural"],
        [123456, 0, "Test", "d", "", "2", "Other", "Epidural"],
        [9.9, 1, "Test", "d", "", "2", "Other", "Epidural"],
      ],
      { origin: "C4" },
    );
    sheet["!ref"] = "C4:L7";
    sheet.C5.z = "000000";
    sheet.C6.z = "0.0E+00";
    sheet.C7.z = "0000";
    const book = xlsx.utils.book_new();
    book.Workbook = { WBProps: { date1904: true } };
    xlsx.utils.book_append_sheet(book, sheet, "CaseLog");
    const file = new File(
      [new Uint8Array(xlsx.write(book, { type: "array", bookType: "xlsx" }))],
      "offset.xlsx",
    );
    const { cases } = await Excel.parseFile(file);
    expect(cases.map(({ caseId, date }) => [caseId, date])).toEqual([
      ["000042", "1/15/2024"],
      ["123456", "1/1/1904"],
      ["9.9", "1/2/1904"],
    ]);
  },
);

it("keeps CSV identifiers and timestamp days intact, including repeated IDs", async () => {
  const csv = [
    headers.join(","),
    "00042,2026-12-31T23:55:00-05:00,Test,d,,2,Other,PA catheter,,",
    "00042,01/02/2026,Test,d,,2,Other,Arterial line,,",
    "01-02,2026-01-01T00:30:00+10:00,Test,d,,2,Other,LMA,,",
  ].join("\n");
  const { cases } = await Excel.parseFile(new File([csv], "standalone.csv"));
  expect(
    cases.map(({ caseId, date, isStandaloneLine }) => [
      caseId,
      date,
      isStandaloneLine,
    ]),
  ).toEqual([
    ["00042", "12/31/2026", true],
    ["00042", "01/02/2026", true],
    ["01-02", "1/1/2026", false],
  ]);
});

it("loads a sheet with an empty column between the headers", async () => {
  const workbook = xlsx.utils.book_new();
  const gap = (row) => [row[0], null, ...row.slice(1)];
  xlsx.utils.book_append_sheet(
    workbook,
    xlsx.utils.aoa_to_sheet([
      gap(headers),
      gap(["TEST-001", "9/1/2026", "Test Attending", "", "", "2", "", "CSE"]),
    ]),
    "CaseLog",
  );
  const file = new File(
    [new Uint8Array(xlsx.write(workbook, { type: "array", bookType: "xlsx" }))],
    "gap.xlsx",
  );
  const { cases } = await Excel.parseFile(file);
  expect(cases).toEqual([
    expect.objectContaining({ caseId: "TEST-001", anesthesia: "CSE" }),
  ]);
});
