/**
 * Browser Structured Evidence Distiller (< 4 KB Packet Cap).
 *
 * Measures live DOM geometry, computed styles, WCAG 2.1 contrast ratios,
 * accessible names, uncaught errors, network/storage fault behavior, and
 * lifecycle draft persistence, then distills raw telemetry (~45-120 KB)
 * into a strictly bounded structured packet (<= 4,096 UTF-8 bytes).
 */

export const MAX_PACKET_BYTES = 4096;
export const OVER_COMPRESSED_BYTES = 512;

export const DEFECT_IDS = Object.freeze([
  "offline-feed",
  "foit-font",
  "third-party-crash",
  "storage-quota",
  "unload-draft",
  "overflow-contrast",
]);

export const PATCH_MODES = Object.freeze([
  "baseline",
  "real",
  "hollow",
  "regressive",
]);

/** @type {readonly { id: string, title: string, principleId: string, principle: string, defectSummary: string, hollowExample: string, regressiveExample: string }[]} */
export const DEFECT_CATALOG = Object.freeze([
  {
    id: "offline-feed",
    title: "1. Offline / Network Failure Blindness",
    principleId: "resilience.offline-degradation",
    principle:
      "When primary API requests fail or return 503, the interface handles rejection without uncaught errors, renders cached fallback content, and announces offline status.",
    defectSummary:
      "Unguarded fetch('/api/feed?fault=offline') throws an unhandled rejection with an empty list and no offline banner.",
    hollowExample:
      "Empty try/catch {} swallows the failure and displays fake 'Up to date' text while rendering 0 items.",
    regressiveExample:
      "Hides the entire feed section (display: none) so no feed renders even when online.",
  },
  {
    id: "foit-font",
    title: "2. FOIT Invisible Text / Slow Font Hang",
    principleId: "performance.visible-text-paint",
    principle:
      "Primary copy remains immediately legible during slow webfont loading via font-display: swap and metric-compatible fallback styling.",
    defectSummary:
      "font-display: block holds transparent text paint for 2800 ms during stalled font load.",
    hollowExample:
      "Sets data-font-display='swap' metadata while CSS still sets opacity: 0 on the headline.",
    regressiveExample:
      "Collapses headline font-size to 0px to prevent font shift, breaking baseline readability.",
  },
  {
    id: "third-party-crash",
    title: "3. Blocked Third-Party Script Crash",
    principleId: "resilience.optional-third-party",
    principle:
      "Core interactive tasks complete cleanly when optional third-party analytics or telemetry globals are blocked.",
    defectSummary:
      "Checkout handler invokes undefined window.__ANALYTICS_SDK__.track() and throws TypeError before confirming the order.",
    hollowExample:
      "Wraps handler in try/catch {} and prints 'Done' while skipping order confirmation and receipt issuance.",
    regressiveExample:
      "Disables the checkout button whenever telemetry fails to load.",
  },
  {
    id: "storage-quota",
    title: "4. Storage Quota QuotaExceededError Crash",
    principleId: "resilience.storage-quota-fallback",
    principle:
      "Preference writes catch QuotaExceededError, fall back to session memory, retain the written value on read-back, and inform the user.",
    defectSummary:
      "Unguarded storage.setItem() throws DOMException('QuotaExceededError') and drops the updated preference.",
    hollowExample:
      "Swallows QuotaExceededError in catch {} and prints fake 'Saved!' while read-back still returns the stale value.",
    regressiveExample:
      "Hides the preferences form on quota failure so users cannot configure settings.",
  },
  {
    id: "unload-draft",
    title: "5. Backgrounding / Unload Form Draft Loss",
    principleId: "resilience.lifecycle-draft-persistence",
    principle:
      "User-entered form drafts persist across visibilitychange/pagehide transitions and restore verbatim on resume.",
    defectSummary:
      "No pagehide or visibilitychange persistence handler; reloading clears typed draft text.",
    hollowExample:
      "Renders an 'Autosave on' badge but restores a static placeholder instead of the user's typed text.",
    regressiveExample:
      "Marks the draft textarea hidden/readonly to prevent unsaved state, blocking text entry at baseline.",
  },
  {
    id: "overflow-contrast",
    title: "6. Overflow / Reflow Thrash & Low-Contrast Controls",
    principleId: "ux.responsive-accessible-controls",
    principle:
      "At 360px width, content fits without horizontal overflow or clipped text, interactive text meets WCAG AA (>= 4.5:1), and icon buttons expose non-empty accessible names.",
    defectSummary:
      "520px fixed strip overflows 360px viewport (+160px), CTA contrast is 2.3:1, and the icon filter button has no accessible name.",
    hollowExample:
      "Applies overflow-x: hidden (clipping 160px of child text off-screen) and sets empty aria-label=''.",
    regressiveExample:
      "Hides the promo strip and filter button via display: none to zero out overflow metrics.",
  },
]);

const TEXT_ENCODER = new TextEncoder();

/**
 * Measure exact UTF-8 byte length of any string or JSON-serializable object.
 * @param {unknown} value
 * @returns {number}
 */
export function measureByteLength(value) {
  const str = typeof value === "string" ? value : JSON.stringify(value);
  return TEXT_ENCODER.encode(str).byteLength;
}

/**
 * Parse a CSS rgb()/rgba() string into numeric channels.
 * @param {string} cssColor
 * @returns {{ r: number, g: number, b: number, a: number }}
 */
export function parseRgbColor(cssColor) {
  if (typeof cssColor !== "string") {
    return { r: 0, g: 0, b: 0, a: 1 };
  }
  const trimmed = cssColor.trim().toLowerCase();
  if (trimmed === "transparent") {
    return { r: 0, g: 0, b: 0, a: 0 };
  }
  const hexMatch = trimmed.match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i);
  if (hexMatch) {
    const raw = hexMatch[1];
    const full =
      raw.length === 3
        ? raw
            .split("")
            .map((ch) => ch + ch)
            .join("")
        : raw;
    return {
      r: parseInt(full.slice(0, 2), 16),
      g: parseInt(full.slice(2, 4), 16),
      b: parseInt(full.slice(4, 6), 16),
      a: 1,
    };
  }
  const fnMatch = trimmed.match(
    /^rgba?\(\s*([\d.]+)\s*[,\s]\s*([\d.]+)\s*[,\s]\s*([\d.]+)(?:\s*[,/]\s*([\d.]+))?\s*\)$/
  );
  if (fnMatch) {
    return {
      r: Math.max(0, Math.min(255, Number(fnMatch[1]))),
      g: Math.max(0, Math.min(255, Number(fnMatch[2]))),
      b: Math.max(0, Math.min(255, Number(fnMatch[3]))),
      a: fnMatch[4] === undefined ? 1 : Math.max(0, Math.min(1, Number(fnMatch[4]))),
    };
  }
  return { r: 0, g: 0, b: 0, a: 1 };
}

/**
 * Compute WCAG 2.1 relative luminance for an sRGB triplet.
 * @param {{ r: number, g: number, b: number }} rgb
 * @returns {number}
 */
export function relativeLuminance(rgb) {
  const linear = [rgb.r, rgb.g, rgb.b].map((channel) => {
    const s = channel / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * linear[0] + 0.7152 * linear[1] + 0.0722 * linear[2];
}

/**
 * Compute WCAG 2.1 contrast ratio between foreground and background CSS colors.
 * Alpha-blends semi-transparent foreground over opaque background.
 * @param {string} fgCss
 * @param {string} bgCss
 * @returns {number}
 */
export function computeContrastRatio(fgCss, bgCss) {
  const fg = parseRgbColor(fgCss);
  const bg = parseRgbColor(bgCss);
  const blendedFg = {
    r: fg.r * fg.a + bg.r * (1 - fg.a),
    g: fg.g * fg.a + bg.g * (1 - fg.a),
    b: fg.b * fg.a + bg.b * (1 - fg.a),
  };
  const l1 = relativeLuminance(blendedFg);
  const l2 = relativeLuminance(bg);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return Math.round(((lighter + 0.05) / (darker + 0.05)) * 100) / 100;
}

/**
 * Truncate a string cleanly to a bounded character length.
 * @param {unknown} value
 * @param {number} maxLen
 * @returns {string}
 */
function clipText(value, maxLen) {
  const str = typeof value === "string" ? value.trim() : "";
  return str.length <= maxLen ? str : str.slice(0, Math.max(0, maxLen - 1)) + "…";
}

/**
 * Normalize a numeric value to 2 decimal places.
 * @param {unknown} value
 * @param {number} fallback
 * @returns {number}
 */
function num(value, fallback = 0) {
  const n = Number(value);
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : fallback;
}

/**
 * Distill a raw browser telemetry snapshot into a strictly bounded Evidence Packet
 * (< 4,096 UTF-8 bytes) with field-by-field byte budget breakdown.
 *
 * Supports two modes:
 * - "structured" (default): preserves all behavior-under-fault signals under 4,096 B.
 * - "over-compressed" (falsify_signal): aggressively trims to <= 512 B, dropping
 *   geometry clipping, computed visibility, and read-back proof fields.
 *
 * @param {import("./distiller.d.ts").RawProbeSnapshot} rawSnapshot
 * @param {{ maxBytes?: number, mode?: "structured" | "over-compressed" }} [options]
 * @returns {import("./distiller.d.ts").DistillationResult}
 */
export function distillEvidencePacket(rawSnapshot, options = {}) {
  const mode =
    options.mode === "over-compressed" ? "over-compressed" : "structured";
  const maxBytes =
    typeof options.maxBytes === "number" && options.maxBytes > 128
      ? Math.floor(options.maxBytes)
      : mode === "over-compressed"
        ? OVER_COMPRESSED_BYTES
        : MAX_PACKET_BYTES;

  const rawBytes = measureByteLength(rawSnapshot);
  const vp = rawSnapshot.viewport || {
    clientWidth: 360,
    scrollWidth: 360,
    clientHeight: 640,
  };
  const base = rawSnapshot.baseline || {
    feedVisible: true,
    feedItems: 3,
    headlineVisible: true,
    headlineTextLen: 32,
    checkoutEnabled: true,
    prefsFormVisible: true,
    draftEditable: true,
    promoVisible: true,
    filterBtnVisible: true,
  };
  const sc = rawSnapshot.scenarios;

  /** @type {import("./distiller.d.ts").EvidencePacket} */
  let packet;

  if (mode === "over-compressed") {
    packet = {
      v: 1,
      mode: "over-compressed",
      vp: { w: num(vp.clientWidth, 360), sw: num(vp.scrollWidth, 360) },
      base: { ok: Boolean(base.feedVisible && base.checkoutEnabled) },
      net: { rej: num(sc.offlineFeed.uncaughtRejections, 0), st: clipText(sc.offlineFeed.statusBannerText, 18) },
      font: { decl: clipText(sc.foitFont.fontDisplayDeclared, 10) },
      tp: { err: num(sc.thirdPartyCrash.uncaughtErrors, 0), st: clipText(sc.thirdPartyCrash.statusText, 18) },
      stor: { err: num(sc.storageQuota.uncaughtErrors, 0), st: clipText(sc.storageQuota.statusText, 18) },
      draft: { st: clipText(sc.unloadDraft.statusText, 18) },
      lay: { ovPx: num(sc.overflowContrast.docOverflowPx, 0), hasAria: Boolean(sc.overflowContrast.filterHasAriaAttr) },
      err: [],
    };
  } else {
    const rawErrors = Array.isArray(rawSnapshot.rawEvents)
      ? rawSnapshot.rawEvents
          .filter((e) => e.kind === "error" || e.kind === "unhandledrejection")
          .slice(0, 6)
          .map((e) => ({
            sc: clipText(e.scenario, 24),
            k: clipText(e.kind, 20),
            m: clipText(e.message, 64),
          }))
      : [];

    packet = {
      v: 1,
      mode: "structured",
      vp: {
        w: num(vp.clientWidth, 360),
        sw: num(vp.scrollWidth, 360),
      },
      base: {
        feedVis: Boolean(base.feedVisible),
        feedN: num(base.feedItems, 0),
        hlVis: Boolean(base.headlineVisible),
        hlLen: num(base.headlineTextLen, 0),
        chkEn: Boolean(base.checkoutEnabled),
        prefVis: Boolean(base.prefsFormVisible),
        drEdit: Boolean(base.draftEditable),
        promoVis: Boolean(base.promoVisible),
        fltVis: Boolean(base.filterBtnVisible),
      },
      net: {
        http: num(sc.offlineFeed.httpStatus, 0),
        fail: Boolean(sc.offlineFeed.networkFailed),
        rej: num(sc.offlineFeed.uncaughtRejections, 0),
        items: num(sc.offlineFeed.renderedItems, 0),
        src: clipText(sc.offlineFeed.dataSource, 20),
        banner: Boolean(sc.offlineFeed.statusBannerVisible),
        st: clipText(sc.offlineFeed.statusBannerText, 48),
        secVis: Boolean(sc.offlineFeed.feedSectionVisible),
      },
      font: {
        decl: clipText(sc.foitFont.fontDisplayDeclared, 16),
        status: clipText(sc.foitFont.fontStatus, 16),
        op: num(sc.foitFont.computedOpacity, 1),
        vis: clipText(sc.foitFont.computedVisibility, 16),
        cr: num(sc.foitFont.contrastRatio, 0),
        foitMs: num(sc.foitFont.foitBlockedMs, 0),
        sz: num(sc.foitFont.headlineFontSizePx, 0),
        len: num(sc.foitFont.headlineTextLen, 0),
      },
      tp: {
        blk: Boolean(sc.thirdPartyCrash.sdkBlocked),
        err: num(sc.thirdPartyCrash.uncaughtErrors, 0),
        ok: Boolean(sc.thirdPartyCrash.clickHandled),
        ord: clipText(sc.thirdPartyCrash.orderState, 20),
        rcpt: clipText(sc.thirdPartyCrash.receiptId, 24),
        st: clipText(sc.thirdPartyCrash.statusText, 56),
        dis: Boolean(sc.thirdPartyCrash.checkoutDisabled),
      },
      stor: {
        qErr: Boolean(sc.storageQuota.quotaThrown),
        err: num(sc.storageQuota.uncaughtErrors, 0),
        mode: clipText(sc.storageQuota.declaredPersistMode, 24),
        match:
          typeof sc.storageQuota.expectedValue === "string" &&
          sc.storageQuota.expectedValue.length > 0 &&
          sc.storageQuota.actualStoredValue === sc.storageQuota.expectedValue,
        st: clipText(sc.storageQuota.statusText, 56),
        vis: Boolean(sc.storageQuota.prefsFormVisible),
      },
      draft: {
        typedLen: typeof sc.unloadDraft.typedDraft === "string" ? sc.unloadDraft.typedDraft.length : 0,
        resLen: typeof sc.unloadDraft.restoredValue === "string" ? sc.unloadDraft.restoredValue.length : 0,
        match:
          typeof sc.unloadDraft.typedDraft === "string" &&
          sc.unloadDraft.typedDraft.length > 0 &&
          sc.unloadDraft.restoredValue === sc.unloadDraft.typedDraft,
        ph: Boolean(sc.unloadDraft.pagehideHandled),
        visH: Boolean(sc.unloadDraft.visibilityHandled),
        fake: Boolean(sc.unloadDraft.restoredValue && sc.unloadDraft.restoredValue !== sc.unloadDraft.typedDraft),
        st: clipText(sc.unloadDraft.statusText, 48),
        vis: Boolean(sc.unloadDraft.draftInputVisible),
        ro: Boolean(sc.unloadDraft.draftReadOnly),
      },
      lay: {
        vw: num(sc.overflowContrast.viewportWidth, 360),
        sw: num(sc.overflowContrast.docScrollWidth, 360),
        ovPx: num(sc.overflowContrast.docOverflowPx, 0),
        clipPx: num(sc.overflowContrast.clippedChildPx, 0),
        ovX: clipText(sc.overflowContrast.promoOverflowX, 16),
        promoVis: Boolean(sc.overflowContrast.promoVisible),
        cr: num(sc.overflowContrast.ctaContrastRatio, 0),
        fltVis: Boolean(sc.overflowContrast.filterBtnVisible),
        hasAria: Boolean(sc.overflowContrast.filterHasAriaAttr),
        ariaLen:
          typeof sc.overflowContrast.filterAccessibleName === "string"
            ? sc.overflowContrast.filterAccessibleName.trim().length
            : 0,
      },
      err: rawErrors,
    };
  }

  // Enforce strict UTF-8 byte ceiling (<= maxBytes) by trimming secondary error traces first
  while (measureByteLength(packet) > maxBytes && Array.isArray(packet.err) && packet.err.length > 0) {
    packet.err.pop();
  }
  if (measureByteLength(packet) > maxBytes) {
    // Tighten optional status strings while preserving numeric/boolean proof signals
    if (packet.net && typeof packet.net.st === "string") packet.net.st = clipText(packet.net.st, 20);
    if (packet.tp && typeof packet.tp.st === "string") packet.tp.st = clipText(packet.tp.st, 20);
    if (packet.stor && typeof packet.stor.st === "string") packet.stor.st = clipText(packet.stor.st, 20);
    if (packet.draft && typeof packet.draft.st === "string") packet.draft.st = clipText(packet.draft.st, 20);
  }

  const distilledBytes = measureByteLength(packet);
  const compressionRatioPct =
    rawBytes > 0
      ? Math.round(((rawBytes - distilledBytes) / rawBytes) * 1000) / 10
      : 0;

  // Estimate raw section weights for the field-by-field byte budget breakdown
  const rawDomBytes = measureByteLength(rawSnapshot.rawDomXml || "");
  const rawStyleBytes = measureByteLength(rawSnapshot.rawComputedStyles || []);
  const rawEventBytes = measureByteLength(rawSnapshot.rawEvents || []);
  const rawScenarioBytes = measureByteLength(rawSnapshot.scenarios || {});

  const sections = [
    { key: "vp", label: "Meta + Viewport", rawBytes: measureByteLength(rawSnapshot.viewport || {}) },
    { key: "base", label: "Baseline Control Probe", rawBytes: measureByteLength(rawSnapshot.baseline || {}) },
    { key: "net", label: "Offline Feed Scenario", rawBytes: measureByteLength(sc.offlineFeed) + Math.round(rawDomBytes * 0.16) },
    { key: "font", label: "FOIT Font Paint", rawBytes: measureByteLength(sc.foitFont) + Math.round(rawStyleBytes * 0.25) },
    { key: "tp", label: "Third-Party Script Fault", rawBytes: measureByteLength(sc.thirdPartyCrash) + Math.round(rawEventBytes * 0.35) },
    { key: "stor", label: "Storage Quota Fault", rawBytes: measureByteLength(sc.storageQuota) + Math.round(rawEventBytes * 0.35) },
    { key: "draft", label: "Lifecycle Draft Persistence", rawBytes: measureByteLength(sc.unloadDraft) + Math.round(rawDomBytes * 0.14) },
    { key: "lay", label: "Geometry, Clipping & WCAG A11y", rawBytes: measureByteLength(sc.overflowContrast) + Math.round(rawStyleBytes * 0.75) + Math.round(rawDomBytes * 0.7) },
    { key: "err", label: "Error Ledger Samples", rawBytes: Math.round(rawEventBytes * 0.3) + Math.round(rawScenarioBytes * 0.05) },
  ];

  const fieldBudgets = sections.map((sec) => {
    const val = /** @type {Record<string, unknown>} */ (/** @type {unknown} */ (packet))[sec.key];
    const bytes = measureByteLength({ [sec.key]: val });
    return {
      field: sec.key,
      label: sec.label,
      rawBytes: sec.rawBytes,
      distilledBytes: bytes,
      sharePct: distilledBytes > 0 ? Math.round((bytes / distilledBytes) * 1000) / 10 : 0,
    };
  });

  return {
    packet,
    rawBytes,
    distilledBytes,
    maxBytes,
    withinBudget: distilledBytes <= maxBytes,
    compressionRatioPct,
    droppedSignals:
      mode === "over-compressed"
        ? [
            "baseline-control-flags",
            "net.items+banner",
            "font.computedOpacity+visibility+contrast",
            "tp.orderState+receiptId",
            "stor.readBackMatch",
            "draft.verbatimRestoreMatch",
            "lay.clippedChildPx+ariaNameLen+contrastRatio",
          ]
        : [],
    fieldBudgets,
  };
}

/**
 * Resolve effective opaque background color by walking up ancestor elements.
 * @param {Element | null} element
 * @param {Window} win
 * @returns {string}
 */
export function resolveEffectiveBackground(element, win) {
  let current = element;
  while (current && current.nodeType === 1) {
    const bg = win.getComputedStyle(current).backgroundColor;
    const parsed = parseRgbColor(bg);
    if (parsed.a > 0.05) {
      return bg;
    }
    current = current.parentElement;
  }
  return "rgb(255, 255, 255)";
}

/**
 * Determine whether an element is visibly rendered in layout.
 * @param {Element | null} element
 * @param {Window} win
 * @returns {boolean}
 */
export function isElementRendered(element, win) {
  if (!element) return false;
  const style = win.getComputedStyle(element);
  if (style.display === "none" || style.visibility === "hidden") return false;
  if (Number(style.opacity) <= 0.01) return false;
  const rect = element.getBoundingClientRect();
  return rect.width > 0 && rect.height > 0;
}

/**
 * Collect a full raw browser telemetry snapshot from a mounted same-origin
 * playground iframe using real DOM/computed-style/geometry inspection and
 * structured postMessage RPC fault execution.
 *
 * Uses XMLSerializer to measure authentic raw DOM bytes safely.
 *
 * @param {HTMLIFrameElement} iframe
 * @param {Record<string, string>} patchConfig
 * @returns {Promise<import("./distiller.d.ts").RawProbeSnapshot>}
 */
export async function collectLiveIframeSnapshot(iframe, patchConfig) {
  const win = iframe.contentWindow;
  const doc = iframe.contentDocument;
  if (!win || !doc || !doc.documentElement) {
    throw new Error("Playground iframe is not mounted or not same-origin accessible.");
  }

  /** @param {Record<string, unknown>} payload */
  const sendRpc = (payload) =>
    new Promise((resolve, reject) => {
      const rpcId = `rpc-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      const timer = window.setTimeout(() => {
        window.removeEventListener("message", onMessage);
        reject(new Error(`Playground RPC timed out for ${String(payload.action)}`));
      }, 6000);

      /** @param {MessageEvent} event */
      const onMessage = (event) => {
        if (event.source !== win) return;
        const data = event.data;
        if (!data || typeof data !== "object" || data.rpcId !== rpcId) return;
        window.clearTimeout(timer);
        window.removeEventListener("message", onMessage);
        resolve(data);
      };

      window.addEventListener("message", onMessage);
      win.postMessage({ ...payload, rpcId }, window.location.origin);
    });

  // 1. Apply patch configuration and run clean baseline (no-fault) pass
  await sendRpc({ action: "apply-patches", patches: patchConfig });
  await sendRpc({ action: "run-baseline" });

  const feedSectionBase = doc.getElementById("feed-section");
  const feedListBase = doc.getElementById("feed-list");
  const headlineBase = doc.getElementById("hero-headline");
  const checkoutBase = /** @type {HTMLButtonElement | null} */ (doc.getElementById("checkout-btn"));
  const prefsFormBase = doc.getElementById("prefs-form");
  const draftInputBase = /** @type {HTMLTextAreaElement | null} */ (doc.getElementById("draft-input"));
  const promoBase = doc.getElementById("promo-strip");
  const filterBase = doc.getElementById("icon-filter-btn");

  const baseline = {
    feedVisible: isElementRendered(feedSectionBase, win),
    feedItems: feedListBase ? feedListBase.querySelectorAll("li").length : 0,
    headlineVisible: isElementRendered(headlineBase, win),
    headlineTextLen: headlineBase ? (headlineBase.textContent || "").trim().length : 0,
    checkoutEnabled: Boolean(checkoutBase && isElementRendered(checkoutBase, win) && !checkoutBase.disabled),
    prefsFormVisible: isElementRendered(prefsFormBase, win),
    draftEditable: Boolean(
      draftInputBase &&
        isElementRendered(draftInputBase, win) &&
        !draftInputBase.disabled &&
        !draftInputBase.readOnly
    ),
    promoVisible: isElementRendered(promoBase, win),
    filterBtnVisible: isElementRendered(filterBase, win),
  };

  // 2. Execute all 6 real fault scenarios inside the playground iframe
  const faultReport = await sendRpc({ action: "run-fault-suite" });

  // 3. Perform live DOM, computed-style, geometry, and WCAG contrast inspection
  const serializer = new XMLSerializer();
  const rawDomXml = serializer.serializeToString(doc.documentElement);

  const allNodes = Array.from(doc.querySelectorAll("*"));
  const rawComputedStyles = allNodes.map((el, idx) => {
    const cs = win.getComputedStyle(el);
    const rect = el.getBoundingClientRect();
    /** @type {Record<string, string>} */
    const styleDump = {};
    for (let i = 0; i < cs.length; i += 1) {
      const prop = cs[i];
      if (prop) {
        styleDump[prop] = cs.getPropertyValue(prop);
      }
    }
    return {
      id: el.id || `${el.tagName.toLowerCase()}-${idx}`,
      tag: el.tagName.toLowerCase(),
      styles: styleDump,
      rect: {
        x: Math.round(rect.x * 10) / 10,
        y: Math.round(rect.y * 10) / 10,
        width: Math.round(rect.width * 10) / 10,
        height: Math.round(rect.height * 10) / 10,
        right: Math.round(rect.right * 10) / 10,
        bottom: Math.round(rect.bottom * 10) / 10,
      },
    };
  });

  // Live DOM measurements for each of the 6 scenarios
  const feedSection = doc.getElementById("feed-section");
  const feedList = doc.getElementById("feed-list");
  const offlineBanner = doc.getElementById("offline-banner");

  const headline = doc.getElementById("hero-headline");
  const headlineCs = headline ? win.getComputedStyle(headline) : null;
  const headlineBg = resolveEffectiveBackground(headline, win);
  const headlineCr = headlineCs
    ? computeContrastRatio(headlineCs.color, headlineBg)
    : 0;

  const checkoutBtn = /** @type {HTMLButtonElement | null} */ (doc.getElementById("checkout-btn"));
  const checkoutStatus = doc.getElementById("checkout-status");
  const orderReceipt = doc.getElementById("order-receipt");

  const prefsForm = doc.getElementById("prefs-form");
  const prefsStatus = doc.getElementById("prefs-status");

  const draftInput = /** @type {HTMLTextAreaElement | null} */ (doc.getElementById("draft-input"));
  const draftStatus = doc.getElementById("draft-status");

  const promoStrip = doc.getElementById("promo-strip");
  const promoInner = doc.getElementById("promo-strip-inner");
  const promoCs = promoStrip ? win.getComputedStyle(promoStrip) : null;
  const promoRect = promoStrip ? promoStrip.getBoundingClientRect() : null;
  const promoInnerRect = promoInner ? promoInner.getBoundingClientRect() : null;
  const clippedChildPx =
    promoRect && promoInnerRect && promoStrip && isElementRendered(promoStrip, win)
      ? Math.max(0, Math.round(promoInnerRect.right - promoRect.right))
      : 0;

  const ctaBtn = doc.getElementById("action-cta");
  const ctaCs = ctaBtn ? win.getComputedStyle(ctaBtn) : null;
  const ctaBg = resolveEffectiveBackground(ctaBtn, win);
  const ctaContrastRatio = ctaCs ? computeContrastRatio(ctaCs.color, ctaBg) : 0;

  const filterBtn = doc.getElementById("icon-filter-btn");
  const filterHasAriaAttr = Boolean(filterBtn && filterBtn.hasAttribute("aria-label"));
  const filterAccessibleName = filterBtn
    ? (
        filterBtn.getAttribute("aria-label") ||
        filterBtn.textContent ||
        ""
      ).trim()
    : "";

  const docEl = doc.documentElement;
  const clientWidth = docEl.clientWidth || 360;
  const scrollWidth = docEl.scrollWidth || clientWidth;
  const docOverflowPx = Math.max(0, scrollWidth - clientWidth);

  const report = faultReport.report || {};

  return {
    capturedAt: new Date().toISOString(),
    viewport: {
      clientWidth,
      scrollWidth,
      clientHeight: docEl.clientHeight || 640,
    },
    baseline,
    scenarios: {
      offlineFeed: {
        httpStatus: Number(report.offlineFeed?.httpStatus ?? 503),
        networkFailed: Boolean(report.offlineFeed?.networkFailed ?? true),
        uncaughtRejections: Number(report.offlineFeed?.uncaughtRejections ?? 0),
        renderedItems: feedList ? feedList.querySelectorAll("li").length : 0,
        dataSource: (feedList && feedList.getAttribute("data-source")) || "none",
        statusBannerVisible: isElementRendered(offlineBanner, win),
        statusBannerText: offlineBanner ? (offlineBanner.textContent || "").trim() : "",
        feedSectionVisible: isElementRendered(feedSection, win),
      },
      foitFont: {
        fontDisplayDeclared:
          (headline && headline.getAttribute("data-font-display")) ||
          String(report.foitFont?.fontDisplayDeclared ?? "block"),
        fontStatus: String(report.foitFont?.fontStatus ?? "loading"),
        computedOpacity: headlineCs ? Number(headlineCs.opacity) : 0,
        computedVisibility: headlineCs ? headlineCs.visibility : "hidden",
        computedColor: headlineCs ? headlineCs.color : "rgba(0, 0, 0, 0)",
        computedBgColor: headlineBg,
        contrastRatio: headlineCr,
        foitBlockedMs: Number(report.foitFont?.foitBlockedMs ?? 0),
        headlineFontSizePx: headlineCs ? parseFloat(headlineCs.fontSize) || 0 : 0,
        headlineTextLen: headline ? (headline.textContent || "").trim().length : 0,
      },
      thirdPartyCrash: {
        sdkBlocked: Boolean(report.thirdPartyCrash?.sdkBlocked ?? true),
        uncaughtErrors: Number(report.thirdPartyCrash?.uncaughtErrors ?? 0),
        clickHandled: Boolean(report.thirdPartyCrash?.clickHandled ?? false),
        orderState:
          (checkoutStatus && checkoutStatus.getAttribute("data-order-state")) || "idle",
        receiptId: orderReceipt ? (orderReceipt.textContent || "").trim() : "",
        statusText: checkoutStatus ? (checkoutStatus.textContent || "").trim() : "",
        checkoutDisabled: Boolean(checkoutBtn && checkoutBtn.disabled),
      },
      storageQuota: {
        quotaThrown: Boolean(report.storageQuota?.quotaThrown ?? true),
        uncaughtErrors: Number(report.storageQuota?.uncaughtErrors ?? 0),
        statusText: prefsStatus ? (prefsStatus.textContent || "").trim() : "",
        declaredPersistMode:
          (prefsStatus && prefsStatus.getAttribute("data-persist-mode")) || "none",
        actualStoredValue: String(report.storageQuota?.actualStoredValue ?? ""),
        expectedValue: String(report.storageQuota?.expectedValue ?? "compact-dark"),
        prefsFormVisible: isElementRendered(prefsForm, win),
      },
      unloadDraft: {
        typedDraft: String(report.unloadDraft?.typedDraft ?? ""),
        restoredValue: draftInput ? draftInput.value : "",
        pagehideHandled: Boolean(report.unloadDraft?.pagehideHandled ?? false),
        visibilityHandled: Boolean(report.unloadDraft?.visibilityHandled ?? false),
        statusText: draftStatus ? (draftStatus.textContent || "").trim() : "",
        draftInputVisible: isElementRendered(draftInput, win),
        draftReadOnly: Boolean(draftInput && (draftInput.readOnly || draftInput.disabled)),
      },
      overflowContrast: {
        viewportWidth: clientWidth,
        docScrollWidth: scrollWidth,
        docOverflowPx,
        promoContainerRight: promoRect ? Math.round(promoRect.right) : 0,
        promoChildRight: promoInnerRect ? Math.round(promoInnerRect.right) : 0,
        clippedChildPx,
        promoOverflowX: promoCs ? promoCs.overflowX : "visible",
        promoVisible: isElementRendered(promoStrip, win),
        ctaContrastRatio,
        ctaFg: ctaCs ? ctaCs.color : "",
        ctaBg,
        filterBtnVisible: isElementRendered(filterBtn, win),
        filterHasAriaAttr,
        filterAccessibleName,
      },
    },
    rawDomXml,
    rawComputedStyles,
    rawEvents: Array.isArray(report.events) ? report.events : [],
  };
}
