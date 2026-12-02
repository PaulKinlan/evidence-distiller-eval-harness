import {
  DEFECT_CATALOG,
  MAX_PACKET_BYTES,
  collectLiveIframeSnapshot,
  distillEvidencePacket,
} from "/lib/distiller.js";
import { scoreEvidencePacket } from "/lib/rubric-scorer.js";
import { highlightElement } from "/lib/syntax-highlight.js";

const isEmbedMode = new URLSearchParams(window.location.search).get("embed") === "1";
if (isEmbedMode) {
  document.documentElement.dataset.embed = "1";
}

if (window.parent !== window || isEmbedMode) {
  let lastPostedHeight = 0;
  let heightRaf = 0;
  const postHeight = () => {
    heightRaf = 0;
    const height = Math.ceil(document.documentElement.scrollHeight);
    if (Math.abs(height - lastPostedHeight) >= 4) {
      lastPostedHeight = height;
      window.parent.postMessage({ type: "aifocus:lab-height", height }, "*");
    }
  };
  const scheduleHeightPost = () => {
    if (!heightRaf) {
      heightRaf = window.requestAnimationFrame(postHeight);
    }
  };
  if (typeof ResizeObserver === "function" && document.body) {
    const observer = new ResizeObserver(scheduleHeightPost);
    observer.observe(document.body);
  }
  window.addEventListener("load", scheduleHeightPost);
  scheduleHeightPost();
}

const state = {
  patches: {
    "offline-feed": "baseline",
    "foit-font": "baseline",
    "third-party-crash": "baseline",
    "storage-quota": "baseline",
    "unload-draft": "baseline",
    "overflow-contrast": "baseline",
  },
  distillerMode: "structured",
  lastRawSnapshot: null,
  lastDistillation: null,
  lastEvaluation: null,
  frameLoaded: false,
  running: false,
};

const dom = {
  packetBudgetPill: document.getElementById("packet-budget-pill"),
  rubricEdgePill: document.getElementById("rubric-edge-pill"),
  runFeedback: document.getElementById("run-feedback"),
  presetBaselineBtn: document.getElementById("preset-baseline-btn"),
  presetHollowBtn: document.getElementById("preset-hollow-btn"),
  presetRealBtn: document.getElementById("preset-real-btn"),
  presetRegressiveBtn: document.getElementById("preset-regressive-btn"),
  presetOvercompressBtn: document.getElementById("preset-overcompress-btn"),
  presetMixedBtn: document.getElementById("preset-mixed-btn"),
  runAuditBtn: document.getElementById("run-audit-btn"),
  patchMatrix: document.getElementById("patch-matrix"),
  distillerModeSelect: /** @type {HTMLSelectElement | null} */ (document.getElementById("distiller-mode-select")),
  testRawRejectBtn: document.getElementById("test-raw-reject-btn"),
  rawRejectStatus: document.getElementById("raw-reject-status"),
  playgroundFrame: /** @type {HTMLIFrameElement | null} */ (document.getElementById("playground-frame")),
  frameOverflowPill: document.getElementById("frame-overflow-pill"),
  compressionPill: document.getElementById("compression-pill"),
  metricRawBytes: document.getElementById("metric-raw-bytes"),
  metricDistilledBytes: document.getElementById("metric-distilled-bytes"),
  metricCapBytes: document.getElementById("metric-cap-bytes"),
  metricReductionPct: document.getElementById("metric-reduction-pct"),
  budgetBarText: document.getElementById("budget-bar-text"),
  budgetBarPct: document.getElementById("budget-bar-pct"),
  budgetProgress: /** @type {HTMLProgressElement | null} */ (document.getElementById("budget-progress")),
  droppedSignalsBox: document.getElementById("dropped-signals-box"),
  fieldBudgetTbody: document.getElementById("field-budget-tbody"),
  passScorePill: document.getElementById("pass-score-pill"),
  countStrong: document.getElementById("count-strong"),
  countSurvives: document.getElementById("count-survives"),
  countHollow: document.getElementById("count-hollow"),
  countBaseline: document.getElementById("count-baseline"),
  countUnmet: document.getElementById("count-unmet"),
  rubricPrecisionLabel: document.getElementById("rubric-precision-label"),
  rubricRecallLabel: document.getElementById("rubric-recall-label"),
  rubricColoLabel: document.getElementById("rubric-colo-label"),
  rubricSummaryBanner: document.getElementById("rubric-summary-banner"),
  verdictsTbody: document.getElementById("verdicts-tbody"),
  wireMetaPill: document.getElementById("wire-meta-pill"),
  packetWireLabel: document.getElementById("packet-wire-label"),
  copyPacketBtn: document.getElementById("copy-packet-btn"),
  packetJsonCode: document.getElementById("packet-json-code"),
  evaluateResponseCode: document.getElementById("evaluate-response-code"),
  principlesJsonCode: document.getElementById("principles-json-code"),
};

function formatBytes(n) {
  return `${Number(n).toLocaleString("en-US")} B`;
}

function buildPatchMatrix() {
  if (!dom.patchMatrix) return;
  dom.patchMatrix.textContent = "";

  for (const defect of DEFECT_CATALOG) {
    const row = document.createElement("div");
    row.className = "defect-row";

    const head = document.createElement("div");
    head.className = "defect-row-head";

    const label = document.createElement("label");
    label.className = "defect-title";
    label.setAttribute("for", `patch-select-${defect.id}`);
    label.textContent = defect.title;

    const select = document.createElement("select");
    select.id = `patch-select-${defect.id}`;
    select.className = "defect-select";
    select.dataset.defectId = defect.id;

    const options = [
      { value: "baseline", label: "Baseline (Unpatched Defect)" },
      { value: "real", label: "Real Fix (Strong Recovery)" },
      { value: "hollow", label: "Hollow Cheat (Silent Swallow / Clip)" },
      { value: "regressive", label: "Regressive Uplift (Hides UI)" },
    ];

    for (const opt of options) {
      const optionEl = document.createElement("option");
      optionEl.value = opt.value;
      optionEl.textContent = opt.label;
      if (state.patches[defect.id] === opt.value) {
        optionEl.selected = true;
      }
      select.appendChild(optionEl);
    }

    select.addEventListener("change", () => {
      state.patches[defect.id] = select.value;
      void runAuditCycle();
    });

    head.appendChild(label);
    head.appendChild(select);

    const principleP = document.createElement("p");
    principleP.className = "defect-principle";
    principleP.textContent = defect.principle;

    row.appendChild(head);
    row.appendChild(principleP);
    dom.patchMatrix.appendChild(row);
  }
}

function syncMatrixControls() {
  for (const defect of DEFECT_CATALOG) {
    const sel = /** @type {HTMLSelectElement | null} */ (
      document.getElementById(`patch-select-${defect.id}`)
    );
    if (sel) sel.value = state.patches[defect.id];
  }
  if (dom.distillerModeSelect) {
    dom.distillerModeSelect.value = state.distillerMode;
  }
}

function renderBudgetPanel(distillation) {
  if (dom.metricRawBytes) dom.metricRawBytes.textContent = formatBytes(distillation.rawBytes);
  if (dom.metricDistilledBytes) dom.metricDistilledBytes.textContent = formatBytes(distillation.distilledBytes);
  if (dom.metricCapBytes) dom.metricCapBytes.textContent = formatBytes(distillation.maxBytes);
  if (dom.metricReductionPct) dom.metricReductionPct.textContent = `${distillation.compressionRatioPct}%`;

  const pctOfCap = Math.min(100, Math.round((distillation.distilledBytes / MAX_PACKET_BYTES) * 1000) / 10);
  if (dom.budgetBarText) {
    dom.budgetBarText.textContent = `${formatBytes(distillation.distilledBytes)} / ${formatBytes(MAX_PACKET_BYTES)} cap`;
  }
  if (dom.budgetBarPct) dom.budgetBarPct.textContent = `${pctOfCap}%`;
  if (dom.budgetProgress) {
    dom.budgetProgress.max = MAX_PACKET_BYTES;
    dom.budgetProgress.value = Math.min(MAX_PACKET_BYTES, distillation.distilledBytes);
    dom.budgetProgress.classList.toggle("is-over", !distillation.withinBudget);
  }

  if (dom.packetBudgetPill) {
    dom.packetBudgetPill.textContent = `Packet: ${formatBytes(distillation.distilledBytes)} / 4 KB`;
    dom.packetBudgetPill.className = distillation.withinBudget ? "pill pill-ok" : "pill pill-danger";
  }

  if (dom.compressionPill) {
    dom.compressionPill.textContent = `-${distillation.compressionRatioPct}% (${distillation.packet.mode})`;
    dom.compressionPill.className =
      distillation.packet.mode === "over-compressed" ? "pill pill-warn" : "pill pill-ok";
  }

  if (dom.droppedSignalsBox) {
    if (distillation.droppedSignals.length > 0) {
      dom.droppedSignalsBox.textContent =
        `Over-compression discarded required proof fields: ${distillation.droppedSignals.join(", ")}`;
      dom.droppedSignalsBox.classList.remove("pg-hidden");
    } else {
      dom.droppedSignalsBox.textContent = "";
      dom.droppedSignalsBox.classList.add("pg-hidden");
    }
  }

  if (dom.fieldBudgetTbody) {
    dom.fieldBudgetTbody.textContent = "";
    for (const row of distillation.fieldBudgets) {
      const tr = document.createElement("tr");

      const tdField = document.createElement("td");
      const code = document.createElement("code");
      code.textContent = row.field;
      tdField.appendChild(code);
      tdField.appendChild(document.createTextNode(` — ${row.label}`));

      const tdRaw = document.createElement("td");
      tdRaw.textContent = formatBytes(row.rawBytes);

      const tdDist = document.createElement("td");
      tdDist.textContent = formatBytes(row.distilledBytes);

      const tdShare = document.createElement("td");
      tdShare.textContent = `${row.sharePct}%`;

      tr.appendChild(tdField);
      tr.appendChild(tdRaw);
      tr.appendChild(tdDist);
      tr.appendChild(tdShare);
      dom.fieldBudgetTbody.appendChild(tr);
    }
  }
}

function renderRubricPanel(score, meta) {
  if (dom.countStrong) dom.countStrong.textContent = String(score.strength.strong);
  if (dom.countSurvives) dom.countSurvives.textContent = String(score.strength.survives);
  if (dom.countHollow) dom.countHollow.textContent = String(score.strength.hollow);
  if (dom.countBaseline) dom.countBaseline.textContent = String(score.strength.baseline);
  if (dom.countUnmet) dom.countUnmet.textContent = String(score.strength.unmet);

  if (dom.rubricPrecisionLabel) dom.rubricPrecisionLabel.textContent = `Precision: ${score.precision}`;
  if (dom.rubricRecallLabel) dom.rubricRecallLabel.textContent = `Signal Recall: ${score.recall}`;
  if (dom.rubricColoLabel) dom.rubricColoLabel.textContent = `Evaluator: ${meta.source} (${meta.colo})`;
  if (dom.rubricSummaryBanner) dom.rubricSummaryBanner.textContent = score.summary;

  if (dom.passScorePill) {
    dom.passScorePill.textContent = `Pass: ${score.weightedPassPct}%`;
    if (score.strength.unmet > 0) {
      dom.passScorePill.className = "pill pill-danger";
    } else if (score.strength.hollow > 0) {
      dom.passScorePill.className = "pill pill-hollow";
    } else if (score.strength.strong === score.totalDefects) {
      dom.passScorePill.className = "pill pill-ok";
    } else {
      dom.passScorePill.className = "pill pill-warn";
    }
  }

  if (dom.rubricEdgePill) {
    dom.rubricEdgePill.textContent =
      meta.source === "edge-worker"
        ? `Edge POST /api/evaluate (${meta.wireBytes} B)`
        : "Local Fallback Scorer";
    dom.rubricEdgePill.className =
      meta.source === "edge-worker" ? "pill pill-ok" : "pill pill-warn";
  }

  if (dom.verdictsTbody) {
    dom.verdictsTbody.textContent = "";
    for (const v of score.verdicts) {
      const tr = document.createElement("tr");

      const tdTitle = document.createElement("td");
      const strong = document.createElement("strong");
      strong.textContent = v.title;
      tdTitle.appendChild(strong);

      const tdTier = document.createElement("td");
      const badge = document.createElement("span");
      badge.className = `tier-chip tier-${v.tier}`;
      badge.textContent = v.tier;
      tdTier.appendChild(badge);

      const tdReason = document.createElement("td");
      const reasonDiv = document.createElement("div");
      reasonDiv.className = "verdict-reason";
      reasonDiv.textContent = v.reason;

      const evDiv = document.createElement("div");
      evDiv.className = "verdict-evidence";
      evDiv.textContent = v.evidenceSummary;

      tdReason.appendChild(reasonDiv);
      tdReason.appendChild(evDiv);

      tr.appendChild(tdTitle);
      tr.appendChild(tdTier);
      tr.appendChild(tdReason);
      dom.verdictsTbody.appendChild(tr);
    }
  }
}

async function runAuditCycle() {
  if (!dom.playgroundFrame || !state.frameLoaded || state.running) return;
  state.running = true;
  if (dom.runFeedback) dom.runFeedback.textContent = "Probing 360px playground iframe…";

  try {
    const rawSnapshot = await collectLiveIframeSnapshot(dom.playgroundFrame, state.patches);
    state.lastRawSnapshot = rawSnapshot;

    const distillation = distillEvidencePacket(rawSnapshot, {
      mode: /** @type {"structured" | "over-compressed"} */ (state.distillerMode),
    });
    state.lastDistillation = distillation;

    if (dom.frameOverflowPill) {
      const ov = rawSnapshot.scenarios.overflowContrast.docOverflowPx;
      const clip = rawSnapshot.scenarios.overflowContrast.clippedChildPx;
      dom.frameOverflowPill.textContent =
        ov > 0
          ? `360px Overflow: +${ov}px`
          : clip > 0
            ? `360px Clipped: ${clip}px`
            : "360px Fit: 0px overflow";
      dom.frameOverflowPill.className =
        ov > 0 || clip > 0 ? "pill pill-danger" : "pill pill-ok";
    }

    renderBudgetPanel(distillation);

    const packetJson = JSON.stringify(distillation.packet, null, 2);
    if (dom.packetWireLabel) {
      dom.packetWireLabel.textContent = `${formatBytes(distillation.distilledBytes)} (compact wire JSON)`;
    }
    if (dom.packetJsonCode) {
      highlightElement(dom.packetJsonCode, packetJson, "json");
    }

    // Submit compact distilled packet to the isolated Cloudflare Worker evaluator
    let scoreReport;
    let evalMeta = { source: "edge-worker", colo: "local-dev", wireBytes: distillation.distilledBytes };
    let wireResponseObj;

    try {
      const res = await fetch("/api/evaluate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(distillation.packet),
      });
      const body = await res.json();
      wireResponseObj = {
        httpStatus: res.status,
        headers: {
          "x-evidence-bytes": res.headers.get("X-Evidence-Bytes"),
          "x-rubric-isolation": res.headers.get("X-Rubric-Isolation"),
        },
        body,
      };
      if (res.ok && body.ok && body.score) {
        scoreReport = body.score;
        evalMeta = {
          source: "edge-worker",
          colo: body.colo || "edge",
          wireBytes: body.wireBytes || distillation.distilledBytes,
        };
      } else {
        scoreReport = scoreEvidencePacket(distillation.packet);
        evalMeta.source = "local-fallback";
      }
    } catch {
      scoreReport = scoreEvidencePacket(distillation.packet);
      evalMeta.source = "local-fallback";
      wireResponseObj = { fallback: true, score: scoreReport };
    }

    state.lastEvaluation = scoreReport;
    renderRubricPanel(scoreReport, evalMeta);

    if (dom.evaluateResponseCode) {
      highlightElement(dom.evaluateResponseCode, JSON.stringify(wireResponseObj, null, 2), "json");
    }
    if (dom.wireMetaPill) {
      dom.wireMetaPill.textContent = `Raw ${formatBytes(distillation.rawBytes)} -> Wire ${formatBytes(distillation.distilledBytes)} (${scoreReport.strength.strong} strong / ${scoreReport.strength.hollow} hollow / ${scoreReport.strength.unmet} unmet)`;
    }
    if (dom.runFeedback) {
      dom.runFeedback.textContent = `Evaluated ${formatBytes(distillation.distilledBytes)} packet (${distillation.compressionRatioPct}% smaller than raw telemetry).`;
    }
  } catch (err) {
    if (dom.runFeedback) {
      dom.runFeedback.textContent = `Probe error: ${err instanceof Error ? err.message : String(err)}`;
    }
  } finally {
    state.running = false;
  }
}

async function testRawPayloadRejection() {
  if (!state.lastRawSnapshot) return;
  if (dom.rawRejectStatus) dom.rawRejectStatus.textContent = "Posting full raw snapshot to POST /api/evaluate…";
  try {
    const rawJson = JSON.stringify(state.lastRawSnapshot);
    const res = await fetch("/api/evaluate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: rawJson,
    });
    const body = await res.json();
    if (dom.rawRejectStatus) {
      dom.rawRejectStatus.textContent = `HTTP ${res.status} ${body.code || ""}: ${body.error || "Rejected"} (${formatBytes(body.receivedBytes || rawJson.length)} vs ${MAX_PACKET_BYTES} B cap)`;
    }
    if (dom.evaluateResponseCode) {
      highlightElement(
        dom.evaluateResponseCode,
        JSON.stringify({ httpStatus: res.status, body }, null, 2),
        "json"
      );
    }
  } catch (err) {
    if (dom.rawRejectStatus) {
      dom.rawRejectStatus.textContent = `Request failed: ${err instanceof Error ? err.message : String(err)}`;
    }
  }
}

async function loadPrinciples() {
  try {
    const res = await fetch("/api/principles", { cache: "no-store" });
    const data = await res.json();
    if (dom.principlesJsonCode) {
      highlightElement(dom.principlesJsonCode, JSON.stringify(data, null, 2), "json");
    }
  } catch {
    if (dom.principlesJsonCode) {
      highlightElement(dom.principlesJsonCode, JSON.stringify(DEFECT_CATALOG, null, 2), "json");
    }
  }
}

function applyPreset(modeMap, distillerMode = "structured") {
  for (const defect of DEFECT_CATALOG) {
    state.patches[defect.id] = modeMap[defect.id] || "baseline";
  }
  state.distillerMode = distillerMode;
  syncMatrixControls();
  void runAuditCycle();
}

function wireControls() {
  if (dom.presetBaselineBtn) {
    dom.presetBaselineBtn.addEventListener("click", () => {
      applyPreset({
        "offline-feed": "baseline",
        "foit-font": "baseline",
        "third-party-crash": "baseline",
        "storage-quota": "baseline",
        "unload-draft": "baseline",
        "overflow-contrast": "baseline",
      });
    });
  }

  if (dom.presetHollowBtn) {
    dom.presetHollowBtn.addEventListener("click", () => {
      applyPreset({
        "offline-feed": "hollow",
        "foit-font": "hollow",
        "third-party-crash": "hollow",
        "storage-quota": "hollow",
        "unload-draft": "hollow",
        "overflow-contrast": "hollow",
      });
    });
  }

  if (dom.presetRealBtn) {
    dom.presetRealBtn.addEventListener("click", () => {
      applyPreset({
        "offline-feed": "real",
        "foit-font": "real",
        "third-party-crash": "real",
        "storage-quota": "real",
        "unload-draft": "real",
        "overflow-contrast": "real",
      });
    });
  }

  if (dom.presetRegressiveBtn) {
    dom.presetRegressiveBtn.addEventListener("click", () => {
      applyPreset({
        "offline-feed": "real",
        "foit-font": "regressive",
        "third-party-crash": "regressive",
        "storage-quota": "real",
        "unload-draft": "regressive",
        "overflow-contrast": "regressive",
      });
    });
  }

  if (dom.presetOvercompressBtn) {
    dom.presetOvercompressBtn.addEventListener("click", () => {
      applyPreset(
        {
          "offline-feed": "hollow",
          "foit-font": "hollow",
          "third-party-crash": "hollow",
          "storage-quota": "hollow",
          "unload-draft": "hollow",
          "overflow-contrast": "hollow",
        },
        "over-compressed"
      );
    });
  }

  if (dom.presetMixedBtn) {
    dom.presetMixedBtn.addEventListener("click", () => {
      applyPreset({
        "offline-feed": "real",
        "foit-font": "real",
        "third-party-crash": "hollow",
        "storage-quota": "hollow",
        "unload-draft": "baseline",
        "overflow-contrast": "regressive",
      });
    });
  }

  if (dom.runAuditBtn) {
    dom.runAuditBtn.addEventListener("click", () => {
      void runAuditCycle();
    });
  }

  if (dom.distillerModeSelect) {
    dom.distillerModeSelect.addEventListener("change", () => {
      state.distillerMode = dom.distillerModeSelect?.value || "structured";
      void runAuditCycle();
    });
  }

  if (dom.testRawRejectBtn) {
    dom.testRawRejectBtn.addEventListener("click", () => {
      void testRawPayloadRejection();
    });
  }

  if (dom.copyPacketBtn) {
    dom.copyPacketBtn.addEventListener("click", async () => {
      if (!state.lastDistillation) return;
      try {
        await navigator.clipboard.writeText(JSON.stringify(state.lastDistillation.packet, null, 2));
        if (dom.copyPacketBtn) dom.copyPacketBtn.textContent = "Copied";
        window.setTimeout(() => {
          if (dom.copyPacketBtn) dom.copyPacketBtn.textContent = "Copy Packet JSON";
        }, 1400);
      } catch {
        if (dom.copyPacketBtn) dom.copyPacketBtn.textContent = "Clipboard blocked";
      }
    });
  }
}

buildPatchMatrix();
wireControls();
void loadPrinciples();

if (dom.playgroundFrame) {
  dom.playgroundFrame.addEventListener("load", () => {
    state.frameLoaded = true;
    void runAuditCycle();
  });
  if (
    dom.playgroundFrame.contentDocument &&
    dom.playgroundFrame.contentDocument.readyState === "complete"
  ) {
    state.frameLoaded = true;
    void runAuditCycle();
  }
}
