import type { EvidencePacket } from "./distiller.d.ts";

export type FindingStrength =
  | "strong"
  | "survives"
  | "hollow"
  | "baseline"
  | "unmet";

export const RUBRIC_TIERS: readonly FindingStrength[];

export interface DefectVerdict {
  id: string;
  title: string;
  principle: string;
  tier: FindingStrength;
  signalComplete: boolean;
  baselineHealthy: boolean;
  hollowDetected: boolean;
  regressionDetected: boolean;
  reason: string;
  evidenceSummary: string;
}

export interface RubricScoreReport {
  rubricVersion: number;
  isolationBoundary: string;
  packetMode: "structured" | "over-compressed";
  packetBytes: number;
  maxPacketBytes: number;
  withinBudget: boolean;
  totalDefects: number;
  weightedPassPct: number;
  precision: number;
  recall: number;
  strength: Record<FindingStrength, number>;
  hollowCatches: string[];
  regressions: string[];
  missingSignals: string[];
  verdicts: DefectVerdict[];
  summary: string;
}

export function evaluateDefectOutcome(
  defectId: string,
  packet: EvidencePacket
): DefectVerdict;

export function scoreEvidencePacket(
  packet: EvidencePacket
): RubricScoreReport;
