/**
 * Persistence layer for state and settings
 */

import { STORAGE_KEYS } from "./constants.js";
import { State } from "./state.js";
import { UI } from "./ui.js";

export const Storage = {
  pendingWrites: new Set(),
  clearing: false,
  settingsReady: true,
  generation: 0,
  chain: Promise.resolve(),

  async loadState() {
    try {
      const result = await chrome.storage.local.get([
        STORAGE_KEYS.cases,
        STORAGE_KEYS.currentIndex,
        STORAGE_KEYS.caseStatuses,
        STORAGE_KEYS.caseAttempts,
      ]);

      if (result[STORAGE_KEYS.cases]?.length > 0) {
        State.cases = result[STORAGE_KEYS.cases];
        State.currentIndex = result[STORAGE_KEYS.currentIndex] || 0;
        State.caseStatuses = result[STORAGE_KEYS.caseStatuses] || {};
        State.caseAttempts = result[STORAGE_KEYS.caseAttempts] || {};

        if (State.currentIndex >= State.cases.length) {
          State.currentIndex = 0;
        }

        return true;
      }
      return false;
    } catch (error) {
      console.error("Error loading state:", error);
      return false;
    }
  },

  async saveState() {
    if (this.clearing) return false;
    const generation = ++this.generation;
    const snapshot = {
      [STORAGE_KEYS.cases]: structuredClone(State.cases),
      [STORAGE_KEYS.currentIndex]: State.currentIndex,
      [STORAGE_KEYS.caseStatuses]: structuredClone(State.caseStatuses),
      [STORAGE_KEYS.caseAttempts]: structuredClone(State.caseAttempts),
    };
    const run = this.chain.then(async () => {
      if (this.clearing || generation !== this.generation) return false;
      try {
        await chrome.storage.local.set(snapshot);
        UI.setStorageError(false);
        return true;
      } catch (error) {
        UI.setStorageError(true);
        console.error("Error saving state:", error);
        return false;
      }
    });
    this.chain = run.then(
      () => {},
      () => {},
    );
    this.pendingWrites.add(run);
    try {
      return await run;
    } finally {
      this.pendingWrites.delete(run);
    }
  },

  // Drain earlier writes and reject new ones until removal completes. Keep the
  // in-memory session if removal fails so the user can retry without losing it.
  async clearState() {
    if (this.clearing)
      throw new Error("Session clearing is already in progress");
    this.clearing = true;
    this.generation += 1;
    try {
      await this.chain;
      await Promise.allSettled([...this.pendingWrites]);
      await chrome.storage.local.remove([
        STORAGE_KEYS.cases,
        STORAGE_KEYS.currentIndex,
        STORAGE_KEYS.caseStatuses,
        STORAGE_KEYS.caseAttempts,
      ]);
      State.reset();
    } catch (error) {
      console.error("Error clearing state:", error);
      throw error;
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
      this.settingsReady = true;
      return true;
    } catch (error) {
      this.settingsReady = false;
      console.error("Error loading settings:", error);
      return false;
    }
  },

  async saveSettings(settings) {
    if (!this.settingsReady) {
      throw new Error(
        "Settings could not be loaded, so they were not overwritten.",
      );
    }
    try {
      await chrome.storage.sync.set({ [STORAGE_KEYS.settings]: settings });
      State.settings = settings;
    } catch (error) {
      console.error("Error saving settings:", error);
      throw error;
    }
  },
};
