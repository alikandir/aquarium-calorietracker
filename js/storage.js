/**
 * Unified storage layer for Demo Mode (localStorage) and Real Supabase Mode.
 * Exact Supabase tables & columns:
 *   - profiles (includes step_baseline, kcal_per_1000_steps)
 *   - daily_logs
 *   - meal_entries
 *   - water_entries
 *   - weight_entries
 *   - aquarium_state
 *   - workout_entries (flexible multi-entry activities per day)
 *   - favorite_meals (saved quick-add favorites)
 */

import { STEPS_TO_ADULT } from './config.js';
import { addDays, getCurrentWeekKeys, getRecentDateKeys, getTodayLocal } from './dateUtils.js';
import { FISH_SPECIES, getRandomSpeciesId } from './assets/fishRegistry.js';
import { computeMilestoneUnlocks } from './assets/decorRegistry.js';
import { getSupabaseClient, isSupabaseConfigured } from './supabaseClient.js';

const VALID_SPECIES_IDS = new Set(FISH_SPECIES.map((s) => s.id));

const DEMO_STORAGE_KEY = 'aquarium_tracker_demo_v2';
const GROWTH_META_PREFIX = 'aquarium_growth_meta_v2:';

export const OVERFEED_GROWTH_TOLERANCE = 100;
export const MAX_STEPS_CAP = 60000;

export const DEFAULT_PROFILE = {
  display_name: 'Ayça',
  calorie_target: 1500,
  protein_target_g: 100,
  fat_target_g: 50,
  water_target_ml: 2000,
  step_target: 6000,
  step_baseline: 4000,
  kcal_per_1000_steps: 40,
};

export const ACTIVITY_PRESETS = [
  { id: 'weights', label: 'Ağırlık (45 dk)', name: 'Ağırlık', duration_min: 45, calories_burned: 180 },
  { id: 'zumba', label: 'Zumba / Dans (45 dk)', name: 'Zumba / Dans', duration_min: 45, calories_burned: 250 },
  { id: 'swim', label: 'Yüzme (30 dk)', name: 'Yüzme', duration_min: 30, calories_burned: 220 },
  { id: 'pilates', label: 'Pilates / Yoga (45 dk)', name: 'Pilates / Yoga', duration_min: 45, calories_burned: 120 },
  { id: 'run', label: 'Koşu / Kardiyo (30 dk)', name: 'Koşu / Kardiyo', duration_min: 30, calories_burned: 250 },
];

function makeId(prefix = 'id') {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `${prefix}-${Date.now()}-${Math.random().toString(16).slice(2, 10)}`;
}

function nowIso() {
  return new Date().toISOString();
}

function normalizeStringArray(raw) {
  if (!Array.isArray(raw)) return [];
  return Array.from(
    new Set(raw.filter((item) => typeof item === 'string' && item.trim().length > 0))
  );
}

export function sanitizeMealItems(rawItems) {
  if (!Array.isArray(rawItems)) return [];
  return rawItems.slice(0, 20).map((entry) => {
    const obj = entry && typeof entry === 'object' ? entry : {};
    return {
      name: String(obj.name || 'Öğe').slice(0, 60),
      portion: String(obj.portion || '').slice(0, 60),
      calories: Math.max(0, Math.round(Number(obj.calories) || 0)),
      protein_g: Math.max(0, Math.round((Number(obj.protein_g) || 0) * 10) / 10),
      fat_g: Math.max(0, Math.round((Number(obj.fat_g) || 0) * 10) / 10),
      carbs_g: Math.max(0, Math.round((Number(obj.carbs_g) || 0) * 10) / 10),
    };
  });
}

function round1(val) {
  return Math.max(0, Math.round((Number(val) || 0) * 10) / 10);
}

export function scaleMealFields(meal, factor) {
  const safeFactor = Math.max(0.1, Number(factor) || 1);
  const items = sanitizeMealItems(meal?.items).map((item) => ({
    ...item,
    calories: Math.max(0, Math.round(item.calories * safeFactor)),
    protein_g: round1(item.protein_g * safeFactor),
    fat_g: round1(item.fat_g * safeFactor),
    carbs_g: round1(item.carbs_g * safeFactor),
  }));
  return {
    calories: Math.max(0, Math.round((Number(meal?.calories) || 0) * safeFactor)),
    protein_g: round1((Number(meal?.protein_g) || 0) * safeFactor),
    fat_g: round1((Number(meal?.fat_g) || 0) * safeFactor),
    carbs_g: round1((Number(meal?.carbs_g) || 0) * safeFactor),
    items,
  };
}

function isMissingMealDetailColumnError(err) {
  if (!err) return false;
  const code = String(err.code || '');
  const msg = String(err.message || err.details || '');
  const mentionsCol = /\bitems\b|\bnote\b/i.test(msg);
  return (code === 'PGRST204' || code === '42703') && mentionsCol;
}

function normalizeMealEntry(row) {
  if (!row) return null;
  return {
    ...row,
    calories: Math.max(0, Math.round(Number(row.calories) || 0)),
    protein_g: round1(row.protein_g),
    fat_g: round1(row.fat_g),
    carbs_g: round1(row.carbs_g),
    items: sanitizeMealItems(row.items),
    note: typeof row.note === 'string' ? row.note : '',
  };
}

export function normalizeAquariumState(raw) {
  const safe = raw || {};
  return {
    ...safe,
    current_fish_species: safe.current_fish_species || 'goldfish',
    current_growth_stage: Number(safe.current_growth_stage || 0),
    fish_list: Array.isArray(safe.fish_list) ? safe.fish_list : [],
    last_activity_date: safe.last_activity_date || getTodayLocal(),
    total_fish_raised: Number(safe.total_fish_raised || 0),
    reset_count: Number(safe.reset_count || 0),
    unlocked_decorations: normalizeStringArray(safe.unlocked_decorations),
    discovered_species: normalizeStringArray(safe.discovered_species),
  };
}

/**
 * Compute lifetime milestone progress metrics from all daily_logs and water_entries.
 */
export function computeMilestoneStats(profile, allDailyLogs = [], allWaterEntries = []) {
  const waterTarget = Math.max(1, Number(profile?.water_target_ml ?? DEFAULT_PROFILE.water_target_ml));
  let maxDailySteps = 0;

  (allDailyLogs || []).forEach((row) => {
    const s = Math.min(MAX_STEPS_CAP, Math.max(0, Math.round(Number(row?.steps) || 0)));
    if (s > maxDailySteps) maxDailySteps = s;
  });

  const waterTotalsByDate = new Map();
  (allWaterEntries || []).forEach((row) => {
    const dateKey = row?.log_date;
    if (!dateKey) return;
    waterTotalsByDate.set(
      dateKey,
      (waterTotalsByDate.get(dateKey) || 0) + Math.max(0, Number(row?.amount_ml) || 0)
    );
  });

  let waterGoalDays = 0;
  waterTotalsByDate.forEach((totalMl) => {
    if (totalMl >= waterTarget) waterGoalDays += 1;
  });

  return { maxDailySteps, waterGoalDays };
}

function normalizeProfile(raw) {
  return {
    ...DEFAULT_PROFILE,
    ...(raw || {}),
    step_baseline: Number.isFinite(Number(raw?.step_baseline))
      ? Math.max(0, Math.round(Number(raw.step_baseline)))
      : DEFAULT_PROFILE.step_baseline,
    kcal_per_1000_steps: Number.isFinite(Number(raw?.kcal_per_1000_steps))
      ? Math.max(0, Number(raw.kcal_per_1000_steps))
      : DEFAULT_PROFILE.kcal_per_1000_steps,
  };
}

/**
 * Clean initial demo state — zero phantom/mock past meals inflating weekly balance.
 */
function createCleanDemoState(today = getTodayLocal()) {
  return {
    profile: { ...DEFAULT_PROFILE, updated_at: nowIso() },
    daily_logs: {},
    meal_entries: [],
    water_entries: [],
    workout_entries: [],
    weight_entries: [],
    favorite_meals: [],
    aquarium_state: {
      current_fish_species: 'goldfish',
      current_growth_stage: 0,
      fish_list: [],
      last_activity_date: today,
      total_fish_raised: 0,
      reset_count: 0,
      unlocked_decorations: [],
      discovered_species: [],
      updated_at: nowIso(),
    },
  };
}

/**
 * Optional realistic sample dataset applied ONLY when user clicks the test button.
 */
function createSampleDemoState(today = getTodayLocal()) {
  const weekKeys = getCurrentWeekKeys(today);
  const pastWeekDays = weekKeys.filter((dk) => dk < today);
  const recentWeightKeys = getRecentDateKeys(12, today);

  const sampleWeights = [62.2, 62.1, 62.2, 61.9, 62.0, 61.8, 61.7, 61.8, 61.6, 61.5, 61.4, 61.8];
  const weightEntries = recentWeightKeys.map((dateKey, idx) => ({
    log_date: dateKey,
    weight_kg: sampleWeights[idx],
    is_cycle_bloat: idx >= recentWeightKeys.length - 2,
    created_at: nowIso(),
  }));

  const mealEntries = [
    {
      id: makeId('meal'),
      log_date: today,
      name: 'Kahvaltı — yoğurt, yulaf ve muz',
      calories: 360,
      protein_g: 17,
      fat_g: 8,
      carbs_g: 54,
      source: 'manual',
      created_at: nowIso(),
    },
    {
      id: makeId('meal'),
      log_date: today,
      name: 'Izgara tavuklu yeşillik kasesi',
      calories: 480,
      protein_g: 41,
      fat_g: 16,
      carbs_g: 40,
      source: 'manual',
      created_at: nowIso(),
    },
  ];

  const waterEntries = [
    { id: makeId('water'), log_date: today, amount_ml: 330, created_at: nowIso() },
    { id: makeId('water'), log_date: today, amount_ml: 500, created_at: nowIso() },
  ];

  const workoutEntries = [
    {
      id: makeId('workout'),
      log_date: today,
      name: 'Zumba / Dans',
      calories_burned: 250,
      duration_min: 45,
      created_at: nowIso(),
    },
  ];

  const dailyLogs = {
    [today]: {
      log_date: today,
      is_workout: true,
      workout_type: null,
      steps: 6000,
      updated_at: nowIso(),
    },
  };

  // Seed up to 2 past days in the CURRENT calendar week (Mon–Sun) so the weekly balance stays transparent
  pastWeekDays.slice(-2).forEach((dk, idx) => {
    mealEntries.push({
      id: makeId('meal'),
      log_date: dk,
      name: 'Günlük öğünler (örnek)',
      calories: idx === 0 ? 1520 : 1610,
      protein_g: 94,
      fat_g: 48,
      carbs_g: 170,
      source: 'manual',
      created_at: nowIso(),
    });
    waterEntries.push({
      id: makeId('water'),
      log_date: dk,
      amount_ml: idx === 0 ? 1900 : 2100,
      created_at: nowIso(),
    });
    dailyLogs[dk] = {
      log_date: dk,
      is_workout: idx === 1,
      workout_type: null,
      steps: idx === 0 ? 5200 : 7500,
      updated_at: nowIso(),
    };
    if (idx === 1) {
      workoutEntries.push({
        id: makeId('workout'),
        log_date: dk,
        name: 'Ağırlık',
        calories_burned: 180,
        duration_min: 45,
        created_at: nowIso(),
      });
    }
  });

  const favoriteMeals = [
    {
      id: makeId('fav'),
      name: 'Kahvaltı — yoğurt, yulaf ve muz',
      calories: 360,
      protein_g: 17,
      fat_g: 8,
      carbs_g: 54,
      created_at: nowIso(),
    },
    {
      id: makeId('fav'),
      name: 'Izgara tavuklu yeşillik kasesi',
      calories: 480,
      protein_g: 41,
      fat_g: 16,
      carbs_g: 40,
      created_at: nowIso(),
    },
  ];

  // Ensure yesterday also has a realistic sample meal for "Dünkü Öğünleri Kopyala" testing
  const yesterday = addDays(today, -1);
  if (!mealEntries.some((m) => m.log_date === yesterday)) {
    mealEntries.push({
      id: makeId('meal'),
      log_date: yesterday,
      name: 'Mercimek çorbası ve yoğurt',
      calories: 310,
      protein_g: 15,
      fat_g: 7,
      carbs_g: 44,
      source: 'manual',
      created_at: nowIso(),
    });
  }

  return {
    profile: { ...DEFAULT_PROFILE, updated_at: nowIso() },
    daily_logs: dailyLogs,
    meal_entries: mealEntries,
    water_entries: waterEntries,
    workout_entries: workoutEntries,
    weight_entries: weightEntries,
    favorite_meals: favoriteMeals,
    aquarium_state: {
      current_fish_species: 'clownfish',
      current_growth_stage: 1,
      fish_list: [
        { id: makeId('fish'), species: 'goldfish', raised_on: addDays(today, -6) },
        { id: makeId('fish'), species: 'blue_tang', raised_on: addDays(today, -2) },
      ],
      last_activity_date: today,
      total_fish_raised: 2,
      reset_count: 0,
      unlocked_decorations: [],
      discovered_species: ['goldfish', 'blue_tang'],
      updated_at: nowIso(),
    },
  };
}

function loadDemoState() {
  try {
    const raw = window.localStorage.getItem(DEMO_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && parsed.profile && parsed.aquarium_state) {
        return {
          ...parsed,
          profile: normalizeProfile(parsed.profile),
          daily_logs: parsed.daily_logs || {},
          meal_entries: Array.isArray(parsed.meal_entries) ? parsed.meal_entries : [],
          water_entries: Array.isArray(parsed.water_entries) ? parsed.water_entries : [],
          workout_entries: Array.isArray(parsed.workout_entries) ? parsed.workout_entries : [],
          weight_entries: Array.isArray(parsed.weight_entries)
            ? parsed.weight_entries.map((w) => ({ ...w, is_cycle_bloat: Boolean(w?.is_cycle_bloat) }))
            : [],
          favorite_meals: Array.isArray(parsed.favorite_meals) ? parsed.favorite_meals : [],
          aquarium_state: normalizeAquariumState(parsed.aquarium_state),
        };
      }
    }
  } catch {
    // Ignore storage read errors and initialize cleanly
  }
  const clean = createCleanDemoState();
  saveDemoState(clean);
  return clean;
}

function saveDemoState(state) {
  try {
    window.localStorage.setItem(DEMO_STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Ignore storage quota errors in restricted browsing contexts
  }
}

function getGrowthMetaKey(userId) {
  return `${GROWTH_META_PREFIX}${userId || 'demo'}`;
}

function loadGrowthMeta(userId, today = getTodayLocal()) {
  try {
    const raw = window.localStorage.getItem(getGrowthMetaKey(userId));
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && parsed.date === today) {
        return {
          date: today,
          grew_today: Boolean(parsed.grew_today),
          stage_before_today: Number.isFinite(Number(parsed.stage_before_today))
            ? Number(parsed.stage_before_today)
            : 0,
          graduated_today: Boolean(parsed.graduated_today),
          paused_by_overfeed: Boolean(parsed.paused_by_overfeed),
        };
      }
    }
  } catch {
    // Ignore storage errors
  }
  return {
    date: today,
    grew_today: false,
    stage_before_today: 0,
    graduated_today: false,
    paused_by_overfeed: false,
  };
}

function saveGrowthMeta(userId, meta) {
  try {
    window.localStorage.setItem(getGrowthMetaKey(userId), JSON.stringify(meta));
  } catch {
    // Ignore storage errors
  }
}

/**
 * Pure transition helper: apply one meal activity step to aquarium_state.
 */
export function computeNextAquariumOnMeal(
  currentState,
  today = getTodayLocal(),
  { trackMilestones = true } = {}
) {
  const base = normalizeAquariumState(currentState);
  const next = {
    current_fish_species: base.current_fish_species,
    current_growth_stage: base.current_growth_stage,
    fish_list: [...base.fish_list],
    last_activity_date: today,
    total_fish_raised: base.total_fish_raised,
    reset_count: base.reset_count,
    unlocked_decorations: [...base.unlocked_decorations],
    discovered_species: [...base.discovered_species],
    updated_at: nowIso(),
  };

  let graduatedSpecies = null;
  const incremented = next.current_growth_stage + 1;

  if (incremented >= STEPS_TO_ADULT) {
    graduatedSpecies = next.current_fish_species;
    next.fish_list = next.fish_list.filter((f) => f.species !== graduatedSpecies);
    next.fish_list.push({
      id: makeId('fish'),
      species: next.current_fish_species,
      raised_on: today,
    });
    if (next.fish_list.length > 7) {
      next.fish_list = next.fish_list.slice(-7);
    }
    next.total_fish_raised += 1;
    if (trackMilestones && !next.discovered_species.includes(graduatedSpecies)) {
      next.discovered_species.push(graduatedSpecies);
    }
    // 1. Prioritize species missing from the permanent collection (discovered_species)
    const missingFromCollection = FISH_SPECIES
      .map((s) => s.id)
      .filter((id) => id !== graduatedSpecies && !next.discovered_species.includes(id));
    if (missingFromCollection.length > 0) {
      const excludeCollected = new Set([
        graduatedSpecies,
        ...next.discovered_species,
        ...next.fish_list.map((f) => f.species),
      ]);
      next.current_fish_species = getRandomSpeciesId(excludeCollected, graduatedSpecies);
    } else {
      // 2. All 8 discovered: pick a species not currently swimming in fish_list
      const activeIds = new Set([graduatedSpecies, ...next.fish_list.map((f) => f.species)]);
      next.current_fish_species = getRandomSpeciesId(activeIds, graduatedSpecies);
    }
    next.current_growth_stage = 0;
  } else {
    next.current_growth_stage = incremented;
  }

  return { nextState: next, graduatedSpecies };
}

/**
 * Pure safety helper when logging a meal for a past calendar date (e.g., Dün).
 * Advances last_activity_date ONLY if activityDateKey is strictly newer than current last_activity_date.
 * Never pushes last_activity_date backward.
 */
export function computeNextAquariumOnPastMeal(currentState, activityDateKey) {
  const base = normalizeAquariumState(currentState);
  const existingDate = base.last_activity_date || '';
  if (!activityDateKey || (existingDate && activityDateKey <= existingDate)) {
    return { nextState: base, didUpdate: false };
  }
  return {
    nextState: {
      current_fish_species: base.current_fish_species,
      current_growth_stage: base.current_growth_stage,
      fish_list: [...base.fish_list],
      last_activity_date: activityDateKey,
      total_fish_raised: base.total_fish_raised,
      reset_count: base.reset_count,
      unlocked_decorations: [...base.unlocked_decorations],
      discovered_species: [...base.discovered_species],
      updated_at: nowIso(),
    },
    didUpdate: true,
  };
}

/**
 * Calculate dynamic step bonus calories above sedentary baseline.
 * Example with defaults (baseline=4000, kcal_per_1000_steps=40):
 *   4000 -> 0 kcal, 6000 -> 80 kcal, 10000 -> 240 kcal.
 */
export function computeStepBonusKcal(steps, profile) {
  const safeSteps = Math.min(MAX_STEPS_CAP, Math.max(0, Math.round(Number(steps) || 0)));
  const baseline = Math.max(0, Math.round(Number(profile?.step_baseline ?? DEFAULT_PROFILE.step_baseline)));
  const per1000 = Math.max(0, Number(profile?.kcal_per_1000_steps ?? DEFAULT_PROFILE.kcal_per_1000_steps));
  return Math.round((Math.max(0, safeSteps - baseline) / 1000) * per1000);
}

/**
 * Sum total calories burned across an array of workout_entries.
 */
export function computeActivityCalories(workoutEntries) {
  return Math.round(
    (workoutEntries || []).reduce(
      (sum, entry) => sum + Math.max(0, Number(entry?.calories_burned) || 0),
      0
    )
  );
}

/**
 * Full transparent daily target breakdown:
 *   effectiveTarget = calorie_target + step_bonus_kcal + totalActivityKcal
 */
export function computeDailyTargetBreakdown(profile, dailyLog, dayWorkouts = []) {
  const baseTarget = Math.max(0, Math.round(Number(profile?.calorie_target ?? DEFAULT_PROFILE.calorie_target)));
  const steps = Math.min(MAX_STEPS_CAP, Math.max(0, Math.round(Number(dailyLog?.steps || 0))));
  const stepBonus = computeStepBonusKcal(steps, profile);
  const activityKcal = computeActivityCalories(dayWorkouts);
  return {
    baseTarget,
    steps,
    stepBonus,
    activityKcal,
    totalTarget: baseTarget + stepBonus + activityKcal,
  };
}

export function computeEffectiveDailyTarget(profile, dailyLog, dayWorkouts = []) {
  return computeDailyTargetBreakdown(profile, dailyLog, dayWorkouts).totalTarget;
}

/**
 * Compute weekly balance using the CURRENT CALENDAR WEEK (Monday–Sunday, local time).
 * Counts ONLY days that actually have at least one meal entry!
 */
export function computeWeeklyBalance({
  profile,
  weekDailyLogs = [],
  weekMeals = [],
  weekWorkouts = [],
  today = getTodayLocal(),
}) {
  const weekKeys = getCurrentWeekKeys(today);
  const weekKeySet = new Set(weekKeys);

  const logByDate = new Map();
  (weekDailyLogs || []).forEach((log) => {
    if (log && log.log_date) logByDate.set(log.log_date, log);
  });

  const workoutsByDate = new Map();
  (weekWorkouts || []).forEach((w) => {
    if (!w || !w.log_date) return;
    if (!workoutsByDate.has(w.log_date)) workoutsByDate.set(w.log_date, []);
    workoutsByDate.get(w.log_date).push(w);
  });

  const mealCaloriesByDate = new Map();
  (weekMeals || []).forEach((m) => {
    if (!m || !m.log_date || !weekKeySet.has(m.log_date)) return;
    const prev = mealCaloriesByDate.get(m.log_date) || 0;
    mealCaloriesByDate.set(m.log_date, prev + (Number(m.calories) || 0));
  });

  const loggedDays = weekKeys.filter((dk) => mealCaloriesByDate.has(dk));
  const loggedDayCount = loggedDays.length;

  if (loggedDayCount === 0) {
    return {
      weekKeys,
      loggedDayCount: 0,
      weeklyTarget: 0,
      weeklyConsumed: 0,
      remaining: 0,
      over: 0,
      isOver: false,
      labelTr: 'Haftalık denge (0 gün kayıtlı): henüz öğün eklenmedi',
    };
  }

  let weeklyTarget = 0;
  let weeklyConsumed = 0;

  loggedDays.forEach((dk) => {
    weeklyTarget += computeEffectiveDailyTarget(
      profile,
      logByDate.get(dk),
      workoutsByDate.get(dk) || []
    );
    weeklyConsumed += Math.round(mealCaloriesByDate.get(dk) || 0);
  });

  const isOver = weeklyConsumed > weeklyTarget;
  const remaining = isOver ? 0 : weeklyTarget - weeklyConsumed;
  const over = isOver ? weeklyConsumed - weeklyTarget : 0;

  return {
    weekKeys,
    loggedDayCount,
    weeklyTarget,
    weeklyConsumed,
    remaining,
    over,
    isOver,
    labelTr: isOver
      ? `Haftalık denge (${loggedDayCount} gün kayıtlı): +${over.toLocaleString('tr-TR')} kcal aşıldı`
      : `Haftalık denge (${loggedDayCount} gün kayıtlı): ${remaining.toLocaleString('tr-TR')} kcal bütçe kaldı`,
  };
}

export class DataStore {
  constructor() {
    this.isDemo = !isSupabaseConfigured();
    this.userId = null;
    this.demoState = this.isDemo ? loadDemoState() : null;
  }

  setUserId(userId) {
    this.userId = userId;
  }

  clearDemoData() {
    if (!this.isDemo) return;
    this.demoState = createCleanDemoState();
    saveDemoState(this.demoState);
    saveGrowthMeta(this.userId, {
      date: getTodayLocal(),
      grew_today: false,
      stage_before_today: 0,
      graduated_today: false,
      paused_by_overfeed: false,
    });
  }

  applySampleDemoData() {
    if (!this.isDemo) return;
    this.demoState = createSampleDemoState();
    saveDemoState(this.demoState);
    saveGrowthMeta(this.userId, {
      date: getTodayLocal(),
      grew_today: true,
      stage_before_today: 0,
      graduated_today: false,
      paused_by_overfeed: false,
    });
  }

  getGrowthMeta(today = getTodayLocal()) {
    return loadGrowthMeta(this.userId, today);
  }

  async ensureProfileAndAquarium() {
    if (this.isDemo) {
      return {
        profile: normalizeProfile(this.demoState.profile),
        aquariumState: normalizeAquariumState(this.demoState.aquarium_state),
      };
    }

    const client = await getSupabaseClient();
    const today = getTodayLocal();

    let { data: profile, error: profErr } = await client
      .from('profiles')
      .select('*')
      .eq('user_id', this.userId)
      .maybeSingle();

    if (profErr) throw profErr;

    if (!profile) {
      const insertProfile = {
        user_id: this.userId,
        ...DEFAULT_PROFILE,
        updated_at: nowIso(),
      };
      const { data: upsertedProfile, error: upsertProfErr } = await client
        .from('profiles')
        .upsert(insertProfile, { onConflict: 'user_id' })
        .select('*')
        .single();
      if (upsertProfErr) throw upsertProfErr;
      profile = upsertedProfile;
    }

    let { data: aquariumState, error: aquaErr } = await client
      .from('aquarium_state')
      .select('*')
      .eq('user_id', this.userId)
      .maybeSingle();

    if (aquaErr) throw aquaErr;

    if (!aquariumState) {
      const insertAqua = {
        user_id: this.userId,
        current_fish_species: getRandomSpeciesId(),
        current_growth_stage: 0,
        fish_list: [],
        last_activity_date: today,
        total_fish_raised: 0,
        reset_count: 0,
        unlocked_decorations: [],
        discovered_species: [],
        updated_at: nowIso(),
      };
      const { data: upsertedAqua, error: upsertAquaErr } = await client
        .from('aquarium_state')
        .upsert(insertAqua, { onConflict: 'user_id' })
        .select('*')
        .single();
      if (upsertAquaErr) throw upsertAquaErr;
      aquariumState = upsertedAqua;
    }

    return {
      profile: normalizeProfile(profile),
      aquariumState: normalizeAquariumState(aquariumState),
    };
  }

  async loadDashboardData(today = getTodayLocal()) {
    const yesterday = addDays(today, -1);
    const weekKeys = getCurrentWeekKeys(today);
    const rollingStart = addDays(today, -6);
    const recentStart = addDays(today, -30);
    const fetchStart = weekKeys[0] < rollingStart ? weekKeys[0] : rollingStart;
    const fetchEnd = weekKeys[6] > today ? weekKeys[6] : today;
    const chartStart = addDays(today, -45);

    if (this.isDemo) {
      const state = this.demoState;
      const weekDailyLogs = Object.values(state.daily_logs || {}).filter(
        (d) => d && d.log_date >= fetchStart && d.log_date <= fetchEnd
      );
      const dailyLog = state.daily_logs[today] || {
        log_date: today,
        is_workout: false,
        workout_type: null,
        steps: 0,
      };
      const yesterdayDailyLog = state.daily_logs[yesterday] || {
        log_date: yesterday,
        is_workout: false,
        workout_type: null,
        steps: 0,
      };
      const todayMeals = state.meal_entries
        .filter((m) => m.log_date === today)
        .sort((a, b) => (a.created_at || '').localeCompare(b.created_at || ''))
        .map(normalizeMealEntry);
      const yesterdayMeals = state.meal_entries
        .filter((m) => m.log_date === yesterday)
        .sort((a, b) => (a.created_at || '').localeCompare(b.created_at || ''))
        .map(normalizeMealEntry);
      const weekMeals = state.meal_entries
        .filter((m) => m.log_date >= fetchStart && m.log_date <= fetchEnd)
        .map(normalizeMealEntry);
      const recentMeals = state.meal_entries
        .filter((m) => m.log_date >= recentStart && m.log_date <= today)
        .sort((a, b) => (b.created_at || '').localeCompare(a.created_at || ''))
        .map(normalizeMealEntry);
      const todayWater = state.water_entries
        .filter((w) => w.log_date === today)
        .sort((a, b) => (a.created_at || '').localeCompare(b.created_at || ''));
      const weekWater = state.water_entries.filter(
        (w) => w.log_date >= fetchStart && w.log_date <= fetchEnd
      );
      const weekWorkouts = (state.workout_entries || [])
        .filter((w) => w.log_date >= fetchStart && w.log_date <= fetchEnd)
        .sort((a, b) => (a.created_at || '').localeCompare(b.created_at || ''));
      const todayWorkouts = weekWorkouts.filter((w) => w.log_date === today);
      const yesterdayWorkouts = weekWorkouts.filter((w) => w.log_date === yesterday);
      const weights = (state.weight_entries || [])
        .filter((w) => w.log_date >= chartStart && w.log_date <= today)
        .map((w) => ({ ...w, is_cycle_bloat: Boolean(w.is_cycle_bloat) }))
        .sort((a, b) => a.log_date.localeCompare(b.log_date));
      const favoriteMeals = [...(state.favorite_meals || [])].sort((a, b) =>
        (b.created_at || '').localeCompare(a.created_at || '')
      );

      const profile = normalizeProfile(state.profile);
      const milestoneStats = computeMilestoneStats(
        profile,
        Object.values(state.daily_logs || {}),
        state.water_entries || []
      );
      let aquariumState = normalizeAquariumState(state.aquarium_state);
      const unlockCheck = computeMilestoneUnlocks({
        aquariumState,
        maxDailySteps: milestoneStats.maxDailySteps,
        waterGoalDays: milestoneStats.waterGoalDays,
        validSpeciesIds: VALID_SPECIES_IDS,
      });
      if (unlockCheck.newDecorIds.length > 0 || unlockCheck.newSpeciesIds.length > 0) {
        aquariumState = {
          ...aquariumState,
          unlocked_decorations: unlockCheck.nextUnlockedDecorations,
          discovered_species: unlockCheck.nextDiscoveredSpecies,
          updated_at: nowIso(),
        };
        this.demoState.aquarium_state = aquariumState;
        saveDemoState(this.demoState);
      }

      return {
        profile,
        aquariumState,
        milestoneStats,
        dailyLog,
        yesterdayDailyLog,
        weekDailyLogs,
        todayMeals,
        yesterdayMeals,
        weekMeals,
        recentMeals,
        todayWater,
        weekWater,
        todayWorkouts,
        yesterdayWorkouts,
        weekWorkouts,
        weights,
        favoriteMeals,
        growthMeta: this.getGrowthMeta(today),
      };
    }

    const client = await getSupabaseClient();
    const { profile, aquariumState } = await this.ensureProfileAndAquarium();

    const [
      weekDailyRes,
      weekMealsRes,
      recentMealsRes,
      weekWaterRes,
      weekWorkoutsRes,
      weightsRes,
      favoritesRes,
      allStepsRes,
      allWaterRes,
    ] = await Promise.all([
      client
        .from('daily_logs')
        .select('*')
        .eq('user_id', this.userId)
        .gte('log_date', fetchStart)
        .lte('log_date', fetchEnd),
      client
        .from('meal_entries')
        .select('*')
        .eq('user_id', this.userId)
        .gte('log_date', fetchStart)
        .lte('log_date', fetchEnd)
        .order('created_at', { ascending: true }),
      client
        .from('meal_entries')
        .select('*')
        .eq('user_id', this.userId)
        .gte('log_date', recentStart)
        .lte('log_date', today)
        .order('created_at', { ascending: false })
        .limit(60),
      client
        .from('water_entries')
        .select('*')
        .eq('user_id', this.userId)
        .gte('log_date', fetchStart)
        .lte('log_date', fetchEnd)
        .order('created_at', { ascending: true }),
      client
        .from('workout_entries')
        .select('*')
        .eq('user_id', this.userId)
        .gte('log_date', fetchStart)
        .lte('log_date', fetchEnd)
        .order('created_at', { ascending: true }),
      client
        .from('weight_entries')
        .select('*')
        .eq('user_id', this.userId)
        .gte('log_date', chartStart)
        .lte('log_date', today)
        .order('log_date', { ascending: true }),
      client
        .from('favorite_meals')
        .select('*')
        .eq('user_id', this.userId)
        .order('created_at', { ascending: false }),
      client
        .from('daily_logs')
        .select('log_date, steps')
        .eq('user_id', this.userId),
      client
        .from('water_entries')
        .select('log_date, amount_ml')
        .eq('user_id', this.userId),
    ]);

    if (weekDailyRes.error) throw weekDailyRes.error;
    if (weekMealsRes.error) throw weekMealsRes.error;
    if (weekWaterRes.error) throw weekWaterRes.error;
    if (weightsRes.error) throw weightsRes.error;

    const weekDailyLogs = weekDailyRes.data || [];
    const weekMeals = (weekMealsRes.data || []).map(normalizeMealEntry);
    const recentMeals = recentMealsRes.error
      ? weekMeals
      : (recentMealsRes.data || []).map(normalizeMealEntry);
    const weekWater = weekWaterRes.data || [];
    // If optional new tables haven't been created in Supabase yet, degrade gracefully to []
    const weekWorkouts = weekWorkoutsRes.error ? [] : (weekWorkoutsRes.data || []);
    const favoriteMeals = favoritesRes.error ? [] : (favoritesRes.data || []);
    const weights = (weightsRes.data || []).map((w) => ({
      ...w,
      is_cycle_bloat: Boolean(w.is_cycle_bloat),
    }));

    const milestoneStats = computeMilestoneStats(
      profile,
      allStepsRes.error ? weekDailyLogs : (allStepsRes.data || []),
      allWaterRes.error ? weekWater : (allWaterRes.data || [])
    );
    let nextAquariumState = normalizeAquariumState(aquariumState);
    const unlockCheck = computeMilestoneUnlocks({
      aquariumState: nextAquariumState,
      maxDailySteps: milestoneStats.maxDailySteps,
      waterGoalDays: milestoneStats.waterGoalDays,
      validSpeciesIds: VALID_SPECIES_IDS,
    });
    if (unlockCheck.newDecorIds.length > 0 || unlockCheck.newSpeciesIds.length > 0) {
      try {
        nextAquariumState = await this.persistAquariumState({
          ...nextAquariumState,
          unlocked_decorations: unlockCheck.nextUnlockedDecorations,
          discovered_species: unlockCheck.nextDiscoveredSpecies,
          updated_at: nowIso(),
        });
      } catch {
        // Keep in-memory state if migration columns aren't deployed yet
        nextAquariumState = {
          ...nextAquariumState,
          unlocked_decorations: unlockCheck.nextUnlockedDecorations,
          discovered_species: unlockCheck.nextDiscoveredSpecies,
        };
      }
    }

    const dailyLog = weekDailyLogs.find((d) => d.log_date === today) || {
      log_date: today,
      is_workout: false,
      workout_type: null,
      steps: 0,
    };
    const yesterdayDailyLog = weekDailyLogs.find((d) => d.log_date === yesterday) || {
      log_date: yesterday,
      is_workout: false,
      workout_type: null,
      steps: 0,
    };

    return {
      profile,
      aquariumState: nextAquariumState,
      milestoneStats,
      dailyLog,
      yesterdayDailyLog,
      weekDailyLogs,
      todayMeals: weekMeals.filter((m) => m.log_date === today),
      yesterdayMeals: weekMeals.filter((m) => m.log_date === yesterday),
      weekMeals,
      recentMeals,
      todayWater: weekWater.filter((w) => w.log_date === today),
      weekWater,
      todayWorkouts: weekWorkouts.filter((w) => w.log_date === today),
      yesterdayWorkouts: weekWorkouts.filter((w) => w.log_date === yesterday),
      weekWorkouts,
      weights,
      favoriteMeals,
      growthMeta: this.getGrowthMeta(today),
    };
  }

  async persistAquariumState(nextState) {
    const normalized = normalizeAquariumState(nextState);
    if (this.isDemo) {
      this.demoState.aquarium_state = normalized;
      saveDemoState(this.demoState);
      return normalized;
    }

    const client = await getSupabaseClient();
    const { data, error } = await client
      .from('aquarium_state')
      .upsert(
        {
          user_id: this.userId,
          ...normalized,
        },
        { onConflict: 'user_id' }
      )
      .select('*')
      .single();
    if (error) throw error;
    return normalizeAquariumState(data);
  }

  async reconcileTodayGrowth({
    currentAquariumState,
    todayCalories,
    dailyTarget,
    triggerGrowth = false,
    hasMealsToday = true,
  }) {
    const today = getTodayLocal();
    const over = Math.round(todayCalories - dailyTarget);
    const meta = this.getGrowthMeta(today);

    const normalizedCurrent = normalizeAquariumState(currentAquariumState);
    const baseState = {
      current_fish_species: normalizedCurrent.current_fish_species,
      current_growth_stage: normalizedCurrent.current_growth_stage,
      fish_list: [...normalizedCurrent.fish_list],
      last_activity_date: today,
      total_fish_raised: normalizedCurrent.total_fish_raised,
      reset_count: normalizedCurrent.reset_count,
      unlocked_decorations: [...normalizedCurrent.unlocked_decorations],
      discovered_species: [...normalizedCurrent.discovered_species],
      updated_at: nowIso(),
    };

    let nextState = baseState;
    let graduatedSpecies = null;
    let growthOutcome = 'unchanged';

    if (over > OVERFEED_GROWTH_TOLERANCE) {
      if (meta.grew_today && !meta.graduated_today && baseState.current_growth_stage > meta.stage_before_today) {
        nextState = {
          ...baseState,
          current_growth_stage: Math.max(0, meta.stage_before_today),
        };
        saveGrowthMeta(this.userId, {
          ...meta,
          grew_today: false,
          paused_by_overfeed: true,
        });
        growthOutcome = 'rolled_back';
      } else {
        saveGrowthMeta(this.userId, {
          ...meta,
          paused_by_overfeed: true,
        });
        growthOutcome = 'paused_overfeed';
      }
      const savedAqua = await this.persistAquariumState(nextState);
      return { aquariumState: savedAqua, graduatedSpecies: null, growthOutcome, over };
    }

    if (triggerGrowth) {
      if (!meta.grew_today) {
        const prevStage = baseState.current_growth_stage;
        const transition = computeNextAquariumOnMeal(baseState, today);
        nextState = transition.nextState;
        graduatedSpecies = transition.graduatedSpecies;
        saveGrowthMeta(this.userId, {
          date: today,
          grew_today: true,
          stage_before_today: prevStage,
          graduated_today: Boolean(graduatedSpecies),
          paused_by_overfeed: false,
        });
        growthOutcome = graduatedSpecies ? 'graduated' : 'advanced';
      } else {
        if (meta.paused_by_overfeed) {
          saveGrowthMeta(this.userId, { ...meta, paused_by_overfeed: false });
        }
        growthOutcome = 'already_grew';
      }
      const savedAqua = await this.persistAquariumState(nextState);
      return { aquariumState: savedAqua, graduatedSpecies, growthOutcome, over };
    }

    if (meta.paused_by_overfeed && hasMealsToday && !meta.grew_today) {
      const prevStage = baseState.current_growth_stage;
      const transition = computeNextAquariumOnMeal(baseState, today);
      nextState = transition.nextState;
      graduatedSpecies = transition.graduatedSpecies;
      saveGrowthMeta(this.userId, {
        date: today,
        grew_today: true,
        stage_before_today: prevStage,
        graduated_today: Boolean(graduatedSpecies),
        paused_by_overfeed: false,
      });
      growthOutcome = graduatedSpecies ? 'graduated' : 'restored';
      const savedAqua = await this.persistAquariumState(nextState);
      return { aquariumState: savedAqua, graduatedSpecies, growthOutcome, over };
    }

    return { aquariumState: currentAquariumState, graduatedSpecies: null, growthOutcome, over };
  }

  async addMeal(
    {
      name,
      calories,
      protein_g = 0,
      fat_g = 0,
      carbs_g = 0,
      source = 'manual',
      log_date = null,
      items = [],
      note = null,
      created_at = null,
    },
    { currentAquariumState, currentTodayCalories = 0, dailyTarget = 1500 }
  ) {
    const today = getTodayLocal();
    const targetDate = log_date || today;
    const cleanItems = sanitizeMealItems(items);
    const trimmedNote = typeof note === 'string' ? note.trim().slice(0, 240) : '';
    const cleanNote = trimmedNote.length > 0 ? trimmedNote : null;
    const baseEntry = {
      log_date: targetDate,
      name: (name || '').trim() || 'Öğün',
      calories: Math.max(0, Math.round(Number(calories) || 0)),
      protein_g: round1(protein_g),
      fat_g: round1(fat_g),
      carbs_g: round1(carbs_g),
      source: source === 'ai' ? 'ai' : 'manual',
    };
    const timestamp = created_at || nowIso();

    let insertedId = null;
    if (this.isDemo) {
      insertedId = makeId('meal');
      this.demoState.meal_entries.push({
        id: insertedId,
        ...baseEntry,
        items: cleanItems,
        note: cleanNote,
        created_at: timestamp,
      });
      saveDemoState(this.demoState);
    } else {
      const client = await getSupabaseClient();
      let { data: inserted, error: mealErr } = await client
        .from('meal_entries')
        .insert({
          user_id: this.userId,
          ...baseEntry,
          items: cleanItems,
          note: cleanNote,
          created_at: timestamp,
        })
        .select('id')
        .single();
      if (mealErr && isMissingMealDetailColumnError(mealErr)) {
        const retry = await client
          .from('meal_entries')
          .insert({
            user_id: this.userId,
            ...baseEntry,
            created_at: timestamp,
          })
          .select('id')
          .single();
        inserted = retry.data;
        mealErr = retry.error;
      }
      if (mealErr) throw mealErr;
      insertedId = inserted?.id || null;
    }

    // Past-date logging safety rule: only move last_activity_date forward, never backward,
    // and never trigger/rollback today's growth step or overfeed state.
    if (targetDate < today) {
      const { nextState, didUpdate } = computeNextAquariumOnPastMeal(currentAquariumState, targetDate);
      const savedAqua = didUpdate ? await this.persistAquariumState(nextState) : currentAquariumState;
      return {
        aquariumState: savedAqua,
        graduatedSpecies: null,
        growthOutcome: 'past_date',
        over: 0,
        mealId: insertedId,
        logDate: targetDate,
      };
    }

    const nextTodayCalories = currentTodayCalories + baseEntry.calories;
    const recon = await this.reconcileTodayGrowth({
      currentAquariumState,
      todayCalories: nextTodayCalories,
      dailyTarget,
      triggerGrowth: true,
      hasMealsToday: true,
    });
    return { ...recon, mealId: insertedId, logDate: targetDate };
  }

  async updateMeal(mealId, { name, calories, protein_g, fat_g, carbs_g, items, note }) {
    const patch = {};
    if (name !== undefined) patch.name = String(name || '').trim() || 'Öğün';
    if (calories !== undefined) patch.calories = Math.max(0, Math.round(Number(calories) || 0));
    if (protein_g !== undefined) patch.protein_g = round1(protein_g);
    if (fat_g !== undefined) patch.fat_g = round1(fat_g);
    if (carbs_g !== undefined) patch.carbs_g = round1(carbs_g);

    const detailPatch = {};
    if (items !== undefined) detailPatch.items = sanitizeMealItems(items);
    if (note !== undefined) {
      const trimmedNote = typeof note === 'string' ? note.trim().slice(0, 240) : '';
      detailPatch.note = trimmedNote.length > 0 ? trimmedNote : null;
    }

    if (this.isDemo) {
      const idx = this.demoState.meal_entries.findIndex((m) => m.id === mealId);
      if (idx === -1) return null;
      const updated = {
        ...this.demoState.meal_entries[idx],
        ...patch,
        ...detailPatch,
      };
      this.demoState.meal_entries[idx] = updated;
      saveDemoState(this.demoState);
      return normalizeMealEntry(updated);
    }

    const client = await getSupabaseClient();
    const fullPatch = { ...patch, ...detailPatch };
    let { data, error } = await client
      .from('meal_entries')
      .update(fullPatch)
      .eq('id', mealId)
      .eq('user_id', this.userId)
      .select('*')
      .single();
    if (error && isMissingMealDetailColumnError(error)) {
      const retry = await client
        .from('meal_entries')
        .update(patch)
        .eq('id', mealId)
        .eq('user_id', this.userId)
        .select('*')
        .single();
      data = retry.data;
      error = retry.error;
    }
    if (error) throw error;
    return normalizeMealEntry(data);
  }

  async copyMealsToDate(
    sourceMeals = [],
    targetDate = getTodayLocal(),
    { currentAquariumState, currentTodayCalories = 0, dailyTarget = 1500 } = {}
  ) {
    if (!Array.isArray(sourceMeals) || sourceMeals.length === 0) {
      return { copiedCount: 0, mealIds: [], aquariumState: currentAquariumState, growthOutcome: 'unchanged' };
    }
    const today = getTodayLocal();
    const baseTime = Date.now();
    const baseRows = sourceMeals.map((m, idx) => ({
      log_date: targetDate,
      name: (m?.name || '').trim() || 'Öğün',
      calories: Math.max(0, Math.round(Number(m?.calories) || 0)),
      protein_g: round1(m?.protein_g),
      fat_g: round1(m?.fat_g),
      carbs_g: round1(m?.carbs_g),
      source: m?.source === 'ai' ? 'ai' : 'manual',
      created_at: new Date(baseTime + idx).toISOString(),
    }));
    const fullRows = sourceMeals.map((m, idx) => {
      const trimmedNote = typeof m?.note === 'string' ? m.note.trim().slice(0, 240) : '';
      return {
        ...baseRows[idx],
        items: sanitizeMealItems(m?.items),
        note: trimmedNote.length > 0 ? trimmedNote : null,
      };
    });

    let mealIds = [];
    if (this.isDemo) {
      const inserted = fullRows.map((row) => ({ id: makeId('meal'), ...row }));
      this.demoState.meal_entries.push(...inserted);
      saveDemoState(this.demoState);
      mealIds = inserted.map((r) => r.id);
    } else {
      const client = await getSupabaseClient();
      let { data, error } = await client
        .from('meal_entries')
        .insert(fullRows.map((row) => ({ user_id: this.userId, ...row })))
        .select('id');
      if (error && isMissingMealDetailColumnError(error)) {
        const retry = await client
          .from('meal_entries')
          .insert(baseRows.map((row) => ({ user_id: this.userId, ...row })))
          .select('id');
        data = retry.data;
        error = retry.error;
      }
      if (error) throw error;
      mealIds = (data || []).map((r) => r.id);
    }

    const addedKcal = baseRows.reduce((sum, row) => sum + row.calories, 0);
    if (targetDate < today) {
      const { nextState, didUpdate } = computeNextAquariumOnPastMeal(currentAquariumState, targetDate);
      const savedAqua = didUpdate ? await this.persistAquariumState(nextState) : currentAquariumState;
      return {
        copiedCount: baseRows.length,
        mealIds,
        aquariumState: savedAqua,
        graduatedSpecies: null,
        growthOutcome: 'past_date',
        over: 0,
      };
    }

    const recon = await this.reconcileTodayGrowth({
      currentAquariumState,
      todayCalories: currentTodayCalories + addedKcal,
      dailyTarget,
      triggerGrowth: true,
      hasMealsToday: true,
    });
    return { copiedCount: baseRows.length, mealIds, ...recon };
  }

  async addFavoriteMeal({ name, calories, protein_g = 0, fat_g = 0, carbs_g = 0 }) {
    const clean = {
      name: (name || '').trim() || 'Öğün',
      calories: Math.max(0, Math.round(Number(calories) || 0)),
      protein_g: Math.max(0, Math.round((Number(protein_g) || 0) * 10) / 10),
      fat_g: Math.max(0, Math.round((Number(fat_g) || 0) * 10) / 10),
      carbs_g: Math.max(0, Math.round((Number(carbs_g) || 0) * 10) / 10),
      created_at: nowIso(),
    };

    if (this.isDemo) {
      if (!Array.isArray(this.demoState.favorite_meals)) {
        this.demoState.favorite_meals = [];
      }
      const existing = this.demoState.favorite_meals.find(
        (f) =>
          (f.name || '').trim().toLocaleLowerCase('tr-TR') === clean.name.toLocaleLowerCase('tr-TR') &&
          Math.round(Number(f.calories) || 0) === clean.calories
      );
      if (existing) return existing;
      const saved = { id: makeId('fav'), ...clean };
      this.demoState.favorite_meals.push(saved);
      saveDemoState(this.demoState);
      return saved;
    }

    const client = await getSupabaseClient();
    const { data, error } = await client
      .from('favorite_meals')
      .insert({ user_id: this.userId, ...clean })
      .select('*')
      .single();
    if (error) throw error;
    return data;
  }

  async removeFavoriteMeal(favId) {
    if (this.isDemo) {
      this.demoState.favorite_meals = (this.demoState.favorite_meals || []).filter(
        (f) => f.id !== favId
      );
      saveDemoState(this.demoState);
      return;
    }

    const client = await getSupabaseClient();
    const { error } = await client
      .from('favorite_meals')
      .delete()
      .eq('id', favId)
      .eq('user_id', this.userId);
    if (error) throw error;
  }

  async advanceDemoAquariumStep(currentAquariumState) {
    const today = getTodayLocal();
    // Simulation preview is strictly visual — never mutates persisted milestones or localStorage
    const { nextState, graduatedSpecies } = computeNextAquariumOnMeal(currentAquariumState, today, {
      trackMilestones: false,
    });
    return { aquariumState: nextState, graduatedSpecies };
  }

  async deleteMeal(mealId) {
    if (this.isDemo) {
      this.demoState.meal_entries = this.demoState.meal_entries.filter((m) => m.id !== mealId);
      saveDemoState(this.demoState);
      return;
    }

    const client = await getSupabaseClient();
    const { error } = await client
      .from('meal_entries')
      .delete()
      .eq('id', mealId)
      .eq('user_id', this.userId);
    if (error) throw error;
  }

  async addWorkoutEntry({ name, calories_burned, duration_min = null, log_date = null }) {
    const targetDate = log_date || getTodayLocal();
    const cleanDuration =
      duration_min !== null && duration_min !== '' && Number(duration_min) > 0
        ? Math.round(Number(duration_min))
        : null;
    const entry = {
      log_date: targetDate,
      name: (name || '').trim() || 'Aktivite',
      calories_burned: Math.max(1, Math.round(Number(calories_burned) || 0)),
      duration_min: cleanDuration,
      created_at: nowIso(),
    };

    if (this.isDemo) {
      const saved = { id: makeId('workout'), ...entry };
      this.demoState.workout_entries.push(saved);
      saveDemoState(this.demoState);
      return saved;
    }

    const client = await getSupabaseClient();
    const { data, error } = await client
      .from('workout_entries')
      .insert({
        user_id: this.userId,
        ...entry,
      })
      .select('*')
      .single();
    if (error) throw error;
    return data;
  }

  async deleteWorkoutEntry(entryId) {
    if (this.isDemo) {
      this.demoState.workout_entries = (this.demoState.workout_entries || []).filter(
        (w) => w.id !== entryId
      );
      saveDemoState(this.demoState);
      return;
    }

    const client = await getSupabaseClient();
    const { error } = await client
      .from('workout_entries')
      .delete()
      .eq('id', entryId)
      .eq('user_id', this.userId);
    if (error) throw error;
  }

  async addWater(amountMl, logDate = null) {
    const targetDate = logDate || getTodayLocal();
    const cleanAmount = Math.max(1, Math.round(Number(amountMl) || 0));

    if (this.isDemo) {
      const row = {
        id: makeId('water'),
        log_date: targetDate,
        amount_ml: cleanAmount,
        created_at: nowIso(),
      };
      this.demoState.water_entries.push(row);
      saveDemoState(this.demoState);
      return row;
    }

    const client = await getSupabaseClient();
    const { data, error } = await client
      .from('water_entries')
      .insert({
        user_id: this.userId,
        log_date: targetDate,
        amount_ml: cleanAmount,
        created_at: nowIso(),
      })
      .select('*')
      .single();
    if (error) throw error;
    return data;
  }

  /**
   * Subtract up to amountMl from a specific date's water_entries (newest-first).
   * Respects PostgreSQL CHECK (amount_ml > 0): deletes consumed rows and updates
   * only the partially consumed row. Leaves zero negative or orphan rows.
   */
  async subtractWaterForDate(dateKey, amountMl = 200) {
    const targetDate = dateKey || getTodayLocal();
    const toRemove = Math.max(0, Math.round(Number(amountMl) || 0));
    if (toRemove === 0) {
      return { removedMl: 0 };
    }

    if (this.isDemo) {
      const rows = (this.demoState.water_entries || [])
        .filter((w) => w.log_date === targetDate)
        .sort((a, b) => (b.created_at || '').localeCompare(a.created_at || ''));

      let remaining = toRemove;
      const idsToDelete = new Set();
      const updates = new Map();

      for (const row of rows) {
        if (remaining <= 0) break;
        const rowAmount = Math.max(0, Math.round(Number(row.amount_ml) || 0));
        if (rowAmount <= remaining) {
          idsToDelete.add(row.id);
          remaining -= rowAmount;
        } else {
          updates.set(row.id, rowAmount - remaining);
          remaining = 0;
        }
      }

      this.demoState.water_entries = (this.demoState.water_entries || [])
        .filter((w) => !idsToDelete.has(w.id))
        .map((w) => (updates.has(w.id) ? { ...w, amount_ml: updates.get(w.id) } : w));
      saveDemoState(this.demoState);
      return { removedMl: toRemove - remaining };
    }

    const client = await getSupabaseClient();
    const { data: rows, error: fetchErr } = await client
      .from('water_entries')
      .select('id, amount_ml, created_at')
      .eq('user_id', this.userId)
      .eq('log_date', targetDate)
      .order('created_at', { ascending: false });
    if (fetchErr) throw fetchErr;

    let remaining = toRemove;
    const idsToDelete = [];
    let partialUpdate = null;

    for (const row of rows || []) {
      if (remaining <= 0) break;
      const rowAmount = Math.max(0, Math.round(Number(row.amount_ml) || 0));
      if (rowAmount <= remaining) {
        idsToDelete.push(row.id);
        remaining -= rowAmount;
      } else {
        partialUpdate = { id: row.id, amount_ml: rowAmount - remaining };
        remaining = 0;
      }
    }

    if (idsToDelete.length > 0) {
      const { error: delErr } = await client
        .from('water_entries')
        .delete()
        .eq('user_id', this.userId)
        .in('id', idsToDelete);
      if (delErr) throw delErr;
    }

    if (partialUpdate) {
      const { error: updErr } = await client
        .from('water_entries')
        .update({ amount_ml: partialUpdate.amount_ml })
        .eq('id', partialUpdate.id)
        .eq('user_id', this.userId);
      if (updErr) throw updErr;
    }

    return { removedMl: toRemove - remaining };
  }

  /**
   * Set exact daily water total (ml) safely without double-counting or negative rows.
   */
  async setWaterTotalForDate(dateKey, targetMl) {
    const targetDate = dateKey || getTodayLocal();
    const cleanTarget = Math.max(0, Math.round(Number(targetMl) || 0));

    if (this.isDemo) {
      const currentRows = (this.demoState.water_entries || []).filter(
        (w) => w.log_date === targetDate
      );
      const currentTotal = currentRows.reduce(
        (sum, r) => sum + Math.max(0, Math.round(Number(r.amount_ml) || 0)),
        0
      );
      if (cleanTarget === 0) {
        this.demoState.water_entries = (this.demoState.water_entries || []).filter(
          (w) => w.log_date !== targetDate
        );
        saveDemoState(this.demoState);
        return 0;
      }
      const delta = cleanTarget - currentTotal;
      if (delta > 0) {
        await this.addWater(delta, targetDate);
      } else if (delta < 0) {
        await this.subtractWaterForDate(targetDate, Math.abs(delta));
      }
      return cleanTarget;
    }

    const client = await getSupabaseClient();
    const { data: rows, error: fetchErr } = await client
      .from('water_entries')
      .select('id, amount_ml')
      .eq('user_id', this.userId)
      .eq('log_date', targetDate);
    if (fetchErr) throw fetchErr;

    if (cleanTarget === 0) {
      if ((rows || []).length > 0) {
        const { error: delErr } = await client
          .from('water_entries')
          .delete()
          .eq('user_id', this.userId)
          .eq('log_date', targetDate);
        if (delErr) throw delErr;
      }
      return 0;
    }

    const currentTotal = (rows || []).reduce(
      (sum, r) => sum + Math.max(0, Math.round(Number(r.amount_ml) || 0)),
      0
    );
    const delta = cleanTarget - currentTotal;
    if (delta > 0) {
      await this.addWater(delta, targetDate);
    } else if (delta < 0) {
      await this.subtractWaterForDate(targetDate, Math.abs(delta));
    }
    return cleanTarget;
  }

  /**
   * Load full data for a single calendar date (used by History detail view for any date).
   */
  async loadDayData(dateKey) {
    const targetDate = dateKey || getTodayLocal();
    if (this.isDemo) {
      const state = this.demoState;
      const dailyLog = state.daily_logs?.[targetDate] || {
        log_date: targetDate,
        is_workout: false,
        workout_type: null,
        steps: 0,
      };
      const meals = (state.meal_entries || [])
        .filter((m) => m.log_date === targetDate)
        .sort((a, b) => (a.created_at || '').localeCompare(b.created_at || ''))
        .map(normalizeMealEntry);
      const waterEntries = (state.water_entries || [])
        .filter((w) => w.log_date === targetDate)
        .sort((a, b) => (a.created_at || '').localeCompare(b.created_at || ''));
      const totalWaterMl = waterEntries.reduce(
        (sum, r) => sum + Math.max(0, Math.round(Number(r.amount_ml) || 0)),
        0
      );
      const workouts = (state.workout_entries || [])
        .filter((w) => w.log_date === targetDate)
        .sort((a, b) => (a.created_at || '').localeCompare(b.created_at || ''));
      const weightRow = (state.weight_entries || []).find((w) => w.log_date === targetDate) || null;
      return {
        log_date: targetDate,
        dailyLog,
        meals,
        waterEntries,
        totalWaterMl,
        workouts,
        weight: weightRow ? { ...weightRow, is_cycle_bloat: Boolean(weightRow.is_cycle_bloat) } : null,
      };
    }

    const client = await getSupabaseClient();
    const [dailyRes, mealsRes, waterRes, workoutsRes, weightRes] = await Promise.all([
      client
        .from('daily_logs')
        .select('*')
        .eq('user_id', this.userId)
        .eq('log_date', targetDate)
        .maybeSingle(),
      client
        .from('meal_entries')
        .select('*')
        .eq('user_id', this.userId)
        .eq('log_date', targetDate)
        .order('created_at', { ascending: true }),
      client
        .from('water_entries')
        .select('*')
        .eq('user_id', this.userId)
        .eq('log_date', targetDate)
        .order('created_at', { ascending: true }),
      client
        .from('workout_entries')
        .select('*')
        .eq('user_id', this.userId)
        .eq('log_date', targetDate)
        .order('created_at', { ascending: true }),
      client
        .from('weight_entries')
        .select('*')
        .eq('user_id', this.userId)
        .eq('log_date', targetDate)
        .maybeSingle(),
    ]);

    if (dailyRes.error) throw dailyRes.error;
    if (mealsRes.error) throw mealsRes.error;
    if (waterRes.error) throw waterRes.error;
    if (weightRes.error) throw weightRes.error;

    const waterEntries = waterRes.data || [];
    const totalWaterMl = waterEntries.reduce(
      (sum, r) => sum + Math.max(0, Math.round(Number(r.amount_ml) || 0)),
      0
    );

    return {
      log_date: targetDate,
      dailyLog: dailyRes.data || {
        log_date: targetDate,
        is_workout: false,
        workout_type: null,
        steps: 0,
      },
      meals: (mealsRes.data || []).map(normalizeMealEntry),
      waterEntries,
      totalWaterMl,
      workouts: workoutsRes.error ? [] : (workoutsRes.data || []),
      weight: weightRes.data
        ? { ...weightRes.data, is_cycle_bloat: Boolean(weightRes.data.is_cycle_bloat) }
        : null,
    };
  }

  async deleteWeight(dateKey) {
    const targetDate = dateKey || getTodayLocal();
    if (this.isDemo) {
      this.demoState.weight_entries = (this.demoState.weight_entries || []).filter(
        (w) => w.log_date !== targetDate
      );
      saveDemoState(this.demoState);
      return;
    }

    const client = await getSupabaseClient();
    const { error } = await client
      .from('weight_entries')
      .delete()
      .eq('user_id', this.userId)
      .eq('log_date', targetDate);
    if (error) throw error;
  }

  async undoLastWater() {
    const today = getTodayLocal();
    if (this.isDemo) {
      const todayRows = this.demoState.water_entries
        .filter((w) => w.log_date === today)
        .sort((a, b) => (a.created_at || '').localeCompare(b.created_at || ''));
      const latest = todayRows[todayRows.length - 1];
      if (!latest) return null;
      this.demoState.water_entries = this.demoState.water_entries.filter((w) => w.id !== latest.id);
      saveDemoState(this.demoState);
      return latest;
    }

    const client = await getSupabaseClient();
    const { data: latest, error: fetchErr } = await client
      .from('water_entries')
      .select('*')
      .eq('user_id', this.userId)
      .eq('log_date', today)
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle();

    if (fetchErr) throw fetchErr;
    if (!latest) return null;

    const { error: delErr } = await client
      .from('water_entries')
      .delete()
      .eq('id', latest.id)
      .eq('user_id', this.userId);
    if (delErr) throw delErr;
    return latest;
  }

  async upsertDailyLog({ is_workout, workout_type = null, steps, log_date = null }) {
    const targetDate = log_date || getTodayLocal();
    const cleanSteps = Math.min(MAX_STEPS_CAP, Math.max(0, Math.round(Number(steps) || 0)));
    const row = {
      log_date: targetDate,
      is_workout: Boolean(is_workout),
      workout_type,
      steps: cleanSteps,
      updated_at: nowIso(),
    };

    if (this.isDemo) {
      this.demoState.daily_logs[targetDate] = row;
      saveDemoState(this.demoState);
      return row;
    }

    const client = await getSupabaseClient();
    const { data, error } = await client
      .from('daily_logs')
      .upsert(
        {
          user_id: this.userId,
          ...row,
        },
        { onConflict: 'user_id,log_date' }
      )
      .select('*')
      .single();
    if (error) throw error;
    return data;
  }

  async upsertWeight(weightKg, { log_date = null, is_cycle_bloat = false } = {}) {
    const targetDate = log_date || getTodayLocal();
    const cleanWeight = Math.round(Number(weightKg) * 10) / 10;
    const cleanCycleFlag = Boolean(is_cycle_bloat);

    if (this.isDemo) {
      const idx = this.demoState.weight_entries.findIndex((w) => w.log_date === targetDate);
      const record = {
        log_date: targetDate,
        weight_kg: cleanWeight,
        is_cycle_bloat: cleanCycleFlag,
        created_at: nowIso(),
      };
      if (idx >= 0) {
        this.demoState.weight_entries[idx] = record;
      } else {
        this.demoState.weight_entries.push(record);
      }
      saveDemoState(this.demoState);
      return record;
    }

    const client = await getSupabaseClient();
    const { data, error } = await client
      .from('weight_entries')
      .upsert(
        {
          user_id: this.userId,
          log_date: targetDate,
          weight_kg: cleanWeight,
          is_cycle_bloat: cleanCycleFlag,
          created_at: nowIso(),
        },
        { onConflict: 'user_id,log_date' }
      )
      .select('*')
      .single();
    if (error) throw error;
    return { ...data, is_cycle_bloat: Boolean(data?.is_cycle_bloat) };
  }

  async saveProfile(profileFields) {
    const clean = {
      display_name: (profileFields.display_name || 'Ayça').trim() || 'Ayça',
      calorie_target: Math.max(800, Math.round(Number(profileFields.calorie_target) || 1500)),
      protein_target_g: Math.max(20, Math.round(Number(profileFields.protein_target_g) || 100)),
      fat_target_g: Math.max(15, Math.round(Number(profileFields.fat_target_g) || 50)),
      water_target_ml: Math.max(500, Math.round(Number(profileFields.water_target_ml) || 2000)),
      step_target: Math.max(1000, Math.round(Number(profileFields.step_target) || 6000)),
      step_baseline: Math.max(0, Math.round(Number(profileFields.step_baseline ?? 4000))),
      kcal_per_1000_steps: Math.max(0, Number(profileFields.kcal_per_1000_steps ?? 40)),
      updated_at: nowIso(),
    };

    if (this.isDemo) {
      this.demoState.profile = { ...this.demoState.profile, ...clean };
      saveDemoState(this.demoState);
      return normalizeProfile(this.demoState.profile);
    }

    const client = await getSupabaseClient();
    const { data, error } = await client
      .from('profiles')
      .upsert(
        {
          user_id: this.userId,
          ...clean,
        },
        { onConflict: 'user_id' }
      )
      .select('*')
      .single();
    if (error) throw error;
    return normalizeProfile(data);
  }

  async resetAquarium(currentAquariumState) {
    const today = getTodayLocal();
    const prev = normalizeAquariumState(currentAquariumState);
    const resetState = {
      current_fish_species: getRandomSpeciesId(prev.discovered_species),
      current_growth_stage: 0,
      fish_list: [],
      last_activity_date: today,
      total_fish_raised: prev.total_fish_raised,
      reset_count: prev.reset_count + 1,
      // CRITICAL: Permanent rewards survive the 5-empty-day tank reset
      unlocked_decorations: [...prev.unlocked_decorations],
      discovered_species: [...prev.discovered_species],
      updated_at: nowIso(),
    };

    saveGrowthMeta(this.userId, {
      date: today,
      grew_today: false,
      stage_before_today: 0,
      graduated_today: false,
      paused_by_overfeed: false,
    });

    return this.persistAquariumState(resetState);
  }
}
