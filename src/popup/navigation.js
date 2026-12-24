/**
 * Case navigation logic
 */

import { DOM, STATUS_TYPES } from "./constants.js";
import { Form } from "./form.js";
import { State } from "./state.js";
import { Storage } from "./storage.js";
import { UI } from "./ui.js";

export const Navigation = {
  revision: 0,
  goToCase(index) {
    if (index < 0 || index >= State.cases.length) {
      return;
    }

    this.revision++;
    Form.saveCurrent();
    State.currentIndex = index;
    Form.populate(State.getCurrentCase());
    this.update();
    UI.hideStatus();
    Storage.saveState();
  },

  goToNextPending() {
    const nextIndex = State.findNextPending(State.currentIndex);
    if (nextIndex === null) {
      const notice = UI.reviewNotice();
      if (notice) {
        UI.showStatus(notice, "warning");
      } else {
        UI.showStatus("All cases have been processed!", "success");
      }
    } else {
      this.goToCase(nextIndex);
    }
  },

  update() {
    UI.get(DOM.currentIndex).textContent = (State.currentIndex + 1).toString();
    UI.get(DOM.totalCount).textContent = State.cases.length.toString();
    UI.get(DOM.currentIndexBottom).textContent = (
      State.currentIndex + 1
    ).toString();
    UI.get(DOM.totalCountBottom).textContent = State.cases.length.toString();

    this.updateButtons();
    this.updateJumpDropdown();
    UI.updateStats();
    Form.updateStatusBadge();
  },

  updateButtons() {
    if (State.operation) return;
    UI.get(DOM.prevBtn).disabled = State.currentIndex === 0;
    UI.get(DOM.nextBtn).disabled = State.currentIndex >= State.cases.length - 1;
    UI.get(DOM.prevBtnBottom).disabled = State.currentIndex === 0;
    UI.get(DOM.nextBtnBottom).disabled =
      State.currentIndex >= State.cases.length - 1;
  },

  updateJumpDropdown() {
    const jumpSelect = UI.get(DOM.caseJump);
    const filterPending = UI.get(DOM.filterPending).checked;

    jumpSelect.innerHTML = "";

    for (let i = 0; i < State.cases.length; i++) {
      const status = State.getCaseStatus(i);
      if (
        filterPending &&
        status !== STATUS_TYPES.pending &&
        i !== State.currentIndex
      ) {
        continue;
      }

      const opt = document.createElement("option");
      opt.value = i;
      opt.textContent = `${i + 1}. ${State.cases[i].caseId} (${status})`;
      opt.selected = i === State.currentIndex;
      jumpSelect.appendChild(opt);
    }
  },

  showCaseView() {
    UI.hideSection(DOM.uploadSection);
    UI.showSection(DOM.navSection);
    UI.showSection(DOM.previewSection);
  },
};
