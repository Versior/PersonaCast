import type { Viseme } from "@/types/contract";

export const VISEME_VALUES = [
  "sil",
  "aa",
  "ee",
  "ih",
  "oh",
  "ou",
] as const satisfies readonly Viseme[];

export type VisemeWeights = Record<Viseme, number>;

function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value));
}

export function createVisemeWeights(): VisemeWeights {
  return {
    sil: 0,
    aa: 0,
    ee: 0,
    ih: 0,
    oh: 0,
    ou: 0,
  };
}

export function applyViseme(
  current: VisemeWeights,
  viseme: Viseme,
  intensity = 1,
  smoothing = 0.35,
): VisemeWeights {
  const next = createVisemeWeights();
  const blend = clamp01(smoothing);

  for (const key of VISEME_VALUES) {
    const target = key === viseme && viseme !== "sil" ? clamp01(intensity) : 0;
    next[key] = current[key] + (target - current[key]) * blend;
  }

  return next;
}

export function visemeFromRms(rms: number): Viseme {
  const level = clamp01(rms);
  if (level < 0.025) return "sil";
  if (level < 0.08) return "ih";
  if (level < 0.18) return "aa";
  if (level < 0.32) return "oh";
  if (level < 0.5) return "ou";
  return "ee";
}

export function decayVisemes(
  current: VisemeWeights,
  factor = 0.82,
): VisemeWeights {
  const decay = clamp01(factor);
  const next = createVisemeWeights();

  for (const key of VISEME_VALUES) {
    next[key] = current[key] * decay;
  }

  return next;
}
