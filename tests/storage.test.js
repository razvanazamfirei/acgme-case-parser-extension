import { beforeEach, describe, expect, it, vi } from "vitest";
import { STORAGE_KEYS } from "../src/popup/constants.js";
import { State } from "../src/popup/state.js";
import { Storage } from "../src/popup/storage.js";

describe("Storage", () => {
  beforeEach(() => {
    State.reset();
    vi.resetAllMocks();
    document.body.innerHTML = `
      <p id="sessionSaveError" class="hidden"></p>
      <p id="sessionLoadError" class="hidden"></p>
      <p id="settingsLoadError" class="hidden"></p>
      <button id="saveSettingsBtn"></button>`;
  });

  // -------------------------------------------------------------------------
  // loadState
  // -------------------------------------------------------------------------

  describe("loadState()", () => {
    it("returns false when storage is empty", async () => {
      chrome.storage.local.get.mockResolvedValue({});
      const result = await Storage.loadState();
      expect(result).toBe(false);
      expect(State.cases).toEqual([]);
    });

    it("restores state when cases are present", async () => {
      const cases = [{ caseId: "A" }, { caseId: "B" }];
      chrome.storage.local.get.mockResolvedValue({
        [STORAGE_KEYS.cases]: cases,
        [STORAGE_KEYS.currentIndex]: 1,
        [STORAGE_KEYS.caseStatuses]: { 0: "submitted" },
      });
      const result = await Storage.loadState();
      expect(result).toBe(true);
      expect(State.cases).toBe(cases);
      expect(State.currentIndex).toBe(1);
      expect(State.caseStatuses[0]).toBe("submitted");
    });

    it("clamps out-of-bounds currentIndex to 0", async () => {
      const cases = [{ caseId: "A" }];
      chrome.storage.local.get.mockResolvedValue({
        [STORAGE_KEYS.cases]: cases,
        [STORAGE_KEYS.currentIndex]: 99,
        [STORAGE_KEYS.caseStatuses]: {},
      });
      await Storage.loadState();
      expect(State.currentIndex).toBe(0);
    });

    it("defaults caseStatuses to {} when not stored", async () => {
      const cases = [{ caseId: "A" }];
      chrome.storage.local.get.mockResolvedValue({
        [STORAGE_KEYS.cases]: cases,
      });
      await Storage.loadState();
      expect(State.caseStatuses).toEqual({});
    });

    it("reports a failed restore separately from an empty session", async () => {
      chrome.storage.local.get.mockRejectedValue(new Error("storage error"));
      const result = await Storage.loadState();
      expect(result).toBe(false);
      expect(
        document
          .getElementById("sessionLoadError")
          .classList.contains("hidden"),
      ).toBe(false);
    });
  });

  // -------------------------------------------------------------------------
  // saveState
  // -------------------------------------------------------------------------

  describe("saveState()", () => {
    it("saves cases, index, and statuses to local storage", async () => {
      State.cases = [{ caseId: "X" }];
      State.currentIndex = 0;
      State.caseStatuses = { 0: "pending" };
      chrome.storage.local.set.mockResolvedValue(undefined);
      await Storage.saveState();
      expect(chrome.storage.local.set).toHaveBeenCalledWith({
        [STORAGE_KEYS.cases]: State.cases,
        [STORAGE_KEYS.currentIndex]: 0,
        [STORAGE_KEYS.caseStatuses]: { 0: "pending" },
      });
    });

    it("shows a persistent warning until the next successful save", async () => {
      const alert = document.getElementById("sessionSaveError");
      chrome.storage.local.set.mockRejectedValueOnce(new Error("write error"));
      await expect(Storage.saveState()).resolves.toBe(false);
      expect(alert.classList.contains("hidden")).toBe(false);
      await expect(Storage.saveState()).resolves.toBe(true);
      expect(alert.classList.contains("hidden")).toBe(true);
    });

    it("writes independent snapshots in order and drains them before clearing", async () => {
      const gate = Promise.withResolvers();
      chrome.storage.local.set.mockReturnValueOnce(gate.promise);
      State.setCases([{ caseId: "A" }]);
      const first = Storage.saveState();
      State.cases[0].caseId = "B";
      State.setCaseStatus(0, "submitted");
      const second = Storage.saveState();
      const clearing = Storage.clearState();
      await expect(Storage.saveState()).resolves.toBe(false);
      expect(chrome.storage.local.set).toHaveBeenCalledTimes(1);
      expect(chrome.storage.local.remove).not.toHaveBeenCalled();
      gate.resolve();
      await Promise.all([first, second, clearing]);
      expect(
        chrome.storage.local.set.mock.calls.map(([snapshot]) => [
          snapshot[STORAGE_KEYS.cases][0].caseId,
          snapshot[STORAGE_KEYS.caseStatuses][0],
        ]),
      ).toEqual([
        ["A", "pending"],
        ["B", "submitted"],
      ]);
      expect(chrome.storage.local.set.mock.invocationCallOrder[1]).toBeLessThan(
        chrome.storage.local.remove.mock.invocationCallOrder[0],
      );
      expect(State.cases).toEqual([]);
    });
  });

  // -------------------------------------------------------------------------
  // clearState
  // -------------------------------------------------------------------------

  describe("clearState()", () => {
    it("removes all state keys and resets State", async () => {
      State.cases = [{ caseId: "Y" }];
      State.currentIndex = 1;
      State.caseStatuses = { 0: "submitted" };
      chrome.storage.local.remove.mockResolvedValue(undefined);
      await Storage.clearState();
      expect(chrome.storage.local.remove).toHaveBeenCalledWith([
        STORAGE_KEYS.cases,
        STORAGE_KEYS.currentIndex,
        STORAGE_KEYS.caseStatuses,
        "acgme_caseAttempts",
      ]);
      expect(State.cases).toEqual([]);
      expect(State.currentIndex).toBe(0);
    });

    it("discards legacy recovery details only on explicit clear and keeps settings", async () => {
      const local = {
        acgme_caseAttempts: [{ caseId: "A", date: "3/4/2025" }],
        [STORAGE_KEYS.cases]: [{ caseId: "A" }],
        unrelated: true,
      };
      chrome.storage.local.get.mockResolvedValue(local);
      chrome.storage.local.remove.mockImplementation(async (keys) => {
        for (const key of keys) delete local[key];
      });
      await Storage.loadState();
      expect(chrome.storage.local.get.mock.calls[0][0]).not.toContain(
        "acgme_caseAttempts",
      );
      expect(local.acgme_caseAttempts).toHaveLength(1);
      await Storage.clearState();
      expect(local).toEqual({ unrelated: true });
      expect(chrome.storage.sync.set).not.toHaveBeenCalled();
    });

    it("keeps the session available for retry after removal fails", async () => {
      State.setCases([{ caseId: "X" }]);
      chrome.storage.local.remove.mockRejectedValue(new Error("remove error"));
      await expect(Storage.clearState()).rejects.toThrow("remove error");
      expect(State.getCurrentCase().caseId).toBe("X");
      await expect(Storage.saveState()).resolves.toBe(true);
    });
  });

  // -------------------------------------------------------------------------
  // loadSettings
  // -------------------------------------------------------------------------

  describe("loadSettings()", () => {
    it("merges stored settings into State.settings", async () => {
      chrome.storage.sync.get.mockResolvedValue({
        [STORAGE_KEYS.settings]: {
          defaultAttending: "SMITH, JOHN",
          submitDelay: 1.5,
        },
      });
      await Storage.loadSettings();
      expect(State.settings.defaultAttending).toBe("SMITH, JOHN");
      expect(State.settings.submitDelay).toBe(1.5);
    });

    it("leaves settings unchanged when no stored settings", async () => {
      chrome.storage.sync.get.mockResolvedValue({});
      const before = { ...State.settings };
      await Storage.loadSettings();
      expect(State.settings.submitDelay).toBe(before.submitDelay);
    });

    it("warns and prevents overwriting settings when sync is unavailable", async () => {
      chrome.storage.sync.get.mockRejectedValue(new Error("sync error"));
      await Storage.loadSettings();
      expect(document.getElementById("saveSettingsBtn").disabled).toBe(true);
      expect(
        document
          .getElementById("settingsLoadError")
          .classList.contains("hidden"),
      ).toBe(false);
    });
  });

  // -------------------------------------------------------------------------
  // saveSettings
  // -------------------------------------------------------------------------

  describe("saveSettings()", () => {
    it("updates State.settings and writes to sync storage", async () => {
      const settings = {
        defaultInstitution: "CHOP",
        defaultAttending: "",
        submitDelay: 2,
        cardiacAutoFill: false,
        auto5EPathology: false,
        showWarnings: false,
      };
      chrome.storage.sync.set.mockResolvedValue(undefined);
      await Storage.saveSettings(settings);
      expect(State.settings).toBe(settings);
      expect(chrome.storage.sync.set).toHaveBeenCalledWith({
        [STORAGE_KEYS.settings]: settings,
      });
    });

    it("throws when sync storage write fails", async () => {
      const original = State.settings;
      chrome.storage.sync.set.mockRejectedValue(new Error("sync write error"));
      await expect(Storage.saveSettings({})).rejects.toThrow(
        "sync write error",
      );
      expect(State.settings).toBe(original);
    });
  });
});
