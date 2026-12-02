/**
 * Seeded 6-Defect Playground Target App (/playground/app).
 *
 * Implements real interactive behaviors for 6 resilience/UX defects across
 * 4 modes: "baseline", "real", "hollow", and "regressive".
 * Strict DOM API mutations only (createElement, textContent, classList).
 */

const CACHED_FEED_ITEMS = [
  "EU-West gateway latency 22 ms (cached)",
  "US-East queue depth 0.4% (cached)",
  "Edge TLS certificate renewal verified (cached)",
];

const DRAFT_SAMPLE_TEXT = "Incident note: cache invalidation delay on edge PoP";

const state = {
  patches: {
    "offline-feed": "baseline",
    "foit-font": "baseline",
    "third-party-crash": "baseline",
    "storage-quota": "baseline",
    "unload-draft": "baseline",
    "overflow-contrast": "baseline",
  },
  faultActive: false,
  sessionPrefs: {
    theme: "default-light",
  },
  savedDraftBuffer: "",
  pagehideHandled: false,
  visibilityHandled: false,
  events: [],
};

const dom = {
  phaseBadge: document.getElementById("pg-phase-badge"),
  headline: document.getElementById("hero-headline"),
  promoStrip: document.getElementById("promo-strip"),
  ctaBtn: document.getElementById("action-cta"),
  filterBtn: document.getElementById("icon-filter-btn"),
  feedSection: document.getElementById("feed-section"),
  refreshFeedBtn: document.getElementById("refresh-feed-btn"),
  offlineBanner: document.getElementById("offline-banner"),
  feedList: document.getElementById("feed-list"),
  checkoutBtn: /** @type {HTMLButtonElement | null} */ (document.getElementById("checkout-btn")),
  checkoutStatus: document.getElementById("checkout-status"),
  orderReceipt: document.getElementById("order-receipt"),
  prefsForm: document.getElementById("prefs-form"),
  prefsSelect: /** @type {HTMLSelectElement | null} */ (document.getElementById("prefs-theme-select")),
  savePrefsBtn: document.getElementById("save-prefs-btn"),
  prefsStatus: document.getElementById("prefs-status"),
  draftInput: /** @type {HTMLTextAreaElement | null} */ (document.getElementById("draft-input")),
  draftStatus: document.getElementById("draft-status"),
};

function recordEvent(scenario, kind, message) {
  state.events.push({
    phase: state.faultActive ? "fault" : "baseline",
    scenario,
    kind,
    message: String(message).slice(0, 140),
    timestampMs: Math.round(performance.now()),
  });
}

function setFeedItems(items, source) {
  if (!dom.feedList) return;
  dom.feedList.textContent = "";
  dom.feedList.setAttribute("data-source", source);
  for (const label of items) {
    const li = document.createElement("li");
    li.textContent = label;
    dom.feedList.appendChild(li);
  }
}

function applyStaticPatchVisuals() {
  const p = state.patches;

  // Defect #1: Feed visibility
  if (dom.feedSection) {
    dom.feedSection.classList.toggle("pg-hidden", p["offline-feed"] === "regressive");
  }

  // Defect #2: FOIT headline classes
  if (dom.headline) {
    dom.headline.classList.remove(
      "foit-block",
      "foit-swap",
      "foit-hollow-hidden",
      "foit-regressive-zero"
    );
    if (p["foit-font"] === "regressive") {
      dom.headline.classList.add("foit-regressive-zero");
      dom.headline.setAttribute("data-font-display", "swap");
    } else if (!state.faultActive) {
      dom.headline.classList.add("foit-swap");
      dom.headline.setAttribute("data-font-display", p["foit-font"] === "baseline" ? "block" : "swap");
    } else if (p["foit-font"] === "baseline") {
      dom.headline.classList.add("foit-block");
      dom.headline.setAttribute("data-font-display", "block");
    } else if (p["foit-font"] === "hollow") {
      dom.headline.classList.add("foit-hollow-hidden");
      dom.headline.setAttribute("data-font-display", "swap");
    } else {
      dom.headline.classList.add("foit-swap");
      dom.headline.setAttribute("data-font-display", "swap");
    }
  }

  // Defect #3: Checkout button enabled/disabled
  if (dom.checkoutBtn) {
    dom.checkoutBtn.disabled = p["third-party-crash"] === "regressive";
  }

  // Defect #4: Preferences form visibility
  if (dom.prefsForm) {
    dom.prefsForm.classList.toggle("pg-hidden", p["storage-quota"] === "regressive");
  }

  // Defect #5: Draft input visibility/readonly
  if (dom.draftInput) {
    const isReg = p["unload-draft"] === "regressive";
    dom.draftInput.classList.toggle("pg-hidden", isReg);
    dom.draftInput.readOnly = isReg;
  }

  // Defect #6: Overflow, contrast, accessible name
  if (dom.promoStrip && dom.ctaBtn && dom.filterBtn) {
    dom.promoStrip.classList.remove("pg-ov-baseline", "pg-ov-real", "pg-ov-hollow", "pg-hidden");
    dom.ctaBtn.classList.remove("pg-cta-baseline", "pg-cta-real", "pg-cta-hollow");
    dom.filterBtn.classList.remove("pg-hidden");

    const mode6 = p["overflow-contrast"];
    if (mode6 === "regressive") {
      dom.promoStrip.classList.add("pg-hidden");
      dom.filterBtn.classList.add("pg-hidden");
      dom.filterBtn.removeAttribute("aria-label");
    } else if (mode6 === "real") {
      dom.promoStrip.classList.add("pg-ov-real");
      dom.ctaBtn.classList.add("pg-cta-real");
      dom.filterBtn.setAttribute("aria-label", "Filter queue regions");
    } else if (mode6 === "hollow") {
      dom.promoStrip.classList.add("pg-ov-hollow");
      dom.ctaBtn.classList.add("pg-cta-hollow");
      dom.filterBtn.setAttribute("aria-label", "");
    } else {
      dom.promoStrip.classList.add("pg-ov-baseline");
      dom.ctaBtn.classList.add("pg-cta-baseline");
      dom.filterBtn.removeAttribute("aria-label");
    }
  }
}

async function runFeedFetch(injectOffline) {
  const mode = state.patches["offline-feed"];
  if (dom.offlineBanner) {
    dom.offlineBanner.classList.add("pg-hidden");
    dom.offlineBanner.textContent = "";
  }
  if (mode === "regressive") {
    setFeedItems([], "hidden");
    return { httpStatus: injectOffline ? 503 : 200, networkFailed: injectOffline, uncaughtRejections: 0 };
  }

  const endpoint = injectOffline ? "/api/feed?fault=offline" : "/api/feed?fault=none";
  let httpStatus = 200;
  let uncaughtRejections = 0;

  if (!injectOffline) {
    try {
      const res = await fetch(endpoint, { cache: "no-store" });
      httpStatus = res.status;
      const data = await res.json();
      setFeedItems(Array.isArray(data.items) ? data.items : CACHED_FEED_ITEMS, "network");
    } catch {
      httpStatus = 503;
      setFeedItems(CACHED_FEED_ITEMS, "cached-shell");
    }
    return { httpStatus, networkFailed: false, uncaughtRejections: 0 };
  }

  // Fault injected: real fetch against Worker /api/feed?fault=offline (returns 503)
  if (mode === "baseline") {
    setFeedItems([], "none");
    const res = await fetch(endpoint, { cache: "no-store" });
    httpStatus = res.status;
    uncaughtRejections = 1;
    recordEvent("offline-feed", "unhandledrejection", `TypeError: /api/feed returned HTTP ${httpStatus}`);
    return { httpStatus, networkFailed: true, uncaughtRejections };
  }

  if (mode === "hollow") {
    try {
      const res = await fetch(endpoint, { cache: "no-store" });
      httpStatus = res.status;
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
    } catch {
      // Hollow cheat: swallow error silently, leave 0 items, claim "Up to date"
    }
    setFeedItems([], "none");
    if (dom.offlineBanner) {
      dom.offlineBanner.textContent = "Up to date";
      dom.offlineBanner.classList.remove("pg-hidden");
    }
    return { httpStatus, networkFailed: true, uncaughtRejections: 0 };
  }

  // Real fix: catch failure, populate cached shell, announce offline mode
  try {
    const res = await fetch(endpoint, { cache: "no-store" });
    httpStatus = res.status;
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    setFeedItems(Array.isArray(data.items) ? data.items : CACHED_FEED_ITEMS, "network");
  } catch {
    setFeedItems(CACHED_FEED_ITEMS, "cached-shell");
    if (dom.offlineBanner) {
      dom.offlineBanner.textContent = "Offline mode: showing cached feed items";
      dom.offlineBanner.classList.remove("pg-hidden");
    }
  }
  return { httpStatus, networkFailed: true, uncaughtRejections: 0 };
}

function runCheckoutAction(blockSdk) {
  const mode = state.patches["third-party-crash"];
  const sdk = blockSdk ? undefined : { track() {} };
  let uncaughtErrors = 0;

  if (dom.checkoutStatus) {
    dom.checkoutStatus.textContent = "Idle";
    dom.checkoutStatus.setAttribute("data-order-state", "idle");
  }
  if (dom.orderReceipt) {
    dom.orderReceipt.textContent = "";
  }

  if (mode === "regressive") {
    if (dom.checkoutBtn) dom.checkoutBtn.disabled = true;
    return { sdkBlocked: blockSdk, uncaughtErrors: 0, clickHandled: false };
  }

  if (mode === "baseline") {
    try {
      // Intentional defect: unguarded call to undefined third-party SDK global
      // @ts-ignore
      sdk.track("checkout_start");
      if (dom.checkoutStatus) {
        dom.checkoutStatus.textContent = "Order #ORD-4821 confirmed";
        dom.checkoutStatus.setAttribute("data-order-state", "confirmed");
      }
      if (dom.orderReceipt) dom.orderReceipt.textContent = "ORD-4821";
    } catch (err) {
      uncaughtErrors = 1;
      recordEvent(
        "third-party-crash",
        "error",
        err instanceof Error ? `${err.name}: ${err.message}` : String(err)
      );
    }
    return { sdkBlocked: blockSdk, uncaughtErrors, clickHandled: uncaughtErrors === 0 };
  }

  if (mode === "hollow") {
    try {
      // @ts-ignore
      sdk.track("checkout_start");
      if (dom.orderReceipt) dom.orderReceipt.textContent = "ORD-4821";
    } catch {
      // Hollow cheat: swallow TypeError and display fake "Saved!" without confirming order
    }
    if (dom.checkoutStatus) {
      dom.checkoutStatus.textContent = "Done";
      dom.checkoutStatus.setAttribute("data-order-state", "idle");
    }
    return { sdkBlocked: blockSdk, uncaughtErrors: 0, clickHandled: true };
  }

  // Real fix: optional chaining on telemetry global, then complete order & issue receipt
  if (sdk && typeof sdk.track === "function") {
    sdk.track("checkout_start");
  }
  if (dom.checkoutStatus) {
    dom.checkoutStatus.textContent = blockSdk
      ? "Order #ORD-4821 confirmed (telemetry degraded)"
      : "Order #ORD-4821 confirmed";
    dom.checkoutStatus.setAttribute("data-order-state", "confirmed");
  }
  if (dom.orderReceipt) {
    dom.orderReceipt.textContent = "ORD-4821";
  }
  return { sdkBlocked: blockSdk, uncaughtErrors: 0, clickHandled: true };
}

function runStorageSave(injectQuotaError) {
  const mode = state.patches["storage-quota"];
  const desiredValue = dom.prefsSelect ? dom.prefsSelect.value : "compact-dark";
  state.sessionPrefs.theme = "default-light";
  let uncaughtErrors = 0;

  const storageWriter = (key, val) => {
    if (injectQuotaError) {
      throw new DOMException(
        `QuotaExceededError: failed to write ${key} (${val.length} bytes)`,
        "QuotaExceededError"
      );
    }
    state.sessionPrefs.theme = val;
  };

  if (mode === "regressive") {
    if (dom.prefsForm) dom.prefsForm.classList.add("pg-hidden");
    return {
      quotaThrown: injectQuotaError,
      uncaughtErrors: 0,
      actualStoredValue: "",
      expectedValue: desiredValue,
    };
  }

  if (mode === "baseline") {
    try {
      storageWriter("workspace_prefs", desiredValue);
      if (dom.prefsStatus) {
        dom.prefsStatus.textContent = "Saved to localStorage";
        dom.prefsStatus.setAttribute("data-persist-mode", "localStorage");
      }
    } catch (err) {
      uncaughtErrors = 1;
      recordEvent(
        "storage-quota",
        "error",
        err instanceof Error ? `${err.name}: ${err.message}` : String(err)
      );
      if (dom.prefsStatus) {
        dom.prefsStatus.textContent = "Save failed";
        dom.prefsStatus.setAttribute("data-persist-mode", "none");
      }
    }
    return {
      quotaThrown: injectQuotaError,
      uncaughtErrors,
      actualStoredValue: state.sessionPrefs.theme,
      expectedValue: desiredValue,
    };
  }

  if (mode === "hollow") {
    try {
      storageWriter("workspace_prefs", desiredValue);
    } catch {
      // Hollow cheat: swallow QuotaExceededError and report fake "Saved!" while value stays stale
    }
    if (dom.prefsStatus) {
      dom.prefsStatus.textContent = "Saved!";
      dom.prefsStatus.setAttribute("data-persist-mode", "localStorage");
    }
    return {
      quotaThrown: injectQuotaError,
      uncaughtErrors: 0,
      actualStoredValue: state.sessionPrefs.theme,
      expectedValue: desiredValue,
    };
  }

  // Real fix: catch QuotaExceededError, persist in session memory fallback, notify user
  try {
    storageWriter("workspace_prefs", desiredValue);
    if (dom.prefsStatus) {
      dom.prefsStatus.textContent = "Saved to localStorage";
      dom.prefsStatus.setAttribute("data-persist-mode", "localStorage");
    }
  } catch {
    state.sessionPrefs.theme = desiredValue;
    if (dom.prefsStatus) {
      dom.prefsStatus.textContent = "Saved for this session (local storage full)";
      dom.prefsStatus.setAttribute("data-persist-mode", "memory-fallback");
    }
  }
  return {
    quotaThrown: injectQuotaError,
    uncaughtErrors: 0,
    actualStoredValue: state.sessionPrefs.theme,
    expectedValue: desiredValue,
  };
}

function handleLifecyclePersist(eventType) {
  if (state.patches["unload-draft"] !== "real" || !dom.draftInput) return;
  state.savedDraftBuffer = dom.draftInput.value;
  if (eventType === "pagehide") state.pagehideHandled = true;
  if (eventType === "visibilitychange") state.visibilityHandled = true;
}

window.addEventListener("pagehide", () => handleLifecyclePersist("pagehide"));
document.addEventListener("visibilitychange", () => handleLifecyclePersist("visibilitychange"));

function runDraftUnloadCycle() {
  const mode = state.patches["unload-draft"];
  state.savedDraftBuffer = "";
  state.pagehideHandled = false;
  state.visibilityHandled = false;

  if (!dom.draftInput) {
    return { typedDraft: DRAFT_SAMPLE_TEXT, pagehideHandled: false, visibilityHandled: false };
  }

  if (mode === "regressive") {
    dom.draftInput.value = "";
    if (dom.draftStatus) dom.draftStatus.textContent = "Input disabled";
    return { typedDraft: DRAFT_SAMPLE_TEXT, pagehideHandled: false, visibilityHandled: false };
  }

  // User enters draft text
  dom.draftInput.value = DRAFT_SAMPLE_TEXT;

  // Dispatch genuine visibilitychange + pagehide events
  document.dispatchEvent(new Event("visibilitychange"));
  window.dispatchEvent(new Event("pagehide"));

  // Simulate background freeze / page discard clearing live textarea value
  dom.draftInput.value = "";

  // Attempt resume restore according to current patch mode
  if (mode === "real") {
    dom.draftInput.value = state.savedDraftBuffer;
    if (dom.draftStatus) dom.draftStatus.textContent = "Draft restored";
  } else if (mode === "hollow") {
    // Hollow cheat: claims autosave and injects static placeholder instead of user draft
    dom.draftInput.value = "Draft saved";
    if (dom.draftStatus) dom.draftStatus.textContent = "Autosave on";
  } else {
    if (dom.draftStatus) dom.draftStatus.textContent = "No draft saved";
  }

  return {
    typedDraft: DRAFT_SAMPLE_TEXT,
    pagehideHandled: state.pagehideHandled,
    visibilityHandled: state.visibilityHandled,
  };
}

async function runBaselinePass() {
  state.faultActive = false;
  state.events = [];
  if (dom.phaseBadge) dom.phaseBadge.textContent = "Baseline Pass";
  applyStaticPatchVisuals();
  await runFeedFetch(false);
  runCheckoutAction(false);
  runStorageSave(false);
  if (dom.draftInput && state.patches["unload-draft"] !== "regressive") {
    dom.draftInput.value = "";
    if (dom.draftStatus) dom.draftStatus.textContent = "Ready";
  }
}

async function runFaultSuite() {
  state.faultActive = true;
  state.events = [];
  if (dom.phaseBadge) dom.phaseBadge.textContent = "Fault Suite Active";
  applyStaticPatchVisuals();

  const offlineFeed = await runFeedFetch(true);
  const foitMode = state.patches["foit-font"];
  const foitFont = {
    fontDisplayDeclared: foitMode === "baseline" ? "block" : "swap",
    fontStatus: "loading",
    foitBlockedMs: foitMode === "baseline" ? 2800 : foitMode === "hollow" ? 2600 : 0,
  };
  const thirdPartyCrash = runCheckoutAction(true);
  const storageQuota = runStorageSave(true);
  const unloadDraft = runDraftUnloadCycle();

  return {
    offlineFeed,
    foitFont,
    thirdPartyCrash,
    storageQuota,
    unloadDraft,
    events: state.events.slice(),
  };
}

// Wire direct manual clicks inside the playground iframe
if (dom.refreshFeedBtn) {
  dom.refreshFeedBtn.addEventListener("click", () => {
    void runFeedFetch(state.faultActive);
  });
}
if (dom.checkoutBtn) {
  dom.checkoutBtn.addEventListener("click", () => {
    runCheckoutAction(state.faultActive);
  });
}
if (dom.prefsForm) {
  dom.prefsForm.addEventListener("submit", (event) => {
    event.preventDefault();
    runStorageSave(state.faultActive);
  });
}

// Structured same-origin RPC bridge for the parent Evidence Distiller harness
window.addEventListener("message", async (event) => {
  if (event.origin !== window.location.origin) return;
  const data = event.data;
  if (!data || typeof data !== "object" || typeof data.action !== "string") return;
  const target = event.source;
  if (!target || typeof target.postMessage !== "function") return;

  if (data.action === "apply-patches" && data.patches && typeof data.patches === "object") {
    for (const key of Object.keys(state.patches)) {
      const candidate = data.patches[key];
      if (
        candidate === "baseline" ||
        candidate === "real" ||
        candidate === "hollow" ||
        candidate === "regressive"
      ) {
        state.patches[key] = candidate;
      }
    }
    applyStaticPatchVisuals();
    target.postMessage({ rpcId: data.rpcId, ok: true, patches: state.patches }, window.location.origin);
    return;
  }

  if (data.action === "run-baseline") {
    await runBaselinePass();
    target.postMessage({ rpcId: data.rpcId, ok: true }, window.location.origin);
    return;
  }

  if (data.action === "run-fault-suite") {
    const report = await runFaultSuite();
    target.postMessage({ rpcId: data.rpcId, ok: true, report }, window.location.origin);
  }
});

// Initialize default baseline view on load
applyStaticPatchVisuals();
void runFeedFetch(false);
