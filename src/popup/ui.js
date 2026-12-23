/**
 * UI utilities and helpers
 */

import { DOM, STATUS_TYPES } from "./constants.js";
import { State } from "./state.js";

export const UI = {
  autoHideTimer: null,

  get(id) {
    return document.getElementById(id);
  },

  // Keep Stop available during an automatic submit. Restore only controls
  // we disabled here, since a batch or a storage failure may own other locks.
  lockCaseControls(batch) {
    const controls = document.querySelectorAll(
      "#navSection :is(input, select, button), #previewSection :is(input, select, textarea, button), #clearSessionBtn, #saveSettingsBtn",
    );
    const locked = [...controls].filter(
      (el) => !el.disabled && !(batch && el.id === DOM.beastModeBtn),
    );
    for (const el of locked) el.disabled = true;
    return () => {
      for (const el of locked) el.disabled = false;
    };
  },

  reviewNotice() {
    const rows = [];
    State.cases.forEach(({ caseId, date }, index) => {
      if (State.getCaseStatus(index) === STATUS_TYPES.review)
        rows.push(`Row ${index + 1} · ${caseId}${date ? ` · ${date}` : ""}`);
    });
    if (!rows.length) return "";
    const count =
      rows.length === 1
        ? "1 case still needs"
        : `${rows.length} cases still need`;
    return [
      `${count} review. Clear “Pending only” to see all rows under “Jump to”.`,
      ...rows,
      "Check your ACGME case list. Press Skip for each case that is there, or Submit if it is missing.",
    ].join("\n");
  },

  showStatus(msg, type = "info") {
    const section = this.get(DOM.statusSection);
    const message = this.get(DOM.statusMessage);

    section.classList.remove("sr-only");
    message.className = `status-message ${type}`;
    message.textContent = msg;

    // Drop any pending auto-hide, otherwise an earlier success message can
    // hide this one before it has been on screen for its full duration.
    if (this.autoHideTimer !== null) {
      clearTimeout(this.autoHideTimer);
      this.autoHideTimer = null;
    }

    if (type === "success" || type === "info") {
      this.autoHideTimer = setTimeout(() => {
        this.autoHideTimer = null;
        section.classList.add("sr-only");
      }, 3000);
    }
  },

  hideStatus() {
    if (this.autoHideTimer !== null) {
      clearTimeout(this.autoHideTimer);
      this.autoHideTimer = null;
    }
    this.get(DOM.statusSection).classList.add("sr-only");
    this.get(DOM.statusMessage).textContent = "";
  },

  confirm(message, okText = "Clear") {
    return new Promise((resolve) => {
      const dialog = this.get(DOM.confirmDialog);
      const okBtn = this.get(DOM.confirmDialogOk);
      const cancelBtn = this.get(DOM.confirmDialogCancel);
      this.get(DOM.confirmDialogMessage).textContent = message;
      okBtn.textContent = okText;

      const cleanup = () => {
        okBtn.removeEventListener("click", onOk);
        cancelBtn.removeEventListener("click", onCancel);
        dialog.removeEventListener("cancel", onCancel);
        dialog.close();
      };
      const onOk = () => {
        cleanup();
        resolve(true);
      };
      const onCancel = () => {
        cleanup();
        resolve(false);
      };

      okBtn.addEventListener("click", onOk);
      cancelBtn.addEventListener("click", onCancel);
      dialog.addEventListener("cancel", onCancel); // Escape
      dialog.showModal();
    });
  },

  toggleSection(id) {
    this.get(id)?.classList.toggle("hidden");
  },

  showSection(id) {
    this.get(id)?.classList.remove("hidden");
  },

  hideSection(id) {
    this.get(id)?.classList.add("hidden");
  },

  updateStats() {
    const stats = State.getStats();
    this.get(DOM.pendingCount).textContent = stats.pending.toString();
    this.get(DOM.submittedCount).textContent = stats.submitted.toString();
    this.get(DOM.skippedCount).textContent = stats.skipped.toString();
    this.get(DOM.reviewCount).textContent = stats.review.toString();
  },

  capitalize(str) {
    return str.charAt(0).toUpperCase() + str.slice(1);
  },

  showValidation(validationResult) {
    const summary = this.get("validationSummary");
    const text = this.get("validationText");

    if (!validationResult.isValid || validationResult.hasWarnings) {
      const parts = [];
      if (validationResult.review?.length) {
        parts.push(
          `Review imported values: ${validationResult.review.join(", ")}`,
        );
      }
      if (validationResult.missing.length > 0) {
        parts.push(`Missing required: ${validationResult.missing.join(", ")}`);
      }
      if (validationResult.warnings.length > 0) {
        parts.push(`Recommended: ${validationResult.warnings.join(", ")}`);
      }
      text.textContent = parts.join(". ");
      summary.classList.remove("hidden");
    } else {
      summary.classList.add("hidden");
    }
  },

  showMatchBadge(fieldId, matchInfo) {
    if (!matchInfo || matchInfo.type === "exact" || matchInfo.type === "none") {
      return;
    }

    const field = this.get(fieldId);
    if (!field) {
      return;
    }

    const parent = field.parentElement;
    let badge = parent.querySelector(".match-badge");

    if (!badge) {
      badge = document.createElement("span");
      badge.className = "match-badge";
      parent.appendChild(badge);
    }

    if (matchInfo.type === "partial") {
      badge.className = "match-badge partial";
      badge.textContent = "Partial";
      badge.title = `Original: "${matchInfo.original}" → Matched: "${matchInfo.matched}"`;
    }
  },

  clearMatchBadges() {
    document.querySelectorAll(".match-badge").forEach((badge) => {
      badge.remove();
    });
  },
};
