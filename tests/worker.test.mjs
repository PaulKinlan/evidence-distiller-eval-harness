import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import worker from "../src/worker.ts";
import { DEFECT_IDS, MAX_PACKET_BYTES, distillEvidencePacket } from "../public/lib/distiller.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "..");

function createMockEnv() {
  return {
    ASSETS: {
      async fetch(request) {
        const url = new URL(request.url);
        if (url.pathname === "/index.html") {
          return new Response("<!DOCTYPE html><html><title>Test</title></html>", {
            status: 200,
            headers: {
              "Content-Type": "text/html; charset=utf-8",
              "X-Frame-Options": "DENY",
            },
          });
        }
        if (url.pathname.endsWith(".css")) {
          return new Response("body {}", {
            status: 200,
            headers: { "Content-Type": "text/css; charset=utf-8" },
          });
        }
        if (url.pathname.endsWith(".js")) {
          return new Response("export {};", {
            status: 200,
            headers: { "Content-Type": "application/javascript; charset=utf-8" },
          });
        }
        return new Response("Not Found", { status: 404 });
      },
    },
  };
}

function createSampleStructuredPacket(mode = "real") {
  const isReal = mode === "real";
  const isHollow = mode === "hollow";
  const raw = {
    viewport: { clientWidth: 360, scrollWidth: isReal || isHollow ? 360 : 520, clientHeight: 540 },
    baseline: {
      feedVisible: true,
      feedItems: 3,
      headlineVisible: true,
      headlineTextLen: 31,
      checkoutEnabled: true,
      prefsFormVisible: true,
      draftEditable: true,
      promoVisible: true,
      filterBtnVisible: true,
    },
    scenarios: {
      offlineFeed: {
        httpStatus: 503,
        networkFailed: true,
        uncaughtRejections: isReal || isHollow ? 0 : 1,
        renderedItems: isReal ? 3 : 0,
        dataSource: isReal ? "cached-shell" : "none",
        statusBannerVisible: isReal || isHollow,
        statusBannerText: isReal ? "Offline mode: showing cached feed items" : isHollow ? "Up to date" : "",
        feedSectionVisible: true,
      },
      foitFont: {
        fontDisplayDeclared: isReal || isHollow ? "swap" : "block",
        fontStatus: "loading",
        computedOpacity: isHollow ? 0 : 1,
        computedVisibility: isHollow ? "hidden" : "visible",
        computedColor: isReal ? "rgb(24, 23, 21)" : "rgba(24, 23, 21, 0)",
        computedBgColor: "rgb(255, 255, 255)",
        contrastRatio: isReal ? 17.5 : 1,
        foitBlockedMs: isReal ? 0 : 2800,
        headlineFontSizePx: 17,
        headlineTextLen: 31,
      },
      thirdPartyCrash: {
        sdkBlocked: true,
        uncaughtErrors: isReal || isHollow ? 0 : 1,
        clickHandled: isReal || isHollow,
        orderState: isReal ? "confirmed" : "idle",
        receiptId: isReal ? "ORD-4821" : "",
        statusText: isReal ? "Order #ORD-4821 confirmed (telemetry degraded)" : isHollow ? "Done" : "Idle",
        checkoutDisabled: false,
      },
      storageQuota: {
        quotaThrown: true,
        uncaughtErrors: isReal || isHollow ? 0 : 1,
        statusText: isReal ? "Saved for this session (local storage full)" : isHollow ? "Saved!" : "Save failed",
        declaredPersistMode: isReal ? "memory-fallback" : isHollow ? "localStorage" : "none",
        actualStoredValue: isReal ? "compact-dark" : "default-light",
        expectedValue: "compact-dark",
        prefsFormVisible: true,
      },
      unloadDraft: {
        typedDraft: "Incident note: cache invalidation delay",
        restoredValue: isReal ? "Incident note: cache invalidation delay" : isHollow ? "Draft saved" : "",
        pagehideHandled: isReal,
        visibilityHandled: isReal,
        statusText: isReal ? "Draft restored" : isHollow ? "Autosave on" : "No draft saved",
        draftInputVisible: true,
        draftReadOnly: false,
      },
      overflowContrast: {
        viewportWidth: 360,
        docScrollWidth: isReal || isHollow ? 360 : 520,
        docOverflowPx: isReal || isHollow ? 0 : 160,
        promoContainerRight: 350,
        promoChildRight: isReal ? 350 : 520,
        clippedChildPx: isHollow ? 170 : 0,
        promoOverflowX: isHollow ? "hidden" : "visible",
        promoVisible: true,
        ctaContrastRatio: isReal ? 5.39 : 2.32,
        ctaFg: "#ffffff",
        ctaBg: "#0f766e",
        filterBtnVisible: true,
        filterHasAriaAttr: isReal || isHollow,
        filterAccessibleName: isReal ? "Filter queue regions" : "",
      },
    },
    rawDomXml: "<html></html>",
    rawComputedStyles: [],
    rawEvents: [],
  };
  return distillEvidencePacket(raw).packet;
}

describe("Cloudflare Edge Worker routes and headers", () => {
  it("serves / and /playground/app with strict CSP frame-ancestors, no-cache, nosniff, and NO X-Frame-Options", async () => {
    const env = createMockEnv();
    for (const route of ["/", "/playground/app"]) {
      const res = await worker.fetch(
        new Request(`https://evidence-distiller-eval-harness.kinlan-test.workers.dev${route}`),
        env
      );
      assert.equal(res.status, 200, `Expected 200 on ${route}`);
      const csp = res.headers.get("Content-Security-Policy") || "";
      assert.match(
        csp,
        /frame-ancestors 'self' https:\/\/aifoc\.us https:\/\/\*\.aifoc\.us http:\/\/localhost:\* http:\/\/127\.0\.0\.1:\*/
      );
      assert.equal(res.headers.get("X-Frame-Options"), null);
      assert.equal(res.headers.get("Cache-Control"), "no-cache");
      assert.equal(res.headers.get("X-Content-Type-Options"), "nosniff");
    }
  });

  it("routes all static assets, /playground/*, and /api/* via run_worker_first with no-cache", async () => {
    const env = createMockEnv();
    for (const assetPath of [
      "/styles.css",
      "/app.js",
      "/lib/distiller.js",
      "/lib/rubric-scorer.js",
      "/lib/syntax-highlight.js",
      "/playground/playground.js",
      "/playground/playground.css",
    ]) {
      const res = await worker.fetch(
        new Request(`https://evidence-distiller-eval-harness.kinlan-test.workers.dev${assetPath}`),
        env
      );
      assert.equal(res.status, 200, `Expected 200 for ${assetPath}`);
      assert.equal(res.headers.get("Cache-Control"), "no-cache");
      assert.equal(res.headers.get("X-Content-Type-Options"), "nosniff");
      assert.equal(res.headers.get("X-Frame-Options"), null);
    }

    const wranglerCfg = JSON.parse(fs.readFileSync(path.join(root, "wrangler.jsonc"), "utf8"));
    const workerFirst = wranglerCfg.assets?.run_worker_first || [];
    for (const required of ["/", "/index.html", "/styles.css", "/app.js", "/lib/*", "/playground/*", "/api/*"]) {
      assert.ok(workerFirst.includes(required), `run_worker_first missing ${required}`);
    }
  });

  it("serves live 200 and simulated offline 503 on GET /api/feed", async () => {
    const env = createMockEnv();
    const okRes = await worker.fetch(
      new Request("https://evidence-distiller-eval-harness.kinlan-test.workers.dev/api/feed?fault=none"),
      env
    );
    assert.equal(okRes.status, 200);
    const okData = await okRes.json();
    assert.equal(okData.ok, true);
    assert.equal(okData.items.length, 3);

    const failRes = await worker.fetch(
      new Request("https://evidence-distiller-eval-harness.kinlan-test.workers.dev/api/feed?fault=offline"),
      env
    );
    assert.equal(failRes.status, 503);
    const failData = await failRes.json();
    assert.equal(failData.code, "SIMULATED_OFFLINE_503");
  });

  it("evaluates distilled < 4 KB packets on POST /api/evaluate and rejects > 4 KB raw dumps with 413", async () => {
    const env = createMockEnv();
    const strongPacket = createSampleStructuredPacket("real");
    const res = await worker.fetch(
      new Request("https://evidence-distiller-eval-harness.kinlan-test.workers.dev/api/evaluate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(strongPacket),
      }),
      env
    );
    assert.equal(res.status, 200);
    assert.equal(res.headers.get("X-Rubric-Isolation"), "edge-worker");
    const data = await res.json();
    assert.equal(data.ok, true);
    assert.equal(data.score.strength.strong, 6);
    assert.ok(data.wireBytes <= MAX_PACKET_BYTES);

    const hollowPacket = createSampleStructuredPacket("hollow");
    const hollowRes = await worker.fetch(
      new Request("https://evidence-distiller-eval-harness.kinlan-test.workers.dev/api/evaluate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(hollowPacket),
      }),
      env
    );
    assert.equal(hollowRes.status, 200);
    const hollowData = await hollowRes.json();
    assert.equal(hollowData.score.strength.hollow, 6);

    const oversizedPayload = JSON.stringify({ v: 1, rawDump: "A".repeat(MAX_PACKET_BYTES + 1024) });
    const rejectRes = await worker.fetch(
      new Request("https://evidence-distiller-eval-harness.kinlan-test.workers.dev/api/evaluate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: oversizedPayload,
      }),
      env
    );
    assert.equal(rejectRes.status, 413);
    const rejectData = await rejectRes.json();
    assert.equal(rejectData.code, "PACKET_BUDGET_EXCEEDED");
  });

  it("serves GET /api/principles and GET/HEAD /api/health", async () => {
    const env = createMockEnv();
    const pRes = await worker.fetch(
      new Request("https://evidence-distiller-eval-harness.kinlan-test.workers.dev/api/principles"),
      env
    );
    assert.equal(pRes.status, 200);
    const pData = await pRes.json();
    assert.equal(pData.principles.length, DEFECT_IDS.length);

    const hRes = await worker.fetch(
      new Request("https://evidence-distiller-eval-harness.kinlan-test.workers.dev/api/health", {
        method: "HEAD",
      }),
      env
    );
    assert.equal(hRes.status, 200);
  });
});

describe("Security, DOM, SVG, Embed, Dark-Mode & Tone Hygiene", () => {
  const sourceFiles = [
    "public/index.html",
    "public/styles.css",
    "public/app.js",
    "public/lib/distiller.js",
    "public/lib/rubric-scorer.js",
    "public/playground/playground.js",
    "public/playground/playground.css",
    "src/worker.ts",
    "src/playground.ts",
    "README.md",
  ];

  it("contains zero forbidden DOM/JS sinks, inline scripts, inline styles, or on*= attributes", () => {
    const forbiddenSinks = [
      /\binnerHTML\b/,
      /\bouterHTML\b/,
      /\binsertAdjacentHTML\b/,
      /\bsetHTMLUnsafe\b/,
      /\bdocument\.write\b/,
      /\beval\s*\(/,
      /\bnew\s+Function\b/,
    ];

    for (const rel of sourceFiles) {
      const text = fs.readFileSync(path.join(root, rel), "utf8");
      for (const rx of forbiddenSinks) {
        assert.equal(rx.test(text), false, `Forbidden sink ${rx} found in ${rel}`);
      }
      if (rel.endsWith(".html") || rel === "src/playground.ts") {
        assert.equal(/<script(?![^>]*\bsrc=)[^>]*>/i.test(text), false, `Inline <script> found in ${rel}`);
        assert.equal(/\son[a-z]+\s*=/i.test(text), false, `Inline on*= attribute found in ${rel}`);
        assert.equal(/\sstyle\s*=/i.test(text), false, `Inline style= attribute found in ${rel}`);
      }
    }
  });

  it("uses zero anthropomorphism in UI copy, docs, and source text", () => {
    const forbiddenTone = /\b(thinks|believes|knows|understands|wants|learns|remembers|brain)\b/i;
    for (const rel of sourceFiles) {
      const text = fs.readFileSync(path.join(root, rel), "utf8");
      assert.equal(forbiddenTone.test(text), false, `Anthropomorphic word found in ${rel}`);
    }
  });

  it("enforces responsive @container arch-diagram (zero <svg><text>), ?embed=1 collapse, dark mode #1c1a17, and rel=noopener noreferrer", () => {
    const html = fs.readFileSync(path.join(root, "public/index.html"), "utf8");
    const css = fs.readFileSync(path.join(root, "public/styles.css"), "utf8");
    const appJs = fs.readFileSync(path.join(root, "public/app.js"), "utf8");
    const lockfile = fs.readFileSync(path.join(root, "package-lock.json"), "utf8");

    assert.equal(/<text\b/i.test(html), false, "HTML must not contain <text> inside <svg>");
    assert.match(css, /container:\s*arch-diagram\s*\/\s*inline-size/);
    assert.match(css, /@container\s+arch-diagram\s*\(min-width:\s*960px\)/);
    assert.match(css, /--paper:\s*#1c1a17/);
    assert.match(css, /\[data-embed="1"\]\s+\.topbar/);
    assert.match(appJs, /aifocus:lab-height/);
    assert.match(appJs, /ResizeObserver/);
    assert.match(appJs, /requestAnimationFrame/);
    assert.equal(/airlock-proxy/i.test(lockfile), false, "package-lock.json must not reference airlock-proxy");

    const blankLinks = html.match(/<a\b[^>]*target="_blank"[^>]*>/g) || [];
    assert.ok(blankLinks.length >= 4, "Expected external links with target=_blank");
    for (const link of blankLinks) {
      assert.match(link, /rel="noopener noreferrer"/, `Missing rel="noopener noreferrer" on ${link}`);
    }
  });
});
