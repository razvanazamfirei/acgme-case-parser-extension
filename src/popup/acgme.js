/**
 * ACGME form filling
 */

import { ACGME_URL_PATTERN, STATUS_TYPES } from "./constants.js";
import { Form } from "./form.js";
import { Navigation } from "./navigation.js";
import { State } from "./state.js";
import { Storage } from "./storage.js";
import { UI } from "./ui.js";

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function send(tabId, message) {
  return new Promise((resolve) => {
    chrome.tabs.sendMessage(tabId, message, (response) =>
      resolve({ response, error: chrome.runtime.lastError?.message }),
    );
  });
}

// The new form can answer before ACGME displays its result. Keep checking
// for three seconds after loading, with one final check at the deadline.
async function submitOutcome(tabId, caseId) {
  let quiet = 0;
  for (let waited = 0; ; waited += 250) {
    const { response } = await send(tabId, { action: "submitOutcome", caseId });
    if (response && !response.pending) return response;
    if (quiet >= 3000 || waited >= 60000) break;
    const tab = await chrome.tabs.get(tabId).catch(() => null);
    if (!tab) break;
    quiet = tab.status === "loading" ? 0 : quiet + 250;
    await wait(250);
  }
  return {
    success: false,
    unconfirmed: true,
    errors: ["ACGME did not confirm the save."],
  };
}

async function submitCase(tabId, { caseId, date, anesthesia }, fillId) {
  const message = { action: "submitCase", caseId, date, anesthesia, fillId };
  const { response, error } = await send(tabId, message);
  if (response) return response;
  if (/receiving end does not exist/i.test(error)) {
    return {
      success: false,
      errors: ["The ACGME page was not ready. Refresh it and try again."],
    };
  }
  // The page left before it could answer, as it does when ACGME takes the form.
  return submitOutcome(tabId, caseId);
}

export const ACGMEForm = {
  async fill(andSubmit = false, signal) {
    if (State.operation) {
      return {
        success: false,
        submitted: false,
        errors: ["A case operation is already in progress."],
      };
    }
    // Capture any edit still in the controls before locking this row.
    if (Form.saveCurrent()) Storage.saveState();
    const revision = Navigation.revision;
    const unlock = UI.lockCaseControls(Boolean(signal));
    State.operation = this._fill(andSubmit, signal, revision);
    try {
      return await State.operation;
    } finally {
      State.operation = null;
      unlock();
      if (Navigation.revision !== revision) Navigation.updateButtons();
    }
  },

  async _fill(andSubmit, signal, revision) {
    if (process.env.NODE_ENV === "development") {
      console.log("ACGMEForm.fill called, andSubmit:", andSubmit);
    }
    UI.hideStatus();
    const caseData = Form.getData();
    const cases = State.cases;
    const index = State.currentIndex;
    const row = cases[index];
    let status = State.getCaseStatus(index);
    let sent = false;
    const changed = () => {
      const latest = Form.getData();
      return Object.keys(caseData).some((key) => caseData[key] !== latest[key]);
    };
    const rejectChange = () => {
      const message = "Case changed. Review the new values before submitting.";
      UI.showStatus(message, "error");
      return { success: false, submitted: false, errors: [message] };
    };
    const cancelled = () =>
      signal?.aborted ||
      State.cases !== cases ||
      cases[index] !== row ||
      Navigation.revision !== revision ||
      State.currentIndex !== index ||
      State.getCaseStatus(index) !== status;

    try {
      const [tab] = await chrome.tabs.query({
        active: true,
        currentWindow: true,
      });
      if (cancelled()) return { success: false, submitted: false };

      if (!tab?.id) {
        const result = {
          success: false,
          errors: ["Could not find the active browser tab."],
        };
        this._handleFillResult(result, andSubmit);
        return result;
      }

      if (!tab.url?.startsWith(`https://${ACGME_URL_PATTERN}/`)) {
        UI.showStatus("Navigate to ACGME Case Entry page first", "error");
        return {
          success: false,
          errors: ["Active tab is not the ACGME Case Entry page."],
        };
      }

      // Submitting is a separate message, sent after the delay
      const { response: filled, error } = await send(tab.id, {
        action: "fillCase",
        data: caseData,
      });
      const response = error
        ? {
            success: false,
            errors: [
              "Content script not loaded. Refresh the ACGME page and try again.",
            ],
          }
        : filled;

      // Extract the actual result from the response
      const result = response?.success
        ? response.result
        : response || {
            success: false,
            errors: ["No response from the ACGME page content script."],
          };

      // If auto-submit is requested and fill was successful, submit after delay
      if (andSubmit && result?.success && !result.fillId) {
        result.success = false;
        result.errors = [
          "Refresh the ACGME page to load the updated extension before submitting.",
        ];
      }
      if (andSubmit && result?.success) {
        const delayMs = Math.round(State.settings.submitDelay * 1000);
        await wait(delayMs);
        if (cancelled()) return { success: false, submitted: false };
        if (changed()) return rejectChange();

        // Save the case as unconfirmed before sending it. If the popup closes
        // during the save, the case must not come back as pending.
        const previous = status;
        status = STATUS_TYPES.review;
        const update = (from, to) => {
          if (State.cases !== cases || cases[index] !== row) return true;
          if (State.getCaseStatus(index) === from)
            State.setCaseStatus(index, to);
          Navigation.update();
          return Storage.saveState();
        };
        const saved = await update(previous, status);
        if (cancelled()) {
          await update(status, previous);
          return { success: false, submitted: false };
        }
        if (saved === false) {
          await update(status, previous);
          const message =
            "Progress could not be saved, so the case was not submitted.";
          UI.showStatus(message, "error");
          return { success: false, submitted: false, errors: [message] };
        }

        if (changed()) {
          await update(status, previous);
          return rejectChange();
        }

        sent = true;
        const outcome = await submitCase(tab.id, caseData, result.fillId);
        result.submitted = outcome.success === true;
        result.unconfirmed = outcome.unconfirmed === true;
        result.warnings = [
          ...(result.warnings || []),
          ...(outcome.warnings || []),
        ];
        if (!result.submitted) {
          const submitErrors = outcome.errors || [
            "Form fill succeeded, but submit failed.",
          ];
          result.errors = [...(result.errors || []), ...submitErrors];
        }

        if (result.submitted) await update(status, STATUS_TYPES.submitted);
        else if (!result.unconfirmed) await update(status, previous);
      } else {
        result.submitted = false;
      }

      // Once sent, the response belongs to the original row even after navigation.
      if (State.cases === cases) this._handleFillResult(result, andSubmit);
      return result;
    } catch (error) {
      console.error("Error in ACGMEForm.fill:", error);
      const result = {
        success: false,
        errors: [error.message || "Error filling form"],
      };
      this._handleFillResult(result, andSubmit);
      return result;
    } finally {
      // Discard queued edits through the final storage write. Navigation must
      // never save them against the already submitted version of this row.
      if (sent && State.getCurrentCase() === row && changed())
        Form.populate(row);
    }
  },

  _handleFillResult(result, andSubmit) {
    if (!result?.success) {
      if (result?.errors?.length > 0) {
        UI.showStatus(
          `Error filling form: ${result.errors.join("; ")}`,
          "error",
        );
      } else {
        UI.showStatus("Error filling form", "error");
      }
      return;
    }

    const warnings = result.warnings || [];
    const hasWarnings = State.settings.showWarnings && warnings.length > 0;

    if (hasWarnings) {
      console.warn("Fill warnings:", warnings);
    }

    if (andSubmit && result.submitted) {
      let msg = "Form filled and submitted!";
      if (hasWarnings) {
        msg += ` Warning: ${warnings.join("; ")}`;
      }

      UI.showStatus(msg, hasWarnings ? "warning" : "success");
    } else if (andSubmit && result.unconfirmed) {
      UI.showStatus(
        `${result.errors.join("; ")} The case is marked "review". Check your ACGME case list, then press Skip if it is there or Submit if it is missing.`,
        "error",
      );
    } else if (andSubmit && !result.submitted) {
      const errors = result.errors || [];
      const msg =
        errors.length > 0
          ? `Submit failed: ${errors.join("; ")}`
          : "Submit failed. Check the form for errors.";
      UI.showStatus(msg, "error");
    } else {
      let msg =
        "Form filled! Review and submit on the ACGME page, then press Skip here so the case is not sent again.";
      if (hasWarnings) {
        msg += `\nWarnings: ${warnings.join("; ")}`;
      }
      UI.showStatus(msg, hasWarnings ? "warning" : "info");
    }
  },
};
