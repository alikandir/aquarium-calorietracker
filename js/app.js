/**
 * Akvaryum Günlüğü — Main Application Controller
 * Vanilla ES module (zero build step compatible).
 */

import { STEPS_TO_ADULT } from './config.js';
import {
  addDays,
  formatNumberTR,
  formatShortTurkishDate,
  formatTurkishDate,
  getTodayLocal,
} from './dateUtils.js';
import { AquariumEngine } from './aquariumEngine.js';
import {
  createFishElement,
  FISH_SPECIES,
  getSpeciesMeta,
  getStageIdFromStep,
  getStageMeta,
} from './assets/fishRegistry.js';
import {
  computeMilestoneUnlocks,
  createDecorElement,
  DECORATIONS,
  evaluateDecorationProgress,
  getDecorMeta,
} from './assets/decorRegistry.js';
import { renderWeightChart } from './charts.js';

const VALID_SPECIES_IDS = new Set(FISH_SPECIES.map((s) => s.id));
import { parseMealWithAI } from './aiMealParser.js';
import {
  ACTIVITY_PRESETS,
  computeDailyTargetBreakdown,
  computeStepBonusKcal,
  computeWeeklyBalance,
  DataStore,
  MAX_STEPS_CAP,
} from './storage.js';
import {
  getCurrentSession,
  isSupabaseConfigured,
  signInWithEmailPassword,
  signOutUser,
  subscribeAuthChanges,
} from './supabaseClient.js';

const IOS_BANNER_DISMISSED_KEY = 'aquarium_ios_banner_dismissed_v1';
const RING_CIRCUMFERENCE = 2 * Math.PI * 50; // r = 50 in viewBox 120x120

const store = new DataStore();
let appData = null;
let currentUserEmail = null;
let aquariumEngine = null;
let simulatedDaysGap = null;
let simulatedPreviewAquarium = null;
let isFullCollectionPreview = false;
let isFullscreenAquarium = false;
let sessionWaterGoalCelebrated = null;
let lightingTimerId = null;
let deferredInstallPrompt = null;
let activeTab = 'today';
let activeAddSubTab = 'meal';
let selectedAddDateMode = 'today'; // 'today' | 'yesterday'
let macroDrawerOpen = false;
let draftSteps = 0;
let isCopyingYesterday = false;
let copyCooldownTimer = null;

const $ = (id) => document.getElementById(id);

const els = {
  authScreen: $('auth-screen'),
  loginForm: $('login-form'),
  loginEmail: $('login-email'),
  loginPassword: $('login-password'),
  loginError: $('login-error'),
  loginSubmit: $('login-submit'),

  appShell: $('app-shell'),
  offlineBanner: $('offline-banner'),
  iosBanner: $('ios-install-banner'),
  iosBannerClose: $('ios-banner-close'),
  greetingTitle: $('greeting-title'),
  headerMeta: $('header-meta'),
  pwaInstallBtn: $('pwa-install-btn'),

  // Tabs
  tabToday: $('tab-today'),
  tabAdd: $('tab-add'),
  tabProgress: $('tab-progress'),
  tabSettings: $('tab-settings'),
  navButtons: Array.from(document.querySelectorAll('.nav-item')),

  // Ekle date selector, segmented controls & subpanels
  addDateTodayBtn: $('add-date-today-btn'),
  addDateYesterdayBtn: $('add-date-yesterday-btn'),
  addDateTodayLabel: $('add-date-today-label'),
  addDateYesterdayLabel: $('add-date-yesterday-label'),
  addYesterdayBanner: $('add-yesterday-banner'),
  addSegBtns: Array.from(document.querySelectorAll('.add-seg-btn')),
  addPanels: {
    meal: $('add-panel-meal'),
    sport: $('add-panel-sport'),
    steps: $('add-panel-steps'),
    weight: $('add-panel-weight'),
  },

  // Aquarium
  aquariumFishName: $('aquarium-fish-name'),
  aquariumStageProgress: $('aquarium-stage-progress'),
  aquariumCount: $('aquarium-count'),
  aquariumTotalRaised: $('aquarium-total-raised'),
  aquariumTankSlot: $('aquarium-tank-slot'),
  aquariumTank: $('aquarium-tank'),
  expandAquariumBtn: $('expand-aquarium-btn'),
  fullscreenModal: $('aquarium-fullscreen-modal'),
  fullscreenTankHost: $('fullscreen-tank-host'),
  closeFullscreenBtn: $('close-fullscreen-btn'),
  fullscreenKcalStatus: $('fullscreen-kcal-status'),
  fullscreenWaterStatus: $('fullscreen-water-status'),
  tankDecorLayer: $('tank-decor-layer'),
  tankFishLayer: $('tank-fish-layer'),
  tankPelletLayer: $('tank-pellet-layer'),
  tankBubbleLayer: $('tank-bubble-layer'),
  tankResetOverlay: $('tank-reset-overlay'),
  resetTankBtn: $('reset-tank-btn'),
  aquariumCaption: $('aquarium-caption'),
  simNotice: $('simulation-notice'),
  simNoticeText: $('simulation-notice-text'),
  exitSimBtn: $('exit-simulation-btn'),

  // Collection & Decor Modal
  openCollectionBtn: $('open-collection-btn'),
  progressCollectionBtn: $('progress-collection-btn'),
  progressCollectionText: $('progress-collection-text'),
  collectionModal: $('collection-modal'),
  collectionModalClose: $('collection-modal-close'),
  collectionSpeciesCount: $('collection-species-count'),
  collectionSpeciesGrid: $('collection-species-grid'),
  collectionDecorCount: $('collection-decor-count'),
  collectionDecorList: $('collection-decor-list'),

  // Calories & Macros
  calorieRingProgress: $('calorie-ring-progress'),
  calorieRemainingValue: $('calorie-remaining-value'),
  calorieRemainingLabel: $('calorie-remaining-label'),
  calorieConsumed: $('calorie-consumed'),
  calorieTarget: $('calorie-target'),
  calorieHelper: $('calorie-helper'),
  weeklyBalanceNote: $('weekly-balance-note'),
  targetBreakdownLine: $('target-breakdown-line'),
  macroToggleBtn: $('macro-toggle-btn'),
  macroDrawer: $('macro-drawer'),
  proteinConsumed: $('protein-consumed'),
  proteinTarget: $('protein-target'),
  proteinBar: $('protein-bar'),
  proteinSub: $('protein-sub'),
  fatConsumed: $('fat-consumed'),
  fatTarget: $('fat-target'),
  fatBar: $('fat-bar'),
  fatSub: $('fat-sub'),
  carbsConsumed: $('carbs-consumed'),
  carbsTarget: $('carbs-target'),
  carbsBar: $('carbs-bar'),
  carbsSub: $('carbs-sub'),

  // Bugün Summary Tiles & Compact Activity List
  tileSteps: $('tile-steps'),
  tileStepsValue: $('tile-steps-value'),
  tileStepsBonus: $('tile-steps-bonus'),
  tileActivities: $('tile-activities'),
  tileActivitiesValue: $('tile-activities-value'),
  tileActivitiesSub: $('tile-activities-sub'),
  todayActivitiesCard: $('today-activities-card'),
  activitiesAddShortcutBtn: $('activities-add-shortcut-btn'),
  todayActivityList: $('today-activity-list'),
  mealsAddShortcutBtn: $('meals-add-shortcut-btn'),

  // Dynamic Steps (Ekle -> Adım)
  stepBonusNote: $('step-bonus-note'),
  stepsCurrent: $('steps-current'),
  stepsTarget: $('steps-target'),
  stepsBar: $('steps-bar'),
  stepsInput: $('steps-input'),
  stepQuickBtns: Array.from(document.querySelectorAll('[data-add-steps]')),
  saveStepsBtn: $('save-steps-btn'),

  // Flexible Activities / Sports (Ekle -> Spor)
  activityTotalLabel: $('activity-total-label'),
  activityPresetBtns: Array.from(document.querySelectorAll('[data-preset-id]')),
  activityForm: $('activity-form'),
  activityName: $('activity-name'),
  activityKcal: $('activity-kcal'),
  activityDuration: $('activity-duration'),
  addActivityList: $('add-activity-list'),
  activityEmptyState: $('activity-empty-state'),

  // Water
  waterConsumed: $('water-consumed'),
  waterTarget: $('water-target'),
  waterPercent: $('water-percent'),
  waterBar: $('water-bar'),
  waterUndoBtn: $('water-undo-btn'),
  waterQuickBtns: Array.from(document.querySelectorAll('[data-add-water]')),

  // Meal Adding & Quick-Add Favorites/Recent
  quickMealsSection: $('quick-meals-section'),
  copyYesterdayBtn: $('copy-yesterday-btn'),
  quickMealsStrip: $('quick-meals-strip'),
  mealModeAi: $('meal-mode-ai'),
  mealModeManual: $('meal-mode-manual'),
  mealAiPanel: $('meal-ai-panel'),
  mealManualForm: $('meal-manual-form'),
  aiMealInput: $('ai-meal-input'),
  aiParseBtn: $('ai-parse-btn'),
  aiNotice: $('ai-notice'),
  aiNoticeText: $('ai-notice-text'),
  aiSwitchManualBtn: $('ai-switch-manual-btn'),
  aiPreviewForm: $('ai-preview-form'),
  aiPreviewName: $('ai-preview-name'),
  aiPreviewKcal: $('ai-preview-kcal'),
  aiPreviewProtein: $('ai-preview-protein'),
  aiPreviewFat: $('ai-preview-fat'),
  aiPreviewCarbs: $('ai-preview-carbs'),
  aiPreviewNote: $('ai-preview-note'),
  aiCancelBtn: $('ai-cancel-btn'),

  manualMealName: $('manual-meal-name'),
  manualMealKcal: $('manual-meal-kcal'),
  manualMealProtein: $('manual-meal-protein'),
  manualMealFat: $('manual-meal-fat'),
  manualMealCarbs: $('manual-meal-carbs'),

  mealList: $('meal-list'),
  mealEmptyState: $('meal-empty-state'),
  mealsCountLabel: $('meals-count-label'),

  // Progress & Weight Cycle Tag
  progressWeightBtn: $('progress-weight-btn'),
  weightCardTitle: $('weight-card-title'),
  weightForm: $('weight-form'),
  weightInput: $('weight-input'),
  weightCycleToggle: $('weight-cycle-toggle'),
  weightTrendSummary: $('weight-trend-summary'),
  weightChartContainer: $('weight-chart-container'),
  weightChartTooltip: $('weight-chart-tooltip'),
  weightCycleNote: $('weight-cycle-note'),
  weeklyAvgKcal: $('weekly-avg-kcal'),
  weeklyAvgKcalNote: $('weekly-avg-kcal-note'),
  progressWeeklyBalance: $('progress-weekly-balance'),
  weeklyAvgWater: $('weekly-avg-water'),
  weeklyAvgWaterNote: $('weekly-avg-water-note'),

  // Settings
  settingsForm: $('settings-form'),
  settingDisplayName: $('setting-display-name'),
  settingCalorieTarget: $('setting-calorie-target'),
  settingWaterTarget: $('setting-water-target'),
  settingProteinTarget: $('setting-protein-target'),
  settingFatTarget: $('setting-fat-target'),
  settingStepTarget: $('setting-step-target'),
  settingStepBaseline: $('setting-step-baseline'),
  settingKcalPer1000: $('setting-kcal-per-1000'),
  simDaysRange: $('sim-days-range'),
  simDaysLabel: $('sim-days-label'),
  simResetBtn: $('sim-reset-btn'),
  simTestMealBtn: $('sim-test-meal-btn'),
  simPreviewAllBtn: $('sim-preview-all-btn'),
  accountModeText: $('account-mode-text'),
  demoClearDataBtn: $('demo-clear-data-btn'),
  demoApplySampleBtn: $('demo-apply-sample-btn'),
  signOutBtn: $('signout-btn'),

  toastRoot: $('toast-root'),
};

// ==========================================================================
// Helpers
// ==========================================================================
function showToast(message, durationMs = 2800, action = null) {
  const el = document.createElement('div');
  el.className = 'toast';

  const msgSpan = document.createElement('span');
  msgSpan.textContent = message;
  el.appendChild(msgSpan);

  let timerId = null;
  if (action && action.label && typeof action.onClick === 'function') {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'toast-action-btn';
    btn.textContent = action.label;
    btn.addEventListener('click', () => {
      if (timerId) window.clearTimeout(timerId);
      el.remove();
      action.onClick();
    });
    el.appendChild(btn);
  }

  els.toastRoot.appendChild(el);
  timerId = window.setTimeout(() => {
    el.remove();
  }, durationMs);
}

function getSelectedAddDateKey() {
  const today = getTodayLocal();
  return selectedAddDateMode === 'yesterday' ? addDays(today, -1) : today;
}

function isYesterdaySelected() {
  return selectedAddDateMode === 'yesterday';
}

function getSelectedDateDailyLog() {
  if (!appData) return { steps: 0, is_workout: false };
  return isYesterdaySelected()
    ? (appData.yesterdayDailyLog || { log_date: getSelectedAddDateKey(), steps: 0, is_workout: false })
    : (appData.dailyLog || { log_date: getTodayLocal(), steps: 0, is_workout: false });
}

function getSelectedDateWorkouts() {
  if (!appData) return [];
  return isYesterdaySelected() ? (appData.yesterdayWorkouts || []) : (appData.todayWorkouts || []);
}

function normalizeMealKey(name, calories) {
  const cleanName = (name || '').trim().toLocaleLowerCase('tr-TR');
  const cleanKcal = Math.round(Number(calories) || 0);
  return `${cleanName}|${cleanKcal}`;
}

function findFavoriteMatch(meal) {
  const key = normalizeMealKey(meal?.name, meal?.calories);
  return (appData?.favoriteMeals || []).find(
    (fav) => normalizeMealKey(fav.name, fav.calories) === key
  ) || null;
}

function getUniqueRecentMeals(limit = 6) {
  const favKeys = new Set(
    (appData?.favoriteMeals || []).map((f) => normalizeMealKey(f.name, f.calories))
  );
  const seen = new Set();
  const result = [];
  for (const meal of appData?.recentMeals || []) {
    const key = normalizeMealKey(meal?.name, meal?.calories);
    if (!key || favKeys.has(key) || seen.has(key)) continue;
    seen.add(key);
    result.push(meal);
    if (result.length >= limit) break;
  }
  return result;
}

function createStarSvg(filled) {
  const fill = filled ? 'currentColor' : 'none';
  return `<svg width="16" height="16" viewBox="0 0 24 24" fill="${fill}" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polygon points="12 2.5 15.09 8.76 22 9.77 17 14.64 18.18 21.52 12 18.27 5.82 21.52 7 14.64 2 9.77 8.91 8.76 12 2.5"/></svg>`;
}

function clampPct(value) {
  return Math.max(0, Math.min(100, value));
}

function isStandaloneMode() {
  return (
    window.matchMedia('(display-mode: standalone)').matches ||
    window.navigator.standalone === true
  );
}

function isIOSDevice() {
  return /iphone|ipad|ipod/i.test(window.navigator.userAgent || '');
}

function maybeShowIosBanner() {
  if (isStandaloneMode()) return;
  let dismissed = false;
  try {
    dismissed = window.localStorage.getItem(IOS_BANNER_DISMISSED_KEY) === '1';
  } catch {
    dismissed = false;
  }
  if (!dismissed && isIOSDevice()) {
    els.iosBanner.classList.remove('hidden');
  }
}

function syncWeightFormForSelectedDate() {
  if (!appData) return;
  const targetDate = getSelectedAddDateKey();
  const existing = (appData.weights || []).find((w) => w.log_date === targetDate);
  els.weightCardTitle.textContent = isYesterdaySelected() ? 'Dünün Kilosu' : 'Bugünün Kilosu';
  if (document.activeElement !== els.weightInput) {
    els.weightInput.value = existing ? String(existing.weight_kg) : '';
  }
  els.weightCycleToggle.checked = Boolean(existing?.is_cycle_bloat);
}

function renderAddDateControls() {
  const today = getTodayLocal();
  const yesterday = addDays(today, -1);
  els.addDateTodayLabel.textContent = formatShortTurkishDate(today);
  els.addDateYesterdayLabel.textContent = formatShortTurkishDate(yesterday);

  const isYesterday = isYesterdaySelected();
  els.addDateTodayBtn.classList.toggle('is-active', !isYesterday);
  els.addDateTodayBtn.setAttribute('aria-pressed', String(!isYesterday));
  els.addDateYesterdayBtn.classList.toggle('is-active', isYesterday);
  els.addDateYesterdayBtn.setAttribute('aria-pressed', String(isYesterday));
  els.addYesterdayBanner.classList.toggle('hidden', !isYesterday);
}

function setAddDateMode(mode) {
  selectedAddDateMode = mode === 'yesterday' ? 'yesterday' : 'today';
  renderAddDateControls();
  if (appData) {
    const selectedLog = getSelectedDateDailyLog();
    draftSteps = Math.min(MAX_STEPS_CAP, Math.max(0, Math.round(Number(selectedLog?.steps || 0))));
    els.stepsInput.value = draftSteps > 0 ? String(draftSteps) : '';
    renderStepsDraftPreview();
    renderStepsAndActivities();
    renderQuickMealsStrip();
    syncWeightFormForSelectedDate();
  }
}

function renderMacroDrawer() {
  els.macroDrawer.classList.toggle('hidden', !macroDrawerOpen);
  els.macroToggleBtn.setAttribute('aria-expanded', String(macroDrawerOpen));
  els.macroToggleBtn.textContent = macroDrawerOpen ? 'Detayı Gizle ▴' : 'Makro Detayları ▾';
}

function setAddSubTab(subTab) {
  const valid = ['meal', 'sport', 'steps', 'weight'];
  activeAddSubTab = valid.includes(subTab) ? subTab : 'meal';

  els.addSegBtns.forEach((btn) => {
    const isActive = btn.dataset.addSubtab === activeAddSubTab;
    btn.classList.toggle('is-active', isActive);
    btn.setAttribute('aria-selected', String(isActive));
  });

  Object.entries(els.addPanels).forEach(([key, panelEl]) => {
    if (panelEl) panelEl.classList.toggle('hidden', key !== activeAddSubTab);
  });

  if (activeAddSubTab === 'steps' && appData) {
    const selectedLog = getSelectedDateDailyLog();
    draftSteps = Math.min(MAX_STEPS_CAP, Math.max(0, Math.round(Number(selectedLog?.steps || 0))));
    els.stepsInput.value = draftSteps > 0 ? String(draftSteps) : '';
    renderStepsDraftPreview();
  }
  if (activeAddSubTab === 'weight' && appData) {
    syncWeightFormForSelectedDate();
  }
}

function openAddSubTab(subTab, dateMode = null) {
  if (dateMode === 'today' || dateMode === 'yesterday') {
    selectedAddDateMode = dateMode;
  }
  renderAddDateControls();
  setAddSubTab(subTab);
  if (activeTab !== 'add') {
    switchTab('add');
  } else {
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }
}

function switchTab(tabId) {
  activeTab = tabId;
  els.tabToday.classList.toggle('hidden', tabId !== 'today');
  els.tabAdd.classList.toggle('hidden', tabId !== 'add');
  els.tabProgress.classList.toggle('hidden', tabId !== 'progress');
  els.tabSettings.classList.toggle('hidden', tabId !== 'settings');

  els.navButtons.forEach((btn) => {
    const isActive = btn.dataset.tab === tabId;
    btn.classList.toggle('is-active', isActive);
    if (isActive) {
      btn.setAttribute('aria-current', 'page');
    } else {
      btn.removeAttribute('aria-current');
    }
  });

  if (tabId === 'add') {
    renderAddDateControls();
    setAddSubTab(activeAddSubTab);
    if (appData) {
      renderQuickMealsStrip();
    }
  }
  if (tabId === 'progress' && appData) {
    renderProgressTab();
  }
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

function switchMealMode(mode) {
  const isAi = mode === 'ai';
  els.mealModeAi.classList.toggle('is-active', isAi);
  els.mealModeAi.setAttribute('aria-selected', String(isAi));
  els.mealModeManual.classList.toggle('is-active', !isAi);
  els.mealModeManual.setAttribute('aria-selected', String(!isAi));
  els.mealAiPanel.classList.toggle('hidden', !isAi);
  els.mealManualForm.classList.toggle('hidden', isAi);
}

function getTodayTotals() {
  const todayMeals = appData?.todayMeals || [];
  const todayWater = appData?.todayWater || [];
  const todayWorkouts = appData?.todayWorkouts || [];

  const meals = todayMeals.reduce(
    (acc, meal) => ({
      kcal: acc.kcal + (Number(meal.calories) || 0),
      protein: acc.protein + (Number(meal.protein_g) || 0),
      fat: acc.fat + (Number(meal.fat_g) || 0),
      carbs: acc.carbs + (Number(meal.carbs_g) || 0),
    }),
    { kcal: 0, protein: 0, fat: 0, carbs: 0 }
  );

  const waterMl = todayWater.reduce((sum, row) => sum + (Number(row.amount_ml) || 0), 0);
  const breakdown = computeDailyTargetBreakdown(appData?.profile, appData?.dailyLog, todayWorkouts);
  const waterTarget = Math.max(1, Number(appData?.profile?.water_target_ml || 2000));
  const waterPct = Math.round((waterMl / waterTarget) * 100);
  const consumedKcal = Math.round(meals.kcal);
  const overKcal = consumedKcal - breakdown.totalTarget;

  return {
    meals,
    consumedKcal,
    breakdown,
    dailyTarget: breakdown.totalTarget,
    overKcal,
    waterMl,
    waterTarget,
    waterPct,
    hasActivityToday: todayWorkouts.length > 0,
  };
}

// ==========================================================================
// Rendering
// ==========================================================================
function renderHeader() {
  const today = getTodayLocal();
  const displayName = appData?.profile?.display_name || 'Ayça';
  els.greetingTitle.textContent = `Merhaba, ${displayName}`;
  const dateLabel = formatTurkishDate(today);
  els.headerMeta.textContent = store.isDemo
    ? `${dateLabel} · Önizleme (Demo Modu)`
    : dateLabel;
}

function renderAquarium() {
  if (!aquariumEngine || !appData) return;
  const displayAqua = simulatedPreviewAquarium || appData.aquariumState;
  const { overKcal, waterPct, hasActivityToday } = getTodayTotals();

  const mood = aquariumEngine.render(displayAqua, {
    isWorkout: hasActivityToday,
    simulatedDaysGap,
    overKcal,
    waterPct,
  });

  const speciesMeta = getSpeciesMeta(displayAqua.current_fish_species);
  const stepIndex = Number(displayAqua.current_growth_stage || 0);
  const stageId = getStageIdFromStep(stepIndex, STEPS_TO_ADULT);
  const stageMeta = getStageMeta(stageId);
  const fishCount = Math.min(
    FISH_SPECIES.length,
    (Array.isArray(displayAqua.fish_list) ? displayAqua.fish_list.length : 0) + 1
  );

  els.aquariumFishName.textContent =
    stageId === 'egg' ? 'Yumurta' : `${speciesMeta.nameTr} (${stageMeta.labelTr})`;
  els.aquariumStageProgress.textContent = `${stepIndex}/${STEPS_TO_ADULT} adım`;
  els.aquariumCount.textContent = `${fishCount} canlı`;
  els.aquariumTotalRaised.textContent = `${displayAqua.total_fish_raised || 0} yetişti`;
  els.aquariumCaption.textContent = mood.captionTr;

  els.aquariumCaption.classList.remove('is-overfeed-light', 'is-overfeed-mod', 'is-overfeed-heavy');
  if (mood.overfeedLevel === 1) els.aquariumCaption.classList.add('is-overfeed-light');
  if (mood.overfeedLevel === 2) els.aquariumCaption.classList.add('is-overfeed-mod');
  if (mood.overfeedLevel === 3) els.aquariumCaption.classList.add('is-overfeed-heavy');

  els.tankResetOverlay.classList.toggle('hidden', !mood.isDead);

  if (mood.isSimulated || simulatedPreviewAquarium) {
    els.simNotice.classList.remove('hidden');
    if (mood.isSimulated) {
      els.simNoticeText.textContent = `Simülasyon: ${mood.daysGap} gün boş geçti (gerçek veri değişmedi)`;
    } else if (isFullCollectionPreview) {
      els.simNoticeText.textContent = 'Önizleme: Tüm balıklar ve dekorlar (gerçek veri değişmedi)';
    } else {
      els.simNoticeText.textContent = 'Simülasyon: Büyüme önizlemesi aktif (gerçek veri değişmedi)';
    }
  } else {
    els.simNotice.classList.add('hidden');
  }

  renderCollectionSummaries();
  renderFullscreenStatus();
}

function renderFullscreenStatus() {
  if (!appData || !els.fullscreenKcalStatus || !els.fullscreenWaterStatus) return;
  const { consumedKcal, dailyTarget, waterMl, waterTarget } = getTodayTotals();
  const remaining = dailyTarget - consumedKcal;
  els.fullscreenKcalStatus.textContent =
    remaining < 0
      ? `+${formatNumberTR(Math.abs(Math.round(remaining)))} kcal fazla`
      : `${formatNumberTR(Math.round(remaining))} kcal kaldı`;
  els.fullscreenWaterStatus.textContent = `${formatNumberTR(waterMl)} / ${formatNumberTR(waterTarget)} ml su`;
}

function openFullscreenAquarium() {
  if (!appData || !els.fullscreenModal || !els.fullscreenTankHost || !els.aquariumTank) return;
  if (isFullscreenAquarium) return;
  isFullscreenAquarium = true;
  renderFullscreenStatus();
  els.fullscreenTankHost.appendChild(els.aquariumTank);
  els.fullscreenModal.classList.remove('hidden');
  document.body.style.overflow = 'hidden';
  if (aquariumEngine) {
    requestAnimationFrame(() => aquariumEngine.reclampActors());
  }
  if (els.closeFullscreenBtn) {
    els.closeFullscreenBtn.focus();
  }
}

function closeFullscreenAquarium() {
  if (!isFullscreenAquarium || !els.fullscreenModal || !els.aquariumTankSlot || !els.aquariumTank) return;
  isFullscreenAquarium = false;
  els.aquariumTankSlot.appendChild(els.aquariumTank);
  els.fullscreenModal.classList.add('hidden');
  document.body.style.overflow = '';
  if (aquariumEngine) {
    requestAnimationFrame(() => aquariumEngine.reclampActors());
  }
}

function getCollectionCounts() {
  const aqua = simulatedPreviewAquarium || appData?.aquariumState;
  const discoveredIds = Array.isArray(aqua?.discovered_species)
    ? aqua.discovered_species.filter((id) => VALID_SPECIES_IDS.has(id))
    : [];
  const decorIds = Array.isArray(aqua?.unlocked_decorations)
    ? aqua.unlocked_decorations.filter((id) => Boolean(getDecorMeta(id)))
    : [];
  return {
    discoveredSet: new Set(discoveredIds),
    discoveredCount: new Set(discoveredIds).size,
    unlockedCount: new Set(decorIds).size,
  };
}

function renderCollectionSummaries() {
  if (!appData) return;
  const { discoveredCount, unlockedCount } = getCollectionCounts();
  if (els.openCollectionBtn) {
    els.openCollectionBtn.textContent = `Koleksiyon · ${discoveredCount}/${FISH_SPECIES.length}`;
  }
  if (els.progressCollectionText) {
    els.progressCollectionText.textContent =
      `Balık Koleksiyonu: ${discoveredCount} / ${FISH_SPECIES.length} tür · Dekorlar: ${unlockedCount} / ${DECORATIONS.length}`;
  }
}

function renderCollectionModal() {
  if (!appData || !els.collectionSpeciesGrid || !els.collectionDecorList) return;
  const { discoveredSet, discoveredCount } = getCollectionCounts();
  const stats = appData.milestoneStats || { maxDailySteps: 0, waterGoalDays: 0 };

  els.collectionSpeciesCount.textContent = `${discoveredCount} / ${FISH_SPECIES.length} tür keşfedildi`;
  els.collectionSpeciesGrid.textContent = '';

  FISH_SPECIES.forEach((sp) => {
    const isDiscovered = discoveredSet.has(sp.id);
    const card = document.createElement('div');
    card.className = isDiscovered ? 'species-card' : 'species-card is-undiscovered';

    const sprite = createFishElement(sp.id, 'adult');
    card.appendChild(sprite);

    const nameEl = document.createElement('span');
    nameEl.className = 'species-name';
    nameEl.textContent = isDiscovered ? sp.nameTr : 'Keşfedilmedi';
    card.appendChild(nameEl);

    els.collectionSpeciesGrid.appendChild(card);
  });

  const decorProgress = evaluateDecorationProgress({
    aquariumState: simulatedPreviewAquarium || appData.aquariumState,
    maxDailySteps: stats.maxDailySteps,
    waterGoalDays: stats.waterGoalDays,
  });
  const unlockedDecorCount = decorProgress.filter((d) => d.isUnlocked).length;

  els.collectionDecorCount.textContent = `${unlockedDecorCount} / ${DECORATIONS.length} açıldı`;
  els.collectionDecorList.textContent = '';

  decorProgress.forEach((item) => {
    const row = document.createElement('div');
    row.className = item.isUnlocked ? 'decor-item is-unlocked' : 'decor-item';

    const preview = document.createElement('div');
    preview.className = 'decor-preview';
    const svg = createDecorElement(item.id, { className: 'decor-svg', size: 36 });
    if (svg) preview.appendChild(svg);

    const info = document.createElement('div');
    info.className = 'decor-info';

    const topRow = document.createElement('div');
    topRow.className = 'decor-top-row';

    const nameEl = document.createElement('span');
    nameEl.className = 'decor-name';
    nameEl.textContent = item.nameTr;
    topRow.appendChild(nameEl);

    if (item.isUnlocked) {
      const badge = document.createElement('span');
      badge.className = 'decor-badge--unlocked';
      badge.textContent = 'Açıldı';
      topRow.appendChild(badge);
    }

    const reqEl = document.createElement('p');
    reqEl.className = 'decor-req';
    reqEl.textContent = item.requirementTr;

    info.appendChild(topRow);
    info.appendChild(reqEl);

    if (!item.isUnlocked) {
      const progEl = document.createElement('p');
      progEl.className = 'decor-progress';
      progEl.textContent = item.progressTr;
      info.appendChild(progEl);
    }

    row.appendChild(preview);
    row.appendChild(info);
    els.collectionDecorList.appendChild(row);
  });
}

function openCollectionModal() {
  if (!appData || !els.collectionModal) return;
  renderCollectionModal();
  els.collectionModal.classList.remove('hidden');
  document.body.style.overflow = 'hidden';
  if (els.collectionModalClose) {
    els.collectionModalClose.focus();
  }
}

function closeCollectionModal() {
  if (!els.collectionModal || els.collectionModal.classList.contains('hidden')) return;
  els.collectionModal.classList.add('hidden');
  document.body.style.overflow = '';
}

function snapshotMilestones() {
  const aqua = appData?.aquariumState;
  return {
    decorSet: new Set(Array.isArray(aqua?.unlocked_decorations) ? aqua.unlocked_decorations : []),
    speciesSet: new Set(Array.isArray(aqua?.discovered_species) ? aqua.discovered_species : []),
  };
}

function celebrateNewMilestones(prevSnapshot) {
  if (!appData || !prevSnapshot || simulatedDaysGap !== null || simulatedPreviewAquarium !== null) {
    return;
  }
  const aqua = appData.aquariumState;
  const currentDecor = Array.isArray(aqua?.unlocked_decorations) ? aqua.unlocked_decorations : [];
  const currentSpecies = Array.isArray(aqua?.discovered_species) ? aqua.discovered_species : [];

  const newDecorIds = currentDecor.filter((id) => !prevSnapshot.decorSet.has(id));
  const newSpeciesIds = currentSpecies.filter((id) => !prevSnapshot.speciesSet.has(id));

  let delay = 260;
  newDecorIds.forEach((id) => {
    const meta = getDecorMeta(id);
    if (!meta) return;
    window.setTimeout(() => {
      showToast(`Yeni dekor açıldı: ${meta.nameTr}`, 3800);
    }, delay);
    delay += 420;
  });

  newSpeciesIds.forEach((id) => {
    if (!VALID_SPECIES_IDS.has(id)) return;
    const spMeta = getSpeciesMeta(id);
    window.setTimeout(() => {
      showToast(`Yeni tür keşfedildi: ${spMeta.nameTr}`, 3800);
    }, delay);
    delay += 420;
  });
}

async function evaluateAndPersistMilestones({ celebrate = true } = {}) {
  if (!appData || simulatedDaysGap !== null || simulatedPreviewAquarium !== null) return;
  const stats = appData.milestoneStats || { maxDailySteps: 0, waterGoalDays: 0 };
  const result = computeMilestoneUnlocks({
    aquariumState: appData.aquariumState,
    maxDailySteps: stats.maxDailySteps,
    waterGoalDays: stats.waterGoalDays,
    validSpeciesIds: VALID_SPECIES_IDS,
  });
  if (result.newDecorIds.length === 0 && result.newSpeciesIds.length === 0) return;

  const prevSnapshot = snapshotMilestones();
  const nextState = {
    ...appData.aquariumState,
    unlocked_decorations: result.nextUnlockedDecorations,
    discovered_species: result.nextDiscoveredSpecies,
  };
  appData.aquariumState = await store.persistAquariumState(nextState);
  renderAquarium();
  if (els.collectionModal && !els.collectionModal.classList.contains('hidden')) {
    renderCollectionModal();
  }
  if (celebrate) {
    celebrateNewMilestones(prevSnapshot);
  }
}

function renderMacroRow({ consumed, target, consumedEl, targetEl, barEl, subEl }) {
  const safeConsumed = Math.max(0, Math.round(Number(consumed) || 0));
  const safeTarget = Math.max(0, Math.round(Number(target) || 0));
  const isOver = safeConsumed > safeTarget;
  const fillPct =
    safeTarget === 0
      ? safeConsumed > 0
        ? 100
        : 0
      : clampPct((safeConsumed / safeTarget) * 100);

  consumedEl.textContent = formatNumberTR(safeConsumed);
  targetEl.textContent = formatNumberTR(safeTarget);
  barEl.style.width = `${fillPct}%`;
  barEl.classList.toggle('is-gentle-over', isOver);
  subEl.classList.toggle('is-gentle-over', isOver);

  if (isOver) {
    subEl.textContent = `+${formatNumberTR(safeConsumed - safeTarget)} g fazla`;
  } else {
    subEl.textContent = `${formatNumberTR(safeTarget - safeConsumed)} g kaldı`;
  }
}

function renderCaloriesAndMacros() {
  const { profile, weekDailyLogs, weekMeals, weekWorkouts } = appData;
  const { meals: totals, consumedKcal, breakdown } = getTodayTotals();
  const effectiveTarget = breakdown.totalTarget;

  const remainingKcal = effectiveTarget - consumedKcal;
  const isOver = remainingKcal < 0;
  const overAmount = Math.abs(Math.round(remainingKcal));

  els.calorieConsumed.textContent = formatNumberTR(consumedKcal);
  els.calorieTarget.textContent = formatNumberTR(effectiveTarget);

  const pct = effectiveTarget > 0 ? Math.min(1, consumedKcal / effectiveTarget) : 0;
  const offset = RING_CIRCUMFERENCE * (1 - pct);
  els.calorieRingProgress.style.strokeDashoffset = offset.toFixed(2);
  els.calorieRingProgress.classList.toggle('is-gentle-over', isOver);
  els.calorieHelper.classList.toggle('is-gentle-over', isOver);

  if (isOver) {
    els.calorieRemainingValue.textContent = `+${formatNumberTR(overAmount)}`;
    els.calorieRemainingLabel.textContent = 'kcal fazla';
    els.calorieHelper.textContent = `Bugünkü hedefin +${formatNumberTR(overAmount)} kcal üzerindesin.`;
  } else {
    els.calorieRemainingValue.textContent = formatNumberTR(remainingKcal);
    els.calorieRemainingLabel.textContent = 'kcal kaldı';
    els.calorieHelper.textContent =
      breakdown.stepBonus > 0 || breakdown.activityKcal > 0
        ? 'Adım ve aktivitelerinle hedefin güncellendi.'
        : 'Bugün için sakin ve dengeli bir alanın var.';
  }

  // Transparent breakdown line directly beneath calorie ring
  els.targetBreakdownLine.textContent =
    `Hedef: ${formatNumberTR(breakdown.baseTarget)} + ${formatNumberTR(breakdown.stepBonus)} (adım) + ${formatNumberTR(breakdown.activityKcal)} (spor) = ${formatNumberTR(breakdown.totalTarget)} kcal`;

  // Real current calendar week (Mon–Sun) balance — ONLY days with meal entries
  const weekly = computeWeeklyBalance({
    profile,
    weekDailyLogs,
    weekMeals,
    weekWorkouts,
    today: getTodayLocal(),
  });
  els.weeklyBalanceNote.textContent = weekly.labelTr;
  els.weeklyBalanceNote.classList.toggle('is-weekly-over', weekly.isOver);

  // Consistent macro bars with dynamic carbohydrate target derived from remaining calories
  const proteinTarget = Math.max(0, Math.round(Number(profile.protein_target_g || 100)));
  const fatTarget = Math.max(0, Math.round(Number(profile.fat_target_g || 50)));
  const carbTarget = Math.max(
    0,
    Math.round((effectiveTarget - proteinTarget * 4 - fatTarget * 9) / 4)
  );

  renderMacroRow({
    consumed: totals.protein,
    target: proteinTarget,
    consumedEl: els.proteinConsumed,
    targetEl: els.proteinTarget,
    barEl: els.proteinBar,
    subEl: els.proteinSub,
  });

  renderMacroRow({
    consumed: totals.fat,
    target: fatTarget,
    consumedEl: els.fatConsumed,
    targetEl: els.fatTarget,
    barEl: els.fatBar,
    subEl: els.fatSub,
  });

  renderMacroRow({
    consumed: totals.carbs,
    target: carbTarget,
    consumedEl: els.carbsConsumed,
    targetEl: els.carbsTarget,
    barEl: els.carbsBar,
    subEl: els.carbsSub,
  });
}

function populateActivityList(ulEl, list) {
  if (!ulEl) return;
  ulEl.textContent = '';

  [...list].reverse().forEach((entry) => {
    const li = document.createElement('li');
    li.className = 'meal-item';

    const info = document.createElement('div');
    info.className = 'meal-info';

    const name = document.createElement('p');
    name.className = 'meal-name';
    name.textContent = entry.name || 'Aktivite';

    const meta = document.createElement('p');
    meta.className = 'meal-meta';
    const parts = [`+${formatNumberTR(entry.calories_burned)} kcal`];
    if (Number(entry.duration_min) > 0) parts.push(`${Math.round(entry.duration_min)} dk`);
    meta.textContent = parts.join(' · ');

    info.appendChild(name);
    info.appendChild(meta);

    const delBtn = document.createElement('button');
    delBtn.type = 'button';
    delBtn.className = 'icon-btn';
    delBtn.setAttribute('aria-label', `${name.textContent} aktivitesini sil`);
    delBtn.innerHTML =
      '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 6h18"/><path d="M8 6V4h8v2"/><path d="M19 6l-1 14H6L5 6"/></svg>';
    delBtn.addEventListener('click', () => handleDeleteActivity(entry));

    li.appendChild(info);
    li.appendChild(delBtn);
    ulEl.appendChild(li);
  });
}

function renderStepsDraftPreview() {
  if (!appData) return;
  const { profile } = appData;
  const baseline = Math.max(0, Math.round(Number(profile.step_baseline ?? 4000)));
  const stepTarget = Math.max(1, Number(profile.step_target || 6000));
  const safeDraft = Math.min(MAX_STEPS_CAP, Math.max(0, Math.round(Number(draftSteps) || 0)));
  const previewBonus = computeStepBonusKcal(safeDraft, profile);

  els.stepsCurrent.textContent = formatNumberTR(safeDraft);
  els.stepsTarget.textContent = formatNumberTR(stepTarget);
  els.stepsBar.style.width = `${clampPct((safeDraft / stepTarget) * 100)}%`;

  if (previewBonus > 0) {
    els.stepBonusNote.textContent = `+${formatNumberTR(previewBonus)} kcal hedefe eklendi`;
    els.stepBonusNote.classList.add('is-bonus-active');
  } else {
    els.stepBonusNote.textContent = `+0 kcal (${formatNumberTR(baseline)} baz adım hedefe dahil)`;
    els.stepBonusNote.classList.remove('is-bonus-active');
  }
}

function renderStepsAndActivities() {
  const { profile, todayWorkouts } = appData;
  const { breakdown } = getTodayTotals();
  const stepTarget = Math.max(1, Number(profile.step_target || 6000));
  const todayList = todayWorkouts || [];

  // Bugün 2-column summary tiles (always reflect TODAY)
  els.tileStepsValue.textContent = `${formatNumberTR(breakdown.steps)} / ${formatNumberTR(stepTarget)}`;
  els.tileStepsBonus.textContent = `+${formatNumberTR(breakdown.stepBonus)} kcal`;
  els.tileStepsBonus.classList.toggle('is-bonus-active', breakdown.stepBonus > 0);

  if (todayList.length > 0) {
    els.tileActivitiesValue.textContent = `${todayList.length} aktivite`;
    els.tileActivitiesSub.textContent = `+${formatNumberTR(breakdown.activityKcal)} kcal`;
    els.tileActivitiesSub.classList.add('is-bonus-active');
  } else {
    els.tileActivitiesValue.textContent = 'Spor ekle';
    els.tileActivitiesSub.textContent = 'Ekstra sporlar';
    els.tileActivitiesSub.classList.remove('is-bonus-active');
  }

  // Bugün compact activities list (always TODAY)
  els.todayActivitiesCard.classList.toggle('hidden', todayList.length === 0);
  populateActivityList(els.todayActivityList, todayList);

  // Ekle -> Spor list (reflects selected Bugün / Dün target date)
  const selectedWorkouts = getSelectedDateWorkouts();
  const selectedActivityKcal = selectedWorkouts.reduce(
    (sum, entry) => sum + Math.max(0, Number(entry?.calories_burned) || 0),
    0
  );
  els.activityTotalLabel.textContent = `+${formatNumberTR(selectedActivityKcal)} kcal`;
  els.activityEmptyState.textContent = isYesterdaySelected()
    ? 'Dün için henüz aktivite eklenmedi.'
    : 'Bugün henüz aktivite eklenmedi.';
  els.activityEmptyState.classList.toggle('hidden', selectedWorkouts.length > 0);
  populateActivityList(els.addActivityList, selectedWorkouts);

  // Ekle -> Adım draft preview (do not clobber while user is actively editing)
  const isEditingSteps = activeTab === 'add' && activeAddSubTab === 'steps';
  const selectedLog = getSelectedDateDailyLog();
  if (!isEditingSteps) {
    draftSteps = Math.min(MAX_STEPS_CAP, Math.max(0, Math.round(Number(selectedLog?.steps || 0))));
    els.stepsInput.value = draftSteps > 0 ? String(draftSteps) : '';
  }
  renderStepsDraftPreview();
}

function renderWater() {
  const { profile, todayWater } = appData;
  const totalMl = todayWater.reduce((sum, row) => sum + (Number(row.amount_ml) || 0), 0);
  const targetMl = Math.max(1, Number(profile.water_target_ml || 2000));
  const pct = Math.round((totalMl / targetMl) * 100);

  els.waterConsumed.textContent = formatNumberTR(totalMl);
  els.waterTarget.textContent = formatNumberTR(targetMl);
  els.waterPercent.textContent = `${pct}%`;
  els.waterBar.style.width = `${clampPct(pct)}%`;
  els.waterUndoBtn.disabled = todayWater.length === 0;
}

function renderQuickMealsStrip() {
  if (!appData) return;
  const favorites = appData.favoriteMeals || [];
  const recents = getUniqueRecentMeals(6);
  const yesterdayMeals = appData.yesterdayMeals || [];
  const canCopyYesterday = !isYesterdaySelected() && yesterdayMeals.length > 0;

  els.copyYesterdayBtn.classList.toggle('hidden', !canCopyYesterday);
  if (canCopyYesterday && !copyCooldownTimer && !isCopyingYesterday) {
    els.copyYesterdayBtn.disabled = false;
    els.copyYesterdayBtn.textContent = 'Dünkü Öğünleri Kopyala';
  }

  els.quickMealsStrip.textContent = '';

  const appendChip = (meal, isFav) => {
    const group = document.createElement('div');
    group.className = isFav ? 'quick-chip-group is-fav' : 'quick-chip-group';
    group.setAttribute('role', 'listitem');

    const addBtn = document.createElement('button');
    addBtn.type = 'button';
    addBtn.className = 'quick-chip-add';
    const labelSpan = document.createElement('span');
    labelSpan.textContent = meal.name || 'Öğün';
    const kcalSpan = document.createElement('span');
    kcalSpan.className = 'quick-chip-kcal';
    kcalSpan.textContent = `${formatNumberTR(meal.calories)} kcal`;
    addBtn.appendChild(labelSpan);
    addBtn.appendChild(kcalSpan);
    addBtn.addEventListener('click', () => {
      handleMealAdded(
        {
          name: meal.name,
          calories: meal.calories,
          protein_g: meal.protein_g,
          fat_g: meal.fat_g,
          carbs_g: meal.carbs_g,
        },
        'manual',
        { redirect: true, offerUndo: true }
      );
    });

    const starBtn = document.createElement('button');
    starBtn.type = 'button';
    starBtn.className = isFav ? 'quick-chip-star is-active' : 'quick-chip-star';
    starBtn.setAttribute(
      'aria-label',
      isFav ? `${meal.name} öğününü favorilerden çıkar` : `${meal.name} öğününü favorilere ekle`
    );
    starBtn.innerHTML = createStarSvg(isFav);
    starBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      handleToggleFavorite(meal);
    });

    group.appendChild(addBtn);
    group.appendChild(starBtn);
    els.quickMealsStrip.appendChild(group);
  };

  favorites.forEach((fav) => appendChip(fav, true));
  recents.forEach((recent) => appendChip(recent, false));

  const hasAny = canCopyYesterday || favorites.length > 0 || recents.length > 0;
  els.quickMealsSection.classList.toggle('hidden', !hasAny);
}

function renderMealList() {
  const { todayMeals } = appData;
  els.mealList.textContent = '';
  els.mealsCountLabel.textContent = `${todayMeals.length} kayıt`;
  els.mealEmptyState.classList.toggle('hidden', todayMeals.length > 0);

  [...todayMeals].reverse().forEach((meal) => {
    const li = document.createElement('li');
    li.className = 'meal-item';

    const info = document.createElement('div');
    info.className = 'meal-info';

    const name = document.createElement('p');
    name.className = 'meal-name';
    name.textContent = meal.name || 'Öğün';

    const meta = document.createElement('p');
    meta.className = 'meal-meta';
    const parts = [`${formatNumberTR(meal.calories)} kcal`];
    if (Number(meal.protein_g) > 0) parts.push(`${Math.round(meal.protein_g)} g P`);
    if (Number(meal.fat_g) > 0) parts.push(`${Math.round(meal.fat_g)} g Y`);
    if (Number(meal.carbs_g) > 0) parts.push(`${Math.round(meal.carbs_g)} g K`);
    if (meal.source === 'ai') parts.push('AI');
    meta.textContent = parts.join(' · ');

    info.appendChild(name);
    info.appendChild(meta);

    const actions = document.createElement('div');
    actions.className = 'meal-actions';

    const isFav = Boolean(findFavoriteMatch(meal));
    const favBtn = document.createElement('button');
    favBtn.type = 'button';
    favBtn.className = isFav ? 'icon-btn fav-btn is-active' : 'icon-btn fav-btn';
    favBtn.setAttribute(
      'aria-label',
      isFav ? `${name.textContent} öğününü favorilerden çıkar` : `${name.textContent} öğününü favorilere ekle`
    );
    favBtn.innerHTML = createStarSvg(isFav);
    favBtn.addEventListener('click', () => handleToggleFavorite(meal));

    const delBtn = document.createElement('button');
    delBtn.type = 'button';
    delBtn.className = 'icon-btn';
    delBtn.setAttribute('aria-label', `${name.textContent} öğününü sil`);
    delBtn.innerHTML =
      '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 6h18"/><path d="M8 6V4h8v2"/><path d="M19 6l-1 14H6L5 6"/></svg>';
    delBtn.addEventListener('click', () => handleDeleteMeal(meal.id));

    actions.appendChild(favBtn);
    actions.appendChild(delBtn);

    li.appendChild(info);
    li.appendChild(actions);
    els.mealList.appendChild(li);
  });
}

function renderProgressTab() {
  const today = getTodayLocal();
  const { weights, weekMeals, weekWater, weekDailyLogs, weekWorkouts, profile } = appData;

  renderWeightChart({
    containerEl: els.weightChartContainer,
    tooltipEl: els.weightChartTooltip,
    summaryEl: els.weightTrendSummary,
    cycleNoteEl: els.weightCycleNote,
    entries: weights,
  });

  // Real current calendar week (Mon–Sun) balance — ONLY logged days
  const weekly = computeWeeklyBalance({
    profile,
    weekDailyLogs,
    weekMeals,
    weekWorkouts,
    today,
  });
  const weekKeySet = new Set(weekly.weekKeys);

  const kcalByDay = new Map();
  weekMeals.forEach((m) => {
    if (!weekKeySet.has(m.log_date)) return;
    kcalByDay.set(m.log_date, (kcalByDay.get(m.log_date) || 0) + (Number(m.calories) || 0));
  });

  if (kcalByDay.size > 0) {
    const sum = Array.from(kcalByDay.values()).reduce((a, b) => a + b, 0);
    els.weeklyAvgKcal.textContent = `${formatNumberTR(Math.round(sum / kcalByDay.size))} kcal`;
    els.weeklyAvgKcalNote.textContent = `${kcalByDay.size} günlük kayıt ort.`;
  } else {
    els.weeklyAvgKcal.textContent = '—';
    els.weeklyAvgKcalNote.textContent = 'bu hafta kayıt yok';
  }

  els.progressWeeklyBalance.textContent = weekly.labelTr;
  els.progressWeeklyBalance.classList.toggle('is-weekly-over', weekly.isOver);

  // Weekly water average across logged days in current week
  const waterByDay = new Map();
  weekWater.forEach((w) => {
    if (!weekKeySet.has(w.log_date)) return;
    waterByDay.set(w.log_date, (waterByDay.get(w.log_date) || 0) + (Number(w.amount_ml) || 0));
  });
  if (waterByDay.size > 0) {
    const sum = Array.from(waterByDay.values()).reduce((a, b) => a + b, 0);
    els.weeklyAvgWater.textContent = `${formatNumberTR(Math.round(sum / waterByDay.size))} ml`;
    els.weeklyAvgWaterNote.textContent = `${waterByDay.size} günlük kayıt ort.`;
  } else {
    els.weeklyAvgWater.textContent = '—';
    els.weeklyAvgWaterNote.textContent = 'bu hafta kayıt yok';
  }
}

function renderSettingsTab() {
  const { profile } = appData;
  els.settingDisplayName.value = profile.display_name || 'Ayça';
  els.settingCalorieTarget.value = String(profile.calorie_target ?? 1500);
  els.settingWaterTarget.value = String(profile.water_target_ml ?? 2000);
  els.settingProteinTarget.value = String(profile.protein_target_g ?? 100);
  els.settingFatTarget.value = String(profile.fat_target_g ?? 50);
  els.settingStepTarget.value = String(profile.step_target ?? 6000);
  els.settingStepBaseline.value = String(profile.step_baseline ?? 4000);
  els.settingKcalPer1000.value = String(profile.kcal_per_1000_steps ?? 40);

  if (store.isDemo) {
    els.accountModeText.textContent =
      'Şu an Önizleme (Demo Modu) aktif ve temiz bir başlangıçla açılır. İstersen test için örnek verileri yükleyebilir veya her şeyi tekrar sıfırlayabilirsin.';
    els.accountModeText.classList.remove('hidden');
    els.demoClearDataBtn.classList.remove('hidden');
    els.demoApplySampleBtn.classList.remove('hidden');
    els.signOutBtn.classList.add('hidden');
    els.simTestMealBtn.disabled = false;
  } else {
    els.accountModeText.textContent = currentUserEmail || '';
    els.accountModeText.classList.toggle('hidden', !currentUserEmail);
    els.demoClearDataBtn.classList.add('hidden');
    els.demoApplySampleBtn.classList.add('hidden');
    els.signOutBtn.classList.remove('hidden');
    els.simTestMealBtn.disabled = false;
  }
}

function renderAll() {
  if (!appData) return;
  renderHeader();
  renderAddDateControls();
  renderMacroDrawer();
  renderAquarium();
  renderCaloriesAndMacros();
  renderStepsAndActivities();
  renderWater();
  renderMealList();
  renderQuickMealsStrip();
  if (!(activeTab === 'add' && activeAddSubTab === 'weight')) {
    syncWeightFormForSelectedDate();
  }
  if (activeTab === 'progress') {
    renderProgressTab();
  }
  if (els.collectionModal && !els.collectionModal.classList.contains('hidden')) {
    renderCollectionModal();
  }
  renderSettingsTab();
}

// ==========================================================================
// Actions
// ==========================================================================
async function refreshData() {
  appData = await store.loadDashboardData(getTodayLocal());
  if (sessionWaterGoalCelebrated === null) {
    sessionWaterGoalCelebrated = getTodayTotals().waterPct >= 100;
  }
  renderAll();
}

async function reconcileAndRenderTargetShift() {
  const { consumedKcal, dailyTarget } = getTodayTotals();
  const recon = await store.reconcileTodayGrowth({
    currentAquariumState: appData.aquariumState,
    todayCalories: consumedKcal,
    dailyTarget,
    triggerGrowth: false,
    hasMealsToday: (appData.todayMeals || []).length > 0,
  });
  appData.aquariumState = recon.aquariumState;
  renderAquarium();
  renderCaloriesAndMacros();
  renderStepsAndActivities();
  if (activeTab === 'progress') {
    renderProgressTab();
  }
}

async function handleToggleFavorite(meal) {
  try {
    const existing = findFavoriteMatch(meal);
    if (existing) {
      await store.removeFavoriteMeal(existing.id);
      await refreshData();
      showToast('Favorilerden çıkarıldı.');
    } else {
      await store.addFavoriteMeal({
        name: meal.name,
        calories: meal.calories,
        protein_g: meal.protein_g,
        fat_g: meal.fat_g,
        carbs_g: meal.carbs_g,
      });
      await refreshData();
      showToast('Favorilere eklendi.');
    }
  } catch {
    showToast('Favori güncellenemedi. Supabase kullanıyorsan favorite_meals tablosunun kurulu olduğundan emin ol.');
  }
}

async function handleCopyYesterdayMeals() {
  if (isCopyingYesterday || isYesterdaySelected()) return;
  const sourceMeals = appData?.yesterdayMeals || [];
  if (sourceMeals.length === 0) return;

  isCopyingYesterday = true;
  els.copyYesterdayBtn.disabled = true;
  els.copyYesterdayBtn.textContent = 'Kopyalanıyor...';

  try {
    const prevMilestones = snapshotMilestones();
    const { consumedKcal, dailyTarget } = getTodayTotals();
    const res = await store.copyMealsToDate(sourceMeals, getTodayLocal(), {
      currentAquariumState: appData.aquariumState,
      currentTodayCalories: consumedKcal,
      dailyTarget,
    });
    await refreshData();
    await evaluateAndPersistMilestones({ celebrate: false });
    els.copyYesterdayBtn.textContent = `Kopyalandı (${res.copiedCount})`;
    if (copyCooldownTimer) window.clearTimeout(copyCooldownTimer);
    copyCooldownTimer = window.setTimeout(() => {
      copyCooldownTimer = null;
      if (els.copyYesterdayBtn) {
        els.copyYesterdayBtn.disabled = false;
        els.copyYesterdayBtn.textContent = 'Dünkü Öğünleri Kopyala';
      }
    }, 4000);
    showToast(`Dünkü ${res.copiedCount} öğün bugüne kopyalandı.`);
    celebrateNewMilestones(prevMilestones);
    switchTab('today');
  } catch {
    els.copyYesterdayBtn.disabled = false;
    els.copyYesterdayBtn.textContent = 'Dünkü Öğünleri Kopyala';
    showToast('Dünkü öğünler kopyalanamadı. Lütfen tekrar dene.');
  } finally {
    isCopyingYesterday = false;
  }
}

async function handleMealAdded(payload, source, { redirect = true, offerUndo = false } = {}) {
  try {
    simulatedDaysGap = null;
    simulatedPreviewAquarium = null;
    els.simDaysRange.value = '0';
    els.simDaysLabel.textContent = 'Gerçek durum';

    const today = getTodayLocal();
    const targetDate = getSelectedAddDateKey();
    const isPast = targetDate < today;

    const prevMilestones = snapshotMilestones();
    const { consumedKcal, dailyTarget } = getTodayTotals();
    const { graduatedSpecies, growthOutcome, over, mealId } = await store.addMeal(
      { ...payload, source, log_date: targetDate },
      {
        currentAquariumState: appData.aquariumState,
        currentTodayCalories: consumedKcal,
        dailyTarget,
      }
    );
    await refreshData();
    if (!isPast) {
      await evaluateAndPersistMilestones({ celebrate: false });
    }

    const undoAction =
      offerUndo && mealId
        ? {
            label: 'Geri Al',
            onClick: () => handleDeleteMeal(mealId, { silent: false, customMsg: 'Son öğün geri alındı.' }),
          }
        : null;

    if (isPast) {
      showToast(`${payload.name || 'Öğün'} dün için kaydedildi.`, 3400, undoAction);
    } else if (growthOutcome === 'rolled_back') {
      showToast(
        `Biraz fazla yem düştü (+${formatNumberTR(over)} kcal) — bugünkü büyüme adımı duraklatıldı.`,
        3600,
        undoAction
      );
    } else if (growthOutcome === 'paused_overfeed') {
      showToast(
        `Öğün eklendi (+${formatNumberTR(over)} kcal fazla) — denge sağlanana kadar büyüme durakladı.`,
        3600,
        undoAction
      );
    } else if (graduatedSpecies) {
      const speciesMeta = getSpeciesMeta(graduatedSpecies);
      showToast(
        `Tebrikler! ${speciesMeta.nameTr} büyüdü ve akvaryuma katıldı. Yeni bir yumurta eklendi.`,
        3600,
        undoAction
      );
    } else if (growthOutcome === 'already_grew') {
      showToast('Öğün eklendi, su tazelendi. Balığın bugünkü büyüme adımını zaten aldı.', 3200, undoAction);
    } else {
      showToast('Öğün eklendi, akvaryum suyu tazelendi ve balığın büyüdü.', 3200, undoAction);
    }

    if (!isPast) {
      celebrateNewMilestones(prevMilestones);
    }

    if (redirect) {
      switchTab('today');
    }
    return true;
  } catch {
    showToast('Öğün kaydedilirken bir sorun oluştu. Tekrar deneyebilirsin.');
    return false;
  }
}

async function handleDeleteMeal(mealId, { customMsg = 'Öğün kaydı silindi.' } = {}) {
  try {
    await store.deleteMeal(mealId);
    await refreshData();
    await reconcileAndRenderTargetShift();
    showToast(customMsg);
  } catch {
    showToast('Kayıt silinemedi, lütfen tekrar dene.');
  }
}

async function handleAddActivity(e) {
  e.preventDefault();
  const name = els.activityName.value.trim();
  const kcal = Number(els.activityKcal.value);
  const duration = els.activityDuration.value ? Number(els.activityDuration.value) : null;

  if (!name) {
    showToast('Lütfen bir aktivite adı yaz.');
    return;
  }
  if (!Number.isFinite(kcal) || kcal <= 0) {
    showToast('Lütfen geçerli bir kalori değeri gir.');
    return;
  }

  const today = getTodayLocal();
  const targetDate = getSelectedAddDateKey();
  const isPast = targetDate < today;

  try {
    await store.addWorkoutEntry({
      name,
      calories_burned: kcal,
      duration_min: duration,
      log_date: targetDate,
    });
    const currentList = isPast ? (appData.yesterdayWorkouts || []) : (appData.todayWorkouts || []);
    const currentLog = isPast ? (appData.yesterdayDailyLog || {}) : (appData.dailyLog || {});
    await store.upsertDailyLog({
      is_workout: currentList.length + 1 > 0,
      workout_type: null,
      steps: currentLog.steps || 0,
      log_date: targetDate,
    });
    els.activityForm.reset();
    await refreshData();
    if (!isPast) {
      await reconcileAndRenderTargetShift();
    }
    showToast(
      isPast
        ? `${name} (+${formatNumberTR(kcal)} kcal) dün için kaydedildi.`
        : `${name} (+${formatNumberTR(kcal)} kcal) eklendi.`
    );
    switchTab('today');
  } catch {
    showToast('Aktivite kaydedilemedi. Supabase kullanıyorsan workout_entries tablosunun kurulu olduğundan emin ol.');
  }
}

async function handleDeleteActivity(entry) {
  const entryId = typeof entry === 'object' ? entry.id : entry;
  const entryDate = (typeof entry === 'object' && entry.log_date) ? entry.log_date : getTodayLocal();
  const isToday = entryDate === getTodayLocal();

  try {
    await store.deleteWorkoutEntry(entryId);
    const listForDate = isToday ? (appData.todayWorkouts || []) : (appData.yesterdayWorkouts || []);
    const logForDate = isToday ? (appData.dailyLog || {}) : (appData.yesterdayDailyLog || {});
    await store.upsertDailyLog({
      is_workout: Math.max(0, listForDate.length - 1) > 0,
      workout_type: null,
      steps: logForDate.steps || 0,
      log_date: entryDate,
    });
    await refreshData();
    if (isToday) {
      await reconcileAndRenderTargetShift();
    }
    showToast('Aktivite silindi.');
  } catch {
    showToast('Aktivite silinemedi.');
  }
}

async function saveSteps(nextStepsRaw) {
  const today = getTodayLocal();
  const targetDate = getSelectedAddDateKey();
  const isPast = targetDate < today;
  const cleanSteps = Math.min(MAX_STEPS_CAP, Math.max(0, Math.round(Number(nextStepsRaw) || 0)));
  try {
    const prevMilestones = snapshotMilestones();
    const workoutsForDate = getSelectedDateWorkouts();
    const savedLog = await store.upsertDailyLog({
      is_workout: workoutsForDate.length > 0,
      workout_type: null,
      steps: cleanSteps,
      log_date: targetDate,
    });
    if (isPast) {
      appData.yesterdayDailyLog = savedLog;
    } else {
      appData.dailyLog = savedLog;
    }
    appData.weekDailyLogs = [
      ...(appData.weekDailyLogs || []).filter((l) => l.log_date !== targetDate),
      savedLog,
    ];
    draftSteps = cleanSteps;
    await refreshData();
    if (!isPast) {
      await reconcileAndRenderTargetShift();
    }
    celebrateNewMilestones(prevMilestones);
    return { ok: true, isPast };
  } catch {
    showToast('Adım sayısı kaydedilemedi.');
    return { ok: false, isPast };
  }
}

async function handleAddWater(amountMl) {
  try {
    const prevWaterPct = appData ? getTodayTotals().waterPct : 0;
    const prevMilestones = snapshotMilestones();
    await store.addWater(amountMl);
    await refreshData();
    const { overKcal, waterPct } = getTodayTotals();
    const crossedGoalFirstTime =
      !sessionWaterGoalCelebrated && prevWaterPct < 100 && waterPct >= 100;
    if (crossedGoalFirstTime) {
      sessionWaterGoalCelebrated = true;
      if (aquariumEngine) {
        aquariumEngine.triggerFilterSparkleBurst();
      }
      showToast(`+${formatNumberTR(amountMl)} ml su eklendi — su hedefin doldu, filtre parladı!`, 3600);
    } else if (waterPct >= 100 && overKcal >= 101 && overKcal <= 350) {
      showToast(`+${formatNumberTR(amountMl)} ml su eklendi — su hedefin filtreyi hafifletti!`);
    } else {
      showToast(`+${formatNumberTR(amountMl)} ml su eklendi.`);
    }
    celebrateNewMilestones(prevMilestones);
  } catch {
    showToast('Su kaydı eklenemedi.');
  }
}

async function handleUndoWater() {
  try {
    const removed = await store.undoLastWater();
    if (!removed) return;
    await refreshData();
    showToast(`Son su kaydı (${formatNumberTR(removed.amount_ml)} ml) geri alındı.`);
  } catch {
    showToast('Son su kaydı geri alınamadı.');
  }
}

async function handleResetAquarium() {
  try {
    simulatedDaysGap = null;
    simulatedPreviewAquarium = null;
    els.simDaysRange.value = '0';
    els.simDaysLabel.textContent = 'Gerçek durum';
    appData.aquariumState = await store.resetAquarium(appData.aquariumState);
    renderAll();
    showToast('Akvaryum tertemiz oldu. Yeni bir yumurta ile sakince yeniden başladın.');
  } catch {
    showToast('Akvaryum sıfırlanırken bir sorun oluştu.');
  }
}

async function handleAiParse() {
  const text = els.aiMealInput.value.trim();
  els.aiNotice.classList.add('hidden');
  els.aiPreviewForm.classList.add('hidden');

  if (!text) {
    showToast('Önce ne yediğini kısaca yazabilir misin?');
    return;
  }

  els.aiParseBtn.disabled = true;
  els.aiParseBtn.textContent = 'Hesaplanıyor...';

  const result = await parseMealWithAI(text);

  els.aiParseBtn.disabled = false;
  els.aiParseBtn.textContent = 'Hesapla';

  if (!result.ok) {
    els.aiNoticeText.textContent = result.messageTr;
    els.aiNotice.classList.remove('hidden');
    return;
  }

  const d = result.data;
  els.aiPreviewName.value = d.summary_name;
  els.aiPreviewKcal.value = String(d.total_calories);
  els.aiPreviewProtein.value = String(d.total_protein_g);
  els.aiPreviewFat.value = String(d.total_fat_g);
  els.aiPreviewCarbs.value = String(d.total_carbs_g);

  if (d.note) {
    els.aiPreviewNote.textContent = d.note;
    els.aiPreviewNote.classList.remove('hidden');
  } else {
    els.aiPreviewNote.classList.add('hidden');
  }

  els.aiPreviewForm.classList.remove('hidden');
}

// ==========================================================================
// Event Binding
// ==========================================================================
function bindEvents() {
  els.navButtons.forEach((btn) => {
    btn.addEventListener('click', () => switchTab(btn.dataset.tab));
  });

  els.macroToggleBtn.addEventListener('click', () => {
    macroDrawerOpen = !macroDrawerOpen;
    renderMacroDrawer();
  });

  els.addDateTodayBtn.addEventListener('click', () => setAddDateMode('today'));
  els.addDateYesterdayBtn.addEventListener('click', () => setAddDateMode('yesterday'));
  els.copyYesterdayBtn.addEventListener('click', handleCopyYesterdayMeals);

  els.addSegBtns.forEach((btn) => {
    btn.addEventListener('click', () => setAddSubTab(btn.dataset.addSubtab));
  });

  // Quick-edit shortcuts on Bugün & Grafik
  els.tileSteps.addEventListener('click', () => openAddSubTab('steps'));
  els.tileActivities.addEventListener('click', () => openAddSubTab('sport'));
  els.activitiesAddShortcutBtn.addEventListener('click', () => openAddSubTab('sport'));
  els.mealsAddShortcutBtn.addEventListener('click', () => openAddSubTab('meal'));
  els.progressWeightBtn.addEventListener('click', () => openAddSubTab('weight'));

  // Collection & Decor Modal triggers
  if (els.openCollectionBtn) {
    els.openCollectionBtn.addEventListener('click', openCollectionModal);
  }
  if (els.progressCollectionBtn) {
    els.progressCollectionBtn.addEventListener('click', openCollectionModal);
  }
  if (els.collectionModalClose) {
    els.collectionModalClose.addEventListener('click', closeCollectionModal);
  }
  if (els.collectionModal) {
    els.collectionModal.addEventListener('click', (e) => {
      if (e.target === els.collectionModal) closeCollectionModal();
    });
  }
  if (els.expandAquariumBtn) {
    els.expandAquariumBtn.addEventListener('click', openFullscreenAquarium);
  }
  if (els.closeFullscreenBtn) {
    els.closeFullscreenBtn.addEventListener('click', closeFullscreenAquarium);
  }
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      if (isFullscreenAquarium) {
        closeFullscreenAquarium();
      } else {
        closeCollectionModal();
      }
    }
  });

  els.iosBannerClose.addEventListener('click', () => {
    els.iosBanner.classList.add('hidden');
    try {
      window.localStorage.setItem(IOS_BANNER_DISMISSED_KEY, '1');
    } catch {
      // Ignore storage error
    }
  });

  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredInstallPrompt = e;
    if (!isStandaloneMode()) {
      els.pwaInstallBtn.classList.remove('hidden');
    }
  });

  window.addEventListener('appinstalled', () => {
    deferredInstallPrompt = null;
    els.pwaInstallBtn.classList.add('hidden');
    els.iosBanner.classList.add('hidden');
  });

  els.pwaInstallBtn.addEventListener('click', async () => {
    if (!deferredInstallPrompt) return;
    await deferredInstallPrompt.prompt();
    const { outcome } = await deferredInstallPrompt.userChoice;
    if (outcome === 'accepted') {
      els.pwaInstallBtn.classList.add('hidden');
    }
    deferredInstallPrompt = null;
  });

  const syncOnline = () => {
    els.offlineBanner.classList.toggle('hidden', navigator.onLine);
  };
  window.addEventListener('online', syncOnline);
  window.addEventListener('offline', syncOnline);
  syncOnline();

  els.resetTankBtn.addEventListener('click', handleResetAquarium);
  els.exitSimBtn.addEventListener('click', () => {
    simulatedDaysGap = null;
    simulatedPreviewAquarium = null;
    isFullCollectionPreview = false;
    els.simDaysRange.value = '0';
    els.simDaysLabel.textContent = 'Gerçek durum';
    renderAquarium();
    if (els.collectionModal && !els.collectionModal.classList.contains('hidden')) {
      renderCollectionModal();
    }
  });

  // Draft steps editing (never auto-saves or leaves mid-edit)
  els.stepsInput.addEventListener('input', () => {
    const raw = Number(els.stepsInput.value);
    const clamped = Math.min(MAX_STEPS_CAP, Math.max(0, Math.round(Number.isFinite(raw) ? raw : 0)));
    if (Number.isFinite(raw) && raw > MAX_STEPS_CAP) {
      els.stepsInput.value = String(MAX_STEPS_CAP);
    }
    draftSteps = clamped;
    renderStepsDraftPreview();
  });

  els.stepQuickBtns.forEach((btn) => {
    btn.addEventListener('click', () => {
      const delta = Number(btn.dataset.addSteps) || 0;
      draftSteps = Math.min(MAX_STEPS_CAP, Math.max(0, draftSteps + delta));
      els.stepsInput.value = String(draftSteps);
      renderStepsDraftPreview();
    });
  });

  els.saveStepsBtn.addEventListener('click', async () => {
    const raw = Number(els.stepsInput.value);
    const finalSteps = Math.min(
      MAX_STEPS_CAP,
      Math.max(0, Math.round(Number.isFinite(raw) ? raw : draftSteps))
    );
    const { ok, isPast } = await saveSteps(finalSteps);
    if (ok) {
      showToast(isPast ? 'Adım sayın dün için kaydedildi.' : 'Adım sayın kaydedildi.');
      switchTab('today');
    }
  });

  // Flexible Activity Presets & Form
  els.activityPresetBtns.forEach((btn) => {
    btn.addEventListener('click', () => {
      const preset = ACTIVITY_PRESETS.find((p) => p.id === btn.dataset.presetId);
      if (!preset) return;
      els.activityName.value = preset.name;
      els.activityKcal.value = String(preset.calories_burned);
      els.activityDuration.value = String(preset.duration_min);
      els.activityKcal.focus();
    });
  });
  els.activityForm.addEventListener('submit', handleAddActivity);

  // Water buttons & undo
  els.waterQuickBtns.forEach((btn) => {
    btn.addEventListener('click', () => handleAddWater(Number(btn.dataset.addWater) || 0));
  });
  els.waterUndoBtn.addEventListener('click', handleUndoWater);

  // Meal Mode Switch
  els.mealModeAi.addEventListener('click', () => switchMealMode('ai'));
  els.mealModeManual.addEventListener('click', () => switchMealMode('manual'));
  els.aiSwitchManualBtn.addEventListener('click', () => switchMealMode('manual'));

  // AI Parse & Preview Confirm
  els.aiParseBtn.addEventListener('click', handleAiParse);
  els.aiCancelBtn.addEventListener('click', () => {
    els.aiPreviewForm.classList.add('hidden');
  });
  els.aiPreviewForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const kcal = Number(els.aiPreviewKcal.value);
    if (!Number.isFinite(kcal) || kcal <= 0) {
      showToast('Lütfen geçerli bir kalori değeri gir.');
      return;
    }
    const ok = await handleMealAdded(
      {
        name: els.aiPreviewName.value,
        calories: kcal,
        protein_g: els.aiPreviewProtein.value,
        fat_g: els.aiPreviewFat.value,
        carbs_g: els.aiPreviewCarbs.value,
      },
      'ai'
    );
    if (ok) {
      els.aiPreviewForm.classList.add('hidden');
      els.aiMealInput.value = '';
    }
  });

  // Manual Meal Submit
  els.mealManualForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const kcal = Number(els.manualMealKcal.value);
    if (!Number.isFinite(kcal) || kcal <= 0) {
      showToast('Lütfen geçerli bir kalori değeri gir.');
      return;
    }
    const ok = await handleMealAdded(
      {
        name: els.manualMealName.value,
        calories: kcal,
        protein_g: els.manualMealProtein.value,
        fat_g: els.manualMealFat.value,
        carbs_g: els.manualMealCarbs.value,
      },
      'manual'
    );
    if (ok) {
      els.mealManualForm.reset();
    }
  });

  // Weight Form (respects Bugün/Dün target date + optional Ödem / Regl flag)
  els.weightForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const val = Number(String(els.weightInput.value).replace(',', '.'));
    if (!Number.isFinite(val) || val < 25 || val > 300) {
      showToast('Lütfen 25–300 kg aralığında bir değer gir.');
      return;
    }
    const today = getTodayLocal();
    const targetDate = getSelectedAddDateKey();
    const isPast = targetDate < today;
    const isCycleBloat = Boolean(els.weightCycleToggle.checked);
    try {
      await store.upsertWeight(val, { log_date: targetDate, is_cycle_bloat: isCycleBloat });
      await refreshData();
      showToast(isPast ? 'Kilon dün için kaydedildi.' : 'Bugünkü kilon kaydedildi.');
      switchTab('progress');
    } catch {
      showToast('Kilo kaydedilirken bir sorun oluştu.');
    }
  });

  // Settings Save
  els.settingsForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      appData.profile = await store.saveProfile({
        display_name: els.settingDisplayName.value,
        calorie_target: els.settingCalorieTarget.value,
        water_target_ml: els.settingWaterTarget.value,
        protein_target_g: els.settingProteinTarget.value,
        fat_target_g: els.settingFatTarget.value,
        step_target: els.settingStepTarget.value,
        step_baseline: els.settingStepBaseline.value,
        kcal_per_1000_steps: els.settingKcalPer1000.value,
      });
      await reconcileAndRenderTargetShift();
      renderAll();
      showToast('Ayarların kaydedildi.');
    } catch {
      showToast('Ayarlar kaydedilirken bir sorun oluştu.');
    }
  });

  // Simulation Mode
  els.simDaysRange.addEventListener('input', () => {
    const val = Number(els.simDaysRange.value);
    simulatedDaysGap = val;
    els.simDaysLabel.textContent = `${val} gün boş (önizleme)`;
    renderAquarium();
  });

  els.simResetBtn.addEventListener('click', () => {
    simulatedDaysGap = null;
    simulatedPreviewAquarium = null;
    isFullCollectionPreview = false;
    els.simDaysRange.value = '0';
    els.simDaysLabel.textContent = 'Gerçek durum';
    renderAquarium();
    if (els.collectionModal && !els.collectionModal.classList.contains('hidden')) {
      renderCollectionModal();
    }
    showToast('Gerçek akvaryum görünümüne dönüldü.');
  });

  els.simTestMealBtn.addEventListener('click', async () => {
    simulatedDaysGap = null;
    isFullCollectionPreview = false;
    els.simDaysRange.value = '0';
    els.simDaysLabel.textContent = 'Gerçek durum';

    // Simulation Mode is strictly visual in both Demo and Supabase modes
    const base = simulatedPreviewAquarium || appData.aquariumState;
    const { aquariumState, graduatedSpecies } = await store.advanceDemoAquariumStep(base);
    simulatedPreviewAquarium = aquariumState;
    renderAquarium();
    if (graduatedSpecies) {
      showToast(`Önizleme: ${getSpeciesMeta(graduatedSpecies).nameTr} yetişti (gerçek veri ve koleksiyon değişmedi).`);
    } else {
      showToast('Önizleme: Büyüme adımı +1 gösterildi (gerçek veri değişmedi).');
    }
  });

  if (els.simPreviewAllBtn) {
    els.simPreviewAllBtn.addEventListener('click', () => {
      if (!appData) return;
      simulatedDaysGap = null;
      isFullCollectionPreview = true;
      els.simDaysRange.value = '0';
      els.simDaysLabel.textContent = 'Gerçek durum';

      const allSpeciesIds = FISH_SPECIES.map((s) => s.id);
      const allDecorIds = DECORATIONS.map((d) => d.id);
      const previewAdults = FISH_SPECIES.slice(0, FISH_SPECIES.length - 1);
      const eighthSpecies = FISH_SPECIES[FISH_SPECIES.length - 1];
      simulatedPreviewAquarium = {
        ...appData.aquariumState,
        current_fish_species: eighthSpecies.id,
        current_growth_stage: STEPS_TO_ADULT,
        fish_list: previewAdults.map((sp) => ({
          id: `preview-fish-${sp.id}`,
          species: sp.id,
          raised_on: getTodayLocal(),
        })),
        last_activity_date: getTodayLocal(),
        total_fish_raised: Math.max(Number(appData.aquariumState?.total_fish_raised || 0), allSpeciesIds.length),
        unlocked_decorations: allDecorIds,
        discovered_species: allSpeciesIds,
      };
      renderAquarium();
      if (els.collectionModal && !els.collectionModal.classList.contains('hidden')) {
        renderCollectionModal();
      }
      showToast('Önizleme: Tüm balıklar ve dekorlar gösteriliyor (gerçek veri değişmedi).');
      switchTab('today');
    });
  }

  // Demo Clear & Sample Data Load buttons
  els.demoClearDataBtn.addEventListener('click', async () => {
    store.clearDemoData();
    simulatedDaysGap = null;
    simulatedPreviewAquarium = null;
    selectedAddDateMode = 'today';
    if (copyCooldownTimer) {
      window.clearTimeout(copyCooldownTimer);
      copyCooldownTimer = null;
    }
    els.simDaysRange.value = '0';
    els.simDaysLabel.textContent = 'Gerçek durum';
    await refreshData();
    showToast('Tüm veriler temizlendi — bugün temiz bir sayfayla başlıyorsun.');
  });

  els.demoApplySampleBtn.addEventListener('click', async () => {
    store.applySampleDemoData();
    simulatedDaysGap = null;
    simulatedPreviewAquarium = null;
    selectedAddDateMode = 'today';
    if (copyCooldownTimer) {
      window.clearTimeout(copyCooldownTimer);
      copyCooldownTimer = null;
    }
    els.simDaysRange.value = '0';
    els.simDaysLabel.textContent = 'Gerçek durum';
    await refreshData();
    showToast('Örnek test verileri bu hafta için yüklendi.');
  });

  els.signOutBtn.addEventListener('click', async () => {
    await signOutUser();
    currentUserEmail = null;
    store.setUserId(null);
    appData = null;
    els.appShell.classList.add('hidden');
    els.authScreen.classList.remove('hidden');
  });

  // Supabase Login Form
  els.loginForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    els.loginError.classList.add('hidden');
    const email = els.loginEmail.value.trim();
    const password = els.loginPassword.value;

    if (!email || !password) {
      els.loginError.textContent = 'Lütfen e-posta ve şifreni gir.';
      els.loginError.classList.remove('hidden');
      return;
    }

    els.loginSubmit.disabled = true;
    els.loginSubmit.textContent = 'Giriş yapılıyor...';

    try {
      const { data, error } = await signInWithEmailPassword(email, password);
      if (error || !data?.user) {
        els.loginError.textContent = 'E-posta veya şifre eşleşmedi. Tekrar deneyebilirsin.';
        els.loginError.classList.remove('hidden');
        return;
      }
      currentUserEmail = data.user.email || email;
      store.setUserId(data.user.id);
      els.authScreen.classList.add('hidden');
      els.appShell.classList.remove('hidden');
      await refreshData();
    } catch {
      els.loginError.textContent = 'Giriş sırasında bir bağlantı sorunu oluştu.';
      els.loginError.classList.remove('hidden');
    } finally {
      els.loginSubmit.disabled = false;
      els.loginSubmit.textContent = 'Giriş Yap';
    }
  });
}

// ==========================================================================
// Service Worker & Boot
// ==========================================================================
function registerServiceWorker() {
  if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
    navigator.serviceWorker.register('./sw.js').catch(() => undefined);
  }
}

function initAquarium() {
  aquariumEngine = new AquariumEngine({
    tankEl: els.aquariumTank,
    decorLayerEl: els.tankDecorLayer,
    fishLayerEl: els.tankFishLayer,
    pelletLayerEl: els.tankPelletLayer,
    bubbleLayerEl: els.tankBubbleLayer,
    onFishTap: ({ speciesNameTr, stageLabelTr, isDead, overfeedLevel }) => {
      if (isDead) {
        showToast(`${speciesNameTr} dinleniyor — suyu tazeleyip yeniden başlayabilirsin.`);
      } else if (overfeedLevel === 3) {
        showToast(`${speciesNameTr} biraz yorgun ve tok görünüyor — filtre zorlanıyor.`);
      } else if (overfeedLevel === 2) {
        showToast(`${speciesNameTr} biraz ağırlaştı — akvaryumda fazla yem birikti.`);
      } else if (overfeedLevel === 1) {
        showToast(`${speciesNameTr} bekliyor — bugün büyüme biraz durakladı.`);
      } else {
        showToast(`${speciesNameTr} · ${stageLabelTr} aşamasında`);
      }
    },
  });
}

async function boot() {
  registerServiceWorker();
  initAquarium();
  bindEvents();
  maybeShowIosBanner();

  if (lightingTimerId) window.clearInterval(lightingTimerId);
  lightingTimerId = window.setInterval(() => {
    if (appData && aquariumEngine) renderAquarium();
  }, 5 * 60 * 1000);

  if (!isSupabaseConfigured()) {
    els.authScreen.classList.add('hidden');
    els.appShell.classList.remove('hidden');
    await refreshData();
    return;
  }

  const session = await getCurrentSession();
  if (session?.user) {
    currentUserEmail = session.user.email || null;
    store.setUserId(session.user.id);
    els.authScreen.classList.add('hidden');
    els.appShell.classList.remove('hidden');
    await refreshData();
  } else {
    currentUserEmail = null;
    els.appShell.classList.add('hidden');
    els.authScreen.classList.remove('hidden');
  }

  subscribeAuthChanges(async (_event, nextSession) => {
    if (nextSession?.user) {
      currentUserEmail = nextSession.user.email || null;
      store.setUserId(nextSession.user.id);
      els.authScreen.classList.add('hidden');
      els.appShell.classList.remove('hidden');
      await refreshData();
    } else {
      currentUserEmail = null;
      store.setUserId(null);
      appData = null;
      els.appShell.classList.add('hidden');
      els.authScreen.classList.remove('hidden');
    }
  });
}

boot();
