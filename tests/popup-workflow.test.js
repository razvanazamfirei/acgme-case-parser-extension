import { readFileSync } from "node:fs";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import manifest from "../manifest.json";
import { ACGMEForm } from "../src/popup/acgme.js";
import { STORAGE_KEYS } from "../src/popup/constants.js";
import "../src/popup/app.js";
import { Form } from "../src/popup/form.js";
import { Navigation } from "../src/popup/navigation.js";
import { State } from "../src/popup/state.js";
import { Storage } from "../src/popup/storage.js";

const { BeastMode, EventHandlers, Session } = globalThis.__APP_TEST_API__;
const popup = readFileSync(manifest.action.default_popup, "utf8");
const actions = () =>
  chrome.tabs.sendMessage.mock.calls.map(([, msg]) => msg.action);

beforeEach(() => {
  vi.useFakeTimers();
  document.documentElement.innerHTML = popup;
  State.setCases([
    {
      caseId: "A",
      date: "1/15/2024",
      attending: "TEST",
      anesthesia: "GA; CSE",
    },
  ]);
  State.settings.submitDelay = 0.5;
  chrome.tabs.query.mockResolvedValue([
    { id: 42, url: "https://apps.acgme.org/ads/CaseLogs/CaseEntry/New" },
  ]);
  chrome.tabs.sendMessage.mockImplementation((_id, msg, respond) => {
    if (msg.action === "fillCase")
      respond({ success: true, result: { fillId: "fill-1", success: true } });
    else respond({ success: true });
  });
});

afterEach(() => {
  BeastMode.stop();
  State.reset();
  vi.useRealTimers();
});

it("uses one toolbar popup and retains the technique from an older session", async () => {
  expect(manifest.minimum_chrome_version).toBe("116");
  expect(manifest.background).toBeUndefined();
  expect(document.querySelector('#anesthesia option[value*="DPE"]')).toBeNull();
  State.cases[0].anesthesia = "GA; DPE";
  State.cases.push({ caseId: "B" });
  State.setCaseStatus(1, "review");
  const run = BeastMode.start();
  await vi.runAllTimersAsync();
  await run;
  expect(actions()).toEqual(["fillCase", "submitCase"]);
  expect(chrome.tabs.sendMessage.mock.calls[0][1].data.anesthesia).toBe(
    "GA; Epidural",
  );
  expect(State.getCaseStatus(1)).toBe("review");
});

it.each([
  [500, []],
  [1700, ["fillCase"]],
])(
  "stopping a batch at %i ms prevents a delayed submit",
  async (ms, expected) => {
    const run = BeastMode.start();
    await vi.advanceTimersByTimeAsync(ms);
    BeastMode.stop();
    await vi.runAllTimersAsync();
    await run;
    expect(actions()).toEqual(expected);
    expect(State.getCaseStatus(0)).toBe("pending");
  },
);

it("a stopped batch cannot submit or stop its replacement", async () => {
  const first = BeastMode.start();
  await vi.advanceTimersByTimeAsync(1700);
  BeastMode.stop();
  const second = BeastMode.start();
  await vi.runAllTimersAsync();
  await Promise.all([first, second]);
  expect(actions()).toEqual(["fillCase", "fillCase", "submitCase"]);
  expect(State.getCaseStatus(0)).toBe("submitted");
});

it("does not submit a case after navigation during the delay", async () => {
  State.cases.push({ caseId: "B" });
  Navigation.goToCase(0);
  const fill = ACGMEForm.fill(true);
  await vi.advanceTimersByTimeAsync(100);
  Navigation.goToCase(1);
  await vi.runAllTimersAsync();
  await fill;
  expect(actions()).toEqual(["fillCase"]);
  expect(State.getCaseStatus(1)).toBe("pending");
});

it("does not submit a replacement session even when the case ID matches", async () => {
  const run = BeastMode.start();
  await vi.advanceTimersByTimeAsync(1700);
  State.setCases([{ caseId: "A", attending: "OTHER", anesthesia: "MAC" }]);
  await vi.runAllTimersAsync();
  await run;
  expect(actions()).toEqual(["fillCase"]);
  expect(State.getCaseStatus(0)).toBe("pending");
});

it("skips a case handled manually during a validation pause", async () => {
  State.cases[0].date = "";
  const run = BeastMode.start();
  await vi.advanceTimersByTimeAsync(1600);
  expect(BeastMode.isPaused).toBe(true);
  State.setCaseStatus(0, "skipped");
  BeastMode.resume();
  await vi.runAllTimersAsync();
  await run;
  expect(actions()).toEqual([]);
  expect(State.getCaseStatus(0)).toBe("skipped");
});

it("credits only the original row if navigation follows the submit click", async () => {
  State.cases.push({ caseId: "B" });
  Navigation.goToCase(0);
  chrome.tabs.sendMessage.mockImplementation((_id, msg, respond) => {
    if (msg.action === "fillCase")
      return respond({
        success: true,
        result: { fillId: "fill-1", success: true },
      });
    Navigation.goToCase(1);
    respond({ success: true });
  });
  const fill = ACGMEForm.fill(true);
  await vi.runAllTimersAsync();
  await fill;
  expect(State.getCaseStatus(0)).toBe("submitted");
  expect(State.getCaseStatus(1)).toBe("pending");
});

function openRows(...rows) {
  State.setCases(
    rows.map((row) => ({
      caseId: "A",
      date: "1/15/2024",
      attending: "TEST",
      ...row,
    })),
  );
  EventHandlers.register();
  Navigation.goToCase(0);
}

function change(selector, value) {
  const input = document.querySelector(selector);
  if (typeof value === "boolean") input.checked = value;
  else input.value = value;
  input.dispatchEvent(new Event("change", { bubbles: true }));
}

it("keeps corrections with the right row across navigation and restore, even for identical IDs", async () => {
  openRows(
    {
      anesthesia: "PNB Single",
      primaryBlock: "Femoral; Lumbar",
      comments: "Block: Femoral; Lumbar",
      airway: "Oral ETT",
    },
    { anesthesia: "GA; CSE", primaryBlock: "Lumbar", attending: "OTHER" },
  );
  expect(Form.getData().peripheralNerveBlockadeSite).toBe("Femoral");
  change('[value="Femoral"]', false);
  change("#attending", "EDITED");
  change("#caseId", "000001");
  document.getElementById("nextBtn").click();
  expect(Form.getData()).toMatchObject({
    caseId: "A",
    attending: "OTHER",
    neuraxialBlockadeSite: "Lumbar",
  });
  change('[value="Lumbar"]', false);
  document.getElementById("prevBtnBottom").click();
  expect(Form.getData()).toMatchObject({
    caseId: "000001",
    attending: "EDITED",
    peripheralNerveBlockadeSite: "",
  });
  expect(State.cases[0].airway).toBe("Oral ETT");
  expect(State.cases[0]).not.toHaveProperty("defaultAttending");
  await Storage.writes;
  const saved = chrome.storage.local.set.mock.calls.at(-1)[0];
  State.reset();
  chrome.storage.local.get.mockResolvedValueOnce(saved);
  await Session.restore();
  expect(Form.getData()).toMatchObject({
    caseId: "000001",
    attending: "EDITED",
    peripheralNerveBlockadeSite: "",
  });
  Navigation.goToCase(1);
  expect(Form.getData().neuraxialBlockadeSite).toBe("");
});

it("does not restore a deliberately cleared 5E default", () => {
  openRows({ asa: "5E" }, { asa: "5E" });
  expect(Form.getData().lifeThreateningPathology).toBe("Non-Trauma");
  change('input[name="lifeThreateningPathology"][value=""]', true);
  Navigation.goToCase(1);
  expect(Form.getData().lifeThreateningPathology).toBe("Non-Trauma");
  Navigation.goToCase(0);
  expect(Form.getData().lifeThreateningPathology).toBe("");
});

it("maps parser labels without adding secondary techniques", () => {
  openRows({
    asa: "6",
    airway: "LMA; Double Lumen Tube",
    monitoring: "Electrophysiologic mon; TEE",
    vascularAccess: "Pulmonary Artery Catheter; Arterial Catheter",
    procedureCategory: "Cesarean del",
    ageCategory: "d. >= 12 yr. and < 65 yr.",
    anesthesia: "GA; CSE",
  });
  expect(Form.validate().isValid).toBe(true);
  expect(Form.getData()).toMatchObject({
    asa: "6",
    airway: "Supraglottic Airway; DLT",
    monitoring: "TEE; Neuromonitoring",
    vascularAccess: "Arterial Catheter; PA Catheter",
    procedureCategory: "Cesarean Delivery",
    ageCategory: "d",
    anesthesia: "GA; CSE",
  });
});

it("rejects ultrasound guidance alone on a standalone line and resumes with the correction", async () => {
  openRows({
    isStandaloneLine: true,
    vascularAccess: "Pulmonary Artery Catheter",
  });
  expect(Form.validate().warnings).not.toContain("Anesthesia Type");
  change('[value="PA Catheter"]', false);
  change('[value="Ultrasound Guided"]', true);
  document.getElementById("fillSubmitBtn").click();
  expect(Form.validate().missing).toContain("Vascular catheter");
  const batch = BeastMode.start();
  await vi.advanceTimersByTimeAsync(1600);
  expect(BeastMode.isPaused).toBe(true);
  expect(actions()).toEqual([]);
  change('[value="Arterial Catheter"]', true);
  BeastMode.resume();
  await vi.runAllTimersAsync();
  await batch;
  expect(actions()).toEqual(["fillCase", "submitCase"]);
  expect(chrome.tabs.sendMessage.mock.calls[0][1].data).toMatchObject({
    anesthesia: "",
    isStandaloneLine: true,
    vascularAccess: "Arterial Catheter; Ultrasound Guided",
  });
});

it("prevents unknown inputs from inheriting the previous row's radios or disappearing on navigation", () => {
  openRows(
    { difficultAirway: "Anticipated", lifeThreateningPathology: "Trauma" },
    {
      difficultAirway: "Unknown",
      lifeThreateningPathology: "Unmapped",
      airway: "ETT; Mystery",
      ageCategory: "Adult",
      anesthesia: "CSE attempt",
    },
  );
  Navigation.goToCase(1);
  expect(Form.getData()).toMatchObject({
    difficultAirway: "",
    lifeThreateningPathology: "",
    airway: "ETT",
    ageCategory: "",
    anesthesia: "",
  });
  expect(document.getElementById("validationText").textContent).toContain(
    "Mystery",
  );
  change("#attending", "EDITED");
  Navigation.goToCase(0);
  Navigation.goToCase(1);
  expect(State.cases[1].airway).toBe("ETT; Mystery");
  expect(Form.validate().review).toHaveLength(5);
  change('[value="Unanticipated"]', true);
  change('[value="Non-Trauma"]', true);
  change('[value="Video Laryngoscope"]', true);
  change("#ageCategory", "d");
  change("#anesthesia", "Spinal");
  expect(Form.validate().review).toEqual([]);
});

it("keeps an invalid date visible and blocks submit until it is corrected", () => {
  openRows({ date: "2/29/2025", unknownProcedure: "Unknown block" });
  expect(document.getElementById("date").value).toBe("2/29/2025");
  expect(Form.validate().review).toEqual(["Procedure (Unknown block)"]);
  change("#anesthesia", "Epidural");
  document.getElementById("fillSubmitBtn").click();
  expect(chrome.tabs.query).not.toHaveBeenCalled();
  change("#date", "2024-02-29");
  expect(Form.validate().isValid).toBe(true);
  expect(Form.getData().date).toBe("2/29/2024");
});

it.each([
  ["#anesthesia", "Epidural"],
  ['[name="airway"][value="ETT"]', true],
  ['[name="vascular"][value="Arterial Catheter"]', true],
])("clears an unknown procedure once %s is set", (selector, value) => {
  openRows({ unknownProcedure: "Mystery" });
  change(selector, value);
  expect(Form.validate().review).toEqual([]);
  expect(State.cases[0]).not.toHaveProperty("unknownProcedure");
});

it("notes a block that was filed under Other", () => {
  openRows({ anesthesia: "PNB Single", primaryBlock: "Mystery block" });
  expect(Form.validate().review).toEqual(["Peripheral site (Mystery block)"]);
  expect(Form.validate().isValid).toBe(true);
});

it("cancels a delayed submission when a value is edited", async () => {
  openRows({ anesthesia: "GA" });
  const fill = ACGMEForm.fill(true);
  await vi.advanceTimersByTimeAsync(100);
  change("#attending", "EDITED");
  await vi.runAllTimersAsync();
  await fill;
  expect(actions()).toEqual(["fillCase"]);
  expect(State.getCaseStatus(0)).toBe("pending");
});

const byId = (id) => document.getElementById(id);
const status = () => byId("statusMessage").textContent;
const sent = () =>
  chrome.tabs.sendMessage.mock.calls.map(
    ([, msg]) => `${msg.action}:${msg.data?.caseId ?? msg.caseId}`,
  );
const page = (submitAnswer, fillResult = {}) =>
  chrome.tabs.sendMessage.mockImplementation((_id, msg, respond) =>
    msg.action === "fillCase"
      ? respond({
          success: true,
          result: { fillId: "fill-1", success: true, ...fillResult },
        })
      : respond(submitAnswer()),
  );
const settle = async (run) => {
  await vi.runAllTimersAsync();
  await run;
};
// Rows C0, C1, ... that can be submitted as they are
const openValid = (...rows) =>
  openRows(
    ...rows.map((row, i) => ({ caseId: `C${i}`, anesthesia: "GA", ...row })),
  );

it("keeps the submitted status after the popup is reopened", async () => {
  openValid({});
  await settle(ACGMEForm.fill(true));
  await Storage.writes;
  const saved = chrome.storage.local.set.mock.calls.at(-1)[0];
  State.reset();
  chrome.storage.local.get.mockResolvedValueOnce(saved);
  await Session.restore();
  expect(State.getCaseStatus(0)).toBe("submitted");
});

it("does not credit a late answer to a newly loaded file", async () => {
  openValid({});
  page(() => {
    State.setCases([{ caseId: "NEW" }]);
    return { success: true };
  });
  await settle(ACGMEForm.fill(true));
  expect(State.getCaseStatus(0)).toBe("pending");
});

it("submits a case once when two fills overlap", async () => {
  openValid({});
  const first = ACGMEForm.fill(true);
  await vi.advanceTimersByTimeAsync(100);
  await settle(Promise.all([first, ACGMEForm.fill(true)]));
  expect(sent().filter((m) => m.startsWith("submit"))).toHaveLength(1);
});

it("does not resubmit a case submitted by hand during a validation pause", async () => {
  openValid({ date: "" });
  const run = BeastMode.start();
  await vi.advanceTimersByTimeAsync(1600);
  expect(BeastMode.isPaused).toBe(true);
  change("#date", "2024-01-15");
  byId("fillSubmitBtn").click();
  await vi.advanceTimersByTimeAsync(600);
  expect(State.getCaseStatus(0)).toBe("submitted");
  byId("beastModeBtn").click();
  await settle(run);
  expect(sent()).toEqual(["fillCase:C0", "submitCase:C0"]);
});

it("does not resubmit a submitted case opened during the page wait", async () => {
  openValid({}, {});
  State.setCaseStatus(0, "submitted");
  const run = BeastMode.start();
  await vi.advanceTimersByTimeAsync(500);
  Navigation.goToCase(0);
  await settle(run);
  expect(sent()).toEqual([]);
});

it("returns to the incomplete case when a submitted one was opened during a pause", async () => {
  openValid({}, { date: "" });
  State.setCaseStatus(0, "submitted");
  const run = BeastMode.start();
  await vi.advanceTimersByTimeAsync(1600);
  expect(BeastMode.isPaused).toBe(true);
  Navigation.goToCase(0);
  byId("beastModeBtn").click();
  await vi.advanceTimersByTimeAsync(1600);
  expect(State.currentIndex).toBe(1);
  expect(BeastMode.isPaused).toBe(true);
  BeastMode.stop();
  await settle(run);
  expect(sent()).toEqual([]);
});

it("pauses on a refused submit and retries the same case on CONTINUE", async () => {
  openValid({}, {});
  let answer = { success: false, errors: ["Refused"] };
  page(() => answer);
  const run = BeastMode.start();
  await vi.advanceTimersByTimeAsync(10_000);
  expect(BeastMode.isPaused).toBe(true);
  expect(status()).toContain("failed to submit");
  expect(sent()).toEqual(["fillCase:C0", "submitCase:C0"]);
  answer = { success: true };
  byId("beastModeBtn").click();
  await settle(run);
  expect(sent().slice(2)).toEqual([
    "fillCase:C0",
    "submitCase:C0",
    "fillCase:C1",
    "submitCase:C1",
  ]);
});

it("locks Fill & Submit while it runs", async () => {
  openValid({});
  byId("fillSubmitBtn").click();
  expect(byId("fillSubmitBtn").disabled).toBe(true);
  await vi.runAllTimersAsync();
  expect(byId("fillSubmitBtn").disabled).toBe(false);
});

it("locks the action buttons while Beast Mode runs and frees them on pause", async () => {
  openValid({ date: "" });
  const locked = () =>
    ["skipBtn", "fillBtn", "fillSubmitBtn"].map((id) => byId(id).disabled);
  const run = BeastMode.start();
  expect(locked()).toEqual([true, true, true]);
  await vi.advanceTimersByTimeAsync(1600);
  expect(locked()).toEqual([false, false, false]);
  BeastMode.stop();
  await settle(run);
});

it("does not carry values into a case that has none", () => {
  openValid(
    { comments: "Previous" },
    { date: "", attending: "", comments: "" },
  );
  Navigation.goToCase(1);
  expect(Form.getData()).toMatchObject({
    caseId: "C1",
    date: "",
    attending: "",
    comments: "",
  });
});

it("requires a Case ID", () => {
  openValid({});
  change("#caseId", "  ");
  expect(Form.validate().missing).toContain("Case ID");
});

it("defaults to Non-Trauma only for ASA 5E", () => {
  openValid({ asa: "2" });
  expect(Form.getData().lifeThreateningPathology).toBe("");
});

it("saves an edit without navigation", async () => {
  openValid({});
  change("#attending", "EDITED");
  await Storage.writes;
  expect(
    JSON.stringify(chrome.storage.local.set.mock.calls.at(-1)[0]),
  ).toContain("EDITED");
});

it("does not pause for a wrong attending, a blank age or an unknown value", async () => {
  State.settings.showWarnings = true;
  openValid({ attending: "" }, { airway: "ETT; Mystery" }, {});
  let fills = 0;
  chrome.tabs.sendMessage.mockImplementation((_id, msg, respond) => {
    if (msg.action !== "fillCase") return respond({ success: true });
    const warnings = fills++ === 0 ? ["used FACULTY, FACULTY"] : [];
    respond({
      success: true,
      result: { fillId: "fill-1", success: true, warnings },
    });
  });
  const pause = vi.spyOn(BeastMode, "pause");
  await settle(BeastMode.start());
  expect(pause).not.toHaveBeenCalled();
  expect(State.getStats()).toMatchObject({ pending: 0, submitted: 3 });
  expect(status()).toContain("All done!");
  expect(status()).toContain("Case 1 (C0): used FACULTY, FACULTY");
  expect(status()).toMatch(/Case 2 \(C1\): not entered: .*Mystery/);
  expect(status()).not.toContain("Case 3");
  expect(byId("statusSection").classList.contains("sr-only")).toBe(false);
});

it("leaves the notes out when warnings are turned off", async () => {
  State.settings.showWarnings = false;
  openValid({ airway: "ETT; Mystery" });
  const run = BeastMode.start();
  await vi.advanceTimersByTimeAsync(4000);
  expect(status()).toContain("All done!");
  expect(status()).not.toContain("Mystery");
  await settle(run);
});

it("moves through a batch without save banners or automatic resubmits", async () => {
  openValid({}, {}, {});
  chrome.tabs.sendMessage.mockImplementation((_id, msg, respond) => {
    if (msg.action === "fillCase")
      return respond({
        success: true,
        result: { success: true, fillId: "fill-1" },
      });
    if (msg.action === "submitCase") {
      chrome.runtime.lastError = {
        message: "The message channel closed before a response was received",
      };
      respond();
      chrome.runtime.lastError = null;
      return;
    }
    respond({ success: true });
  });
  const run = BeastMode.start();
  await vi.runAllTimersAsync();
  expect(BeastMode.isPaused).toBe(false);
  await run;
  expect(State.getStats()).toMatchObject({
    submitted: 3,
    pending: 0,
    review: 0,
  });
  expect(sent()).toEqual(
    ["C0", "C1", "C2"].flatMap((id) => [
      `fillCase:${id}`,
      `submitCase:${id}`,
      `submitOutcome:${id}`,
    ]),
  );
  expect(status()).toContain("All done!");
  await settle(BeastMode.start());
  expect(actions().filter((action) => action === "submitCase")).toHaveLength(3);
});

it("protects an interrupted submission from resending after CONTINUE", async () => {
  openValid({}, {});
  let answer = { success: false, interrupted: true, errors: ["No answer."] };
  page(() => answer);
  const run = BeastMode.start();
  await vi.advanceTimersByTimeAsync(10_000);
  expect(BeastMode.isPaused).toBe(true);
  expect(status()).toContain("No answer.");
  expect(status()).toContain("Check your ACGME case list");
  expect(status()).toContain("Use Submit only if the case is missing");
  expect(State.getCaseStatus(0)).toBe("review");
  answer = { success: true };
  byId("beastModeBtn").click();
  await settle(run);
  expect(sent().slice(2)).toEqual(["fillCase:C1", "submitCase:C1"]);
  expect(status()).toContain("Row 1 · C0");
  expect(status()).not.toContain("All done!");
});

it("does not submit a paused case twice when CONTINUE follows a manual submit", async () => {
  openValid({ date: "" });
  chrome.tabs.sendMessage.mockImplementation((_id, msg, respond) => {
    if (msg.action === "fillCase")
      respond({ success: true, result: { fillId: "fill-1", success: true } });
    else setTimeout(() => respond({ success: true }), 5000);
  });
  const run = BeastMode.start();
  await vi.advanceTimersByTimeAsync(1600);
  change("#date", "2024-01-15");
  byId("fillSubmitBtn").click();
  await vi.advanceTimersByTimeAsync(100);
  expect(byId("beastModeBtn").disabled).toBe(true);
  byId("beastModeBtn").click();
  await vi.advanceTimersByTimeAsync(5600);
  expect(BeastMode.isPaused).toBe(true);
  byId("beastModeBtn").click();
  await settle(run);
  expect(sent().filter((m) => m.startsWith("submit"))).toHaveLength(1);
  expect(State.getCaseStatus(0)).toBe("submitted");
});

it("counts a case whose answer arrives after STOP", async () => {
  openValid({}, {});
  chrome.tabs.sendMessage.mockImplementation((_id, msg, respond) => {
    if (msg.action === "fillCase")
      respond({ success: true, result: { fillId: "fill-1", success: true } });
    else setTimeout(() => respond({ success: true }), 5000);
  });
  const run = BeastMode.start();
  await vi.advanceTimersByTimeAsync(3000);
  BeastMode.stop();
  await vi.advanceTimersByTimeAsync(5000);
  await run;
  expect(sent()).toEqual(["fillCase:C0", "submitCase:C0"]);
  expect(State.getCaseStatus(0)).toBe("submitted");
  expect(status()).toContain("Processed 1 cases");
});

it("asks before it submits a case that is not pending", async () => {
  openValid({});
  State.setCaseStatus(0, "submitted");
  byId("fillSubmitBtn").click();
  await vi.advanceTimersByTimeAsync(0);
  expect(byId("confirmDialogMessage").textContent).toContain('"submitted"');
  byId("confirmDialogCancel").click();
  await vi.runAllTimersAsync();
  expect(sent()).toEqual([]);

  byId("fillSubmitBtn").click();
  await vi.advanceTimersByTimeAsync(0);
  byId("confirmDialogOk").click();
  await vi.runAllTimersAsync();
  expect(sent()).toEqual(["fillCase:C0", "submitCase:C0"]);
});

it("identifies outstanding rows with the same ID after the final Skip", () => {
  openValid(
    { caseId: "A" },
    { caseId: "A", date: "3/4/2025" },
    { caseId: "A", date: "4/5/2025" },
  );
  State.setCaseStatus(1, "review");
  State.setCaseStatus(2, "review");
  byId("skipBtn").click();
  expect(status()).toContain("2 cases still need review");
  expect(status()).toContain("Row 2 · A · 3/4/2025");
  expect(status()).toContain("Row 3 · A · 4/5/2025");
  expect(status()).toContain("Pending only");
  expect(status()).not.toContain("All cases have been processed");
});

it("names unconfirmed cases when the popup is opened again", async () => {
  chrome.storage.local.get.mockResolvedValueOnce({
    [STORAGE_KEYS.cases]: [{ caseId: "C0" }, { caseId: "C1" }],
    [STORAGE_KEYS.caseStatuses]: { 0: "review", 1: "pending" },
  });
  await Session.restore();
  await vi.runAllTimersAsync();
  expect(status()).toContain("Row 1 · C0");
  expect(byId("statusSection").classList.contains("sr-only")).toBe(false);
  expect(byId("reviewCount").textContent).toBe("1");
});

it("removes the 5E default when the ASA class is corrected", () => {
  openValid({ asa: "5E" });
  expect(Form.getData().lifeThreateningPathology).toBe("Non-Trauma");
  change("#asa", "5");
  expect(Form.getData().lifeThreateningPathology).toBe("");
});

const cardiac = { procedureCategory: "Cardiac with CPB" };
const cardiacTicks = {
  vascularAccess:
    "Arterial Catheter; Central Venous Catheter; PA Catheter; Ultrasound Guided",
  monitoring: "TEE",
};

it("shows the usual cardiac selections and adds them to the imported ones", () => {
  openValid(
    { ...cardiac, vascularAccess: "Pulmonary Artery Catheter" },
    { ...cardiac, monitoring: "CSF Drain" },
    { procedureCategory: "Vaginal del" },
  );
  expect(Form.getData()).toMatchObject(cardiacTicks);
  Navigation.goToCase(1);
  expect(Form.getData().monitoring).toBe("TEE; CSF Drain");
  Navigation.goToCase(2);
  expect(Form.getData()).toMatchObject({ vascularAccess: "", monitoring: "" });
});

it("sends a cardiac case without the selections the user removed", async () => {
  openValid(cardiac, cardiac);
  change('[value="TEE"]', false);
  change('[value="PA Catheter"]', false);
  Navigation.goToCase(1);
  await settle(BeastMode.start());
  const [first, second] = chrome.tabs.sendMessage.mock.calls
    .map(([, msg]) => msg)
    .filter(({ action }) => action === "fillCase")
    .map(({ data }) => data);
  expect(first).toMatchObject({
    caseId: "C0",
    vascularAccess:
      "Arterial Catheter; Central Venous Catheter; Ultrasound Guided",
    monitoring: "",
  });
  expect(second).toMatchObject({ caseId: "C1", ...cardiacTicks });
});

it("keeps the other cardiac selections when only one group is edited", () => {
  openValid(cardiac, {});
  change('[value="TEE"]', false);
  Navigation.goToCase(1);
  Navigation.goToCase(0);
  expect(Form.getData()).toMatchObject({ ...cardiacTicks, monitoring: "" });
});

it("follows a corrected category", () => {
  openValid({});
  change("#procedureCategory", "Cardiac without CPB");
  expect(Form.getData()).toMatchObject(cardiacTicks);
  change("#procedureCategory", "Intrathoracic non-cardiac");
  expect(Form.getData()).toMatchObject({
    airway: "DLT",
    vascularAccess: "",
    monitoring: "",
  });
  change("#procedureCategory", "Vaginal Delivery");
  expect(Form.getData().airway).toBe("");
});

it("adds no cardiac selections when the setting is off", async () => {
  openValid(cardiac);
  byId("settingCardiacAutoFill").checked = false;
  byId("saveSettingsBtn").click();
  await vi.runAllTimersAsync();
  expect(Form.getData()).toMatchObject({ vascularAccess: "", monitoring: "" });
});

it("assumes a DLT for an intrathoracic case only without a documented airway", () => {
  const thoracic = { procedureCategory: "Intrathoracic non-cardiac" };
  openValid(
    { ...thoracic, airway: "Oral ETT" },
    { ...thoracic, airway: "Mystery" },
    { ...thoracic, airway: "" },
  );
  expect(Form.getData().airway).toBe("ETT");
  Navigation.goToCase(1);
  expect(Form.getData().airway).toBe("");
  Navigation.goToCase(2);
  expect(Form.getData().airway).toBe("DLT");
  change('[value="DLT"]', false);
  Navigation.goToCase(1);
  Navigation.goToCase(2);
  expect(Form.getData().airway).toBe("");
});

it.each(["Cardiac with CPB", "Intrathoracic non-cardiac"])(
  "adds nothing to a standalone %s procedure",
  (procedureCategory) => {
    openValid({ procedureCategory, isStandalone: true });
    expect(Form.getData()).toMatchObject({
      airway: "",
      vascularAccess: "",
      monitoring: "",
    });
  },
);

it.each([
  ["airway", "ETT (Nasal)", "Nasal ETT"],
  ["airway", "ETT - nasal", "Nasal ETT"],
  ["airway", "ETT (oral)", "ETT"],
  ["airway", "Supraglottic", "Supraglottic Airway"],
  ["airway", "ETT nasal RAE", ""],
  ["airway", "Airway", ""],
  ["vascularAccess", "Arterial Catheter (left radial)", "Arterial Catheter"],
  ["vascularAccess", "Central Venous Catheter and PA", ""],
  [
    "procedureCategory",
    "Procedures Major Vessels (endovascular)",
    "Procedures on major vessels (endovascular)",
  ],
  [
    "procedureCategory",
    "Intracerebral endovascular",
    "Intracerebral (endovascular)",
  ],
  [
    "procedureCategory",
    "Intracerebral Vascular",
    "Intracerebral Vascular (open)",
  ],
  ["procedureCategory", "Cardiac with CPB (CABG)", "Cardiac with CPB"],
  [
    "procedureCategory",
    "Procedures on major vessels",
    "Procedures Major Vessels",
  ],
  ["procedureCategory", "Vascular (open)", ""],
  ["procedureCategory", "--", ""],
  ["ageCategory", "b. >= 3 mos. and < 3 yr.", "b"],
])("reads the %s label %s as %j", (field, label, expected) => {
  openValid({ [field]: label, isStandalone: true });
  expect(Form.getData()[field]).toBe(expected);
  expect(Form.validate().review).toHaveLength(expected ? 0 : 1);
});

it("saves typed text before the field loses focus", async () => {
  openValid({});
  byId("attending").value = "TYPED";
  byId("attending").dispatchEvent(new Event("input", { bubbles: true }));
  await Storage.writes;
  expect(
    JSON.stringify(chrome.storage.local.set.mock.calls.at(-1)[0]),
  ).toContain("TYPED");
});

it("exposes live status messages in the toolbar popup", () => {
  expect(byId("statusMessage").closest(".hidden, [hidden]")).toBeNull();
  expect(byId("statusMessage").getAttribute("role")).toBe("status");
  expect(byId("statusMessage").getAttribute("aria-live")).toBe("polite");
});

it("cannot replace a waiting submit by filling a second row with the same ID", async () => {
  openValid(
    { comments: "FIRST" },
    { caseId: "C0", date: "1/5/2026", comments: "SECOND", anesthesia: "MAC" },
  );
  byId("fillSubmitBtn").click();
  await vi.advanceTimersByTimeAsync(100);
  for (const id of [
    "nextBtn",
    "nextBtnBottom",
    "caseJump",
    "caseId",
    "comments",
    "fillBtn",
    "skipBtn",
    "beastModeBtn",
    "clearSessionBtn",
  ]) {
    expect(byId(id).disabled, id).toBe(true);
  }
  byId("nextBtn").click();
  document.body.dispatchEvent(
    new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }),
  );
  byId("fillBtn").click();
  expect((await ACGMEForm.fill(false)).success).toBe(false);
  expect(State.currentIndex).toBe(0);
  await vi.advanceTimersByTimeAsync(600);
  expect(actions()).toEqual(["fillCase", "submitCase"]);
  expect(chrome.tabs.sendMessage.mock.calls[0][1].data.comments).toBe("FIRST");
  expect(State.getCaseStatus(1)).toBe("pending");
  expect(byId("caseId").disabled).toBe(false);
  expect(byId("nextBtn").disabled).toBe(false);
});

it("invalidates the delayed submit even after returning to the original row", async () => {
  openValid({}, { caseId: "C0" });
  const operation = ACGMEForm.fill(true);
  await vi.advanceTimersByTimeAsync(100);
  Navigation.goToCase(1);
  Navigation.goToCase(0);
  await settle(operation);
  expect(actions()).toEqual(["fillCase"]);
  expect(State.getCaseStatus(0)).toBe("pending");
});

it("rechecks the case after a slow Review write", async () => {
  openValid({});
  await Storage.writes;
  const gate = Promise.withResolvers();
  chrome.storage.local.set.mockReturnValueOnce(gate.promise);
  const operation = ACGMEForm.fill(true);
  await vi.advanceTimersByTimeAsync(600);
  expect(State.getCaseStatus(0)).toBe("review");
  change("#date", "1/1/2025");
  gate.resolve();
  await settle(operation);
  expect(actions()).toEqual(["fillCase"]);
  expect(State.getCaseStatus(0)).toBe("pending");
  expect(status()).toContain("Case changed");
  expect(
    chrome.storage.local.set.mock.calls.at(-1)[0][STORAGE_KEYS.caseStatuses][0],
  ).toBe("pending");
});

it("stores a correction with its retry after an interrupted delay", async () => {
  openValid({});
  const first = ACGMEForm.fill(true);
  await vi.advanceTimersByTimeAsync(100);
  change("#caseId", "B");
  await settle(first);
  expect(actions()).toEqual(["fillCase"]);
  await settle(ACGMEForm.fill(true));
  expect(sent().at(-1)).toBe("submitCase:B");
  const saved = chrome.storage.local.set.mock.calls.at(-1)[0];
  expect(saved[STORAGE_KEYS.cases][0].caseId).toBe("B");
  expect(saved[STORAGE_KEYS.caseStatuses][0]).toBe("submitted");
});

it("keeps the submitted row unchanged through the final storage write", async () => {
  openValid({}, {});
  await Storage.writes;
  const gate = Promise.withResolvers();
  chrome.storage.local.set
    .mockResolvedValueOnce(undefined)
    .mockReturnValueOnce(gate.promise);
  byId("fillSubmitBtn").click();
  await vi.advanceTimersByTimeAsync(600);
  expect(State.getCaseStatus(0)).toBe("submitted");
  change("#caseId", "B");
  gate.resolve();
  await vi.runAllTimersAsync();
  expect(State.currentIndex).toBe(1);
  expect(State.cases[0].caseId).toBe("C0");
});

it("restores Pending on Stop while the Review write is in progress", async () => {
  openValid({});
  await Storage.writes;
  const gate = Promise.withResolvers();
  chrome.storage.local.set
    .mockResolvedValueOnce(undefined)
    .mockReturnValueOnce(gate.promise);
  const run = BeastMode.start();
  await vi.advanceTimersByTimeAsync(2100);
  expect(State.getCaseStatus(0)).toBe("review");
  byId("beastModeBtn").click();
  expect(byId("fillSubmitBtn").disabled).toBe(true);
  gate.resolve();
  await settle(run);
  expect(actions()).toEqual(["fillCase"]);
  expect(State.getCaseStatus(0)).toBe("pending");
  expect(byId("fillSubmitBtn").disabled).toBe(false);
});

it("does not persist a queued edit under an in-flight confirmation", async () => {
  openValid({});
  let answer;
  chrome.tabs.sendMessage.mockImplementation((_id, msg, respond) => {
    if (msg.action === "fillCase")
      respond({ success: true, result: { success: true, fillId: "fill-1" } });
    else answer = respond;
  });
  const operation = ACGMEForm.fill(true);
  await vi.advanceTimersByTimeAsync(600);
  expect(byId("caseId").disabled).toBe(true);
  change("#caseId", "REPLACEMENT");
  answer({ success: true });
  await settle(operation);
  expect(Form.getData().caseId).toBe("C0");
  const saved = chrome.storage.local.set.mock.calls.at(-1)[0];
  expect(saved[STORAGE_KEYS.cases][0].caseId).toBe("C0");
  expect(saved[STORAGE_KEYS.caseStatuses][0]).toBe("submitted");
});

it("only clears automatic pathology when changing away from 5E", () => {
  State.settings.auto5EPathology = true;
  openValid({ asa: "4" }, { asa: "5E" });
  change("#asa", "5E");
  expect(Form.getData().lifeThreateningPathology).toBe("Non-Trauma");
  expect(State.cases[0]).not.toHaveProperty("lifeThreateningPathology");
  change("#asa", "4");
  expect(Form.getData().lifeThreateningPathology).toBe("");
  Navigation.goToCase(1);
  change('[name="lifeThreateningPathology"][value="Trauma"]', true);
  change('[name="lifeThreateningPathology"][value="Non-Trauma"]', true);
  Navigation.goToCase(0);
  Navigation.goToCase(1);
  change("#asa", "4");
  expect(Form.getData().lifeThreateningPathology).toBe("Non-Trauma");
});
