/**
 * Akvaryum Günlüğü — Main Application Controller
 * Vanilla ES module (zero build step compatible).
 */

import { STEPS_TO_ADULT } from './config.js';
import {
  addDays,
  formatHistoryDayLabel,
  formatNumberTR,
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
import {
  buildNoteAfterManualEdit,
  createEditableItemsEditor,
  createExpandableMealCard,
  renderHistoryDetailView,
  renderHistoryListView,
  sumMealItems,
} from './historyPanel.js';

const VALID_SPECIES_IDS = new Set(FISH_SPECIES.map((s) => s.id));
import { parseMealWithAI } from './aiMealParser.js';
import {
  ACTIVITY_PRESETS,
  computeDailyTargetBreakdown,
  computeStepBonusKcal,
  computeWeeklyBalance,
  DataStore,
  MAX_STEPS_CAP,
  scaleMealFields,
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
let historyTargetAddDate = null; // null => normal Ekle (always Bugün), YYYY-MM-DD => routed from Geçmiş
let historyModalOpen = false;
let historyView = 'list'; // 'list' | 'detail'
let historySelectedDate = null;
let historyDayData = null;
let historyExpandedMealId = null;
let todayExpandedMealId = null;
let todayMealBusy = false;
let historyBusy = false;
let historyDepth = 0; // 0=closed, 1=list, 2=detail, 3=expanded meal
let pendingHistoryPopSync = null;
let lastAiParsedDraft = null;
let aiItemsEditor = null;
let aiItemsOpen = false;
let aiItemsDirty = false;
let macroDrawerOpen = false;
let draftSteps = 0;
let isCopyingYesterday = false;
let copyCooldownTimer = null;
let copyModalOpen = false;
let copyModalPushedState = false;
let copyModalSelectedIds = new Set();
let portionTipOpen = false;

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

  // Ekle contextual notice (only shown when routed from Geçmiş), segmented controls & subpanels
  historyAddContext: $('history-add-context'),
  historyAddContextText: $('history-add-context-text'),
  historyAddBackBtn: $('history-add-back-btn'),
  addSegBtns: Array.from(document.querySelectorAll('.add-seg-btn')),
  addPanels: {
    meal: $('add-panel-meal'),
    sport: $('add-panel-sport'),
    steps: $('add-panel-steps'),
    weight: $('add-panel-weight'),
  },

  // History (Geçmiş) Modal
  openHistoryBtn: $('open-history-btn'),
  historyModal: $('history-modal'),
  historyViewList: $('history-view-list'),
  historyViewDetail: $('history-view-detail'),
  historyCloseBtn: $('history-close-btn'),
  historyDetailCloseBtn: $('history-detail-close-btn'),
  historyBackBtn: $('history-back-btn'),
  historyWeekAvg: $('history-week-avg'),
  historyDaysList: $('history-days-list'),
  historyDatePicker: $('history-date-picker'),
  historyDetailTitle: $('history-detail-title'),
  historyDetailBody: $('history-detail-body'),
  historyAddMealBtn: $('history-add-meal-btn'),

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
  portionTipBtn: $('portion-tip-btn'),
  portionTipPopover: $('portion-tip-popover'),
  quickMealsSection: $('quick-meals-section'),
  copyYesterdayBtn: $('copy-yesterday-btn'),
  copyYesterdayModal: $('copy-yesterday-modal'),
  copyYesterdayCloseBtn: $('copy-yesterday-close-btn'),
  copyYesterdayCancelBtn: $('copy-yesterday-cancel-btn'),
  copyYesterdayConfirmBtn: $('copy-yesterday-confirm-btn'),
  copyYesterdayToggleAll: $('copy-yesterday-toggle-all'),
  copyYesterdayList: $('copy-yesterday-list'),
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
  aiItemsSection: $('ai-items-section'),
  aiItemsToggleBtn: $('ai-items-toggle-btn'),
  aiItemsDrawer: $('ai-items-drawer'),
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
  return historyTargetAddDate || today;
}

function getSelectedDateDailyLog() {
  if (!appData) return { steps: 0, is_workout: false };
  return appData.dailyLog || { log_date: getTodayLocal(), steps: 0, is_workout: false };
}

function getSelectedDateWorkouts() {
  if (!appData) return [];
  return appData.todayWorkouts || [];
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
  const targetDate = getTodayLocal();
  const existing = (appData.weights || []).find((w) => w.log_date === targetDate);
  els.weightCardTitle.textContent = 'Bugünün Kilosu';
  if (document.activeElement !== els.weightInput) {
    els.weightInput.value = existing ? String(existing.weight_kg) : '';
  }
  els.weightCycleToggle.checked = Boolean(existing?.is_cycle_bloat);
}

function renderAddDateControls() {
  const hasHistoryTarget = Boolean(historyTargetAddDate);
  if (els.historyAddContext) {
    els.historyAddContext.classList.toggle('hidden', !hasHistoryTarget);
  }
  if (hasHistoryTarget && els.historyAddContextText) {
    const label = formatHistoryDayLabel(historyTargetAddDate, getTodayLocal());
    els.historyAddContextText.textContent = `Geçmişten seçili gün: ${label}`;
  }
}

function clearHistoryAddTarget() {
  historyTargetAddDate = null;
  renderAddDateControls();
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

function openAddSubTab(subTab) {
  clearHistoryAddTarget();
  setAddSubTab(subTab);
  if (activeTab !== 'add') {
    switchTab('add');
  } else {
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }
}

function switchTab(tabId, { preserveHistoryAddTarget = false } = {}) {
  if (!preserveHistoryAddTarget && historyTargetAddDate) {
    historyTargetAddDate = null;
  }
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

  // Ekle -> Spor list (always TODAY)
  const selectedWorkouts = getSelectedDateWorkouts();
  const selectedActivityKcal = selectedWorkouts.reduce(
    (sum, entry) => sum + Math.max(0, Number(entry?.calories_burned) || 0),
    0
  );
  els.activityTotalLabel.textContent = `+${formatNumberTR(selectedActivityKcal)} kcal`;
  els.activityEmptyState.textContent = 'Bugün henüz aktivite eklenmedi.';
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
  const canCopyYesterday = !historyTargetAddDate && yesterdayMeals.length > 0;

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
      const mealKey = normalizeMealKey(meal.name, meal.calories);
      const sourceMatch =
        Array.isArray(meal.items) && meal.items.length > 0
          ? meal
          : (appData.recentMeals || []).find(
              (r) =>
                normalizeMealKey(r.name, r.calories) === mealKey &&
                Array.isArray(r.items) &&
                r.items.length > 0
            ) || meal;
      const clonedItems = Array.isArray(sourceMatch.items)
        ? sourceMatch.items.map((it) => ({ ...it }))
        : [];
      const copiedNote =
        typeof sourceMatch.note === 'string' && sourceMatch.note.trim().length > 0
          ? sourceMatch.note.trim()
          : null;
      handleMealAdded(
        {
          name: meal.name,
          calories: meal.calories,
          protein_g: meal.protein_g,
          fat_g: meal.fat_g,
          carbs_g: meal.carbs_g,
          items: clonedItems,
          note: copiedNote,
        },
        sourceMatch.source === 'ai' ? 'ai' : 'manual',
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
  els.mealList.classList.add('meal-accordion-list');
  els.mealsCountLabel.textContent = `${todayMeals.length} kayıt`;
  els.mealEmptyState.classList.toggle('hidden', todayMeals.length > 0);

  if (todayExpandedMealId && !todayMeals.some((m) => m.id === todayExpandedMealId)) {
    todayExpandedMealId = null;
  }

  [...todayMeals].reverse().forEach((meal) => {
    const isFav = Boolean(findFavoriteMatch(meal));
    const favBtn = document.createElement('button');
    favBtn.type = 'button';
    favBtn.className = isFav ? 'icon-btn fav-btn is-active' : 'icon-btn fav-btn';
    favBtn.setAttribute(
      'aria-label',
      isFav
        ? `${meal.name || 'Öğün'} öğününü favorilerden çıkar`
        : `${meal.name || 'Öğün'} öğününü favorilere ekle`
    );
    favBtn.innerHTML = createStarSvg(isFav);
    favBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      handleToggleFavorite(meal);
    });

    const cardEl = createExpandableMealCard({
      meal,
      isExpanded: meal.id === todayExpandedMealId,
      isBusy: todayMealBusy,
      extraHeadAction: favBtn,
      tagName: 'li',
      callbacks: {
        onToggleMeal: (mealId) => {
          todayExpandedMealId = todayExpandedMealId === mealId ? null : mealId;
          renderMealList();
        },
        onScaleMeal: (m, factor) => runTodayScaleMeal(m, factor),
        onUpdateMeal: (m, updates) => runTodayUpdateMeal(m, updates),
        onDeleteMeal: (m) => runTodayDeleteMeal(m),
      },
    });
    els.mealList.appendChild(cardEl);
  });
}

async function runTodayMealAction(fn, errorMsg) {
  if (todayMealBusy) return;
  todayMealBusy = true;
  renderMealList();
  try {
    await fn();
  } catch {
    showToast(errorMsg);
  } finally {
    todayMealBusy = false;
    renderMealList();
  }
}

async function runTodayScaleMeal(meal, factor) {
  await runTodayMealAction(async () => {
    const scaled = scaleMealFields(meal, factor);
    await store.updateMeal(meal.id, scaled);
    await refreshData();
    await reconcileAndRenderTargetShift();
    const label = `×${String(factor).replace('.', ',')}`;
    showToast(`Porsiyon ${label} olarak güncellendi (${formatNumberTR(scaled.calories)} kcal).`);
  }, 'Porsiyon güncellenemedi.');
}

async function runTodayUpdateMeal(meal, updates) {
  const kcal = Number(updates.calories);
  if (!Number.isFinite(kcal) || kcal < 0) {
    showToast('Lütfen geçerli bir kalori değeri gir.');
    return;
  }
  await runTodayMealAction(async () => {
    const nextItems = Array.isArray(updates.items) ? updates.items : meal.items;
    await store.updateMeal(meal.id, {
      name: updates.name,
      calories: kcal,
      protein_g: updates.protein_g,
      fat_g: updates.fat_g,
      carbs_g: updates.carbs_g,
      items: nextItems,
      note: buildNoteAfterManualEdit(meal, { ...updates, calories: kcal, items: nextItems }),
    });
    await refreshData();
    await reconcileAndRenderTargetShift();
    showToast('Öğün güncellendi.');
  }, 'Öğün güncellenemedi.');
}

async function runTodayDeleteMeal(meal) {
  const snapshot = {
    log_date: meal.log_date,
    name: meal.name,
    calories: meal.calories,
    protein_g: meal.protein_g,
    fat_g: meal.fat_g,
    carbs_g: meal.carbs_g,
    source: meal.source,
    items: Array.isArray(meal.items) ? meal.items.map((it) => ({ ...it })) : [],
    note: typeof meal.note === 'string' && meal.note.trim().length > 0 ? meal.note.trim() : null,
    created_at: meal.created_at || null,
  };
  await runTodayMealAction(async () => {
    await store.deleteMeal(meal.id);
    if (todayExpandedMealId === meal.id) todayExpandedMealId = null;
    await refreshData();
    await reconcileAndRenderTargetShift();
    showToast('Öğün kaydı silindi.', 4200, {
      label: 'Geri Al',
      onClick: async () => {
        try {
          const { consumedKcal, dailyTarget } = getTodayTotals();
          await store.addMeal(snapshot, {
            currentAquariumState: appData.aquariumState,
            currentTodayCalories: consumedKcal,
            dailyTarget,
          });
          await refreshData();
          await reconcileAndRenderTargetShift();
          showToast('Öğün geri yüklendi.');
        } catch {
          showToast('Öğün geri yüklenemedi.');
        }
      },
    });
  }, 'Kayıt silinemedi, lütfen tekrar dene.');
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
  if (historyModalOpen && historyView === 'list') {
    renderCurrentHistoryList();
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

function togglePortionTip(forceState = null) {
  if (!els.portionTipBtn || !els.portionTipPopover) return;
  const next = forceState === null ? !portionTipOpen : Boolean(forceState);
  portionTipOpen = next;
  els.portionTipPopover.classList.toggle('hidden', !next);
  els.portionTipBtn.setAttribute('aria-expanded', String(next));
}

function autoGrowAiTextarea() {
  const ta = els.aiMealInput;
  if (!ta) return;
  const maxHeight = 180;
  ta.style.height = 'auto';
  const needed = ta.scrollHeight;
  if (needed > maxHeight) {
    ta.style.height = `${maxHeight}px`;
    ta.style.overflowY = 'auto';
  } else {
    ta.style.height = `${Math.max(76, needed)}px`;
    ta.style.overflowY = 'hidden';
  }
}

function resetAiTextarea() {
  const ta = els.aiMealInput;
  if (!ta) return;
  ta.style.height = '';
  ta.style.overflowY = 'hidden';
}

function hideCopyYesterdayModalDom() {
  copyModalOpen = false;
  if (els.copyYesterdayModal) {
    els.copyYesterdayModal.classList.add('hidden');
  }
  if (!historyModalOpen) {
    document.body.style.overflow = '';
  }
}

function updateCopyYesterdayFooter() {
  const meals = appData?.yesterdayMeals || [];
  let selectedCount = 0;
  let selectedKcal = 0;
  meals.forEach((m) => {
    if (copyModalSelectedIds.has(m.id)) {
      selectedCount += 1;
      selectedKcal += Math.round(Number(m.calories) || 0);
    }
  });

  if (els.copyYesterdayToggleAll) {
    const allSelected = meals.length > 0 && selectedCount === meals.length;
    els.copyYesterdayToggleAll.textContent = allSelected ? 'Temizle' : 'Tümünü seç';
    els.copyYesterdayToggleAll.classList.toggle('hidden', meals.length === 0);
  }
  if (els.copyYesterdayConfirmBtn) {
    els.copyYesterdayConfirmBtn.disabled = isCopyingYesterday || selectedCount === 0;
    els.copyYesterdayConfirmBtn.textContent =
      selectedCount > 0
        ? `Seçilenleri Kopyala (${selectedCount}) · ${formatNumberTR(selectedKcal)} kcal`
        : 'Seçilenleri Kopyala';
  }
}

function renderCopyYesterdayModal() {
  if (!els.copyYesterdayList) return;
  const meals = appData?.yesterdayMeals || [];
  els.copyYesterdayList.textContent = '';

  if (meals.length === 0) {
    const empty = document.createElement('p');
    empty.className = 'empty-state';
    empty.textContent = 'Dün için kopyalanacak öğün kaydı bulunamadı.';
    els.copyYesterdayList.appendChild(empty);
    updateCopyYesterdayFooter();
    return;
  }

  meals.forEach((meal) => {
    const isChecked = copyModalSelectedIds.has(meal.id);
    const label = document.createElement('label');
    label.className = isChecked ? 'copy-meal-row is-checked' : 'copy-meal-row';

    const checkbox = document.createElement('input');
    checkbox.type = 'checkbox';
    checkbox.checked = isChecked;
    checkbox.addEventListener('change', () => {
      if (checkbox.checked) {
        copyModalSelectedIds.add(meal.id);
      } else {
        copyModalSelectedIds.delete(meal.id);
      }
      label.classList.toggle('is-checked', checkbox.checked);
      updateCopyYesterdayFooter();
    });

    const textWrap = document.createElement('span');
    textWrap.className = 'copy-meal-text';
    const nameSpan = document.createElement('span');
    nameSpan.className = 'copy-meal-name';
    nameSpan.textContent = meal.name || 'Öğün';
    const kcalSpan = document.createElement('span');
    kcalSpan.className = 'copy-meal-kcal tabular';
    kcalSpan.textContent = `${formatNumberTR(meal.calories)} kcal`;
    textWrap.appendChild(nameSpan);
    textWrap.appendChild(kcalSpan);

    label.appendChild(checkbox);
    label.appendChild(textWrap);
    els.copyYesterdayList.appendChild(label);
  });

  updateCopyYesterdayFooter();
}

function openCopyYesterdayModal() {
  if (isCopyingYesterday || historyTargetAddDate || !els.copyYesterdayModal) return;
  const meals = appData?.yesterdayMeals || [];
  copyModalSelectedIds = new Set(meals.map((m) => m.id));
  copyModalOpen = true;
  renderCopyYesterdayModal();
  els.copyYesterdayModal.classList.remove('hidden');
  document.body.style.overflow = 'hidden';
  if (!copyModalPushedState) {
    copyModalPushedState = true;
    window.history.pushState({ aquariumCopyModal: true }, '');
  }
  if (els.copyYesterdayCloseBtn) els.copyYesterdayCloseBtn.focus();
}

function closeCopyYesterdayModal({ fromUserClick = false, afterClose = null } = {}) {
  if (!copyModalOpen) {
    if (typeof afterClose === 'function') afterClose();
    return;
  }
  const shouldPop = copyModalPushedState;
  copyModalPushedState = false;
  hideCopyYesterdayModalDom();

  if (fromUserClick && shouldPop) {
    pendingHistoryPopSync = () => {
      if (typeof afterClose === 'function') afterClose();
    };
    window.history.back();
  } else if (typeof afterClose === 'function') {
    afterClose();
  }
}

async function handleCopyYesterdayMeals() {
  if (isCopyingYesterday || historyTargetAddDate) return;
  const meals = appData?.yesterdayMeals || [];
  const sourceMeals = meals.filter((m) => copyModalSelectedIds.has(m.id));
  if (sourceMeals.length === 0) return;

  isCopyingYesterday = true;
  updateCopyYesterdayFooter();
  if (els.copyYesterdayConfirmBtn) {
    els.copyYesterdayConfirmBtn.textContent = 'Kopyalanıyor...';
  }
  els.copyYesterdayBtn.disabled = true;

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
    closeCopyYesterdayModal({
      fromUserClick: true,
      afterClose: () => {
        showToast(`${res.copiedCount} öğün bugüne kopyalandı.`);
        celebrateNewMilestones(prevMilestones);
        switchTab('today');
      },
    });
  } catch {
    els.copyYesterdayBtn.disabled = false;
    els.copyYesterdayBtn.textContent = 'Dünkü Öğünleri Kopyala';
    showToast('Dünkü öğünler kopyalanamadı. Lütfen tekrar dene.');
  } finally {
    isCopyingYesterday = false;
    updateCopyYesterdayFooter();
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
    const isFromHistory = Boolean(historyTargetAddDate);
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
            onClick: () => handleDeleteMeal(mealId, { customMsg: 'Son öğün geri alındı.' }),
          }
        : null;

    if (isPast) {
      const dateLabel = formatHistoryDayLabel(targetDate, today);
      showToast(`${payload.name || 'Öğün'} (${dateLabel}) kaydedildi.`, 3400, undoAction);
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
      if (isFromHistory) {
        const returnDate = targetDate;
        historyTargetAddDate = null;
        renderAddDateControls();
        switchTab('today');
        await openHistoryToDate(returnDate);
      } else {
        switchTab('today');
      }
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

  const targetDate = getTodayLocal();

  try {
    await store.addWorkoutEntry({
      name,
      calories_burned: kcal,
      duration_min: duration,
      log_date: targetDate,
    });
    const currentList = appData.todayWorkouts || [];
    const currentLog = appData.dailyLog || {};
    await store.upsertDailyLog({
      is_workout: currentList.length + 1 > 0,
      workout_type: null,
      steps: currentLog.steps || 0,
      log_date: targetDate,
    });
    els.activityForm.reset();
    await refreshData();
    await reconcileAndRenderTargetShift();
    showToast(`${name} (+${formatNumberTR(kcal)} kcal) eklendi.`);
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
  const targetDate = getTodayLocal();
  const cleanSteps = Math.min(MAX_STEPS_CAP, Math.max(0, Math.round(Number(nextStepsRaw) || 0)));
  try {
    const prevMilestones = snapshotMilestones();
    const workoutsForDate = appData.todayWorkouts || [];
    const savedLog = await store.upsertDailyLog({
      is_workout: workoutsForDate.length > 0,
      workout_type: null,
      steps: cleanSteps,
      log_date: targetDate,
    });
    appData.dailyLog = savedLog;
    appData.weekDailyLogs = [
      ...(appData.weekDailyLogs || []).filter((l) => l.log_date !== targetDate),
      savedLog,
    ];
    draftSteps = cleanSteps;
    await refreshData();
    await reconcileAndRenderTargetShift();
    celebrateNewMilestones(prevMilestones);
    return { ok: true, isPast: false };
  } catch {
    showToast('Adım sayısı kaydedilemedi.');
    return { ok: false, isPast: false };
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

function renderAiItemsToggle(count) {
  if (!els.aiItemsToggleBtn || !els.aiItemsDrawer) return;
  const caret = aiItemsOpen ? '▴' : '▾';
  els.aiItemsToggleBtn.textContent = `İçerik · ${count} kalem ${caret}`;
  els.aiItemsToggleBtn.setAttribute('aria-expanded', String(aiItemsOpen));
  els.aiItemsDrawer.classList.toggle('hidden', !aiItemsOpen);
}

function resetAiItemsPreview() {
  aiItemsEditor = null;
  aiItemsOpen = false;
  aiItemsDirty = false;
  if (els.aiItemsDrawer) els.aiItemsDrawer.textContent = '';
  if (els.aiItemsSection) els.aiItemsSection.classList.add('hidden');
}

function mountAiItemsPreview(items) {
  if (!els.aiItemsSection || !els.aiItemsDrawer) return;
  if (!Array.isArray(items) || items.length === 0) {
    resetAiItemsPreview();
    return;
  }

  aiItemsOpen = false;
  aiItemsDirty = false;
  els.aiItemsDrawer.textContent = '';
  aiItemsEditor = createEditableItemsEditor({
    items,
    emptyText: 'Besin kırılımı yok.',
    onChange: (nextItems, { recalcTotals }) => {
      aiItemsDirty = true;
      renderAiItemsToggle(nextItems.length);
      if (recalcTotals) {
        const sums = sumMealItems(nextItems);
        els.aiPreviewKcal.value = String(sums.calories);
        els.aiPreviewProtein.value = String(sums.protein_g);
        els.aiPreviewFat.value = String(sums.fat_g);
        els.aiPreviewCarbs.value = String(sums.carbs_g);
      }
    },
  });
  els.aiItemsDrawer.appendChild(aiItemsEditor.element);
  renderAiItemsToggle(items.length);
  els.aiItemsSection.classList.remove('hidden');
}

async function handleAiParse() {
  const text = els.aiMealInput.value.trim();
  els.aiNotice.classList.add('hidden');
  els.aiPreviewForm.classList.add('hidden');
  resetAiItemsPreview();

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
    lastAiParsedDraft = null;
    els.aiNoticeText.textContent = result.messageTr;
    els.aiNotice.classList.remove('hidden');
    return;
  }

  const d = result.data;
  lastAiParsedDraft = {
    items: Array.isArray(d.items) ? d.items : [],
    note: typeof d.note === 'string' ? d.note : '',
    total_calories: Number(d.total_calories) || 0,
    total_protein_g: Number(d.total_protein_g) || 0,
    total_fat_g: Number(d.total_fat_g) || 0,
    total_carbs_g: Number(d.total_carbs_g) || 0,
  };
  els.aiPreviewName.value = d.summary_name;
  els.aiPreviewKcal.value = String(d.total_calories);
  els.aiPreviewProtein.value = String(d.total_protein_g);
  els.aiPreviewFat.value = String(d.total_fat_g);
  els.aiPreviewCarbs.value = String(d.total_carbs_g);
  mountAiItemsPreview(lastAiParsedDraft.items);

  if (d.note) {
    els.aiPreviewNote.textContent = d.note;
    els.aiPreviewNote.classList.remove('hidden');
  } else {
    els.aiPreviewNote.classList.add('hidden');
  }

  els.aiPreviewForm.classList.remove('hidden');
}

// ==========================================================================
// History (Geçmiş) Modal Controller + Browser Back Button (pushState/popstate)
// ==========================================================================
function renderCurrentHistoryList() {
  if (!appData || !els.historyDaysList) return;
  renderHistoryListView({
    appData,
    weekAvgEl: els.historyWeekAvg,
    listEl: els.historyDaysList,
    datePickerEl: els.historyDatePicker,
    onSelectDate: (dateKey) => openHistoryDetail(dateKey),
  });
}

function renderCurrentHistoryDetail() {
  if (!appData || !historyDayData || !els.historyDetailBody) return;
  els.historyDetailTitle.textContent = formatHistoryDayLabel(
    historyDayData.log_date,
    getTodayLocal()
  );
  renderHistoryDetailView({
    dayData: historyDayData,
    profile: appData.profile,
    bodyEl: els.historyDetailBody,
    expandedMealId: historyExpandedMealId,
    isBusy: historyBusy,
    callbacks: {
      onAddWater: (amount) => runHistoryWaterAdd(amount),
      onSubtractWater: (amount) => runHistoryWaterSubtract(amount),
      onSetWaterTotal: (val) => runHistoryWaterSetTotal(val),
      onSaveSteps: (val) => runHistorySaveSteps(val),
      onSaveWeight: (val, isCycle) => runHistorySaveWeight(val, isCycle),
      onDeleteWeight: () => runHistoryDeleteWeight(),
      onAddWorkout: (payload) => runHistoryAddWorkout(payload),
      onDeleteWorkout: (entry) => runHistoryDeleteWorkout(entry),
      onToggleMeal: (mealId) => toggleHistoryExpandedMeal(mealId),
      onScaleMeal: (meal, factor) => runHistoryScaleMeal(meal, factor),
      onUpdateMeal: (meal, updates) => runHistoryUpdateMeal(meal, updates),
      onDeleteMeal: (meal) => runHistoryDeleteMeal(meal),
    },
  });
}

function showHistoryDom(view) {
  historyView = view;
  els.historyModal.classList.remove('hidden');
  document.body.style.overflow = 'hidden';
  els.historyViewList.classList.toggle('hidden', view !== 'list');
  els.historyViewDetail.classList.toggle('hidden', view !== 'detail');
}

function hideHistoryDom() {
  historyModalOpen = false;
  historyView = 'list';
  historySelectedDate = null;
  historyDayData = null;
  historyExpandedMealId = null;
  els.historyModal.classList.add('hidden');
  document.body.style.overflow = '';
}

function openHistoryModal({ pushHistory = true } = {}) {
  if (!appData || !els.historyModal) return;
  historyModalOpen = true;
  historyExpandedMealId = null;
  historySelectedDate = null;
  renderCurrentHistoryList();
  showHistoryDom('list');
  if (pushHistory && historyDepth === 0) {
    historyDepth = 1;
    window.history.pushState({ aquariumHistoryDepth: 1 }, '');
  }
  if (els.historyCloseBtn) els.historyCloseBtn.focus();
}

async function openHistoryDetail(dateKey, { pushHistory = true } = {}) {
  if (!appData || !dateKey) return;
  const today = getTodayLocal();
  const safeDate = dateKey > today ? today : dateKey;
  historyModalOpen = true;
  historySelectedDate = safeDate;
  historyExpandedMealId = null;
  showHistoryDom('detail');
  els.historyDetailTitle.textContent = formatHistoryDayLabel(safeDate, today);
  els.historyDetailBody.textContent = '';
  const loading = document.createElement('p');
  loading.className = 'empty-state';
  loading.textContent = 'Yükleniyor…';
  els.historyDetailBody.appendChild(loading);

  if (pushHistory) {
    if (historyDepth === 0) {
      historyDepth = 1;
      window.history.pushState({ aquariumHistoryDepth: 1 }, '');
      historyDepth = 2;
      window.history.pushState({ aquariumHistoryDepth: 2, date: safeDate }, '');
    } else if (historyDepth === 1) {
      historyDepth = 2;
      window.history.pushState({ aquariumHistoryDepth: 2, date: safeDate }, '');
    } else {
      historyDepth = 2;
      window.history.replaceState({ aquariumHistoryDepth: 2, date: safeDate }, '');
    }
  }

  try {
    historyDayData = await store.loadDayData(safeDate);
    if (historyModalOpen && historyView === 'detail' && historySelectedDate === safeDate) {
      renderCurrentHistoryDetail();
    }
  } catch {
    showToast('Gün verisi yüklenemedi.');
    backToHistoryList({ fromUserClick: true });
  }
}

async function openHistoryToDate(dateKey) {
  await openHistoryDetail(dateKey, { pushHistory: true });
}

function toggleHistoryExpandedMeal(mealId) {
  if (historyExpandedMealId === mealId) {
    if (historyDepth === 3) {
      historyExpandedMealId = null;
      historyDepth = 2;
      pendingHistoryPopSync = () => renderCurrentHistoryDetail();
      window.history.back();
      return;
    }
    historyExpandedMealId = null;
    renderCurrentHistoryDetail();
    return;
  }

  historyExpandedMealId = mealId;
  if (historyDepth === 2) {
    historyDepth = 3;
    window.history.pushState(
      { aquariumHistoryDepth: 3, date: historySelectedDate, mealId },
      ''
    );
  } else if (historyDepth === 3) {
    window.history.replaceState(
      { aquariumHistoryDepth: 3, date: historySelectedDate, mealId },
      ''
    );
  }
  renderCurrentHistoryDetail();
}

function backToHistoryList({ fromUserClick = false } = {}) {
  historyExpandedMealId = null;
  historySelectedDate = null;
  historyDayData = null;
  renderCurrentHistoryList();
  showHistoryDom('list');

  if (fromUserClick && historyDepth > 1) {
    const stepsBack = historyDepth - 1;
    historyDepth = 1;
    pendingHistoryPopSync = () => {};
    window.history.go(-stepsBack);
  }
}

function closeHistoryModal({ fromUserClick = false, afterClose = null } = {}) {
  if (!historyModalOpen) {
    if (typeof afterClose === 'function') afterClose();
    return;
  }
  const stepsBack = historyDepth;
  hideHistoryDom();
  historyDepth = 0;

  if (fromUserClick && stepsBack > 0) {
    pendingHistoryPopSync = () => {
      if (typeof afterClose === 'function') afterClose();
    };
    window.history.go(-stepsBack);
  } else if (typeof afterClose === 'function') {
    afterClose();
  }
}

async function syncAfterHistoryMutation(dateKey, { celebrate = false } = {}) {
  const prevMilestones = celebrate ? snapshotMilestones() : null;
  await refreshData();
  if (dateKey === getTodayLocal()) {
    await reconcileAndRenderTargetShift();
    if (celebrate && prevMilestones) {
      await evaluateAndPersistMilestones({ celebrate: false });
      celebrateNewMilestones(prevMilestones);
    }
  }
  if (historyModalOpen && historyView === 'detail' && historySelectedDate === dateKey) {
    historyDayData = await store.loadDayData(dateKey);
    renderCurrentHistoryDetail();
  }
}

async function runHistoryAction(fn, errorMsg) {
  if (historyBusy || !historySelectedDate) return;
  historyBusy = true;
  renderCurrentHistoryDetail();
  try {
    await fn(historySelectedDate);
  } catch {
    showToast(errorMsg);
  } finally {
    historyBusy = false;
    if (historyModalOpen && historyView === 'detail' && historyDayData) {
      renderCurrentHistoryDetail();
    }
  }
}

async function runHistoryWaterAdd(amountMl) {
  await runHistoryAction(async (dateKey) => {
    await store.addWater(amountMl, dateKey);
    await syncAfterHistoryMutation(dateKey, { celebrate: dateKey === getTodayLocal() });
    showToast(`+${formatNumberTR(amountMl)} ml su eklendi.`);
  }, 'Su kaydı eklenemedi.');
}

async function runHistoryWaterSubtract(amountMl) {
  await runHistoryAction(async (dateKey) => {
    const { removedMl } = await store.subtractWaterForDate(dateKey, amountMl);
    await syncAfterHistoryMutation(dateKey);
    if (removedMl > 0) {
      showToast(`-${formatNumberTR(removedMl)} ml su azaltıldı.`);
    }
  }, 'Su kaydı güncellenemedi.');
}

async function runHistoryWaterSetTotal(rawValue) {
  const parsed = Number(String(rawValue).replace(',', '.'));
  if (!Number.isFinite(parsed) || parsed < 0 || parsed > 15000) {
    showToast('Lütfen 0–15.000 ml aralığında bir değer gir.');
    return;
  }
  const cleanMl = Math.round(parsed);
  await runHistoryAction(async (dateKey) => {
    await store.setWaterTotalForDate(dateKey, cleanMl);
    await syncAfterHistoryMutation(dateKey, { celebrate: dateKey === getTodayLocal() });
    showToast(`Su toplamı ${formatNumberTR(cleanMl)} ml olarak güncellendi.`);
  }, 'Su toplamı kaydedilemedi.');
}

async function runHistorySaveSteps(rawValue) {
  const parsed = Number(rawValue);
  const cleanSteps = Math.min(
    MAX_STEPS_CAP,
    Math.max(0, Math.round(Number.isFinite(parsed) ? parsed : 0))
  );
  await runHistoryAction(async (dateKey) => {
    const workoutsCount = (historyDayData?.workouts || []).length;
    await store.upsertDailyLog({
      is_workout: workoutsCount > 0,
      workout_type: null,
      steps: cleanSteps,
      log_date: dateKey,
    });
    await syncAfterHistoryMutation(dateKey, { celebrate: dateKey === getTodayLocal() });
    showToast(`Adım sayısı (${formatNumberTR(cleanSteps)}) kaydedildi.`);
  }, 'Adım sayısı kaydedilemedi.');
}

async function runHistorySaveWeight(rawValue, isCycleBloat) {
  const val = Number(String(rawValue).replace(',', '.'));
  if (!Number.isFinite(val) || val < 25 || val > 300) {
    showToast('Lütfen 25–300 kg aralığında bir değer gir.');
    return;
  }
  await runHistoryAction(async (dateKey) => {
    await store.upsertWeight(val, {
      log_date: dateKey,
      is_cycle_bloat: Boolean(isCycleBloat),
    });
    await syncAfterHistoryMutation(dateKey);
    showToast('Kilo kaydı güncellendi.');
  }, 'Kilo kaydedilemedi.');
}

async function runHistoryDeleteWeight() {
  await runHistoryAction(async (dateKey) => {
    await store.deleteWeight(dateKey);
    await syncAfterHistoryMutation(dateKey);
    showToast('Kilo kaydı silindi.');
  }, 'Kilo kaydı silinemedi.');
}

async function runHistoryAddWorkout({ name, calories_burned, duration_min }) {
  const cleanName = String(name || '').trim();
  const kcal = Number(calories_burned);
  const duration = duration_min ? Number(duration_min) : null;
  if (!cleanName) {
    showToast('Lütfen bir aktivite adı yaz.');
    return;
  }
  if (!Number.isFinite(kcal) || kcal <= 0) {
    showToast('Lütfen geçerli bir kalori değeri gir.');
    return;
  }
  await runHistoryAction(async (dateKey) => {
    await store.addWorkoutEntry({
      name: cleanName,
      calories_burned: kcal,
      duration_min: duration,
      log_date: dateKey,
    });
    const currentSteps = historyDayData?.dailyLog?.steps || 0;
    await store.upsertDailyLog({
      is_workout: true,
      workout_type: null,
      steps: currentSteps,
      log_date: dateKey,
    });
    await syncAfterHistoryMutation(dateKey);
    showToast(`${cleanName} (+${formatNumberTR(kcal)} kcal) eklendi.`);
  }, 'Aktivite eklenemedi.');
}

async function runHistoryDeleteWorkout(entry) {
  await runHistoryAction(async (dateKey) => {
    await store.deleteWorkoutEntry(entry.id);
    const remainingCount = Math.max(0, (historyDayData?.workouts || []).length - 1);
    const currentSteps = historyDayData?.dailyLog?.steps || 0;
    await store.upsertDailyLog({
      is_workout: remainingCount > 0,
      workout_type: null,
      steps: currentSteps,
      log_date: dateKey,
    });
    await syncAfterHistoryMutation(dateKey);
    showToast('Aktivite silindi.');
  }, 'Aktivite silinemedi.');
}

async function runHistoryScaleMeal(meal, factor) {
  await runHistoryAction(async (dateKey) => {
    const scaled = scaleMealFields(meal, factor);
    await store.updateMeal(meal.id, scaled);
    await syncAfterHistoryMutation(dateKey);
    const label = `×${String(factor).replace('.', ',')}`;
    showToast(`Porsiyon ${label} olarak güncellendi (${formatNumberTR(scaled.calories)} kcal).`);
  }, 'Porsiyon güncellenemedi.');
}

async function runHistoryUpdateMeal(meal, updates) {
  const kcal = Number(updates.calories);
  if (!Number.isFinite(kcal) || kcal < 0) {
    showToast('Lütfen geçerli bir kalori değeri gir.');
    return;
  }
  await runHistoryAction(async (dateKey) => {
    const nextItems = Array.isArray(updates.items) ? updates.items : meal.items;
    await store.updateMeal(meal.id, {
      name: updates.name,
      calories: kcal,
      protein_g: updates.protein_g,
      fat_g: updates.fat_g,
      carbs_g: updates.carbs_g,
      items: nextItems,
      note: buildNoteAfterManualEdit(meal, { ...updates, calories: kcal, items: nextItems }),
    });
    await syncAfterHistoryMutation(dateKey);
    showToast('Öğün güncellendi.');
  }, 'Öğün güncellenemedi.');
}

async function runHistoryDeleteMeal(meal) {
  const snapshot = {
    log_date: meal.log_date,
    name: meal.name,
    calories: meal.calories,
    protein_g: meal.protein_g,
    fat_g: meal.fat_g,
    carbs_g: meal.carbs_g,
    source: meal.source,
    items: Array.isArray(meal.items) ? meal.items.map((it) => ({ ...it })) : [],
    note: typeof meal.note === 'string' && meal.note.trim().length > 0 ? meal.note.trim() : null,
    created_at: meal.created_at || null,
  };
  await runHistoryAction(async (dateKey) => {
    await store.deleteMeal(meal.id);
    if (historyExpandedMealId === meal.id) {
      if (historyDepth === 3) {
        historyDepth = 2;
        pendingHistoryPopSync = () => {};
        window.history.back();
      }
      historyExpandedMealId = null;
    }
    await syncAfterHistoryMutation(dateKey);
    showToast('Öğün silindi.', 4200, {
      label: 'Geri Al',
      onClick: async () => {
        try {
          const { consumedKcal, dailyTarget } = getTodayTotals();
          await store.addMeal(snapshot, {
            currentAquariumState: appData.aquariumState,
            currentTodayCalories: consumedKcal,
            dailyTarget,
          });
          await syncAfterHistoryMutation(snapshot.log_date);
          showToast('Öğün geri yüklendi.');
        } catch {
          showToast('Öğün geri yüklenemedi.');
        }
      },
    });
  }, 'Öğün silinemedi.');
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

  els.historyAddBackBtn.addEventListener('click', () => {
    const returnDate = historyTargetAddDate;
    clearHistoryAddTarget();
    if (returnDate) {
      switchTab('today');
      openHistoryToDate(returnDate);
    }
  });
  els.copyYesterdayBtn.addEventListener('click', openCopyYesterdayModal);
  if (els.copyYesterdayCloseBtn) {
    els.copyYesterdayCloseBtn.addEventListener('click', () =>
      closeCopyYesterdayModal({ fromUserClick: true })
    );
  }
  if (els.copyYesterdayCancelBtn) {
    els.copyYesterdayCancelBtn.addEventListener('click', () =>
      closeCopyYesterdayModal({ fromUserClick: true })
    );
  }
  if (els.copyYesterdayModal) {
    els.copyYesterdayModal.addEventListener('click', (e) => {
      if (e.target === els.copyYesterdayModal) closeCopyYesterdayModal({ fromUserClick: true });
    });
  }
  if (els.copyYesterdayToggleAll) {
    els.copyYesterdayToggleAll.addEventListener('click', () => {
      const meals = appData?.yesterdayMeals || [];
      if (copyModalSelectedIds.size === meals.length) {
        copyModalSelectedIds.clear();
      } else {
        copyModalSelectedIds = new Set(meals.map((m) => m.id));
      }
      renderCopyYesterdayModal();
    });
  }
  if (els.copyYesterdayConfirmBtn) {
    els.copyYesterdayConfirmBtn.addEventListener('click', handleCopyYesterdayMeals);
  }

  // Portion tip (?) popover
  if (els.portionTipBtn && els.portionTipPopover) {
    els.portionTipBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      togglePortionTip();
    });
    els.portionTipPopover.addEventListener('click', (e) => e.stopPropagation());
    document.addEventListener('click', () => {
      if (portionTipOpen) togglePortionTip(false);
    });
  }

  // Auto-grow AI meal textarea
  if (els.aiMealInput) {
    els.aiMealInput.addEventListener('input', autoGrowAiTextarea);
  }

  // History (Geçmiş) Modal Triggers
  if (els.openHistoryBtn) {
    els.openHistoryBtn.addEventListener('click', () => openHistoryModal());
  }
  if (els.weeklyBalanceNote) {
    els.weeklyBalanceNote.addEventListener('click', () => openHistoryModal());
  }
  if (els.historyCloseBtn) {
    els.historyCloseBtn.addEventListener('click', () => closeHistoryModal({ fromUserClick: true }));
  }
  if (els.historyDetailCloseBtn) {
    els.historyDetailCloseBtn.addEventListener('click', () => closeHistoryModal({ fromUserClick: true }));
  }
  if (els.historyBackBtn) {
    els.historyBackBtn.addEventListener('click', () => backToHistoryList({ fromUserClick: true }));
  }
  if (els.historyModal) {
    els.historyModal.addEventListener('click', (e) => {
      if (e.target === els.historyModal) closeHistoryModal({ fromUserClick: true });
    });
  }
  if (els.historyDatePicker) {
    els.historyDatePicker.addEventListener('change', (e) => {
      const picked = e.target.value;
      if (!picked) return;
      e.target.value = '';
      openHistoryDetail(picked, { pushHistory: true });
    });
  }
  if (els.historyAddMealBtn) {
    els.historyAddMealBtn.addEventListener('click', () => {
      const targetDate = historySelectedDate || getTodayLocal();
      closeHistoryModal({
        fromUserClick: true,
        afterClose: () => {
          historyTargetAddDate = targetDate;
          setAddSubTab('meal');
          switchTab('add', { preserveHistoryAddTarget: true });
        },
      });
    });
  }

  window.addEventListener('popstate', (e) => {
    if (pendingHistoryPopSync) {
      const fn = pendingHistoryPopSync;
      pendingHistoryPopSync = null;
      fn();
      return;
    }
    if (copyModalOpen && !e.state?.aquariumCopyModal) {
      copyModalPushedState = false;
      hideCopyYesterdayModalDom();
      return;
    }
    const nextDepth = Number(e.state?.aquariumHistoryDepth || 0);
    if (nextDepth === 0) {
      if (historyModalOpen) {
        hideHistoryDom();
        historyDepth = 0;
      }
      return;
    }
    if (nextDepth === 1) {
      historyDepth = 1;
      historyExpandedMealId = null;
      historySelectedDate = null;
      historyDayData = null;
      historyModalOpen = true;
      renderCurrentHistoryList();
      showHistoryDom('list');
      return;
    }
    if (nextDepth === 2) {
      historyDepth = 2;
      historyExpandedMealId = null;
      const dateKey = e.state?.date || historySelectedDate || getTodayLocal();
      if (historyDayData && historyDayData.log_date === dateKey) {
        historyModalOpen = true;
        showHistoryDom('detail');
        renderCurrentHistoryDetail();
      } else {
        openHistoryDetail(dateKey, { pushHistory: false });
      }
      return;
    }
    if (nextDepth === 3) {
      historyDepth = 3;
      historyExpandedMealId = e.state?.mealId || null;
      historyModalOpen = true;
      showHistoryDom('detail');
      renderCurrentHistoryDetail();
    }
  });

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
      if (portionTipOpen) {
        togglePortionTip(false);
      } else if (isFullscreenAquarium) {
        closeFullscreenAquarium();
      } else if (copyModalOpen) {
        closeCopyYesterdayModal({ fromUserClick: true });
      } else if (historyModalOpen) {
        closeHistoryModal({ fromUserClick: true });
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
    const { ok } = await saveSteps(finalSteps);
    if (ok) {
      showToast('Adım sayın kaydedildi.');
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
  if (els.aiItemsToggleBtn) {
    els.aiItemsToggleBtn.addEventListener('click', () => {
      aiItemsOpen = !aiItemsOpen;
      const count = aiItemsEditor ? aiItemsEditor.getItems().length : 0;
      renderAiItemsToggle(count);
    });
  }
  els.aiCancelBtn.addEventListener('click', () => {
    lastAiParsedDraft = null;
    resetAiItemsPreview();
    els.aiPreviewForm.classList.add('hidden');
  });
  els.aiPreviewForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const kcal = Number(els.aiPreviewKcal.value);
    if (!Number.isFinite(kcal) || kcal <= 0) {
      showToast('Lütfen geçerli bir kalori değeri gir.');
      return;
    }
    let itemsToSave = [];
    let noteToSave = '';
    if (lastAiParsedDraft) {
      noteToSave = lastAiParsedDraft.note || '';
      if (aiItemsEditor) {
        const draftItems = aiItemsEditor.getItems();
        const origKcal = Number(lastAiParsedDraft.total_calories) || 0;
        if (!aiItemsDirty && origKcal > 0 && Math.abs(kcal - origKcal) > 2) {
          itemsToSave = scaleMealFields({ items: draftItems }, kcal / origKcal).items;
        } else {
          itemsToSave = draftItems;
        }
      } else {
        const origKcal = Number(lastAiParsedDraft.total_calories) || 0;
        if (origKcal > 0 && Math.abs(kcal - origKcal) > 2) {
          itemsToSave = scaleMealFields({ items: lastAiParsedDraft.items }, kcal / origKcal).items;
        } else {
          itemsToSave = lastAiParsedDraft.items || [];
        }
      }
    }
    const ok = await handleMealAdded(
      {
        name: els.aiPreviewName.value,
        calories: kcal,
        protein_g: els.aiPreviewProtein.value,
        fat_g: els.aiPreviewFat.value,
        carbs_g: els.aiPreviewCarbs.value,
        items: itemsToSave,
        note: noteToSave || null,
      },
      'ai'
    );
    if (ok) {
      lastAiParsedDraft = null;
      resetAiItemsPreview();
      els.aiPreviewForm.classList.add('hidden');
      els.aiMealInput.value = '';
      resetAiTextarea();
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
        items: [],
        note: null,
      },
      'manual'
    );
    if (ok) {
      els.mealManualForm.reset();
    }
  });

  // Weight Form (always TODAY + optional Ödem / Regl flag)
  els.weightForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const val = Number(String(els.weightInput.value).replace(',', '.'));
    if (!Number.isFinite(val) || val < 25 || val > 300) {
      showToast('Lütfen 25–300 kg aralığında bir değer gir.');
      return;
    }
    const targetDate = getTodayLocal();
    const isCycleBloat = Boolean(els.weightCycleToggle.checked);
    try {
      await store.upsertWeight(val, { log_date: targetDate, is_cycle_bloat: isCycleBloat });
      await refreshData();
      showToast('Bugünkü kilon kaydedildi.');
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
    historyTargetAddDate = null;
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
    historyTargetAddDate = null;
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
