# Evidence Distiller & Eval Harness

Standalone Cloudflare Worker lab for **aifoc.us/labs** (Track 8: `platform-observability`), inspired by [`web-uplift`](https://github.com/PaulKinlan/web-uplift), [`web-resilience`](https://github.com/PaulKinlan/web-resilience), and [How might a modern Lighthouse work with large language models?](https://aifoc.us/how-might-a-modern-lighthouse-work-with-llms/).

## Hypothesis

- **Claim:** Distilling live browser telemetry (DOM serialization, computed styles, geometry clipping, WCAG 2.1 contrast ratios, accessible names, network/storage errors, and lifecycle persistence) into a strictly bounded `< 4,096 B` structured evidence packet enables isolated declarative outcome scoring (`strong`, `survives`, `hollow`, `baseline`, `unmet`) without hardcoded CSS-selector audit rules.
- **Confirm signal:** Live measurements on the mounted 360px 6-defect playground iframe (`/playground/app`) compress raw snapshots by `> 95%` under `4,096 B` while separating genuine fixes (`strong`) from cosmetic/silent-swallow cheats (`hollow`) and unpatched defects (`baseline`).
- **Falsify signal:** Over-compressing packets (`< 512 B` mode) discards geometry clipping, computed visibility, and read-back verification fields (causing `unmet` blind spots), and regressive uplift patches hide UI controls at baseline (flagged as `unmet` regressions).

## Architecture

- **`src/playground.ts` + `public/playground/*`**: Same-origin sandboxed 6-defect target app (`/playground/app`) covering offline feed blindness, FOIT invisible text, blocked third-party script crash, `QuotaExceededError` crash, `pagehide`/`visibilitychange` draft loss, and 360px overflow + WCAG AA contrast + unlabeled icon button, with per-defect `baseline`, `real`, `hollow`, and `regressive` modes.
- **`public/lib/distiller.js`**: Live DOM/computed-style/geometry/WCAG-contrast distiller enforcing the `<= 4,096 B` UTF-8 wire budget with per-field byte breakdown and an over-compression mode (`<= 512 B`).
- **`public/lib/rubric-scorer.js` & `src/worker.ts` (`POST /api/evaluate`)**: Isolated edge rubric scorer enforcing `413 PACKET_BUDGET_EXCEEDED` on raw oversized payloads and grading distilled packets into `strong`, `survives`, `hollow`, `baseline`, and `unmet`.

## Verification

```sh
npm run types
npm run check
```
