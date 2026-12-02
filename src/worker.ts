import { renderPlaygroundHtml } from "./playground.ts";
import { DEFECT_CATALOG, MAX_PACKET_BYTES } from "../public/lib/distiller.js";
import { scoreEvidencePacket } from "../public/lib/rubric-scorer.js";
import type { EvidencePacket } from "../public/lib/distiller.d.ts";

const FRAME_ANCESTORS =
  "frame-ancestors 'self' https://aifoc.us https://*.aifoc.us http://localhost:* http://127.0.0.1:*";

const MAIN_CSP_HEADER = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self'",
  "font-src 'self'",
  "img-src 'self' data:",
  "connect-src 'self'",
  "frame-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  FRAME_ANCESTORS,
].join("; ");

const PLAYGROUND_CSP_HEADER = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self'",
  "font-src 'self'",
  "img-src 'self' data:",
  "connect-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  FRAME_ANCESTORS,
].join("; ");

const LIVE_FEED_ITEMS = [
  "EU-West gateway latency 19 ms (live)",
  "US-East queue depth 0.3% (live)",
  "Edge TLS certificate renewal verified (live)",
];

function applySecurityHeaders(headers: Headers, cspHeader?: string): void {
  headers.delete("X-Frame-Options");
  headers.set("X-Content-Type-Options", "nosniff");
  headers.set("Referrer-Policy", "no-referrer");
  headers.set("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
  if (cspHeader) {
    headers.set("Content-Security-Policy", cspHeader);
  }
}

function jsonResponse(
  body: unknown,
  status: number,
  extraHeaders: Record<string, string> = {},
  method = "GET"
): Response {
  const headers = new Headers({
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-cache",
    ...extraHeaders,
  });
  applySecurityHeaders(headers);
  const payload = method === "HEAD" ? null : JSON.stringify(body, null, 2);
  return new Response(payload, { status, headers });
}

async function handleEvaluate(request: Request): Promise<Response> {
  if (request.method !== "POST") {
    return jsonResponse(
      { ok: false, error: "Method not allowed; use POST /api/evaluate" },
      405,
      { Allow: "POST" }
    );
  }

  const contentLengthHeader = request.headers.get("Content-Length");
  if (contentLengthHeader) {
    const declaredLength = Number(contentLengthHeader);
    if (Number.isFinite(declaredLength) && declaredLength > MAX_PACKET_BYTES) {
      return jsonResponse(
        {
          ok: false,
          code: "PACKET_BUDGET_EXCEEDED",
          error: `Evidence packet exceeds the ${MAX_PACKET_BYTES}-byte distillation budget (${declaredLength} bytes declared). Distill raw telemetry before submitting.`,
          receivedBytes: declaredLength,
          maxPacketBytes: MAX_PACKET_BYTES,
        },
        413,
        {
          "X-Evidence-Bytes": String(declaredLength),
          "X-Rubric-Isolation": "edge-worker",
        }
      );
    }
  }

  const rawBytes = new Uint8Array(await request.arrayBuffer());
  if (rawBytes.byteLength > MAX_PACKET_BYTES) {
    return jsonResponse(
      {
        ok: false,
        code: "PACKET_BUDGET_EXCEEDED",
        error: `Evidence packet exceeds the ${MAX_PACKET_BYTES}-byte distillation budget (${rawBytes.byteLength} bytes received). Distill raw telemetry before submitting.`,
        receivedBytes: rawBytes.byteLength,
        maxPacketBytes: MAX_PACKET_BYTES,
      },
      413,
      {
        "X-Evidence-Bytes": String(rawBytes.byteLength),
        "X-Rubric-Isolation": "edge-worker",
      }
    );
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(new TextDecoder().decode(rawBytes));
  } catch {
    return jsonResponse(
      { ok: false, code: "INVALID_JSON", error: "Request body must be valid JSON." },
      400
    );
  }

  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    return jsonResponse(
      { ok: false, code: "INVALID_PACKET", error: "Evidence packet must be a JSON object." },
      400
    );
  }

  const candidate = parsed as Partial<EvidencePacket>;
  if (candidate.v !== 1 || !candidate.net || !candidate.font || !candidate.tp || !candidate.stor || !candidate.draft || !candidate.lay) {
    return jsonResponse(
      {
        ok: false,
        code: "MISSING_PACKET_SECTIONS",
        error: "Evidence packet must include version v=1 and distilled sections (net, font, tp, stor, draft, lay).",
      },
      400
    );
  }

  const score = scoreEvidencePacket(candidate as EvidencePacket);
  const cfInfo = request.cf as { colo?: string } | undefined;

  return jsonResponse(
    {
      ok: true,
      evaluatedAt: new Date().toISOString(),
      colo: cfInfo?.colo ?? "local-dev",
      wireBytes: rawBytes.byteLength,
      score,
    },
    200,
    {
      "X-Evidence-Bytes": String(rawBytes.byteLength),
      "X-Rubric-Isolation": "edge-worker",
    }
  );
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    try {
      const url = new URL(request.url);
      const { pathname } = url;

      if (pathname === "/" || pathname === "/index.html") {
        if (request.method !== "GET" && request.method !== "HEAD") {
          return jsonResponse(
            { ok: false, error: "Method not allowed" },
            405,
            { Allow: "GET, HEAD" }
          );
        }
        const assetRequest = new Request(new URL("/index.html", url.origin).toString(), {
          method: request.method,
          headers: request.headers,
        });
        const assetResponse = await env.ASSETS.fetch(assetRequest);
        const headers = new Headers(assetResponse.headers);
        headers.set("Cache-Control", "no-cache");
        applySecurityHeaders(headers, MAIN_CSP_HEADER);
        return new Response(request.method === "HEAD" ? null : assetResponse.body, {
          status: assetResponse.status,
          statusText: assetResponse.statusText,
          headers,
        });
      }

      if (pathname === "/playground/app") {
        if (request.method !== "GET" && request.method !== "HEAD") {
          return jsonResponse(
            { ok: false, error: "Method not allowed" },
            405,
            { Allow: "GET, HEAD" }
          );
        }
        const headers = new Headers({
          "Content-Type": "text/html; charset=utf-8",
          "Cache-Control": "no-cache",
        });
        applySecurityHeaders(headers, PLAYGROUND_CSP_HEADER);
        return new Response(request.method === "HEAD" ? null : renderPlaygroundHtml(), {
          status: 200,
          headers,
        });
      }

      if (pathname === "/api/health") {
        if (request.method !== "GET" && request.method !== "HEAD") {
          return jsonResponse(
            { ok: false, error: "Method not allowed" },
            405,
            { Allow: "GET, HEAD" }
          );
        }
        return jsonResponse(
          {
            ok: true,
            service: "evidence-distiller-eval-harness",
            maxPacketBytes: MAX_PACKET_BYTES,
            defects: DEFECT_CATALOG.length,
          },
          200,
          {},
          request.method
        );
      }

      if (pathname === "/api/principles") {
        if (request.method !== "GET" && request.method !== "HEAD") {
          return jsonResponse(
            { ok: false, error: "Method not allowed" },
            405,
            { Allow: "GET, HEAD" }
          );
        }
        return jsonResponse(
          {
            ok: true,
            maxPacketBytes: MAX_PACKET_BYTES,
            note: "Declarative outcome principles only; hidden rubric scoring thresholds stay isolated inside POST /api/evaluate.",
            principles: DEFECT_CATALOG,
          },
          200,
          {},
          request.method
        );
      }

      if (pathname === "/api/feed") {
        if (request.method !== "GET" && request.method !== "HEAD") {
          return jsonResponse(
            { ok: false, error: "Method not allowed" },
            405,
            { Allow: "GET, HEAD" }
          );
        }
        if (url.searchParams.get("fault") === "offline") {
          return jsonResponse(
            {
              ok: false,
              code: "SIMULATED_OFFLINE_503",
              error: "Upstream feed unreachable under injected offline fault.",
              items: [],
            },
            503,
            {},
            request.method
          );
        }
        return jsonResponse(
          {
            ok: true,
            generatedAt: new Date().toISOString(),
            items: LIVE_FEED_ITEMS,
          },
          200,
          {},
          request.method
        );
      }

      if (pathname === "/api/evaluate") {
        return await handleEvaluate(request);
      }

      if (pathname.startsWith("/api/")) {
        return jsonResponse(
          { ok: false, error: "Unknown API endpoint", path: pathname },
          404,
          {},
          request.method
        );
      }

      const assetResponse = await env.ASSETS.fetch(request);
      const headers = new Headers(assetResponse.headers);
      applySecurityHeaders(headers);
      headers.set("Cache-Control", "no-cache");
      return new Response(request.method === "HEAD" ? null : assetResponse.body, {
        status: assetResponse.status,
        statusText: assetResponse.statusText,
        headers,
      });
    } catch (error) {
      console.error(
        JSON.stringify({
          message: "unhandled worker error",
          error: error instanceof Error ? error.message : String(error),
        })
      );
      return jsonResponse({ ok: false, error: "Internal server error" }, 500);
    }
  },
} satisfies ExportedHandler<Env>;
