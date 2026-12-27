import { beforeEach, describe, expect, it, vi } from "vitest";
import { ACGMEForm } from "../src/popup/acgme.js";
import { ACGME_URL_PATTERN } from "../src/popup/constants.js";
import { State } from "../src/popup/state.js";
import { Storage } from "../src/popup/storage.js";

vi.mock("../src/popup/navigation.js", () => ({
  Navigation: { goToNextPending: vi.fn(), update: vi.fn() },
}));
vi.mock("../src/popup/storage.js", () => ({
  Storage: { saveState: vi.fn() },
}));

function buildACGMEDOM() {
  document.body.innerHTML = `
    <input type="text" id="caseId" value="CASE-001" />
    <input type="text" id="date" value="1/15/2024" />
    <input type="text" id="attending" value="SMITH" />
    <textarea id="comments"></textarea>
    <select id="ageCategory"><option value="">-</option></select>
    <select id="asa"><option value="">-</option><option value="2">2</option></select>
    <select id="anesthesia"><option value="">-</option><option value="GA">GA</option></select>
    <select id="procedureCategory"><option value="">-</option></select>
    <span id="caseStatus" class="status-badge pending">Pending</span>
    <div id="statusSection" class="sr-only">
      <span id="statusMessage"></span>
    </div>
  `;
}

const ACGME_URL = `https://${ACGME_URL_PATTERN}/New`;

describe("ACGMEForm", () => {
  beforeEach(() => {
    buildACGMEDOM();
    State.reset();
    State.setCases([{ caseId: "CASE-001" }]);
    State.settings = {
      defaultInstitution: "",
      defaultAttending: "",
      submitDelay: 0,
      cardiacAutoFill: false,
      auto5EPathology: false,
      showWarnings: false,
    };
    vi.resetAllMocks();
  });

  // -------------------------------------------------------------------------
  // fill — tab-level errors
  // -------------------------------------------------------------------------

  describe("fill() — tab errors", () => {
    it("logs fill invocation in development mode", async () => {
      const previousEnv = process.env.NODE_ENV;
      process.env.NODE_ENV = "development";
      const logSpy = vi.spyOn(console, "log").mockImplementation(() => {});

      try {
        chrome.tabs.query.mockResolvedValue([]);
        await ACGMEForm.fill(false);
        expect(logSpy).toHaveBeenCalledWith(
          "ACGMEForm.fill called, andSubmit:",
          false,
        );
      } finally {
        if (previousEnv === undefined) {
          delete process.env.NODE_ENV;
        } else {
          process.env.NODE_ENV = previousEnv;
        }
        logSpy.mockRestore();
      }
    });

    it("returns error when no active tab found", async () => {
      chrome.tabs.query.mockResolvedValue([]);
      const result = await ACGMEForm.fill();
      expect(result.success).toBe(false);
      expect(result.errors[0]).toContain("active browser tab");
    });

    it("returns error when tab id is missing", async () => {
      chrome.tabs.query.mockResolvedValue([{ url: ACGME_URL }]);
      const result = await ACGMEForm.fill();
      expect(result.success).toBe(false);
    });

    it("shows status and returns error when tab is not ACGME page", async () => {
      chrome.tabs.query.mockResolvedValue([
        { id: 1, url: "https://google.com" },
      ]);
      const result = await ACGMEForm.fill();
      expect(result.success).toBe(false);
    });
  });

  // -------------------------------------------------------------------------
  // fill — content script communication
  // -------------------------------------------------------------------------

  describe("fill() — content script responses", () => {
    function mockTabOnAcgme() {
      chrome.tabs.query.mockResolvedValue([{ id: 42, url: ACGME_URL }]);
    }

    it("returns error when content script is not loaded (lastError)", async () => {
      mockTabOnAcgme();
      chrome.tabs.sendMessage.mockImplementation((_id, _msg, cb) => {
        Object.defineProperty(chrome.runtime, "lastError", {
          value: { message: "Could not establish connection" },
          configurable: true,
        });
        cb(undefined);
        Object.defineProperty(chrome.runtime, "lastError", {
          value: null,
          configurable: true,
        });
      });
      const result = await ACGMEForm.fill();
      expect(result.success).toBe(false);
      expect(result.errors[0]).toContain("Content script not loaded");
    });

    it("returns error when content script returns no response", async () => {
      mockTabOnAcgme();
      chrome.tabs.sendMessage.mockImplementation((_id, _msg, cb) => cb(null));
      const result = await ACGMEForm.fill();
      expect(result.success).toBe(false);
    });

    it("returns fill result when content script returns success", async () => {
      mockTabOnAcgme();
      chrome.tabs.sendMessage.mockImplementation((_id, _msg, cb) =>
        cb({
          success: true,
          result: {
            success: true,
            fillId: "fill-1",
            filled: [],
            warnings: [],
            errors: [],
          },
        }),
      );
      const result = await ACGMEForm.fill(false);
      expect(result.success).toBe(true);
      expect(result.submitted).toBe(false);
    });

    it("shows info status after successful fill (no submit)", async () => {
      mockTabOnAcgme();
      chrome.tabs.sendMessage.mockImplementation((_id, _msg, cb) =>
        cb({
          success: true,
          result: {
            success: true,
            fillId: "fill-1",
            filled: [],
            warnings: [],
            errors: [],
          },
        }),
      );
      await ACGMEForm.fill(false);
      expect(document.getElementById("statusMessage").textContent).toContain(
        "filled",
      );
    });

    it("shows warnings in status when fill has warnings", async () => {
      mockTabOnAcgme();
      chrome.tabs.sendMessage.mockImplementation((_id, _msg, cb) =>
        cb({
          success: true,
          result: {
            success: true,
            fillId: "fill-1",
            filled: [],
            warnings: ["Used default attending"],
            errors: [],
          },
        }),
      );
      State.settings.showWarnings = true;
      await ACGMEForm.fill(false);
      const msg = document.getElementById("statusMessage").textContent;
      expect(msg).toContain("filled");
    });
  });

  // -------------------------------------------------------------------------
  // fill — with submit (andSubmit=true)
  // -------------------------------------------------------------------------

  describe("fill() — with submit", () => {
    function mockFillSuccess() {
      chrome.tabs.query.mockResolvedValue([{ id: 42, url: ACGME_URL }]);
      chrome.tabs.sendMessage.mockImplementationOnce((_id, _msg, cb) =>
        cb({
          success: true,
          result: {
            success: true,
            fillId: "fill-1",
            filled: [],
            warnings: [],
            errors: [],
          },
        }),
      );
    }

    it("passes the CSE selection to the pre-submit check", async () => {
      mockFillSuccess();
      document.getElementById("anesthesia").innerHTML =
        '<option value="GA; CSE">GA + CSE</option>';
      chrome.tabs.sendMessage.mockImplementationOnce((_id, _msg, cb) =>
        cb({ success: true }),
      );
      await ACGMEForm.fill(true);
      expect(chrome.tabs.sendMessage.mock.calls[1][1]).toEqual({
        action: "submitCase",
        fillId: "fill-1",
        date: "1/15/2024",
        caseId: "CASE-001",
        anesthesia: "GA; CSE",
      });
    });

    it("requires a fill ID from the active page before attempting submit", async () => {
      chrome.tabs.query.mockResolvedValue([{ id: 42, url: ACGME_URL }]);
      chrome.tabs.sendMessage.mockImplementationOnce((_id, _msg, cb) =>
        cb({ success: true, result: { success: true } }),
      );
      const result = await ACGMEForm.fill(true);
      expect(result.success).toBe(false);
      expect(result.errors[0]).toContain("Refresh");
      expect(chrome.tabs.sendMessage).toHaveBeenCalledTimes(1);
      expect(State.getCaseStatus(0)).toBe("pending");
    });

    it("does not submit if only one CSE component was selected", async () => {
      chrome.tabs.query.mockResolvedValue([{ id: 42, url: ACGME_URL }]);
      chrome.tabs.sendMessage.mockImplementationOnce((_id, _msg, cb) =>
        cb({
          success: true,
          result: { success: false, errors: ["CSE requires Epidural."] },
        }),
      );
      const result = await ACGMEForm.fill(true);
      expect(result.success).toBe(false);
      expect(chrome.tabs.sendMessage).toHaveBeenCalledTimes(1);
      expect(State.getCaseStatus(0)).toBe("pending");
    });

    // ACGME loads another page once it takes the form, which closes the message
    // channel. Only the answer of that next page says whether the case was saved.
    async function submitThen(answer, { error, tab } = {}) {
      vi.useFakeTimers();
      try {
        mockFillSuccess();
        chrome.tabs.get.mockImplementation(
          tab ?? (async () => ({ status: "complete" })),
        );
        chrome.tabs.sendMessage.mockImplementation((_id, msg, cb) => {
          const closed = msg.action === "submitCase";
          chrome.runtime.lastError = closed
            ? {
                message:
                  error ??
                  "The message channel closed before a response was received",
              }
            : null;
          cb(closed ? undefined : answer());
          chrome.runtime.lastError = null;
        });
        const result = ACGMEForm.fill(true);
        await vi.runAllTimersAsync();
        return await result;
      } finally {
        vi.useRealTimers();
      }
    }
    const asked = () =>
      chrome.tabs.sendMessage.mock.calls.filter(
        ([, msg]) => msg.action === "submitOutcome",
      );

    it.each([
      "The message channel closed before a response was received",
      "The page keeping the extension port is moved into back/forward cache, so the message channel is closed.",
    ])(
      "counts a case as submitted once the next page says so: %s",
      async (error) => {
        const result = await submitThen(() => ({ success: true }), { error });
        expect(result.submitted).toBe(true);
        expect(asked()[0][1].caseId).toBe("CASE-001");
        expect(State.getCaseStatus(0)).toBe("submitted");
      },
    );

    it("keeps a case pending when the next page shows errors", async () => {
      const result = await submitThen(() => ({
        success: false,
        errors: ["Date is required"],
      }));
      expect(result).toMatchObject({
        submitted: false,
        unconfirmed: false,
        errors: ["Date is required"],
      });
      expect(State.getCaseStatus(0)).toBe("pending");
    });

    it("marks a case for review when no page answers", async () => {
      const result = await submitThen(() => undefined);
      expect(result).toMatchObject({ submitted: false, unconfirmed: true });
      expect(State.getCaseStatus(0)).toBe("review");
      expect(document.getElementById("statusMessage").textContent).toContain(
        "Check your ACGME case list",
      );
    });

    it("accepts a late confirmation on a loaded tab without resubmitting", async () => {
      let polls = 0;
      const result = await submitThen(() =>
        ++polls < 13 ? { pending: true } : { success: true },
      );
      expect(result.submitted).toBe(true);
      expect(State.getCaseStatus(0)).toBe("submitted");
      expect(
        chrome.tabs.sendMessage.mock.calls.filter(
          ([, msg]) => msg.action === "submitCase",
        ),
      ).toHaveLength(1);
    });

    it("leaves a persistently blank form in Review after the grace period", async () => {
      const result = await submitThen(() => ({ pending: true }));
      expect(result).toMatchObject({ submitted: false, unconfirmed: true });
      expect(asked()).toHaveLength(13);
      expect(State.getCaseStatus(0)).toBe("review");
    });

    it("marks a case for review when the tab is closed", async () => {
      const result = await submitThen(() => undefined, {
        tab: async () => {
          throw new Error("No tab with id: 42");
        },
      });
      expect(result.unconfirmed).toBe(true);
    });

    it("waits for a slow save for as long as the tab is loading", async () => {
      let asks = 0;
      const result = await submitThen(
        () => {
          asks++;
          if (asks < 5) return { pending: true };
          return asks > 100 ? { success: true } : undefined;
        },
        { tab: async () => ({ status: "loading" }) },
      );
      expect(result.submitted).toBe(true);
    });

    it("does not ask for a result when the submit never reached the page", async () => {
      const result = await submitThen(() => ({ success: true }), {
        error: "Could not establish connection. Receiving end does not exist.",
      });
      expect(result.submitted).toBe(false);
      expect(asked()).toEqual([]);
      expect(State.getCaseStatus(0)).toBe("pending");
    });

    it("stores the case as unconfirmed before sending it", async () => {
      mockFillSuccess();
      const stored = [];
      Storage.saveState.mockImplementation(async () =>
        stored.push(State.getCaseStatus(0)),
      );
      chrome.tabs.sendMessage.mockImplementationOnce((_id, _msg, cb) => {
        expect(stored).toEqual(["review"]);
        cb({ success: true });
      });
      await ACGMEForm.fill(true);
      expect(stored).toEqual(["review", "submitted"]);
    });

    it("does not submit when progress cannot be saved", async () => {
      mockFillSuccess();
      Storage.saveState.mockResolvedValue(false);
      const result = await ACGMEForm.fill(true);
      expect(result.submitted).toBe(false);
      expect(result.errors[0]).toContain("Progress could not be saved");
      expect(chrome.tabs.sendMessage).toHaveBeenCalledTimes(1);
      expect(State.getCaseStatus(0)).toBe("pending");
    });

    it("keeps a Skip pressed while a refused save was pending", async () => {
      mockFillSuccess();
      chrome.tabs.sendMessage.mockImplementationOnce((_id, _msg, cb) => {
        State.setCaseStatus(0, "skipped");
        cb({ success: false, errors: ["Refused"] });
      });
      await ACGMEForm.fill(true);
      expect(State.getCaseStatus(0)).toBe("skipped");
    });

    it("keeps an already submitted case submitted when a second try is refused", async () => {
      State.setCaseStatus(0, "submitted");
      mockFillSuccess();
      chrome.tabs.sendMessage.mockImplementationOnce((_id, _msg, cb) =>
        cb({ success: false, errors: ["Refused"] }),
      );
      await ACGMEForm.fill(true);
      expect(State.getCaseStatus(0)).toBe("submitted");
    });

    it("marks case as submitted and shows success status", async () => {
      mockFillSuccess();
      chrome.tabs.sendMessage.mockImplementationOnce((_id, _msg, cb) =>
        cb({ success: true }),
      );
      await ACGMEForm.fill(true);
      expect(State.getCaseStatus(0)).toBe("submitted");
      expect(document.getElementById("statusMessage").textContent).toContain(
        "submitted",
      );
    });

    it("includes warning in submit success message when showWarnings=true", async () => {
      chrome.tabs.query.mockResolvedValue([{ id: 42, url: ACGME_URL }]);
      chrome.tabs.sendMessage.mockImplementationOnce((_id, _msg, cb) =>
        cb({
          success: true,
          result: {
            success: true,
            fillId: "fill-1",
            filled: [],
            warnings: ["Used default attending"],
            errors: [],
          },
        }),
      );
      chrome.tabs.sendMessage.mockImplementationOnce((_id, _msg, cb) =>
        cb({ success: true }),
      );
      State.settings.showWarnings = true;
      await ACGMEForm.fill(true);
      expect(document.getElementById("statusMessage").textContent).toContain(
        "Warning",
      );
    });

    it("shows submit error when submit response is failure", async () => {
      mockFillSuccess();
      chrome.tabs.sendMessage.mockImplementationOnce((_id, _msg, cb) =>
        cb({ success: false, errors: ["Form validation failed"] }),
      );
      await ACGMEForm.fill(true);
      expect(document.getElementById("statusMessage").textContent).toContain(
        "Submit failed",
      );
    });

    it("shows generic submit failed message when no errors array", async () => {
      mockFillSuccess();
      chrome.tabs.sendMessage.mockImplementationOnce((_id, _msg, cb) =>
        cb({ success: false }),
      );
      const result = await ACGMEForm.fill(true);
      expect(result.submitted).toBe(false);
    });

    it("does not count an answer without a result as submitted", async () => {
      mockFillSuccess();
      chrome.tabs.sendMessage.mockImplementationOnce((_id, _msg, cb) => cb({}));
      const result = await ACGMEForm.fill(true);
      expect(result.submitted).toBe(false);
      expect(State.getCaseStatus(0)).toBe("pending");
    });
  });

  // -------------------------------------------------------------------------
  // fill — exception path
  // -------------------------------------------------------------------------

  describe("fill() — exception handling", () => {
    it("catches thrown errors and returns failure result", async () => {
      chrome.tabs.query.mockRejectedValue(new Error("tabs API error"));
      const result = await ACGMEForm.fill();
      expect(result.success).toBe(false);
      expect(result.errors[0]).toContain("tabs API error");
    });
  });

  // -------------------------------------------------------------------------
  // _handleFillResult — error path
  // -------------------------------------------------------------------------

  describe("_handleFillResult()", () => {
    it("shows error when result is null", () => {
      ACGMEForm._handleFillResult(null, false);
      expect(document.getElementById("statusMessage").textContent).toContain(
        "Error",
      );
    });

    it("shows generic error when result has no errors array", () => {
      ACGMEForm._handleFillResult({ success: false }, false);
      expect(document.getElementById("statusMessage").textContent).toContain(
        "Error",
      );
    });

    it("shows error message from result.errors", () => {
      ACGMEForm._handleFillResult(
        { success: false, errors: ["Specific error"] },
        false,
      );
      expect(document.getElementById("statusMessage").textContent).toContain(
        "Specific error",
      );
    });
  });
});
