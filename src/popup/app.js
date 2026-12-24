/**
 * Application initialization and event handlers
 */

import { ACGMEForm } from "./acgme.js";
import { DOM, STATUS_TYPES } from "./constants.js";
import { Excel } from "./excel.js";
import { Form } from "./form.js";
import { Navigation } from "./navigation.js";
import { Settings } from "./settings.js";
import { State } from "./state.js";
import { Storage } from "./storage.js";
import { UI } from "./ui.js";

const activeStyles = [
  "bg-orange-500",
  "hover:bg-orange-600",
  "border-orange-500",
  "beast-mode-active",
];

const beastModeStyles = {
  paused: ["bg-blue-500", "hover:bg-blue-600", "border-blue-500"],
  inactive: ["bg-red-500", "hover:bg-red-600", "border-red-500"],
};

const FileUpload = {
  latestFile: null,

  async handleFile(file) {
    if (!file) {
      return;
    }

    this.latestFile = file;
    const fileNameEl = UI.get(DOM.fileName);
    fileNameEl.textContent = file.name;
    fileNameEl.title = file.name;
    fileNameEl.classList.add("has-file");

    try {
      const { cases, mappingResult } = await Excel.parseFile(file);
      // Another file was chosen, or the session cleared, while this one loaded.
      if (file !== this.latestFile) return;

      if (cases.length === 0) {
        UI.showStatus("No valid cases found in file", "error");
        return;
      }

      State.setCases(cases);
      Navigation.showCaseView();
      Form.populate(State.getCurrentCase());
      Navigation.update();
      Storage.saveState();

      const parseWarnings = [...(mappingResult.warnings || [])];
      if (mappingResult.missingOptional.length > 0)
        parseWarnings.push(
          `Columns not found: ${mappingResult.missingOptional.join(", ")}`,
        );
      const warningMsg =
        parseWarnings.length > 0 ? ` Warning: ${parseWarnings.join("; ")}` : "";
      UI.showStatus(
        `Loaded ${cases.length} cases${warningMsg}`,
        parseWarnings.length > 0 ? "warning" : "success",
      );
    } catch (error) {
      if (file !== this.latestFile) return;
      UI.showStatus(`Error parsing file: ${error.message}`, "error");
      console.error(error);
    }
  },

  openFilePicker() {
    const fileInput = UI.get(DOM.fileInput);
    fileInput.value = "";
    fileInput.click();
  },
};

const BeastMode = {
  controller: null,
  isPaused: false,
  resumeCallback: null,

  get isActive() {
    return this.controller !== null;
  },

  disableActionButtons() {
    UI.get(DOM.skipBtn).disabled = true;
    UI.get(DOM.fillBtn).disabled = true;
    UI.get(DOM.fillSubmitBtn).disabled = true;
  },

  enableActionButtons() {
    UI.get(DOM.skipBtn).disabled = false;
    UI.get(DOM.fillBtn).disabled = false;
    UI.get(DOM.fillSubmitBtn).disabled = false;
  },
  async start() {
    if (this.isActive && !this.isPaused) {
      return;
    }

    // If resuming from pause, just resume
    if (this.isPaused) {
      this.resume();
      return;
    }

    // Each run keeps its own signal even if the user immediately restarts.
    const controller = new AbortController();
    this.controller = controller;

    // Update UI
    const btn = UI.get(DOM.beastModeBtn);
    const text = UI.get(DOM.beastModeText);
    btn.classList.remove(...beastModeStyles.inactive);
    btn.classList.add(...activeStyles);
    text.textContent = "STOP BEAST MODE";

    this.disableActionButtons();

    UI.showStatus("BEAST MODE ACTIVATED - Processing cases...", "info");

    try {
      await this.processAllPending();
    } catch (error) {
      console.error("BEAST mode error:", error);
      UI.showStatus(`BEAST mode error: ${error.message}`, "error");
    } finally {
      if (this.controller === controller) this.stop();
    }
  },

  pause(message) {
    this.isPaused = true;

    // Update UI to show paused state
    const btn = UI.get(DOM.beastModeBtn);
    const text = UI.get(DOM.beastModeText);
    btn.classList.remove(...activeStyles);
    btn.classList.add(...beastModeStyles.paused);
    text.textContent = "CONTINUE BEAST MODE";

    // Re-enable action buttons so user can fix things
    this.enableActionButtons();

    // The pause prompts offer a way out, so surface the control that provides it
    UI.showSection(DOM.beastModeStopBtn);

    UI.showStatus(message || "BEAST mode paused", "warning");
  },

  resume() {
    this.isPaused = false;

    // Update UI back to active state
    const btn = UI.get(DOM.beastModeBtn);
    const text = UI.get(DOM.beastModeText);
    btn.classList.remove(...beastModeStyles.paused);
    btn.classList.add(...activeStyles);
    text.textContent = "STOP BEAST MODE";

    // Disable action buttons again
    this.disableActionButtons();
    UI.hideSection(DOM.beastModeStopBtn);

    UI.showStatus("BEAST MODE RESUMED - Processing cases...", "info");

    // Call the resume callback if it exists
    if (this.resumeCallback) {
      this.resumeCallback();
      this.resumeCallback = null;
    }
  },

  stop() {
    this.controller?.abort();
    this.controller = null;
    this.isPaused = false;

    // A paused run is parked on this callback. It has to be settled, otherwise
    // processAllPending() waits forever on a run that is already over.
    const pendingResume = this.resumeCallback;
    this.resumeCallback = null;

    // Update UI
    const btn = UI.get(DOM.beastModeBtn);
    const text = UI.get(DOM.beastModeText);
    btn.classList.remove(...activeStyles, ...beastModeStyles.paused);
    btn.classList.add(...beastModeStyles.inactive);
    text.textContent = "START BEAST MODE";

    const enableWhenIdle = () => {
      if (!this.isActive) this.enableActionButtons();
    };
    if (State.operation) State.operation.then(enableWhenIdle, enableWhenIdle);
    else enableWhenIdle();
    UI.hideSection(DOM.beastModeStopBtn);

    pendingResume?.();
  },

  waitForResume() {
    return new Promise((resolve) => {
      this.resumeCallback = resolve;
    });
  },

  async processAllPending() {
    const run = this.controller;
    const { signal } = run;
    const cases = State.cases;
    const totalCases = cases.length;
    const stopped = () => signal.aborted || State.cases !== cases;
    let processed = 0;
    // Problems that do not prevent a submit are listed when the run ends.
    const notes = [];

    const finish = (message, type) => {
      const details = [UI.reviewNotice(), ...notes].filter(Boolean);
      UI.showStatus(
        [message, ...details].join("\n"),
        details.length > 0 ? "warning" : type,
      );
    };
    const announceStop = () => {
      if (State.cases !== cases || (this.isActive && this.controller !== run))
        return;
      finish(`BEAST mode stopped. Processed ${processed} cases.`, "info");
    };

    // A stopped run may still be saving its last result.
    if (State.operation) await State.operation;
    for (let i = 0; i < totalCases; i++) {
      if (stopped()) return announceStop();

      // Skip non-pending cases
      if (State.getCaseStatus(i) !== STATUS_TYPES.pending) {
        continue;
      }

      // Navigate to this case
      Navigation.goToCase(i);

      // Allow the case entry page to reload between submissions.
      await new Promise((resolve) => setTimeout(resolve, 1500));
      if (stopped() || State.currentIndex !== i) return announceStop();
      if (State.getCaseStatus(i) !== STATUS_TYPES.pending) continue;

      // Pause only when the case cannot be submitted as it is
      const validation = Form.validate();
      if (!validation.isValid) {
        UI.showValidation(validation);
        this.pause(
          `BEAST mode paused at case ${i + 1}/${totalCases}. Missing: ${validation.missing.join(", ")}. Click CONTINUE when it is complete.`,
        );
        await this.waitForResume();
        i--; // Start this case over
        continue;
      }

      try {
        // Fill and submit the case
        UI.showStatus(`Processing case ${i + 1}/${totalCases}...`, "info");

        const result = await ACGMEForm.fill(true, signal);
        if (result?.submitted) {
          processed++;
          const details = [
            ...(validation.review || []).map(
              (label) => `not entered: ${label}`,
            ),
            ...(result.warnings || []),
          ];
          if (State.settings.showWarnings && details.length > 0) {
            notes.push(
              `Case ${i + 1} (${cases[i].caseId}): ${details.join("; ")}`,
            );
          }
        }
        if (stopped() || State.currentIndex !== i) return announceStop();

        if (result?.success && result?.submitted) {
          UI.showStatus(
            `Case ${i + 1}/${totalCases} submitted! (${processed} total)`,
            "success",
          );
        } else {
          console.warn(`Case ${i + 1} failed to submit:`, result);
          const errors = result?.errors?.join("; ") || "Check the ACGME form.";
          this.pause(
            result?.unconfirmed
              ? `ACGME may not have saved case ${i + 1}/${totalCases}: ${errors} Check your ACGME case list. CONTINUE goes to the next case. Submit sends this one again.`
              : `Case ${i + 1}/${totalCases} failed to submit: ${errors} Click CONTINUE to retry or STOP to end.`,
          );
          await this.waitForResume();
          i--; // Start this case over unless it was handled
          continue;
        }

        // Random delay between 0.5-1 second
        const delay = Math.random() * 500 + 500; // 500-1000ms
        await new Promise((resolve) => setTimeout(resolve, delay));
        if (stopped()) return announceStop();
      } catch (error) {
        if (stopped()) return announceStop();
        console.error(`Error processing case ${i + 1}:`, error);
        this.pause(
          `Error processing case ${i + 1}: ${error.message}. Click CONTINUE to retry or STOP to end.`,
        );
        await this.waitForResume();
        i--; // Start this case over
      }
    }

    // Find next pending case or finish
    const nextPending = State.findNextPending(-1);
    if (nextPending === null) {
      finish(
        `BEAST mode complete! Processed ${processed} cases.${State.getStats().review > 0 ? "" : " All done!"}`,
        "success",
      );
    } else {
      Navigation.goToCase(nextPending);
      finish(
        `Processed ${processed} cases! ${State.getStats().pending} cases remaining.`,
        "success",
      );
    }
  },
};

const Session = {
  async clear() {
    if (
      !(await UI.confirm(
        "Clear all loaded cases and progress? This cannot be undone.",
      ))
    ) {
      return;
    }

    try {
      if (BeastMode.isActive) BeastMode.stop();
      FileUpload.latestFile = null;
      await Storage.clearState();
      Form.reset();

      // Reset the file input completely
      const fileInput = UI.get(DOM.fileInput);
      fileInput.value = "";
      fileInput.type = "text";
      fileInput.type = "file";

      // Reset UI elements
      const fileNameEl = UI.get(DOM.fileName);
      fileNameEl.textContent = "No file chosen";
      fileNameEl.title = "No file chosen";
      fileNameEl.classList.remove("has-file");

      // Clear form fields if they exist
      const formFields = [
        DOM.caseId,
        DOM.date,
        DOM.attending,
        DOM.ageCategory,
        DOM.asa,
        DOM.anesthesia,
        DOM.procedureCategory,
        DOM.comments,
      ];

      formFields.forEach((fieldId) => {
        const field = document.getElementById(fieldId);
        if (field) {
          field.value = "";
        }
      });

      // Clear checkboxes and radios
      document
        .querySelectorAll('input[type="checkbox"][name="airway"]')
        .forEach((cb) => {
          cb.checked = false;
        });
      document
        .querySelectorAll('input[type="checkbox"][name="vascular"]')
        .forEach((cb) => {
          cb.checked = false;
        });
      document
        .querySelectorAll('input[type="checkbox"][name="monitoring"]')
        .forEach((cb) => {
          cb.checked = false;
        });
      document
        .querySelectorAll(
          'input[type="checkbox"][name="neuraxialBlockadeSite"]',
        )
        .forEach((cb) => {
          cb.checked = false;
        });
      document
        .querySelectorAll(
          'input[type="checkbox"][name="peripheralNerveBlockadeSite"]',
        )
        .forEach((cb) => {
          cb.checked = false;
        });
      document
        .querySelectorAll('input[type="radio"][name="difficultAirway"]')
        .forEach((radio) => {
          radio.checked = radio.value === "";
        });
      document
        .querySelectorAll(
          'input[type="radio"][name="lifeThreateningPathology"]',
        )
        .forEach((radio) => {
          radio.checked = radio.value === "";
        });

      // Reset navigation counters
      const navElements = [
        DOM.currentIndex,
        DOM.totalCount,
        DOM.currentIndexBottom,
        DOM.totalCountBottom,
        DOM.pendingCount,
        DOM.submittedCount,
        DOM.skippedCount,
        DOM.reviewCount,
      ];

      navElements.forEach((elementId) => {
        const element = document.getElementById(elementId);
        if (element) {
          element.textContent = "0";
        }
      });

      // Clear jump dropdown
      const jumpSelect = UI.get(DOM.caseJump);
      if (jumpSelect) {
        jumpSelect.innerHTML = "";
      }

      // Hide validation summary
      const validationSummary = UI.get(DOM.validationSummary);
      if (validationSummary) {
        validationSummary.classList.add("hidden");
      }

      // Reset button states
      const fillSubmitBtn = UI.get(DOM.fillSubmitBtn);
      if (fillSubmitBtn) {
        fillSubmitBtn.disabled = false;
      }

      // Hide case preview and navigation sections
      UI.hideSection(DOM.navSection);
      UI.hideSection(DOM.previewSection);
      UI.hideSection(DOM.neuraxialBlockadeSection);
      UI.hideSection(DOM.peripheralBlockadeSection);

      // Show upload section
      UI.showSection(DOM.uploadSection);

      UI.showStatus("Session cleared - ready for new file", "success");
    } catch (error) {
      console.error("Error clearing session:", error);
      UI.showStatus("Error clearing session", "error");
    }
  },

  async restore() {
    const restored = await Storage.loadState();
    if (restored) {
      Navigation.showCaseView();
      Form.populate(State.getCurrentCase());
      Navigation.update();
      const notice = UI.reviewNotice();
      UI.showStatus(
        `Restored ${State.cases.length} cases from previous session\n${notice}`.trim(),
        notice ? "warning" : "info",
      );
    }
  },
};

const Metadata = {
  setVersion() {
    const versionEl = UI.get(DOM.appVersion);
    if (!versionEl) {
      return;
    }

    const version = globalThis.chrome?.runtime?.getManifest?.()?.version;
    versionEl.textContent = version ? `v${version}` : "v-";
  },
};

const EventHandlers = {
  register() {
    const addListener = (id, event, handler) => {
      const element = UI.get(id);
      if (!element) {
        if (process.env.NODE_ENV === "development") {
          console.error(`Element not found: ${id}`);
        }
        return;
      }
      element.addEventListener(event, (...args) => {
        if (process.env.NODE_ENV === "development") {
          console.log(`Button clicked: ${id}`);
        }
        try {
          handler(...args);
        } catch (error) {
          console.error(`Error in ${id} handler:`, error);
        }
      });
    };

    // Upload
    addListener(DOM.uploadBtn, "click", () => FileUpload.openFilePicker());
    addListener(DOM.fileInput, "change", (e) =>
      FileUpload.handleFile(e.target.files[0]),
    );

    // Navigation
    addListener(DOM.prevBtn, "click", () =>
      Navigation.goToCase(State.currentIndex - 1),
    );
    addListener(DOM.nextBtn, "click", () =>
      Navigation.goToCase(State.currentIndex + 1),
    );
    addListener(DOM.prevBtnBottom, "click", () =>
      Navigation.goToCase(State.currentIndex - 1),
    );
    addListener(DOM.nextBtnBottom, "click", () =>
      Navigation.goToCase(State.currentIndex + 1),
    );
    addListener(DOM.caseJump, "change", (e) =>
      Navigation.goToCase(Number.parseInt(e.target.value, 10)),
    );
    addListener(DOM.filterPending, "change", () => Navigation.update());

    // Actions
    addListener(DOM.skipBtn, "click", () => {
      if (State.operation) return;
      State.setCaseStatus(State.currentIndex, STATUS_TYPES.skipped);
      Navigation.update();
      Storage.saveState();
      Navigation.goToNextPending();
    });

    addListener(DOM.fillBtn, "click", async () => {
      const validation = Form.validate();
      if (!validation.isValid) {
        UI.showValidation(validation);
        UI.showStatus(
          "Please complete required fields before filling",
          "error",
        );
        return;
      }

      if (validation.hasWarnings) {
        UI.showValidation(validation);
      }

      UI.get(DOM.fillBtn).disabled = true;
      try {
        await ACGMEForm.fill(false);
      } finally {
        UI.get(DOM.fillBtn).disabled =
          BeastMode.isActive && !BeastMode.isPaused;
      }
    });

    addListener(DOM.fillSubmitBtn, "click", async () => {
      const validation = Form.validate();

      if (!validation.isValid || validation.hasWarnings) {
        UI.showValidation(validation);
      }
      if (!validation.isValid) {
        UI.showStatus(
          "Check the highlighted fields before submitting",
          "error",
        );
        return;
      }

      const submitBtn = UI.get(DOM.fillSubmitBtn);
      const original = State.getCurrentCase();
      const status = State.getCaseStatus(State.currentIndex);
      if (status !== STATUS_TYPES.pending) {
        const confirmed = await UI.confirm(
          `This case is marked "${status}". Submit it to ACGME anyway?`,
          "Submit",
        );
        if (!confirmed || State.getCurrentCase() !== original) return;
      }

      submitBtn.disabled = true;
      try {
        const result = await ACGMEForm.fill(true);
        if (result?.success && result?.submitted) {
          setTimeout(() => {
            if (
              !State.operation &&
              !BeastMode.isActive &&
              State.getCurrentCase() === original
            )
              Navigation.goToNextPending();
          }, 1000);
        }
      } finally {
        submitBtn.disabled = BeastMode.isActive && !BeastMode.isPaused;
      }
    });

    // BEAST Mode
    addListener(DOM.beastModeBtn, "click", () => {
      if (BeastMode.isPaused) {
        // Resume from pause
        BeastMode.start();
      } else if (BeastMode.isActive) {
        // Stop active BEAST mode
        BeastMode.stop();
      } else {
        // Start fresh
        BeastMode.start();
      }
    });
    addListener(DOM.beastModeStopBtn, "click", () => BeastMode.stop());

    // Settings
    addListener(DOM.settingsToggle, "click", () => Settings.toggle());
    addListener(DOM.settingSubmitDelay, "input", (e) => {
      UI.get(DOM.submitDelayValue).textContent = `${e.target.value}s`;
    });
    addListener(DOM.saveSettingsBtn, "click", async () => {
      await Settings.save();
      // The autofill settings change what the open case shows.
      Form.populate(State.getCurrentCase());
    });
    addListener(DOM.clearSessionBtn, "click", () => Session.clear());

    // ASA field - auto-check 5E pathology
    addListener(DOM.asa, "change", (e) => {
      const isFiveE = e.target.value === "5E";
      const currentPathology = Form.getRadioGroup("lifeThreateningPathology");

      const row = State.getCurrentCase();
      // Only radio edits own this field. An ASA-derived value stays derived
      // across navigation and must never overwrite an explicit choice.
      if (row && Object.hasOwn(row, "lifeThreateningPathology")) return;
      if (State.settings.auto5EPathology && isFiveE && !currentPathology) {
        Form.setRadioGroup("lifeThreateningPathology", "Non-Trauma");
      } else if (
        State.settings.auto5EPathology &&
        !isFiveE &&
        Form.renderedFields?.asa === "5E" &&
        currentPathology === "Non-Trauma"
      ) {
        Form.setRadioGroup("lifeThreateningPathology", "");
      }
      if (Form.renderedFields) {
        Form.renderedFields.lifeThreateningPathology = Form.getRadioGroup(
          "lifeThreateningPathology",
        );
      }
    });

    addListener(DOM.anesthesia, "change", () =>
      Form.syncBlockadeSiteVisibility(),
    );
    addListener(DOM.previewSection, "change", (event) => {
      if (!event.target.matches("input, textarea, select")) return;
      if (Form.saveCurrent()) Storage.saveState();
      if (event.target.id === DOM.caseId) Navigation.updateJumpDropdown();
      if (event.target.id === DOM.procedureCategory)
        Form.populate(State.getCurrentCase()); // Defaults follow the category
      UI.showValidation(Form.validate());
    });
    // Save typed text at once. "change" waits until the field loses focus, so
    // closing the popup first would lose the edit.
    addListener(DOM.previewSection, "input", (event) => {
      if (!event.target.matches('input[type="text"], textarea')) return;
      if (Form.saveCurrent()) Storage.saveState();
    });

    // Keyboard shortcuts
    document.addEventListener("keydown", (e) => {
      if (State.operation || State.cases.length === 0) {
        return;
      }

      const isInputFocused = e.target.matches("input, textarea, select");

      if (e.key === "ArrowLeft" && !isInputFocused) {
        e.preventDefault();
        Navigation.goToCase(State.currentIndex - 1);
      } else if (e.key === "ArrowRight" && !isInputFocused) {
        e.preventDefault();
        Navigation.goToCase(State.currentIndex + 1);
      }
    });

    if (process.env.NODE_ENV === "development") {
      console.log("Event handlers registered successfully");
    }
  },
};

const App = {
  async init() {
    try {
      Metadata.setVersion();
      await Storage.loadSettings();
      Settings.applyToUI();
      await Session.restore();
      Form.syncBlockadeSiteVisibility();
      EventHandlers.register();
      if (process.env.NODE_ENV === "development") {
        console.log("ACGME Case Submitter initialized successfully");
      }
    } catch (error) {
      console.error("Error initializing app:", error);
    }
  },
};

let appInitialized = false;

function initializeAppOnce() {
  if (appInitialized) {
    return;
  }
  appInitialized = true;
  void App.init();
}

function initializeAppOnLoad(mode = import.meta.env.MODE, doc = document) {
  if (mode === "test") {
    return;
  }

  if (doc.readyState === "loading") {
    doc.addEventListener("DOMContentLoaded", initializeAppOnce, {
      once: true,
    });
  } else {
    initializeAppOnce();
  }
}

if (import.meta.env.MODE === "test") {
  globalThis.__APP_TEST_API__ = {
    FileUpload,
    BeastMode,
    Session,
    Metadata,
    EventHandlers,
    App,
    initializeAppOnLoad,
    resetAppInitializationForTests: () => {
      appInitialized = false;
    },
  };
}

initializeAppOnLoad();
