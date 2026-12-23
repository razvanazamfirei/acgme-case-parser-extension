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

// ACGME loads another page after it accepts a submit. Ask that page whether the
// case was saved, and give up once the tab has stopped loading without answering.
async function submitOutcome(tabId, caseId) {
  let quiet = 0;
  for (let waited = 0; waited < 60000 && quiet < 3000; waited += 250) {
    const { response } = await send(tabId, { action: "submitOutcome", caseId });
    if (response && !response.pending) return response;
    const tab = await chrome.tabs.get(tabId).catch(() => null);
    quiet = tab?.status === "loading" ? 0 : quiet + 250;
    await wait(250);
  }
  return {
    success: false,
    unconfirmed: true,
    errors: ["ACGME did not show whether it saved the case."],
  };
}

async function submitCase(tabId, { caseId, anesthesia }) {
  const message = { action: "submitCase", caseId, anesthesia };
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
    if (process.env.NODE_ENV === "development") {
      console.log("ACGMEForm.fill called, andSubmit:", andSubmit);
    }
    UI.hideStatus();
    const caseData = Form.getData();
    const cases = State.cases;
    const index = State.currentIndex;
    let status = State.getCaseStatus(index);
    const cancelled = () =>
      signal?.aborted ||
      State.cases !== cases ||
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

      if (!tab.url?.includes(ACGME_URL_PATTERN)) {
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
      if (andSubmit && result?.success) {
        const delayMs = Math.round(State.settings.submitDelay * 1000);
        await wait(delayMs);
        if (cancelled()) return { success: false, submitted: false };
        const latest = Form.getData();
        if (
          Object.keys(caseData).some((key) => caseData[key] !== latest[key])
        ) {
          const message =
            "Case changed. Review the new values before submitting.";
          UI.showStatus(message, "error");
          return { success: false, submitted: false, errors: [message] };
        }

        // Save the case as unconfirmed before sending it. If the popup closes
        // during the save, the case must not come back as pending.
        const previous = status;
        status = STATUS_TYPES.review;
        const update = (from, to) => {
          if (State.cases !== cases) return true;
          if (State.getCaseStatus(index) === from)
            State.setCaseStatus(index, to);
          Navigation.update();
          return Storage.saveState();
        };
        const saved = await update(previous, status);
        if (cancelled()) {
          update(status, previous);
          return { success: false, submitted: false };
        }
        if (saved === false) {
          update(status, previous);
          const message =
            "Progress could not be saved, so the case was not submitted.";
          UI.showStatus(message, "error");
          return { success: false, submitted: false, errors: [message] };
        }

        const outcome = await submitCase(tab.id, caseData);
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

        if (result.submitted)
          update(State.getCaseStatus(index), STATUS_TYPES.submitted);
        else if (!result.unconfirmed) update(status, previous);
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
