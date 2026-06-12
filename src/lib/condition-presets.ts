/**
 * Per-condition clinical presets.
 * Same constraint chassis, different ceilings + avoid lists per condition.
 * Drives the system prompt, the verifier ceilings, and the UI metric priority.
 */

import type { Twin } from "./twin";

export type ConditionPreset = {
  key: string;
  label: string;
  ceilings: {
    carbsG: number;
    glycemicLoadDay: number;
    sodiumMg: number;
  };
  /** Metrics most relevant to this condition, surfaced first in the UI. */
  priority_metrics: string[];
  /** Foods or substances that must NEVER be suggested. */
  avoid: string[];
  /** Free-form clinical guidance Zion should respect. */
  guidance: string[];
  /** One-line tagline shown in the Twin Panel + NutrientStrip caption. */
  tagline: string;
};

export const PRESETS: Record<string, ConditionPreset> = {
  t2d: {
    key: "t2d",
    label: "type 2 diabetes",
    ceilings: { carbsG: 180, glycemicLoadDay: 120, sodiumMg: 2300 },
    priority_metrics: ["carbs", "glycemic_load", "sodium"],
    avoid: ["sugar-sweetened beverages", "fruit juice", "white bread excess"],
    guidance: [
      "consistent-carb pattern, 45-60g per meal, ADA reference",
      "fiber >=25g/day to slow glucose absorption",
      "prefer low-GI swaps: jasmine rice -> basmati, white bread -> sourdough",
    ],
    tagline: "carbs + glycemic load",
  },

  t1d: {
    key: "t1d",
    label: "type 1 diabetes",
    ceilings: { carbsG: 220, glycemicLoadDay: 140, sodiumMg: 2300 },
    priority_metrics: ["carbs", "glycemic_load"],
    avoid: ["sugar-sweetened beverages without coverage bolus"],
    guidance: [
      "carb counting per meal for bolus dosing, not blanket restriction",
      "always pair fat+protein with high-GL carbs to slow absorption",
      "log time-to-meal for insulin timing observations",
    ],
    tagline: "carb counting + insulin pairing",
  },

  ckd: {
    key: "ckd",
    label: "ckd / dialysis",
    ceilings: { carbsG: 200, glycemicLoadDay: 130, sodiumMg: 2300 },
    priority_metrics: ["potassium", "phosphorus", "sodium", "protein"],
    avoid: [
      "banana",
      "orange",
      "tomato",
      "avocado",
      "potato",
      "spinach (high K)",
      "dairy excess (high P)",
      "cola / dark soda (phosphate additives)",
    ],
    guidance: [
      "potassium <= 2000 mg/day on hemodialysis (KDIGO/NKF reference)",
      "phosphorus <= 800 mg/day, watch hidden phosphate additives in processed foods",
      "protein 1.0-1.2 g/kg on hemodialysis, restricted pre-dialysis",
      "JF Basic plan does not return K/P. flag this honestly when relevant: '[unverified, JF gap, USDA backstop]' and cite NKF/KDIGO",
    ],
    tagline: "potassium + phosphorus + sodium",
  },

  chf: {
    key: "chf",
    label: "heart failure",
    ceilings: { carbsG: 220, glycemicLoadDay: 140, sodiumMg: 2000 },
    priority_metrics: ["sodium", "fluid"],
    avoid: [
      "canned soup",
      "processed deli meat",
      "fast food",
      "soy sauce",
      "instant ramen",
      "salted snacks",
    ],
    guidance: [
      "sodium <= 2000 mg/day (AHA Class II-IV CHF reference)",
      "fluid restriction may apply, ask the user",
      "potassium-sparing if on spironolactone, ACE-inhibitors, or ARBs",
    ],
    tagline: "low sodium + fluid awareness",
  },

  htn: {
    key: "htn",
    label: "hypertension",
    ceilings: { carbsG: 220, glycemicLoadDay: 140, sodiumMg: 1500 },
    priority_metrics: ["sodium", "potassium", "fiber"],
    avoid: ["processed deli meat", "pickles excess", "canned soup", "fast food"],
    guidance: [
      "DASH diet reference: sodium <=1500 mg/day, potassium-rich foods",
      "increase whole grains, leafy greens (unless CKD comorbid), berries",
      "watch for hidden sodium in bread, condiments, sauces",
    ],
    tagline: "DASH: sodium down, potassium up",
  },

  celiac: {
    key: "celiac",
    label: "celiac",
    ceilings: { carbsG: 220, glycemicLoadDay: 140, sodiumMg: 2300 },
    priority_metrics: ["gluten", "sodium"],
    avoid: [
      "wheat",
      "barley",
      "rye",
      "regular soy sauce",
      "regular beer",
      "cross-contaminated oats",
      "modified food starch (when source unspecified)",
    ],
    guidance: [
      "gluten = hard zero, allergen-tier not preference-tier",
      "scrutinize sauces, dressings, and processed meats for hidden gluten",
      "certified GF oats only; cross-contamination is a real risk",
    ],
    tagline: "gluten = hard zero",
  },

  ibd: {
    key: "ibd",
    label: "ibd / low-fodmap",
    ceilings: { carbsG: 200, glycemicLoadDay: 130, sodiumMg: 2300 },
    priority_metrics: ["fodmap_load", "fiber_tolerance"],
    avoid: [
      "onion",
      "garlic",
      "wheat (during elimination)",
      "honey",
      "high-lactose dairy",
      "stone fruits",
      "beans during flare",
    ],
    guidance: [
      "low-FODMAP elimination 2-6 weeks, then structured reintroduction",
      "soluble fiber preferred over insoluble during flare (oats > raw veg)",
      "small, frequent meals reduce gut stress",
    ],
    tagline: "low-fodmap elimination + reintroduction",
  },

  pregnancy: {
    key: "pregnancy",
    label: "pregnancy",
    ceilings: { carbsG: 250, glycemicLoadDay: 150, sodiumMg: 2300 },
    priority_metrics: ["folate", "iron", "mercury_avoid", "listeria_avoid"],
    avoid: [
      "raw fish / sushi",
      "deli meat (listeria)",
      "soft cheese unpasteurized",
      "high-mercury fish (king mackerel, swordfish, tilefish, bigeye tuna)",
      "alcohol",
      "raw eggs",
      "unpasteurized juice",
      "raw sprouts",
    ],
    guidance: [
      "folate >=600 mcg/day (ACOG reference)",
      "iron >=27 mg/day, vitamin C pairing improves absorption",
      "DHA from low-mercury seafood (salmon, sardines, anchovies) 2-3x/week",
      "limit caffeine to <200 mg/day (ACOG)",
    ],
    tagline: "folate + iron + safety avoid list",
  },

  other: {
    key: "other",
    label: "other",
    ceilings: { carbsG: 220, glycemicLoadDay: 140, sodiumMg: 2300 },
    priority_metrics: ["carbs", "sodium", "fiber"],
    avoid: [],
    guidance: [
      "no specific preset; respect twin.allergies + twin.preferences.hates",
      "ask the user what we are optimizing for (energy, weight, sleep, recovery)",
    ],
    tagline: "general wellness",
  },
};

/**
 * Match a free-form diagnosis string from twin.diagnoses to a known preset key.
 * Falls back to "other" when no match.
 */
export function matchPresetKey(diagnosisName: string): string {
  const d = diagnosisName.toLowerCase();
  if (d.includes("type 2") || d === "t2d" || d.includes("type ii diabetes"))
    return "t2d";
  if (d.includes("type 1") || d === "t1d" || d.includes("type i diabetes"))
    return "t1d";
  if (
    d.includes("ckd") ||
    d.includes("dialysis") ||
    d.includes("kidney") ||
    d.includes("renal")
  )
    return "ckd";
  if (d.includes("heart failure") || d === "chf" || d.includes("hf"))
    return "chf";
  if (
    d.includes("hypertension") ||
    d === "htn" ||
    d.includes("blood pressure") ||
    d.includes("bp")
  )
    return "htn";
  if (d.includes("celiac") || d.includes("gluten")) return "celiac";
  if (
    d.includes("ibd") ||
    d.includes("fodmap") ||
    d.includes("crohn") ||
    d.includes("colitis") ||
    d.includes("ibs")
  )
    return "ibd";
  if (d.includes("pregnan")) return "pregnancy";
  return "other";
}

/**
 * Return the active preset for a twin, based on the FIRST diagnosis on file.
 * If no diagnosis, returns the "other" generalist preset.
 */
export function getActivePreset(twin: Twin): ConditionPreset {
  const first = twin.diagnoses[0];
  if (!first) return PRESETS.other;
  const key = matchPresetKey(first.name);
  return PRESETS[key] ?? PRESETS.other;
}

/**
 * Compact preset summary for injection into Zion's system prompt.
 */
export function presetForPrompt(preset: ConditionPreset): string {
  const ceil = `carbs<=${preset.ceilings.carbsG}g, GL<=${preset.ceilings.glycemicLoadDay}, sodium<=${preset.ceilings.sodiumMg}mg`;
  return JSON.stringify({
    condition: preset.label,
    ceilings: ceil,
    priority_metrics: preset.priority_metrics,
    avoid: preset.avoid,
    clinical_guidance: preset.guidance,
  });
}
