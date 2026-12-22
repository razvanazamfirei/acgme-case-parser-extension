import { beforeEach, describe, expect, it, vi } from "vitest";
import { STORAGE_KEYS } from "../src/popup/constants.js";
import { State } from "../src/popup/state.js";
import { Storage } from "../src/popup/storage.js";

describe("Storage", () => {
  beforeEach(() => {
    State.reset();
    vi.resetAllMocks();
    Storage.settingsReady = true;
    Storage.clearing = false;
    Storage.chain = Promise.resolve();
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

    it("returns false and logs on error", async () => {
      chrome.storage.local.get.mockRejectedValue(new Error("storage error"));
      const result = await Storage.loadState();
      expect(result).toBe(false);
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
        [STORAGE_KEYS.caseAttempts]: {},
      });
    });

    it("returns failure when progress cannot be saved", async () => {
      chrome.storage.local.set.mockRejectedValue(new Error("write error"));
      await expect(Storage.saveState()).resolves.toBe(false);
    });

    it("persists a pre-submit snapshot even when another save is queued immediately", async () => {
      State.setCases([{ caseId: "A" }]);
      const first = Storage.saveState();
      State.setCaseStatus(0, "review");
      State.caseAttempts[0] = { residentId: 42, baseline: [] };
      const beforeClick = Storage.saveState();
      const later = Storage.saveState();
      expect(await Promise.all([first, beforeClick, later])).toEqual([
        true,
        true,
        true,
      ]);
      expect(
        chrome.storage.local.set.mock.calls[1][0][STORAGE_KEYS.caseAttempts][0]
          .residentId,
      ).toBe(42);
    });

    it("keeps the newer snapshot when an older write finishes last", async () => {
      const writes = [];
      let stored = {};
      chrome.storage.local.set.mockImplementation(
        (data) =>
          new Promise((resolve) => {
            writes.push(() => {
              stored = structuredClone(data);
              resolve();
            });
          }),
      );
      State.setCases([{ caseId: "A" }]);
      State.setCaseStatus(0, "pending");
      const first = Storage.saveState();
      await vi.waitFor(() => expect(writes).toHaveLength(1));
      State.setCaseStatus(0, "review");
      const second = Storage.saveState();
      writes[0]();
      await vi.waitFor(() => expect(writes).toHaveLength(2));
      writes[1]();
      await Promise.all([first, second]);
      expect(stored[STORAGE_KEYS.caseStatuses][0]).toBe("review");
    });
  });

  // -------------------------------------------------------------------------
  // clearState
  // -------------------------------------------------------------------------

  describe("clearState()", () => {
    it("removes the session after an earlier pending write settles", async () => {
      State.setCases([{ caseId: "OLD" }]);
      let stored = {};
      let finishWrite;
      chrome.storage.local.set.mockImplementation((data) => {
        const snapshot = structuredClone(data);
        return new Promise((resolve) => {
          finishWrite = () => {
            stored = snapshot;
            resolve();
          };
        });
      });
      chrome.storage.local.remove.mockImplementation(async () => {
        stored = {};
      });
      const saving = Storage.saveState();
      await Promise.resolve();
      const clearing = Storage.clearState();
      finishWrite();
      await Promise.all([saving, clearing]);
      expect(stored[STORAGE_KEYS.cases]).toBeUndefined();
      expect(State.cases).toEqual([]);
    });

    it("does not start another write while session removal is pending", async () => {
      State.setCases([{ caseId: "OLD" }]);
      let finishRemoval;
      let removalStarted;
      const started = new Promise((resolve) => {
        removalStarted = resolve;
      });
      chrome.storage.local.remove.mockImplementation(
        () =>
          new Promise((resolve) => {
            finishRemoval = resolve;
            removalStarted();
          }),
      );
      const clearing = Storage.clearState();
      await started;
      const saved = await Storage.saveState();
      finishRemoval();
      await clearing;
      expect(saved).toBe(false);
      expect(chrome.storage.local.set).not.toHaveBeenCalled();
    });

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
        STORAGE_KEYS.caseAttempts,
      ]);
      expect(State.cases).toEqual([]);
      expect(State.currentIndex).toBe(0);
    });

    it("reports failure instead of pretending the session was cleared", async () => {
      State.setCases([{ caseId: "KEEP" }]);
      const first = Storage.saveState();
      State.setCaseStatus(0, "review");
      const latest = Storage.saveState();
      const cases = State.cases;
      chrome.storage.local.remove.mockRejectedValue(new Error("remove error"));
      await expect(Storage.clearState()).rejects.toThrow("remove error");
      expect(await Promise.all([first, latest])).toEqual([true, true]);
      expect(
        chrome.storage.local.set.mock.calls.at(-1)[0][
          STORAGE_KEYS.caseStatuses
        ][0],
      ).toBe("review");
      expect(State.cases).toBe(cases);
      expect(State.getCaseStatus(0)).toBe("review");
      chrome.storage.local.set.mockResolvedValue(undefined);
      expect(await Storage.saveState()).toBe(true);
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

    it("swallows errors silently", async () => {
      chrome.storage.sync.get.mockRejectedValue(new Error("sync error"));
      await expect(Storage.loadSettings()).resolves.toBe(false);
      expect(Storage.settingsReady).toBe(false);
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

    it("does not overwrite settings that failed to load", async () => {
      Storage.settingsReady = false;
      await expect(Storage.saveSettings({ submitDelay: 0 })).rejects.toThrow(
        "not overwritten",
      );
      expect(chrome.storage.sync.set).not.toHaveBeenCalled();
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
