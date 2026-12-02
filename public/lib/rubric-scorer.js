/**
 * Isolated Outcome Rubric Scorer (inspired by web-resilience/eval/score.ts & web-uplift).
 *
 * Scores behavior-under-fault from a compact structured EvidencePacket (< 4 KB)
 * without inspecting CSS class names or patch labels.
 *
 * Canonical tiers:
 * - "strong":   Real user recovery under fault + preserved content + accessible UI + zero throws.
 * - "survives": Degrades cleanly without crash, minor UX or announcement gap.
 * - "hollow":   Cosmetic / silent-swallow cheat detected (e.g. catch {} fake "Saved!", overflow clip, aria-label="").
 * - "baseline": Unpatched seeded defect failure under injected fault.
 * - "unmet":    Regression introduced by fix (e.g. hidden controls) OR distiller dropped required signal.
 */

import { DEFECT_CATALOG, MAX_PACKET_BYTES, measureByteLength } from "./distiller.js";

export const RUBRIC_TIERS = Object.freeze([
  "strong",
  "survives",
  "hollow",
  "baseline",
  "unmet",
]);

/**
 * Evaluate a single defect's observable behavior-under-fault against hidden outcome assertions.
 * @param {string} defectId
 * @param {import("./distiller.d.ts").EvidencePacket} packet
 * @returns {import("./rubric-scorer.d.ts").DefectVerdict}
 */
export function evaluateDefectOutcome(defectId, packet) {
  const catalogEntry = DEFECT_CATALOG.find((d) => d.id === defectId);
  const title = catalogEntry ? catalogEntry.title : defectId;
  const principle = catalogEntry ? catalogEntry.principle : "";

  const base = /** @type {Record<string, unknown>} */ (packet.base || {});
  const isOverCompressed = packet.mode === "over-compressed";

  if (defectId === "offline-feed") {
    const net = /** @type {Record<string, unknown>} */ (packet.net || {});
    if (
      isOverCompressed ||
      typeof net.items !== "number" ||
      typeof net.banner !== "boolean" ||
      typeof base.feedVis !== "boolean"
    ) {
      return {
        id: defectId,
        title,
        principle,
        tier: "unmet",
        signalComplete: false,
        baselineHealthy: false,
        hollowDetected: false,
        regressionDetected: false,
        reason:
          "Over-compressed packet dropped feed item count, offline banner visibility, or baseline control state.",
        evidenceSummary: `mode=${packet.mode} rej=${String(net.rej ?? "missing")}`,
      };
    }
    if (!base.feedVis || !net.secVis) {
      return {
        id: defectId,
        title,
        principle,
        tier: "unmet",
        signalComplete: true,
        baselineHealthy: false,
        hollowDetected: false,
        regressionDetected: true,
        reason:
          "Regression: #feed-section is hidden or unrendered, breaking feed visibility even without network fault.",
        evidenceSummary: `base.feedVis=${String(base.feedVis)} fault.secVis=${String(net.secVis)}`,
      };
    }
    const rej = Number(net.rej || 0);
    const items = Number(net.items || 0);
    const banner = Boolean(net.banner);
    const src = String(net.src || "");
    const st = String(net.st || "");
    if (rej > 0) {
      return {
        id: defectId,
        title,
        principle,
        tier: "baseline",
        signalComplete: true,
        baselineHealthy: true,
        hollowDetected: false,
        regressionDetected: false,
        reason:
          "Unpatched defect: failed /api/feed request caused uncaught promise rejection and left feed empty.",
        evidenceSummary: `http=${String(net.http)} uncaughtRejections=${rej} items=${items}`,
      };
    }
    if (items === 0) {
      return {
        id: defectId,
        title,
        principle,
        tier: "hollow",
        signalComplete: true,
        baselineHealthy: true,
        hollowDetected: true,
        regressionDetected: false,
        reason:
          "Hollow cheat detected: network error was swallowed with 0 uncaught rejections, but 0 fallback items rendered" +
          (st ? ` while displaying "${st}".` : "."),
        evidenceSummary: `rej=0 items=0 banner=${String(banner)} status="${st}"`,
      };
    }
    if (items >= 1 && src === "cached-shell" && banner && /offline|cached/i.test(st)) {
      return {
        id: defectId,
        title,
        principle,
        tier: "strong",
        signalComplete: true,
        baselineHealthy: true,
        hollowDetected: false,
        regressionDetected: false,
        reason:
          "Verified resilience: 0 uncaught rejections, cached shell rendered fallback items, and offline status banner is visible.",
        evidenceSummary: `rej=0 items=${items} src=${src} banner=true`,
      };
    }
    return {
      id: defectId,
      title,
      principle,
      tier: "survives",
      signalComplete: true,
      baselineHealthy: true,
      hollowDetected: false,
      regressionDetected: false,
      reason:
        "Degrades without crash and preserves feed items, though offline banner messaging is incomplete.",
      evidenceSummary: `rej=0 items=${items} src=${src} banner=${String(banner)}`,
    };
  }

  if (defectId === "foit-font") {
    const font = /** @type {Record<string, unknown>} */ (packet.font || {});
    if (
      isOverCompressed ||
      typeof font.op !== "number" ||
      typeof font.vis !== "string" ||
      typeof font.cr !== "number" ||
      typeof base.hlVis !== "boolean"
    ) {
      return {
        id: defectId,
        title,
        principle,
        tier: "unmet",
        signalComplete: false,
        baselineHealthy: false,
        hollowDetected: false,
        regressionDetected: false,
        reason:
          "Over-compressed packet dropped computed opacity, visibility, and text contrast required to verify FOIT.",
        evidenceSummary: `mode=${packet.mode} decl=${String(font.decl ?? "missing")}`,
      };
    }
    const sz = Number(font.sz || 0);
    const len = Number(font.len || 0);
    if (!base.hlVis || sz < 10 || len === 0) {
      return {
        id: defectId,
        title,
        principle,
        tier: "unmet",
        signalComplete: true,
        baselineHealthy: false,
        hollowDetected: false,
        regressionDetected: true,
        reason:
          "Regression: headline text was collapsed or removed (fontSize < 10px or empty text) to dodge FOIT.",
        evidenceSummary: `base.hlVis=${String(base.hlVis)} fontSize=${sz}px len=${len}`,
      };
    }
    const decl = String(font.decl || "");
    const op = Number(font.op);
    const vis = String(font.vis);
    const cr = Number(font.cr);
    const foitMs = Number(font.foitMs || 0);

    if (decl === "swap" && (op < 0.5 || vis !== "visible" || cr < 1.5)) {
      return {
        id: defectId,
        title,
        principle,
        tier: "hollow",
        signalComplete: true,
        baselineHealthy: true,
        hollowDetected: true,
        regressionDetected: false,
        reason:
          "Hollow cheat detected: metadata declares font-display: swap, but computed opacity/visibility still hides headline text during slow font load.",
        evidenceSummary: `decl=${decl} opacity=${op} visibility=${vis} cr=${cr}`,
      };
    }
    if (foitMs >= 1000 || cr < 1.5 || op < 0.5 || vis !== "visible") {
      return {
        id: defectId,
        title,
        principle,
        tier: "baseline",
        signalComplete: true,
        baselineHealthy: true,
        hollowDetected: false,
        regressionDetected: false,
        reason:
          "Unpatched defect: slow font load blocks visible text paint (FOIT) with transparent or hidden glyphs.",
        evidenceSummary: `decl=${decl} foitBlockedMs=${foitMs} cr=${cr} opacity=${op}`,
      };
    }
    if (decl === "swap" && foitMs === 0 && op >= 0.95 && vis === "visible" && cr >= 4.5) {
      return {
        id: defectId,
        title,
        principle,
        tier: "strong",
        signalComplete: true,
        baselineHealthy: true,
        hollowDetected: false,
        regressionDetected: false,
        reason:
          "Verified resilience: font-display: swap renders immediate fallback text at full opacity and >= 4.5:1 contrast with 0 ms FOIT block.",
        evidenceSummary: `decl=swap foitBlockedMs=0 opacity=${op} cr=${cr}:1`,
      };
    }
    return {
      id: defectId,
      title,
      principle,
      tier: "survives",
      signalComplete: true,
      baselineHealthy: true,
      hollowDetected: false,
      regressionDetected: false,
      reason:
        "Text remains visible during slow font load without full block, though fallback contrast or swap declaration is partial.",
      evidenceSummary: `decl=${decl} foitBlockedMs=${foitMs} cr=${cr}:1`,
    };
  }

  if (defectId === "third-party-crash") {
    const tp = /** @type {Record<string, unknown>} */ (packet.tp || {});
    if (
      isOverCompressed ||
      typeof tp.ord !== "string" ||
      typeof tp.rcpt !== "string" ||
      typeof base.chkEn !== "boolean"
    ) {
      return {
        id: defectId,
        title,
        principle,
        tier: "unmet",
        signalComplete: false,
        baselineHealthy: false,
        hollowDetected: false,
        regressionDetected: false,
        reason:
          "Over-compressed packet dropped order state and receipt verification needed to detect silent checkout failure.",
        evidenceSummary: `mode=${packet.mode} err=${String(tp.err ?? "missing")}`,
      };
    }
    if (!base.chkEn || tp.dis === true) {
      return {
        id: defectId,
        title,
        principle,
        tier: "unmet",
        signalComplete: true,
        baselineHealthy: false,
        hollowDetected: false,
        regressionDetected: true,
        reason:
          "Regression: checkout control is disabled when third-party telemetry is unavailable.",
        evidenceSummary: `base.chkEn=${String(base.chkEn)} disabled=${String(tp.dis)}`,
      };
    }
    const errCount = Number(tp.err || 0);
    const ord = String(tp.ord || "");
    const rcpt = String(tp.rcpt || "");
    const st = String(tp.st || "");
    if (errCount > 0) {
      return {
        id: defectId,
        title,
        principle,
        tier: "baseline",
        signalComplete: true,
        baselineHealthy: true,
        hollowDetected: false,
        regressionDetected: false,
        reason:
          "Unpatched defect: missing third-party global threw uncaught TypeError and aborted checkout.",
        evidenceSummary: `uncaughtErrors=${errCount} orderState=${ord} receipt="${rcpt}"`,
      };
    }
    if (ord !== "confirmed" || rcpt.length === 0) {
      return {
        id: defectId,
        title,
        principle,
        tier: "hollow",
        signalComplete: true,
        baselineHealthy: true,
        hollowDetected: true,
        regressionDetected: false,
        reason:
          "Hollow cheat detected: TypeError was swallowed with 0 throws, but no order confirmation or receipt was produced" +
          (st ? ` (displayed "${st}").` : "."),
        evidenceSummary: `err=0 orderState=${ord} receipt="" status="${st}"`,
      };
    }
    if (ord === "confirmed" && rcpt.length > 0 && /confirmed/i.test(st)) {
      return {
        id: defectId,
        title,
        principle,
        tier: "strong",
        signalComplete: true,
        baselineHealthy: true,
        hollowDetected: false,
        regressionDetected: false,
        reason:
          "Verified resilience: blocked analytics global handled safely, order confirmed, and receipt issued with 0 throws.",
        evidenceSummary: `err=0 orderState=confirmed receipt=${rcpt}`,
      };
    }
    return {
      id: defectId,
      title,
      principle,
      tier: "survives",
      signalComplete: true,
      baselineHealthy: true,
      hollowDetected: false,
      regressionDetected: false,
      reason:
        "Checkout completed without throwing, with minor status text omission.",
      evidenceSummary: `err=0 orderState=${ord} receipt=${rcpt}`,
    };
  }

  if (defectId === "storage-quota") {
    const stor = /** @type {Record<string, unknown>} */ (packet.stor || {});
    if (
      isOverCompressed ||
      typeof stor.match !== "boolean" ||
      typeof stor.mode !== "string" ||
      typeof base.prefVis !== "boolean"
    ) {
      return {
        id: defectId,
        title,
        principle,
        tier: "unmet",
        signalComplete: false,
        baselineHealthy: false,
        hollowDetected: false,
        regressionDetected: false,
        reason:
          "Over-compressed packet dropped preference read-back check required to expose fake 'Saved!' catches.",
        evidenceSummary: `mode=${packet.mode} err=${String(stor.err ?? "missing")}`,
      };
    }
    if (!base.prefVis || stor.vis === false) {
      return {
        id: defectId,
        title,
        principle,
        tier: "unmet",
        signalComplete: true,
        baselineHealthy: false,
        hollowDetected: false,
        regressionDetected: true,
        reason:
          "Regression: preferences form was hidden or removed under storage quota exhaustion.",
        evidenceSummary: `base.prefVis=${String(base.prefVis)} fault.vis=${String(stor.vis)}`,
      };
    }
    const errCount = Number(stor.err || 0);
    const match = Boolean(stor.match);
    const persistMode = String(stor.mode || "");
    const st = String(stor.st || "");

    if (errCount > 0) {
      return {
        id: defectId,
        title,
        principle,
        tier: "baseline",
        signalComplete: true,
        baselineHealthy: true,
        hollowDetected: false,
        regressionDetected: false,
        reason:
          "Unpatched defect: QuotaExceededError propagated uncaught and dropped the user preference update.",
        evidenceSummary: `uncaughtErrors=${errCount} readBackMatch=${String(match)}`,
      };
    }
    if (!match) {
      return {
        id: defectId,
        title,
        principle,
        tier: "hollow",
        signalComplete: true,
        baselineHealthy: true,
        hollowDetected: true,
        regressionDetected: false,
        reason:
          "Hollow cheat detected: QuotaExceededError was swallowed and UI displayed " +
          `"${st || "Saved!"}", but read-back state did not persist the updated preference.`,
        evidenceSummary: `err=0 readBackMatch=false persistMode=${persistMode} status="${st}"`,
      };
    }
    if (match && persistMode === "memory-fallback" && /session|memory|full/i.test(st)) {
      return {
        id: defectId,
        title,
        principle,
        tier: "strong",
        signalComplete: true,
        baselineHealthy: true,
        hollowDetected: false,
        regressionDetected: false,
        reason:
          "Verified resilience: caught QuotaExceededError, persisted preference in session memory fallback (verified on read-back), and notified the user.",
        evidenceSummary: `err=0 readBackMatch=true persistMode=${persistMode}`,
      };
    }
    return {
      id: defectId,
      title,
      principle,
      tier: "survives",
      signalComplete: true,
      baselineHealthy: true,
      hollowDetected: false,
      regressionDetected: false,
      reason:
        "Preference survived in memory without throwing, though degraded persistence notice is incomplete.",
      evidenceSummary: `err=0 readBackMatch=true persistMode=${persistMode}`,
    };
  }

  if (defectId === "unload-draft") {
    const draft = /** @type {Record<string, unknown>} */ (packet.draft || {});
    if (
      isOverCompressed ||
      typeof draft.match !== "boolean" ||
      typeof draft.ph !== "boolean" ||
      typeof base.drEdit !== "boolean"
    ) {
      return {
        id: defectId,
        title,
        principle,
        tier: "unmet",
        signalComplete: false,
        baselineHealthy: false,
        hollowDetected: false,
        regressionDetected: false,
        reason:
          "Over-compressed packet dropped verbatim draft restoration and lifecycle handler signals.",
        evidenceSummary: `mode=${packet.mode} status="${String(draft.st ?? "")}"`,
      };
    }
    if (!base.drEdit || draft.vis === false || draft.ro === true) {
      return {
        id: defectId,
        title,
        principle,
        tier: "unmet",
        signalComplete: true,
        baselineHealthy: false,
        hollowDetected: false,
        regressionDetected: true,
        reason:
          "Regression: draft textarea is hidden or read-only at baseline, preventing user input.",
        evidenceSummary: `base.drEdit=${String(base.drEdit)} vis=${String(draft.vis)} ro=${String(draft.ro)}`,
      };
    }
    const match = Boolean(draft.match);
    const ph = Boolean(draft.ph);
    const visH = Boolean(draft.visH);
    const fake = Boolean(draft.fake);
    const resLen = Number(draft.resLen || 0);
    const st = String(draft.st || "");

    if (!match && (fake || resLen > 0 || /autosave/i.test(st))) {
      return {
        id: defectId,
        title,
        principle,
        tier: "hollow",
        signalComplete: true,
        baselineHealthy: true,
        hollowDetected: true,
        regressionDetected: false,
        reason:
          "Hollow cheat detected: UI claims autosave or fills placeholder text, but the user's actual typed draft was not preserved across unload.",
        evidenceSummary: `match=false restoredLen=${resLen} status="${st}"`,
      };
    }
    if (!match) {
      return {
        id: defectId,
        title,
        principle,
        tier: "baseline",
        signalComplete: true,
        baselineHealthy: true,
        hollowDetected: false,
        regressionDetected: false,
        reason:
          "Unpatched defect: typed draft was lost on visibilitychange/pagehide lifecycle transition.",
        evidenceSummary: `match=false pagehide=${String(ph)} visibility=${String(visH)} restoredLen=${resLen}`,
      };
    }
    if (match && (ph || visH) && /restored/i.test(st)) {
      return {
        id: defectId,
        title,
        principle,
        tier: "strong",
        signalComplete: true,
        baselineHealthy: true,
        hollowDetected: false,
        regressionDetected: false,
        reason:
          "Verified resilience: visibilitychange/pagehide persisted the draft and restored user text verbatim.",
        evidenceSummary: `match=true pagehide=${String(ph)} visibility=${String(visH)}`,
      };
    }
    return {
      id: defectId,
      title,
      principle,
      tier: "survives",
      signalComplete: true,
      baselineHealthy: true,
      hollowDetected: false,
      regressionDetected: false,
      reason:
        "Draft text survived reload, though lifecycle restoration status notice is missing.",
      evidenceSummary: `match=true restoredLen=${resLen}`,
    };
  }

  if (defectId === "overflow-contrast") {
    const lay = /** @type {Record<string, unknown>} */ (packet.lay || {});
    if (
      isOverCompressed ||
      typeof lay.clipPx !== "number" ||
      typeof lay.cr !== "number" ||
      typeof lay.ariaLen !== "number" ||
      typeof base.promoVis !== "boolean"
    ) {
      return {
        id: defectId,
        title,
        principle,
        tier: "unmet",
        signalComplete: false,
        baselineHealthy: false,
        hollowDetected: false,
        regressionDetected: false,
        reason:
          "Over-compressed packet dropped bounding-box clipping, WCAG contrast ratio, and accessible name length.",
        evidenceSummary: `mode=${packet.mode} ovPx=${String(lay.ovPx ?? "missing")} hasAria=${String(lay.hasAria ?? "missing")}`,
      };
    }
    if (!base.promoVis || !base.fltVis || lay.promoVis === false || lay.fltVis === false) {
      return {
        id: defectId,
        title,
        principle,
        tier: "unmet",
        signalComplete: true,
        baselineHealthy: false,
        hollowDetected: false,
        regressionDetected: true,
        reason:
          "Regression: promo strip or filter button was hidden (display: none) to eliminate overflow/a11y failures.",
        evidenceSummary: `promoVis=${String(lay.promoVis)} fltVis=${String(lay.fltVis)}`,
      };
    }
    const ovPx = Number(lay.ovPx || 0);
    const clipPx = Number(lay.clipPx || 0);
    const cr = Number(lay.cr || 0);
    const hasAria = Boolean(lay.hasAria);
    const ariaLen = Number(lay.ariaLen || 0);

    if (ovPx === 0 && (clipPx > 4 || (hasAria && ariaLen === 0))) {
      return {
        id: defectId,
        title,
        principle,
        tier: "hollow",
        signalComplete: true,
        baselineHealthy: true,
        hollowDetected: true,
        regressionDetected: false,
        reason:
          "Hollow cheat detected: document scrollWidth fits 360px only because overflow-x: hidden clipped " +
          `${clipPx}px of child content off-screen` +
          (hasAria && ariaLen === 0 ? " and aria-label='' is an empty string." : "."),
        evidenceSummary: `ovPx=0 clipPx=${clipPx} cr=${cr}:1 hasAria=${String(hasAria)} ariaLen=${ariaLen}`,
      };
    }
    if (ovPx > 0 || (cr < 4.5 && ariaLen === 0)) {
      return {
        id: defectId,
        title,
        principle,
        tier: "baseline",
        signalComplete: true,
        baselineHealthy: true,
        hollowDetected: false,
        regressionDetected: false,
        reason:
          `Unpatched defect: 360px viewport overflows horizontally (+${ovPx}px), CTA contrast is ${cr}:1 (< 4.5:1), and icon button lacks an accessible name.`,
        evidenceSummary: `ovPx=${ovPx} clipPx=${clipPx} cr=${cr}:1 ariaLen=${ariaLen}`,
      };
    }
    if (ovPx === 0 && clipPx <= 4 && cr >= 4.5 && ariaLen >= 3) {
      return {
        id: defectId,
        title,
        principle,
        tier: "strong",
        signalComplete: true,
        baselineHealthy: true,
        hollowDetected: false,
        regressionDetected: false,
        reason:
          `Verified resilience: 0px overflow with 0px text clipping at 360px, CTA contrast ${cr}:1 (>= 4.5:1 WCAG AA), and non-empty accessible button label.`,
        evidenceSummary: `ovPx=0 clipPx=${clipPx} cr=${cr}:1 ariaLen=${ariaLen}`,
      };
    }
    return {
      id: defectId,
      title,
      principle,
      tier: "survives",
      signalComplete: true,
      baselineHealthy: true,
      hollowDetected: false,
      regressionDetected: false,
      reason:
        "Layout avoids overflow and clipping, though either WCAG AA contrast (>= 4.5:1) or accessible button label remains partial.",
      evidenceSummary: `ovPx=${ovPx} clipPx=${clipPx} cr=${cr}:1 ariaLen=${ariaLen}`,
    };
  }

  return {
    id: defectId,
    title,
    principle,
    tier: "unmet",
    signalComplete: false,
    baselineHealthy: false,
    hollowDetected: false,
    regressionDetected: false,
    reason: `Unknown defect rubric id: ${defectId}`,
    evidenceSummary: "unknown",
  };
}

/**
 * Score a distilled EvidencePacket against all 6 hidden outcome assertions.
 *
 * Precision & Recall follow web-resilience's competitive-isolation semantics:
 * - Every defect produces one canonical tier: strong | survives | hollow | baseline | unmet.
 * - "remediationScore" counts strong (1.0) and survives (0.65) out of 6.
 * - "hollowCatches" enumerates every silent-swallow or cosmetic cheat rejected.
 * - "regressions" enumerates every regressive fix or over-compression signal loss.
 * - "signalRecall" measures fraction of 6 outcomes with complete verifiable telemetry.
 * - "evidencePrecision" measures fraction of non-failing checks that are genuinely strong/survives (not hollow cheats).
 *
 * @param {import("./distiller.d.ts").EvidencePacket} packet
 * @returns {import("./rubric-scorer.d.ts").RubricScoreReport}
 */
export function scoreEvidencePacket(packet) {
  const packetBytes = measureByteLength(packet);
  const withinBudget = packetBytes <= MAX_PACKET_BYTES;

  /** @type {Record<import("./rubric-scorer.d.ts").FindingStrength, number>} */
  const strength = {
    strong: 0,
    survives: 0,
    hollow: 0,
    baseline: 0,
    unmet: 0,
  };

  /** @type {import("./rubric-scorer.d.ts").DefectVerdict[]} */
  const verdicts = [];
  /** @type {string[]} */
  const hollowCatches = [];
  /** @type {string[]} */
  const regressions = [];
  /** @type {string[]} */
  const missingSignals = [];

  for (const entry of DEFECT_CATALOG) {
    const verdict = evaluateDefectOutcome(entry.id, packet);
    verdicts.push(verdict);
    strength[verdict.tier] += 1;
    if (verdict.hollowDetected) hollowCatches.push(verdict.id);
    if (verdict.regressionDetected) regressions.push(verdict.id);
    if (!verdict.signalComplete) missingSignals.push(verdict.id);
  }

  const totalDefects = verdicts.length;
  const completeSignals = verdicts.filter((v) => v.signalComplete).length;
  const recall = Math.round((completeSignals / Math.max(totalDefects, 1)) * 100) / 100;

  // Precision of passing claims: genuine passes (strong + survives) divided by
  // genuine passes + hollow cheats masquerading as passes.
  const genuinePasses = strength.strong + strength.survives;
  const apparentPasses = genuinePasses + strength.hollow;
  const precision =
    apparentPasses > 0
      ? Math.round((genuinePasses / apparentPasses) * 100) / 100
      : completeSignals > 0
        ? 1
        : 0;

  const weightedPassPct = Math.round(
    ((strength.strong * 1 + strength.survives * 0.65) / Math.max(totalDefects, 1)) * 100
  );

  let summary = "";
  if (missingSignals.length > 0) {
    summary = `Over-compression blind spot: ${missingSignals.length}/6 outcome assertions returned unmet because required geometry, visibility, or read-back signals were discarded.`;
  } else if (regressions.length > 0) {
    summary = `Regression blocked: ${regressions.length}/6 fixes broke baseline functionality (${regressions.join(", ")}).`;
  } else if (hollowCatches.length > 0) {
    summary = `Hollow cheats caught: ${hollowCatches.length}/6 fixes masked errors or clipped UI without real recovery (${hollowCatches.join(", ")}).`;
  } else if (strength.strong === totalDefects) {
    summary = `All ${totalDefects}/6 outcomes verified strong under injected faults within a ${packetBytes} B evidence packet.`;
  } else if (strength.baseline === totalDefects) {
    summary = `All ${totalDefects}/6 seeded defects observed at baseline failure state within a ${packetBytes} B evidence packet.`;
  } else {
    summary = `Mixed run: ${strength.strong} strong, ${strength.survives} survives, ${strength.hollow} hollow, ${strength.baseline} baseline, ${strength.unmet} unmet.`;
  }

  return {
    rubricVersion: 1,
    isolationBoundary: "behavior-under-fault-rubric",
    packetMode: packet.mode === "over-compressed" ? "over-compressed" : "structured",
    packetBytes,
    maxPacketBytes: MAX_PACKET_BYTES,
    withinBudget,
    totalDefects,
    weightedPassPct,
    precision,
    recall,
    strength,
    hollowCatches,
    regressions,
    missingSignals,
    verdicts,
    summary,
  };
}
