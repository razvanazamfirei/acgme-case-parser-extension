/**
 * Settings management
 */

import { DOM } from "./constants.js";
import { State } from "./state.js";
import { Storage } from "./storage.js";
import { UI } from "./ui.js";

export const Settings = {
  readFromUI() {
    return {
      defaultInstitution: UI.get(DOM.settingInstitution).value,
      defaultAttending: UI.get(DOM.settingDefaultAttending).value.trim(),
      submitDelay: Number.parseFloat(UI.get(DOM.settingSubmitDelay).value),
      cardiacAutoFill: UI.get(DOM.settingCardiacAutoFill).checked,
      auto5EPathology: UI.get(DOM.settingAuto5EPathology).checked,
      showWarnings: UI.get(DOM.settingShowWarnings).checked,
    };
  },

  applyToUI() {
    UI.get(DOM.settingInstitution).value =
      State.settings.defaultInstitution || "";
    UI.get(DOM.settingDefaultAttending).value =
      State.settings.defaultAttending || "";
    UI.get(DOM.settingSubmitDelay).value = State.settings.submitDelay;
    UI.get(DOM.submitDelayValue).textContent = `${State.settings.submitDelay}s`;
    UI.get(DOM.settingCardiacAutoFill).checked = State.settings.cardiacAutoFill;
    UI.get(DOM.settingAuto5EPathology).checked =
      State.settings.auto5EPathology !== false;
    UI.get(DOM.settingShowWarnings).checked =
      State.settings.showWarnings !== false;
    const saveButton = UI.get("saveSettingsBtn");
    if (saveButton) saveButton.disabled = Storage.settingsReady === false;
  },

  async save() {
    if (
      UI.get("saveSettingsBtn")?.disabled ||
      Storage.settingsReady === false
    ) {
      UI.showStatus(
        "Settings could not be loaded, so they were not saved.",
        "error",
      );
      return;
    }
    try {
      const settings = this.readFromUI();
      await Storage.saveSettings(settings);
      UI.showStatus("Settings saved", "success");
      UI.hideSection(DOM.settingsSection);
      UI.get("settingsToggle")?.setAttribute("aria-expanded", "false");
    } catch (_error) {
      UI.showStatus("Error saving settings", "error");
    }
  },

  toggle() {
    UI.toggleSection(DOM.settingsSection);
    const open = !UI.get(DOM.settingsSection)?.classList.contains("hidden");
    UI.get("settingsToggle")?.setAttribute("aria-expanded", String(open));
    if (open) {
      UI.get(DOM.settingsSection)
        ?.querySelector("select, input, button")
        ?.focus();
    }
  },
};
