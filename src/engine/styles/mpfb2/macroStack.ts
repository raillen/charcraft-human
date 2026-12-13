import { AgeGroup, CharacterConfig } from '../../../types/character';
import { clamp } from '../../../core/math';
import { Mpfb2MacroConfig } from './types';

export interface TargetWeightEntry {
  path: string;
  weight: number;
}

const MACRO_AGE_VALUE: Record<AgeGroup, number> = {
  baby: 0.0,
  child: 0.1875,
  teen: 0.34,
  adult: 0.62,
  elder: 1.0,
};

const WEIGHT_CUTOFF = 0.01;

function interpolateMacroComponents(
  config: Mpfb2MacroConfig,
  macroName: string,
  value: number
): Array<[string, number]> {
  const macro = config.macrotargets[macroName];
  if (!macro) return [];
  const components: Array<[string, number]> = [];

  for (const part of macro.parts) {
    const span = part.highest - part.lowest;
    if (value > part.lowest && value < part.highest && span > 0) {
      const pct = (value - part.lowest) / span;
      const lowWeight = Math.round((1 - pct) * 10000) / 10000;
      const highWeight = Math.round(pct * 10000) / 10000;
      if (part.low) components.push([part.low, lowWeight]);
      if (part.high) components.push([part.high, highWeight]);
    }
  }
  return components;
}

export function resolveNormalizedAncestry(config: CharacterConfig): {
  african: number;
  asian: number;
  caucasian: number;
} {
  const a = Math.max(0, config.mpfb2.ancestryAfrican);
  const s = Math.max(0, config.mpfb2.ancestryAsian);
  const c = Math.max(0, config.mpfb2.ancestryCaucasian);
  const sum = a + s + c;
  if (sum <= 1e-6) {
    return { african: 0.34, asian: 0.33, caucasian: 0.33 };
  }
  return {
    african: a / sum,
    asian: s / sum,
    caucasian: c / sum,
  };
}

/**
 * Computes the official MPFB2 macrodetail target stack from `macro.json` rules
 * and character macro phenotype values.
 */
export function computeMpfb2MacroStack(
  config: CharacterConfig,
  macroConfig: Mpfb2MacroConfig
): TargetWeightEntry[] {
  const { body, mpfb2 } = config;
  const genderVal = body.gender === 'feminine' ? 0.0 : body.gender === 'masculine' ? 1.0 : 0.5;
  const ageVal = MACRO_AGE_VALUE[body.age];
  const muscleVal = clamp(body.musculature, 0, 1);
  const weightVal = clamp(((body.weight - 0.7) / 0.65) * 0.45 + clamp(body.bodyFat, 0, 1) * 0.55, 0, 1);
  const heightVal = clamp((body.height - 0.72) / (1.25 - 0.72), 0, 1);
  const proportionsVal = clamp(mpfb2.proportions, 0, 1);
  const cupsizeVal = clamp(mpfb2.breastCupSize, 0, 1);
  const firmnessVal = clamp(mpfb2.breastFirmness, 0, 1);
  const race = resolveNormalizedAncestry(config);

  const values: Record<string, number> = {
    gender: genderVal,
    age: ageVal,
    muscle: muscleVal,
    weight: weightVal,
    proportions: proportionsVal,
    height: heightVal,
    cupsize: cupsizeVal,
    firmness: firmnessVal,
  };

  const components: Record<string, Array<[string, number]>> = {};
  for (const [key, val] of Object.entries(values)) {
    components[key] = interpolateMacroComponents(macroConfig, key, val);
  }

  const stack: TargetWeightEntry[] = [];

  // 1. Race-Gender-Age
  for (const [raceKey, raceWeight] of Object.entries(race)) {
    if (raceWeight <= 0.0001) continue;
    for (const [ageKey, ageW] of components.age) {
      for (const [genderKey, genderW] of components.gender) {
        const w = raceWeight * genderW * ageW;
        if (w > WEIGHT_CUTOFF) {
          stack.push({ path: `macrodetails/${raceKey}-${genderKey}-${ageKey}.target.gz`, weight: w });
        }
      }
    }
  }

  // 2. Universal Gender-Age-Muscle-Weight
  for (const [genderKey, genderW] of components.gender) {
    for (const [ageKey, ageW] of components.age) {
      for (const [muscleKey, muscleW] of components.muscle) {
        for (const [weightKey, weightW] of components.weight) {
          const w = genderW * ageW * muscleW * weightW;
          if (w > WEIGHT_CUTOFF) {
            stack.push({
              path: `macrodetails/universal-${genderKey}-${ageKey}-${muscleKey}-${weightKey}.target.gz`,
              weight: w,
            });
          }
        }
      }
    }
  }

  // 3. Macro Height
  for (const [genderKey, genderW] of components.gender) {
    for (const [ageKey, ageW] of components.age) {
      for (const [muscleKey, muscleW] of components.muscle) {
        for (const [weightKey, weightW] of components.weight) {
          for (const [heightKey, heightW] of components.height) {
            const w = genderW * ageW * muscleW * weightW * heightW;
            if (w > WEIGHT_CUTOFF) {
              stack.push({
                path: `macrodetails/height/${genderKey}-${ageKey}-${muscleKey}-${weightKey}-${heightKey}.target.gz`,
                weight: w,
              });
            }
          }
        }
      }
    }
  }

  // 4. Proportions (MPFB2 omits baby proportions targets)
  for (const [genderKey, genderW] of components.gender) {
    for (const [ageKey, ageW] of components.age) {
      if (ageKey === 'baby') continue;
      for (const [muscleKey, muscleW] of components.muscle) {
        for (const [weightKey, weightW] of components.weight) {
          for (const [propKey, propW] of components.proportions) {
            const w = genderW * ageW * muscleW * weightW * propW;
            if (w > WEIGHT_CUTOFF) {
              stack.push({
                path: `macrodetails/proportions/${genderKey}-${ageKey}-${muscleKey}-${weightKey}-${propKey}.target.gz`,
                weight: w,
              });
            }
          }
        }
      }
    }
  }

  // 5. Breast cup & firmness (female component, excluding baby & averagecup-averagefirmness)
  for (const [genderKey, genderW] of components.gender) {
    if (genderKey !== 'female') continue;
    for (const [ageKey, ageW] of components.age) {
      if (ageKey === 'baby') continue;
      for (const [muscleKey, muscleW] of components.muscle) {
        for (const [weightKey, weightW] of components.weight) {
          for (const [cupKey, cupW] of components.cupsize) {
            for (const [firmKey, firmW] of components.firmness) {
              if (cupKey === 'averagecup' && firmKey === 'averagefirmness') continue;
              const w = genderW * ageW * muscleW * weightW * cupW * firmW;
              if (w > WEIGHT_CUTOFF) {
                stack.push({
                  path: `breast/${genderKey}-${ageKey}-${muscleKey}-${weightKey}-${cupKey}-${firmKey}.target.gz`,
                  weight: w,
                });
              }
            }
          }
        }
      }
    }
  }

  return stack;
}
