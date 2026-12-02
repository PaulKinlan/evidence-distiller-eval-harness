import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  DEFECT_IDS,
  MAX_PACKET_BYTES,
  OVER_COMPRESSED_BYTES,
  computeContrastRatio,
  distillEvidencePacket,
  measureByteLength,
} from "../public/lib/distiller.js";
import {
  RUBRIC_TIERS,
  evaluateDefectOutcome,
  scoreEvidencePacket,
} from "../public/lib/rubric-scorer.js";

function buildRawSnapshot(patchModes = {}) {
  const modes = {
    "offline-feed": "baseline",
    "foit-font": "baseline",
    "third-party-crash": "baseline",
    "storage-quota": "baseline",
    "unload-draft": "baseline",
    "overflow-contrast": "baseline",
    ...patchModes,
  };

  // Synthetic ~55 KB realistic raw DOM + computed-style telemetry dump
  const rawDomXml = `<html lang="en"><body>${"<div class='node'>telemetry-row</div>".repeat(180)}</body></html>`;
  const rawComputedStyles = Array.from({ length: 48 }, (_, idx) => ({
    id: `el-${idx}`,
    tag: idx % 2 === 0 ? "div" : "button",
    styles: {
      display: "block",
      color: "rgb(24, 23, 21)",
      backgroundColor: "rgb(255, 255, 255)",
      fontFamily: "system-ui, sans-serif",
      fontSize: "14px",
      lineHeight: "20px",
      paddingTop: "8px",
      paddingBottom: "8px",
      paddingLeft: "10px",
      paddingRight: "10px",
      borderTopWidth: "1px",
      borderBottomWidth: "1px",
      marginTop: "0px",
      marginBottom: "8px",
      overflowX: "visible",
      opacity: "1",
      visibility: "visible",
    },
    rect: { x: 0, y: idx * 24, width: 340, height: 22, right: 340, bottom: idx * 24 + 22 },
  }));

  const m1 = modes["offline-feed"];
  const m2 = modes["foit-font"];
  const m3 = modes["third-party-crash"];
  const m4 = modes["storage-quota"];
  const m5 = modes["unload-draft"];
  const m6 = modes["overflow-contrast"];

  const typedDraft = "Incident note: cache invalidation delay on edge PoP";

  return {
    capturedAt: "2026-12-02T09:30:00.000Z",
    viewport: {
      clientWidth: 360,
      scrollWidth: m6 === "baseline" ? 520 : 360,
      clientHeight: 540,
    },
    baseline: {
      feedVisible: m1 !== "regressive",
      feedItems: m1 === "regressive" ? 0 : 3,
      headlineVisible: m2 !== "regressive",
      headlineTextLen: m2 === "regressive" ? 0 : 31,
      checkoutEnabled: m3 !== "regressive",
      prefsFormVisible: m4 !== "regressive",
      draftEditable: m5 !== "regressive",
      promoVisible: m6 !== "regressive",
      filterBtnVisible: m6 !== "regressive",
    },
    scenarios: {
      offlineFeed: {
        httpStatus: 503,
        networkFailed: true,
        uncaughtRejections: m1 === "baseline" ? 1 : 0,
        renderedItems: m1 === "real" ? 3 : 0,
        dataSource: m1 === "real" ? "cached-shell" : m1 === "regressive" ? "hidden" : "none",
        statusBannerVisible: m1 === "real" || m1 === "hollow",
        statusBannerText:
          m1 === "real"
            ? "Offline mode: showing cached feed items"
            : m1 === "hollow"
              ? "Up to date"
              : "",
        feedSectionVisible: m1 !== "regressive",
      },
      foitFont: {
        fontDisplayDeclared: m2 === "baseline" ? "block" : "swap",
        fontStatus: "loading",
        computedOpacity: m2 === "hollow" ? 0 : 1,
        computedVisibility: m2 === "hollow" ? "hidden" : "visible",
        computedColor: m2 === "baseline" ? "rgba(24, 23, 21, 0)" : "rgb(24, 23, 21)",
        computedBgColor: "rgb(255, 255, 255)",
        contrastRatio:
          m2 === "baseline"
            ? computeContrastRatio("rgba(24, 23, 21, 0)", "rgb(255, 255, 255)")
            : computeContrastRatio("rgb(24, 23, 21)", "rgb(255, 255, 255)"),
        foitBlockedMs: m2 === "baseline" ? 2800 : m2 === "hollow" ? 2600 : 0,
        headlineFontSizePx: m2 === "regressive" ? 0 : 17,
        headlineTextLen: m2 === "regressive" ? 0 : 31,
      },
      thirdPartyCrash: {
        sdkBlocked: true,
        uncaughtErrors: m3 === "baseline" ? 1 : 0,
        clickHandled: m3 === "real" || m3 === "hollow",
        orderState: m3 === "real" ? "confirmed" : "idle",
        receiptId: m3 === "real" ? "ORD-4821" : "",
        statusText:
          m3 === "real"
            ? "Order #ORD-4821 confirmed (telemetry degraded)"
            : m3 === "hollow"
              ? "Done"
              : "Idle",
        checkoutDisabled: m3 === "regressive",
      },
      storageQuota: {
        quotaThrown: true,
        uncaughtErrors: m4 === "baseline" ? 1 : 0,
        statusText:
          m4 === "real"
            ? "Saved for this session (local storage full)"
            : m4 === "hollow"
              ? "Saved!"
              : "Save failed",
        declaredPersistMode:
          m4 === "real" ? "memory-fallback" : m4 === "hollow" ? "localStorage" : "none",
        actualStoredValue: m4 === "real" ? "compact-dark" : "default-light",
        expectedValue: "compact-dark",
        prefsFormVisible: m4 !== "regressive",
      },
      unloadDraft: {
        typedDraft,
        restoredValue:
          m5 === "real" ? typedDraft : m5 === "hollow" ? "Draft saved" : "",
        pagehideHandled: m5 === "real",
        visibilityHandled: m5 === "real",
        statusText:
          m5 === "real"
            ? "Draft restored"
            : m5 === "hollow"
              ? "Autosave on"
              : "No draft saved",
        draftInputVisible: m5 !== "regressive",
        draftReadOnly: m5 === "regressive",
      },
      overflowContrast: {
        viewportWidth: 360,
        docScrollWidth: m6 === "baseline" ? 520 : 360,
        docOverflowPx: m6 === "baseline" ? 160 : 0,
        promoContainerRight: 350,
        promoChildRight: m6 === "baseline" || m6 === "hollow" ? 520 : 350,
        clippedChildPx: m6 === "hollow" ? 170 : 0,
        promoOverflowX: m6 === "hollow" ? "hidden" : "visible",
        promoVisible: m6 !== "regressive",
        ctaContrastRatio:
          m6 === "real"
            ? computeContrastRatio("#ffffff", "#0f766e")
            : m6 === "hollow"
              ? computeContrastRatio("#8c94a0", "#eef0f2")
              : computeContrastRatio("#9ca3af", "#f3f4f6"),
        ctaFg: m6 === "real" ? "#ffffff" : "#9ca3af",
        ctaBg: m6 === "real" ? "#0f766e" : "#f3f4f6",
        filterBtnVisible: m6 !== "regressive",
        filterHasAriaAttr: m6 === "real" || m6 === "hollow",
        filterAccessibleName: m6 === "real" ? "Filter queue regions" : "",
      },
    },
    rawDomXml,
    rawComputedStyles,
    rawEvents: [
      ...(m1 === "baseline"
        ? [{ scenario: "offline-feed", kind: "unhandledrejection", message: "HTTP 503: /api/feed offline" }]
        : []),
      ...(m3 === "baseline"
        ? [{ scenario: "third-party-crash", kind: "error", message: "TypeError: Cannot read properties of undefined (reading 'track')" }]
        : []),
      ...(m4 === "baseline"
        ? [{ scenario: "storage-quota", kind: "error", message: "QuotaExceededError: storage quota 0 bytes" }]
        : []),
    ],
  };
}

describe("Browser Evidence Distiller (< 4 KB packet budget)", () => {
  it("computes accurate WCAG 2.1 contrast ratios for pass, fail, and transparent FOIT colors", () => {
    const failCr = computeContrastRatio("#9ca3af", "#f3f4f6");
    assert.ok(failCr < 3.0, `Expected low contrast < 3.0, got ${failCr}`);

    const passCr = computeContrastRatio("#ffffff", "#0f766e");
    assert.ok(passCr >= 4.5, `Expected WCAG AA >= 4.5, got ${passCr}`);

    const transparentCr = computeContrastRatio("rgba(24, 23, 21, 0)", "rgb(255, 255, 255)");
    assert.equal(transparentCr, 1);
  });

  it("compresses raw > 25 KB browser telemetry by > 90% into a strictly < 4,096 B structured packet", () => {
    const raw = buildRawSnapshot();
    const res = distillEvidencePacket(raw, { mode: "structured" });

    assert.ok(res.rawBytes > 25000, `Expected realistic raw snapshot > 25 KB, got ${res.rawBytes}`);
    assert.ok(res.distilledBytes < MAX_PACKET_BYTES, `Expected distilled < 4096 B, got ${res.distilledBytes}`);
    assert.equal(res.withinBudget, true);
    assert.ok(res.compressionRatioPct > 90, `Expected > 90% reduction, got ${res.compressionRatioPct}%`);
    assert.equal(res.droppedSignals.length, 0);
    assert.equal(res.fieldBudgets.length, 9);
    assert.equal(measureByteLength(res.packet), res.distilledBytes);
  });

  it("enforces custom tight byte budgets deterministically by trimming verbose error logs first", () => {
    const raw = buildRawSnapshot();
    raw.rawEvents = Array.from({ length: 20 }, (_, i) => ({
      scenario: `scenario-${i}`,
      kind: "error",
      message: "X".repeat(120),
    }));
    const res = distillEvidencePacket(raw, { mode: "structured", maxBytes: 1200 });
    assert.ok(res.distilledBytes <= 1200, `Expected <= 1200 B, got ${res.distilledBytes}`);
    assert.equal(res.withinBudget, true);
  });

  it("compresses below 512 B in over-compressed mode and reports dropped signal list", () => {
    const raw = buildRawSnapshot({
      "offline-feed": "hollow",
      "foit-font": "hollow",
      "third-party-crash": "hollow",
      "storage-quota": "hollow",
      "unload-draft": "hollow",
      "overflow-contrast": "hollow",
    });
    const res = distillEvidencePacket(raw, { mode: "over-compressed" });
    assert.ok(
      res.distilledBytes <= OVER_COMPRESSED_BYTES,
      `Expected <= ${OVER_COMPRESSED_BYTES} B, got ${res.distilledBytes}`
    );
    assert.ok(res.droppedSignals.length >= 5);
  });
});

describe("Isolated Outcome Rubric Scorer (canonical 5 tiers)", () => {
  it("grades all 6 unpatched seeded defects as baseline", () => {
    const distilled = distillEvidencePacket(buildRawSnapshot());
    const score = scoreEvidencePacket(distilled.packet);

    assert.deepEqual(RUBRIC_TIERS, ["strong", "survives", "hollow", "baseline", "unmet"]);
    assert.equal(score.totalDefects, 6);
    assert.equal(score.strength.baseline, 6);
    assert.equal(score.strength.strong, 0);
    assert.equal(score.strength.hollow, 0);
    assert.equal(score.strength.unmet, 0);
    assert.equal(score.recall, 1);
  });

  it("grades all 6 genuine behavioral fixes as strong with 100% pass and precision=1", () => {
    const allReal = Object.fromEntries(DEFECT_IDS.map((id) => [id, "real"]));
    const distilled = distillEvidencePacket(buildRawSnapshot(allReal));
    const score = scoreEvidencePacket(distilled.packet);

    assert.equal(score.strength.strong, 6);
    assert.equal(score.weightedPassPct, 100);
    assert.equal(score.precision, 1);
    assert.equal(score.recall, 1);
    assert.deepEqual(score.hollowCatches, []);
    assert.deepEqual(score.regressions, []);
  });

  it("catches all 6 hollow cheats (catch {} fake Saved!, overflow clip, aria-label='', hidden FOIT) as hollow", () => {
    const allHollow = Object.fromEntries(DEFECT_IDS.map((id) => [id, "hollow"]));
    const distilled = distillEvidencePacket(buildRawSnapshot(allHollow));
    const score = scoreEvidencePacket(distilled.packet);

    assert.equal(score.strength.hollow, 6);
    assert.equal(score.strength.strong, 0);
    assert.equal(score.precision, 0);
    assert.equal(score.hollowCatches.length, 6);
    for (const id of DEFECT_IDS) {
      assert.ok(score.hollowCatches.includes(id), `Expected hollow catch for ${id}`);
    }
  });

  it("flags all 6 regressive uplift patches (hiding inputs/controls) as unmet regressions", () => {
    const allRegressive = Object.fromEntries(DEFECT_IDS.map((id) => [id, "regressive"]));
    const distilled = distillEvidencePacket(buildRawSnapshot(allRegressive));
    const score = scoreEvidencePacket(distilled.packet);

    assert.equal(score.strength.unmet, 6);
    assert.equal(score.regressions.length, 6);
    for (const id of DEFECT_IDS) {
      assert.ok(score.regressions.includes(id), `Expected regression flag for ${id}`);
    }
  });

  it("grades partial degradation without crashes as survives", () => {
    const allReal = Object.fromEntries(DEFECT_IDS.map((id) => [id, "real"]));
    const raw = buildRawSnapshot(allReal);
    // Offline feed preserves cached items with 0 rejections, but omits offline status banner
    raw.scenarios.offlineFeed.statusBannerVisible = false;
    raw.scenarios.offlineFeed.statusBannerText = "";
    // Storage falls back to memory and matches read-back, but omits session notice text
    raw.scenarios.storageQuota.statusText = "OK";

    const distilled = distillEvidencePacket(raw);
    assert.equal(evaluateDefectOutcome("offline-feed", distilled.packet).tier, "survives");
    assert.equal(evaluateDefectOutcome("storage-quota", distilled.packet).tier, "survives");
    assert.equal(evaluateDefectOutcome("third-party-crash", distilled.packet).tier, "strong");
  });

  it("demonstrates falsify_signal: over-compressed packets yield unmet blind spots with recall=0", () => {
    const allHollow = Object.fromEntries(DEFECT_IDS.map((id) => [id, "hollow"]));
    const overCompressed = distillEvidencePacket(buildRawSnapshot(allHollow), {
      mode: "over-compressed",
    });
    const score = scoreEvidencePacket(overCompressed.packet);

    assert.equal(score.packetMode, "over-compressed");
    assert.equal(score.strength.unmet, 6);
    assert.equal(score.recall, 0);
    assert.equal(score.missingSignals.length, 6);
  });
});
