/**
 * Persistence layer for state and settings
 */

import { STORAGE_KEYS } from "./constants.js";
import { State } from "./state.js";
import { UI } from "./ui.js";

const sessionKeys = [
  STORAGE_KEYS.cases,
  STORAGE_KEYS.currentIndex,
  STORAGE_KEYS.caseStatuses,
];

export const Storage = {
  writes: Promise.resolve(),
  clearing: false,

  async loadState() {
    try {
      const result = await chrome.storage.local.get(sessionKeys);

      if (result[STORAGE_KEYS.cases]?.length > 0) {
        State.cases = result[STORAGE_KEYS.cases];
        State.currentIndex = result[STORAGE_KEYS.currentIndex] || 0;
        State.caseStatuses = result[STORAGE_KEYS.caseStatuses] || {};

        if (State.currentIndex >= State.cases.length) {
          State.currentIndex = 0;
        }

        return true;
      }
      return false;
    } catch (error) {
      UI.showSection("sessionLoadError");
      console.error("Error loading state:", error);
      return false;
    }
  },

  saveState() {
    if (this.clearing) return Promise.resolve(false);
    const snapshot = structuredClone({
      [STORAGE_KEYS.cases]: State.cases,
      [STORAGE_KEYS.currentIndex]: State.currentIndex,
      [STORAGE_KEYS.caseStatuses]: State.caseStatuses,
    });
    this.writes = this.writes.then(async () => {
      try {
        await chrome.storage.local.set(snapshot);
        UI.hideSection("sessionSaveError");
        UI.hideSection("sessionLoadError");
        return true;
      } catch (error) {
        UI.showSection("sessionSaveError");
        console.error("Error saving state:", error);
        return false;
      }
    });
    return this.writes;
  },

  async clearState() {
    if (this.clearing) throw new Error("Session is already being cleared");
    this.clearing = true;
    try {
      // Do not allow a slow save to restore a cleared session.
      await this.writes;
      // Older releases kept case IDs, dates and recent record keys here.
      await chrome.storage.local.remove([...sessionKeys, "acgme_caseAttempts"]);
      State.reset();
      UI.hideSection("sessionSaveError");
      UI.hideSection("sessionLoadError");
    } finally {
      this.clearing = false;
    }
  },

  async loadSettings() {
    try {
      const result = await chrome.storage.sync.get(STORAGE_KEYS.settings);
      if (result[STORAGE_KEYS.settings]) {
        State.settings = {
          ...State.settings,
          ...result[STORAGE_KEYS.settings],
        };
      }
    } catch (error) {
      console.error("Error loading settings:", error);
      UI.showSection("settingsLoadError");
      const save = UI.get("saveSettingsBtn");
      if (save) save.disabled = true;
    }
  },

  async saveSettings(settings) {
    try {
      await chrome.storage.sync.set({ [STORAGE_KEYS.settings]: settings });
      State.settings = settings;
    } catch (error) {
      console.error("Error saving settings:", error);
      throw error;
    }
  },
};
