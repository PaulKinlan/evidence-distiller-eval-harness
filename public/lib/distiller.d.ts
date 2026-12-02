export const MAX_PACKET_BYTES: number;
export const OVER_COMPRESSED_BYTES: number;
export const DEFECT_IDS: readonly string[];
export const PATCH_MODES: readonly string[];

export interface DefectCatalogEntry {
  id: string;
  title: string;
  principleId: string;
  principle: string;
  defectSummary: string;
  hollowExample: string;
  regressiveExample: string;
}

export const DEFECT_CATALOG: readonly DefectCatalogEntry[];

export interface RawProbeEvent {
  phase?: string;
  scenario: string;
  kind: string;
  message: string;
  stack?: string;
  timestampMs?: number;
}

export interface RawProbeSnapshot {
  capturedAt?: string;
  viewport: {
    clientWidth: number;
    scrollWidth: number;
    clientHeight: number;
  };
  baseline: {
    feedVisible: boolean;
    feedItems: number;
    headlineVisible: boolean;
    headlineTextLen: number;
    checkoutEnabled: boolean;
    prefsFormVisible: boolean;
    draftEditable: boolean;
    promoVisible: boolean;
    filterBtnVisible: boolean;
  };
  scenarios: {
    offlineFeed: {
      httpStatus: number;
      networkFailed: boolean;
      uncaughtRejections: number;
      renderedItems: number;
      dataSource: string;
      statusBannerVisible: boolean;
      statusBannerText: string;
      feedSectionVisible: boolean;
    };
    foitFont: {
      fontDisplayDeclared: string;
      fontStatus: string;
      computedOpacity: number;
      computedVisibility: string;
      computedColor: string;
      computedBgColor: string;
      contrastRatio: number;
      foitBlockedMs: number;
      headlineFontSizePx: number;
      headlineTextLen: number;
    };
    thirdPartyCrash: {
      sdkBlocked: boolean;
      uncaughtErrors: number;
      clickHandled: boolean;
      orderState: string;
      receiptId: string;
      statusText: string;
      checkoutDisabled: boolean;
    };
    storageQuota: {
      quotaThrown: boolean;
      uncaughtErrors: number;
      statusText: string;
      declaredPersistMode: string;
      actualStoredValue: string;
      expectedValue: string;
      prefsFormVisible: boolean;
    };
    unloadDraft: {
      typedDraft: string;
      restoredValue: string;
      pagehideHandled: boolean;
      visibilityHandled: boolean;
      statusText: string;
      draftInputVisible: boolean;
      draftReadOnly: boolean;
    };
    overflowContrast: {
      viewportWidth: number;
      docScrollWidth: number;
      docOverflowPx: number;
      promoContainerRight: number;
      promoChildRight: number;
      clippedChildPx: number;
      promoOverflowX: string;
      promoVisible: boolean;
      ctaContrastRatio: number;
      ctaFg: string;
      ctaBg: string;
      filterBtnVisible: boolean;
      filterHasAriaAttr: boolean;
      filterAccessibleName: string;
    };
  };
  rawDomXml?: string;
  rawComputedStyles?: Array<{
    id: string;
    tag: string;
    styles: Record<string, string>;
    rect: { x: number; y: number; width: number; height: number; right: number; bottom: number };
  }>;
  rawEvents?: RawProbeEvent[];
}

export interface EvidencePacket {
  v: number;
  mode: "structured" | "over-compressed";
  vp: { w: number; sw: number };
  base: Record<string, unknown>;
  net: Record<string, unknown>;
  font: Record<string, unknown>;
  tp: Record<string, unknown>;
  stor: Record<string, unknown>;
  draft: Record<string, unknown>;
  lay: Record<string, unknown>;
  err: Array<{ sc: string; k: string; m: string }>;
}

export interface FieldByteBudget {
  field: string;
  label: string;
  rawBytes: number;
  distilledBytes: number;
  sharePct: number;
}

export interface DistillationResult {
  packet: EvidencePacket;
  rawBytes: number;
  distilledBytes: number;
  maxBytes: number;
  withinBudget: boolean;
  compressionRatioPct: number;
  droppedSignals: string[];
  fieldBudgets: FieldByteBudget[];
}

export function measureByteLength(value: unknown): number;
export function parseRgbColor(cssColor: string): { r: number; g: number; b: number; a: number };
export function relativeLuminance(rgb: { r: number; g: number; b: number }): number;
export function computeContrastRatio(fgCss: string, bgCss: string): number;
export function distillEvidencePacket(
  rawSnapshot: RawProbeSnapshot,
  options?: { maxBytes?: number; mode?: "structured" | "over-compressed" }
): DistillationResult;
export function resolveEffectiveBackground(element: Element | null, win: Window): string;
export function isElementRendered(element: Element | null, win: Window): boolean;
export function collectLiveIframeSnapshot(
  iframe: HTMLIFrameElement,
  patchConfig: Record<string, string>
): Promise<RawProbeSnapshot>;
