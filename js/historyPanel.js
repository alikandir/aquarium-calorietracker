/**
 * Geçmiş (History) Modal Renderer
 * - View 1: 7-day rolling summary list + calm 7-day average + date picker
 * - View 2: Selected day detail with full editing (water, steps, weight, workouts,
 *           expandable meals with AI items/note, ×0.5/×1.5/×2 scaling, edit, delete)
 */

import {
  formatHistoryDayLabel,
  formatNumberTR,
  getRecentDateKeys,
  getTodayLocal,
} from './dateUtils.js';
import {
  ACTIVITY_PRESETS,
  computeDailyTargetBreakdown,
  computeStepBonusKcal,
  MAX_STEPS_CAP,
} from './storage.js';

function formatLitersTR(ml) {
  const liters = Math.max(0, Number(ml) || 0) / 1000;
  return `${liters.toLocaleString('tr-TR', {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  })} L`;
}

function formatWaterCompact(ml) {
  const clean = Math.max(0, Math.round(Number(ml) || 0));
  if (clean >= 1000) return formatLitersTR(clean);
  return `${formatNumberTR(clean)} ml`;
}

function createChevronRightSvg() {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('width', '18');
  svg.setAttribute('height', '18');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '2');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');
  svg.classList.add('history-day-chevron');
  const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  path.setAttribute('d', 'm9 18 6-6-6-6');
  svg.appendChild(path);
  return svg;
}

function createChevronDownSvg() {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('width', '18');
  svg.setAttribute('height', '18');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '2');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');
  svg.classList.add('history-meal-chevron');
  const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  path.setAttribute('d', 'm6 9 6 6 6-6');
  svg.appendChild(path);
  return svg;
}

function createTrashSvg() {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('width', '17');
  svg.setAttribute('height', '17');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '1.9');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');
  ['M3 6h18', 'M8 6V4h8v2', 'M19 6l-1 14H6L5 6'].forEach((d) => {
    const p = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    p.setAttribute('d', d);
    svg.appendChild(p);
  });
  return svg;
}

function makeEl(tag, className, textContent = null) {
  const el = document.createElement(tag);
  if (className) el.className = className;
  if (textContent !== null) el.textContent = textContent;
  return el;
}

/**
 * Render View 1: 7-day summary list + calm 1-line average.
 */
export function renderHistoryListView({ appData, weekAvgEl, listEl, datePickerEl, onSelectDate }) {
  if (!appData || !listEl || !weekAvgEl) return;

  const today = getTodayLocal();
  if (datePickerEl) {
    datePickerEl.max = today;
  }

  // Newest to oldest (7 days ending today)
  const keys = getRecentDateKeys(7, today).reverse();

  const mealsByDate = new Map();
  (appData.weekMeals || []).forEach((m) => {
    if (!m?.log_date) return;
    const prev = mealsByDate.get(m.log_date) || { count: 0, kcal: 0 };
    mealsByDate.set(m.log_date, {
      count: prev.count + 1,
      kcal: prev.kcal + (Number(m.calories) || 0),
    });
  });

  const waterByDate = new Map();
  (appData.weekWater || []).forEach((w) => {
    if (!w?.log_date) return;
    waterByDate.set(w.log_date, (waterByDate.get(w.log_date) || 0) + (Number(w.amount_ml) || 0));
  });

  const logByDate = new Map();
  (appData.weekDailyLogs || []).forEach((l) => {
    if (l?.log_date) logByDate.set(l.log_date, l);
  });

  const workoutsByDate = new Map();
  (appData.weekWorkouts || []).forEach((w) => {
    if (!w?.log_date) return;
    workoutsByDate.set(w.log_date, (workoutsByDate.get(w.log_date) || 0) + 1);
  });

  const weightByDate = new Map();
  (appData.weights || []).forEach((w) => {
    if (w?.log_date) weightByDate.set(w.log_date, w);
  });

  let kcalSum = 0;
  let kcalDays = 0;
  let waterSum = 0;
  let waterDays = 0;
  let stepsSum = 0;
  let stepsDays = 0;

  listEl.textContent = '';

  keys.forEach((dateKey) => {
    const mealInfo = mealsByDate.get(dateKey) || { count: 0, kcal: 0 };
    const waterMl = Math.round(waterByDate.get(dateKey) || 0);
    const steps = Math.max(0, Math.round(Number(logByDate.get(dateKey)?.steps || 0)));
    const workoutCount = workoutsByDate.get(dateKey) || 0;
    const weightRow = weightByDate.get(dateKey) || null;

    if (mealInfo.count > 0) {
      kcalSum += mealInfo.kcal;
      kcalDays += 1;
    }
    if (waterMl > 0) {
      waterSum += waterMl;
      waterDays += 1;
    }
    if (steps > 0) {
      stepsSum += steps;
      stepsDays += 1;
    }

    const isEmpty =
      mealInfo.count === 0 &&
      waterMl === 0 &&
      steps === 0 &&
      workoutCount === 0 &&
      !weightRow;

    const rowBtn = document.createElement('button');
    rowBtn.type = 'button';
    rowBtn.className = isEmpty ? 'history-day-row is-empty' : 'history-day-row';
    rowBtn.setAttribute('role', 'listitem');

    const mainDiv = makeEl('div', 'history-day-main');
    mainDiv.appendChild(makeEl('span', 'history-day-date', formatHistoryDayLabel(dateKey, today)));

    const parts = [];
    if (isEmpty) {
      parts.push('Kayıt yok');
    } else {
      if (mealInfo.count > 0) parts.push(`${formatNumberTR(mealInfo.kcal)} kcal`);
      if (waterMl > 0) parts.push(`${formatWaterCompact(waterMl)} su`);
      if (steps > 0) parts.push(`${formatNumberTR(steps)} adım`);
      if (weightRow) {
        const wStr = Number(weightRow.weight_kg).toLocaleString('tr-TR', {
          minimumFractionDigits: 1,
          maximumFractionDigits: 1,
        });
        parts.push(`${wStr} kg`);
      }
      if (parts.length === 0 && workoutCount > 0) {
        parts.push(`${workoutCount} spor`);
      }
    }

    mainDiv.appendChild(makeEl('span', 'history-day-metrics tabular', parts.join(' · ')));
    rowBtn.appendChild(mainDiv);
    rowBtn.appendChild(createChevronRightSvg());
    rowBtn.addEventListener('click', () => onSelectDate(dateKey));
    listEl.appendChild(rowBtn);
  });

  if (kcalDays === 0 && waterDays === 0 && stepsDays === 0) {
    weekAvgEl.textContent = 'Son 7 günde henüz kayıt yok.';
  } else {
    const avgParts = [];
    if (kcalDays > 0) avgParts.push(`${formatNumberTR(Math.round(kcalSum / kcalDays))} kcal`);
    if (waterDays > 0) avgParts.push(`${formatLitersTR(Math.round(waterSum / waterDays))} su`);
    if (stepsDays > 0) avgParts.push(`${formatNumberTR(Math.round(stepsSum / stepsDays))} adım`);
    weekAvgEl.textContent = `Ort: ${avgParts.join(' · ')} (kayıtlı günlere göre)`;
  }
}

const MANUAL_EDIT_NOTE = 'Toplam elle güncellendi';

function round1(val) {
  return Math.max(0, Math.round((Number(val) || 0) * 10) / 10);
}

function cloneItems(items) {
  if (!Array.isArray(items)) return [];
  return items.map((it) => ({
    name: String(it?.name || '').slice(0, 60),
    portion: String(it?.portion || '').slice(0, 60),
    calories: Math.max(0, Math.round(Number(it?.calories) || 0)),
    protein_g: round1(it?.protein_g),
    fat_g: round1(it?.fat_g),
    carbs_g: round1(it?.carbs_g),
  }));
}

export function sumMealItems(items = []) {
  return (Array.isArray(items) ? items : []).reduce(
    (acc, it) => ({
      calories: acc.calories + Math.max(0, Math.round(Number(it?.calories) || 0)),
      protein_g: round1(acc.protein_g + Math.max(0, Number(it?.protein_g) || 0)),
      fat_g: round1(acc.fat_g + Math.max(0, Number(it?.fat_g) || 0)),
      carbs_g: round1(acc.carbs_g + Math.max(0, Number(it?.carbs_g) || 0)),
    }),
    { calories: 0, protein_g: 0, fat_g: 0, carbs_g: 0 }
  );
}

/**
 * Append "Toplam elle güncellendi" note only when a meal with item breakdown
 * has saved totals that actually diverge from its item sums.
 */
export function buildNoteAfterManualEdit(meal, updates) {
  const existingNote = typeof meal?.note === 'string' ? meal.note.trim() : '';
  const itemsToCheck = Array.isArray(updates.items)
    ? updates.items
    : (Array.isArray(meal?.items) ? meal.items : []);
  if (itemsToCheck.length === 0) {
    return existingNote.length > 0 ? existingNote : null;
  }

  const sums = sumMealItems(itemsToCheck);
  const divergesFromItems =
    Math.abs(Math.round(Number(updates.calories) || 0) - sums.calories) > 2 ||
    Math.abs(round1(updates.protein_g) - sums.protein_g) > 0.5 ||
    Math.abs(round1(updates.fat_g) - sums.fat_g) > 0.5 ||
    Math.abs(round1(updates.carbs_g) - sums.carbs_g) > 0.5;

  if (!divergesFromItems) {
    return existingNote.length > 0 ? existingNote : null;
  }
  if (existingNote.includes(MANUAL_EDIT_NOTE)) {
    return existingNote;
  }
  return existingNote ? `${existingNote} · ${MANUAL_EDIT_NOTE}`.slice(0, 240) : MANUAL_EDIT_NOTE;
}

/**
 * Shared editable items list component used by:
 * - Registered meal accordions (Bugün & Geçmiş)
 * - Ekle -> AI preview drawer
 * Keeps all changes in local draft state until the parent saves/confirms.
 */
export function createEditableItemsEditor({
  items = [],
  isBusy = false,
  emptyText = 'Besin kırılımı yok.',
  onChange = () => {},
}) {
  let draftItems = cloneItems(items);
  let editingIdx = null;
  const wrap = makeEl('div', 'editable-items-wrap');

  function formatItemSummary(it) {
    const label = it.portion ? `${it.name || 'Yeni kalem'} · ${it.portion}` : (it.name || 'Yeni kalem');
    const meta = [];
    if (Number(it.protein_g) > 0) meta.push(`${it.protein_g} g P`);
    if (Number(it.fat_g) > 0) meta.push(`${it.fat_g} g Y`);
    if (Number(it.carbs_g) > 0) meta.push(`${it.carbs_g} g K`);
    return { label, kcal: `${formatNumberTR(it.calories)} kcal`, metaText: meta.join(' · ') };
  }

  function render({ focusNewName = false } = {}) {
    wrap.textContent = '';

    if (draftItems.length === 0) {
      const hint = makeEl('p', 'empty-state', emptyText);
      hint.style.fontSize = '0.78rem';
      hint.style.margin = '0';
      wrap.appendChild(hint);
    } else {
      const ul = makeEl('ul', 'history-items-list');
      draftItems.forEach((it, idx) => {
        const li = makeEl('li', 'history-item-row');
        const head = makeEl('div', 'editable-item-head');

        const summaryBtn = makeEl('button', 'editable-item-summary');
        summaryBtn.type = 'button';
        summaryBtn.disabled = isBusy;
        summaryBtn.setAttribute('aria-expanded', String(editingIdx === idx));

        const top = makeEl('div', 'history-item-top');
        const titleSpan = makeEl('span', null, '');
        const kcalStrong = makeEl('strong', 'tabular', '');
        top.appendChild(titleSpan);
        top.appendChild(kcalStrong);
        const metaSpan = makeEl('span', 'history-item-meta', '');
        summaryBtn.appendChild(top);
        summaryBtn.appendChild(metaSpan);

        const refreshRowSummary = () => {
          const s = formatItemSummary(draftItems[idx]);
          titleSpan.textContent = s.label;
          kcalStrong.textContent = s.kcal;
          metaSpan.textContent = s.metaText;
          metaSpan.classList.toggle('hidden', !s.metaText);
        };
        refreshRowSummary();

        summaryBtn.addEventListener('click', () => {
          editingIdx = editingIdx === idx ? null : idx;
          render();
        });

        const removeBtn = makeEl('button', 'editable-item-remove', '×');
        removeBtn.type = 'button';
        removeBtn.disabled = isBusy;
        removeBtn.setAttribute('aria-label', `${it.name || 'Kalem'} kalemini çıkar`);
        removeBtn.addEventListener('click', () => {
          draftItems.splice(idx, 1);
          if (editingIdx === idx) {
            editingIdx = null;
          } else if (editingIdx !== null && editingIdx > idx) {
            editingIdx -= 1;
          }
          render();
          onChange(cloneItems(draftItems), { recalcTotals: true });
        });

        head.appendChild(summaryBtn);
        head.appendChild(removeBtn);
        li.appendChild(head);

        if (editingIdx === idx) {
          const ed = makeEl('div', 'editable-item-editor');

          const makeField = (labelText, type, value, opts = {}) => {
            const label = makeEl('label', 'field');
            label.appendChild(makeEl('span', 'field-label', labelText));
            const inp = document.createElement('input');
            inp.type = type;
            if (opts.maxLength) inp.maxLength = opts.maxLength;
            if (opts.placeholder) inp.placeholder = opts.placeholder;
            if (opts.inputMode) inp.inputMode = opts.inputMode;
            if (opts.min !== undefined) inp.min = String(opts.min);
            if (opts.step !== undefined) inp.step = String(opts.step);
            inp.value = String(value ?? '');
            inp.disabled = isBusy;
            label.appendChild(inp);
            return { label, inp };
          };

          const nameF = makeField('Besin adı', 'text', it.name, { maxLength: 60, placeholder: 'Örn: Zeytinyağı' });
          const portionF = makeField('Porsiyon / gram', 'text', it.portion, { maxLength: 60, placeholder: 'Örn: 1 yemek kaşığı (~10 g)' });
          const topGrid = makeEl('div', 'grid-2');
          topGrid.appendChild(nameF.label);
          topGrid.appendChild(portionF.label);
          ed.appendChild(topGrid);

          const kcalF = makeField('Kalori', 'number', it.calories, { inputMode: 'decimal', min: 0, step: 1 });
          const protF = makeField('Protein (g)', 'number', it.protein_g, { inputMode: 'decimal', min: 0, step: 0.1 });
          const fatF = makeField('Yağ (g)', 'number', it.fat_g, { inputMode: 'decimal', min: 0, step: 0.1 });
          const carbF = makeField('Karb (g)', 'number', it.carbs_g, { inputMode: 'decimal', min: 0, step: 0.1 });
          const numGrid = makeEl('div', 'grid-2');
          numGrid.appendChild(kcalF.label);
          numGrid.appendChild(protF.label);
          numGrid.appendChild(fatF.label);
          numGrid.appendChild(carbF.label);
          ed.appendChild(numGrid);

          const emitItemUpdate = (recalcTotals) => {
            refreshRowSummary();
            onChange(cloneItems(draftItems), { recalcTotals });
          };

          nameF.inp.addEventListener('input', () => {
            draftItems[idx].name = nameF.inp.value.slice(0, 60);
            removeBtn.setAttribute('aria-label', `${draftItems[idx].name || 'Kalem'} kalemini çıkar`);
            emitItemUpdate(false);
          });
          portionF.inp.addEventListener('input', () => {
            draftItems[idx].portion = portionF.inp.value.slice(0, 60);
            emitItemUpdate(false);
          });
          kcalF.inp.addEventListener('input', () => {
            draftItems[idx].calories = Math.max(0, Math.round(Number(kcalF.inp.value) || 0));
            emitItemUpdate(true);
          });
          protF.inp.addEventListener('input', () => {
            draftItems[idx].protein_g = round1(protF.inp.value);
            emitItemUpdate(true);
          });
          fatF.inp.addEventListener('input', () => {
            draftItems[idx].fat_g = round1(fatF.inp.value);
            emitItemUpdate(true);
          });
          carbF.inp.addEventListener('input', () => {
            draftItems[idx].carbs_g = round1(carbF.inp.value);
            emitItemUpdate(true);
          });

          const edActions = makeEl('div', 'editable-item-editor-actions');
          const scales = makeEl('div', 'editable-item-scales');
          [0.5, 1.5, 2].forEach((factor) => {
            const btn = makeEl('button', 'history-scale-btn', `×${String(factor).replace('.', ',')}`);
            btn.type = 'button';
            btn.disabled = isBusy;
            btn.addEventListener('click', () => {
              const cur = draftItems[idx];
              cur.calories = Math.max(0, Math.round(cur.calories * factor));
              cur.protein_g = round1(cur.protein_g * factor);
              cur.fat_g = round1(cur.fat_g * factor);
              cur.carbs_g = round1(cur.carbs_g * factor);
              kcalF.inp.value = String(cur.calories);
              protF.inp.value = String(cur.protein_g);
              fatF.inp.value = String(cur.fat_g);
              carbF.inp.value = String(cur.carbs_g);
              emitItemUpdate(true);
            });
            scales.appendChild(btn);
          });

          const doneBtn = makeEl('button', 'editable-item-done-btn', 'Tamam');
          doneBtn.type = 'button';
          doneBtn.addEventListener('click', () => {
            editingIdx = null;
            render();
          });

          edActions.appendChild(scales);
          edActions.appendChild(doneBtn);
          ed.appendChild(edActions);
          li.appendChild(ed);

          if (focusNewName && idx === draftItems.length - 1) {
            requestAnimationFrame(() => nameF.inp.focus());
          }
        }

        ul.appendChild(li);
      });
      wrap.appendChild(ul);
    }

    const addBtn = makeEl('button', 'editable-item-add-btn', '+ Kalem ekle');
    addBtn.type = 'button';
    addBtn.disabled = isBusy;
    addBtn.addEventListener('click', () => {
      draftItems.push({
        name: '',
        portion: '',
        calories: 0,
        protein_g: 0,
        fat_g: 0,
        carbs_g: 0,
      });
      editingIdx = draftItems.length - 1;
      render({ focusNewName: true });
      onChange(cloneItems(draftItems), { recalcTotals: false });
    });
    wrap.appendChild(addBtn);
  }

  render();

  return {
    element: wrap,
    getItems: () =>
      cloneItems(draftItems).filter(
        (it) =>
          it.name.trim().length > 0 ||
          it.portion.trim().length > 0 ||
          it.calories > 0 ||
          it.protein_g > 0 ||
          it.fat_g > 0 ||
          it.carbs_g > 0
      ),
    setItems: (nextItems) => {
      draftItems = cloneItems(nextItems);
      editingIdx = null;
      render();
    },
  };
}

/**
 * Shared clickable meal accordion card used by BOTH Bugün and Geçmiş.
 * All AI text/notes are rendered with textContent (XSS-safe).
 */
export function createExpandableMealCard({
  meal,
  isExpanded,
  isBusy,
  extraHeadAction = null,
  tagName = 'div',
  callbacks,
}) {
  const card = makeEl(
    tagName,
    isExpanded ? 'history-meal-card is-expanded' : 'history-meal-card'
  );

  const headRow = extraHeadAction ? makeEl('div', 'meal-card-head-row') : null;
  const headBtn = makeEl('button', 'history-meal-head');
  headBtn.type = 'button';
  headBtn.setAttribute('aria-expanded', String(isExpanded));

  const info = makeEl('div', 'meal-info');
  info.appendChild(makeEl('p', 'meal-name', meal.name || 'Öğün'));
  const metaParts = [`${formatNumberTR(meal.calories)} kcal`];
  if (Number(meal.protein_g) > 0) metaParts.push(`${Math.round(meal.protein_g)} g P`);
  if (Number(meal.fat_g) > 0) metaParts.push(`${Math.round(meal.fat_g)} g Y`);
  if (Number(meal.carbs_g) > 0) metaParts.push(`${Math.round(meal.carbs_g)} g K`);
  if (meal.source !== 'ai') metaParts.push('Manuel');
  info.appendChild(makeEl('p', 'meal-meta', metaParts.join(' · ')));

  headBtn.appendChild(info);
  headBtn.appendChild(createChevronDownSvg());
  headBtn.addEventListener('click', () => callbacks.onToggleMeal(meal.id));

  if (headRow) {
    headRow.appendChild(headBtn);
    headRow.appendChild(extraHeadAction);
    card.appendChild(headRow);
  } else {
    card.appendChild(headBtn);
  }

  if (!isExpanded) return card;

  const detail = makeEl('div', 'history-meal-detail');
  let isDirty = false;

  const dirtyNotice = makeEl('p', 'meal-draft-dirty hidden', 'Kaydedilmemiş değişiklik var');
  const markDirty = () => {
    isDirty = true;
    dirtyNotice.classList.remove('hidden');
  };

  // Manual edit form inputs created up front so items editor can update totals live
  const editForm = makeEl('form', 'history-meal-edit-form');
  const nameLabel = makeEl('label', 'field');
  nameLabel.appendChild(makeEl('span', 'field-label', 'Öğün adı'));
  const nameInput = document.createElement('input');
  nameInput.type = 'text';
  nameInput.maxLength = 80;
  nameInput.value = meal.name || '';
  nameLabel.appendChild(nameInput);
  editForm.appendChild(nameLabel);

  const numGrid = makeEl('div', 'grid-2');
  const makeNumField = (labelText, value, isInt = false) => {
    const wrap = makeEl('label', 'field');
    wrap.appendChild(makeEl('span', 'field-label', labelText));
    const inp = document.createElement('input');
    inp.type = 'number';
    inp.inputMode = 'decimal';
    inp.min = '0';
    inp.step = isInt ? '1' : '0.1';
    inp.value = String(value ?? 0);
    wrap.appendChild(inp);
    return { wrap, inp };
  };
  const kcalF = makeNumField('Kalori (kcal)', meal.calories, true);
  const protF = makeNumField('Protein (g)', meal.protein_g);
  const fatF = makeNumField('Yağ (g)', meal.fat_g);
  const carbF = makeNumField('Karbonhidrat (g)', meal.carbs_g);
  numGrid.appendChild(kcalF.wrap);
  numGrid.appendChild(protF.wrap);
  numGrid.appendChild(fatF.wrap);
  numGrid.appendChild(carbF.wrap);
  editForm.appendChild(numGrid);

  [nameInput, kcalF.inp, protF.inp, fatF.inp, carbF.inp].forEach((el) => {
    el.addEventListener('input', markDirty);
  });

  // Editable items breakdown (draft only — saved on Kaydet)
  const itemsEditor = createEditableItemsEditor({
    items: Array.isArray(meal.items) ? meal.items : [],
    isBusy,
    emptyText: 'Besin kırılımı yok.',
    onChange: (nextItems, { recalcTotals }) => {
      markDirty();
      if (recalcTotals) {
        const sums = sumMealItems(nextItems);
        kcalF.inp.value = String(sums.calories);
        protF.inp.value = String(sums.protein_g);
        fatF.inp.value = String(sums.fat_g);
        carbF.inp.value = String(sums.carbs_g);
      }
    },
  });
  detail.appendChild(itemsEditor.element);

  if (meal.note) {
    detail.appendChild(makeEl('p', 'history-meal-note', meal.note));
  }

  // Quick meal-level portion multipliers:
  // If clean (!isDirty), persist immediately as before; if draft has edits, scale draft safely.
  const scaleRow = makeEl('div', 'history-scale-row');
  scaleRow.appendChild(makeEl('span', 'history-scale-label', 'Porsiyon:'));
  [0.5, 1.5, 2].forEach((factor) => {
    const label = `×${String(factor).replace('.', ',')}`;
    const btn = makeEl('button', 'history-scale-btn', label);
    btn.type = 'button';
    btn.disabled = isBusy;
    btn.addEventListener('click', () => {
      if (!isDirty) {
        callbacks.onScaleMeal(meal, factor);
        return;
      }
      const scaledItems = itemsEditor.getItems().map((it) => ({
        ...it,
        calories: Math.max(0, Math.round(it.calories * factor)),
        protein_g: round1(it.protein_g * factor),
        fat_g: round1(it.fat_g * factor),
        carbs_g: round1(it.carbs_g * factor),
      }));
      itemsEditor.setItems(scaledItems);
      kcalF.inp.value = String(Math.max(0, Math.round((Number(kcalF.inp.value) || 0) * factor)));
      protF.inp.value = String(round1((Number(protF.inp.value) || 0) * factor));
      fatF.inp.value = String(round1((Number(fatF.inp.value) || 0) * factor));
      carbF.inp.value = String(round1((Number(carbF.inp.value) || 0) * factor));
      markDirty();
    });
    scaleRow.appendChild(btn);
  });
  detail.appendChild(scaleRow);

  editForm.appendChild(dirtyNotice);

  const actionsRow = makeEl('div', 'history-meal-actions');
  const delBtn = makeEl('button', 'btn--danger-soft', 'Sil');
  delBtn.type = 'button';
  delBtn.disabled = isBusy;
  delBtn.addEventListener('click', () => callbacks.onDeleteMeal(meal));

  const saveBtn = makeEl('button', 'btn btn--primary', 'Kaydet');
  saveBtn.type = 'submit';
  saveBtn.disabled = isBusy;
  saveBtn.style.minHeight = '40px';
  saveBtn.style.padding = '6px 16px';
  saveBtn.style.fontSize = '0.86rem';

  actionsRow.appendChild(delBtn);
  actionsRow.appendChild(saveBtn);
  editForm.appendChild(actionsRow);

  editForm.addEventListener('submit', (e) => {
    e.preventDefault();
    callbacks.onUpdateMeal(meal, {
      name: nameInput.value,
      calories: kcalF.inp.value,
      protein_g: protF.inp.value,
      fat_g: fatF.inp.value,
      carbs_g: carbF.inp.value,
      items: itemsEditor.getItems(),
    });
  });

  detail.appendChild(editForm);
  card.appendChild(detail);
  return card;
}

/**
 * Render View 2: Selected Day Detail & Full Edit.
 */
export function renderHistoryDetailView({
  dayData,
  profile,
  bodyEl,
  expandedMealId,
  isBusy,
  callbacks,
}) {
  if (!dayData || !bodyEl) return;

  const { dailyLog, meals, totalWaterMl, workouts, weight } = dayData;
  const breakdown = computeDailyTargetBreakdown(profile, dailyLog, workouts);

  const mealTotals = (meals || []).reduce(
    (acc, m) => ({
      kcal: acc.kcal + (Number(m.calories) || 0),
      protein: acc.protein + (Number(m.protein_g) || 0),
      fat: acc.fat + (Number(m.fat_g) || 0),
      carbs: acc.carbs + (Number(m.carbs_g) || 0),
    }),
    { kcal: 0, protein: 0, fat: 0, carbs: 0 }
  );

  const consumedKcal = Math.round(mealTotals.kcal);
  const diffKcal = breakdown.totalTarget - consumedKcal;
  const isOver = diffKcal < 0;

  const proteinTarget = Math.max(0, Math.round(Number(profile?.protein_target_g || 100)));
  const fatTarget = Math.max(0, Math.round(Number(profile?.fat_target_g || 50)));
  const carbTarget = Math.max(
    0,
    Math.round((breakdown.totalTarget - proteinTarget * 4 - fatTarget * 9) / 4)
  );

  bodyEl.textContent = '';

  // 1) Calorie & Macro Summary
  const summarySec = makeEl('section', 'history-section');
  summarySec.appendChild(makeEl('h3', 'history-section-title', 'Kalori ve Makrolar'));

  const kpiRow = makeEl('div', 'history-kpi-row');
  kpiRow.appendChild(
    makeEl(
      'span',
      'history-kpi-main tabular',
      `${formatNumberTR(consumedKcal)} / ${formatNumberTR(breakdown.totalTarget)} kcal`
    )
  );
  const badge = makeEl(
    'span',
    isOver ? 'history-kpi-badge is-gentle-over tabular' : 'history-kpi-badge tabular',
    isOver
      ? `+${formatNumberTR(Math.abs(diffKcal))} kcal fazla`
      : `${formatNumberTR(diffKcal)} kcal kaldı`
  );
  kpiRow.appendChild(badge);
  summarySec.appendChild(kpiRow);

  const breakdownText = makeEl(
    'p',
    'card-sub tabular',
    `Hedef: ${formatNumberTR(breakdown.baseTarget)} + ${formatNumberTR(breakdown.stepBonus)} (adım) + ${formatNumberTR(breakdown.activityKcal)} (spor)`
  );
  breakdownText.style.margin = '0';
  breakdownText.style.fontSize = '0.76rem';
  summarySec.appendChild(breakdownText);

  const macroRow = makeEl('div', 'history-macros-mini');
  const macroItems = [
    { label: 'Protein', val: `${Math.round(mealTotals.protein)} / ${proteinTarget} g` },
    { label: 'Yağ', val: `${Math.round(mealTotals.fat)} / ${fatTarget} g` },
    { label: 'Karbonhidrat', val: `${Math.round(mealTotals.carbs)} / ${carbTarget} g` },
  ];
  macroItems.forEach((mi) => {
    const pill = makeEl('div', 'history-macro-pill');
    pill.appendChild(makeEl('span', null, mi.label));
    pill.appendChild(makeEl('strong', 'tabular', mi.val));
    macroRow.appendChild(pill);
  });
  summarySec.appendChild(macroRow);
  bodyEl.appendChild(summarySec);

  // 2) Water Section
  const waterSec = makeEl('section', 'history-section');
  const waterHead = makeEl('div', 'history-section-head');
  waterHead.appendChild(makeEl('h3', 'history-section-title', 'Su'));
  const waterTarget = Math.max(1, Number(profile?.water_target_ml || 2000));
  waterHead.appendChild(
    makeEl(
      'span',
      'muted-meta tabular',
      `${formatNumberTR(totalWaterMl)} / ${formatNumberTR(waterTarget)} ml`
    )
  );
  waterSec.appendChild(waterHead);

  const waterBtnGrid = makeEl('div', 'history-water-btns');
  [200, 330, 500].forEach((amount) => {
    const b = makeEl('button', 'chip-btn chip-btn--water', `+${amount}`);
    b.type = 'button';
    b.disabled = isBusy;
    b.setAttribute('aria-label', `${amount} ml su ekle`);
    b.addEventListener('click', () => callbacks.onAddWater(amount));
    waterBtnGrid.appendChild(b);
  });
  const minusBtn = makeEl('button', 'chip-btn chip-btn--water-minus', '-200');
  minusBtn.type = 'button';
  minusBtn.disabled = isBusy || totalWaterMl <= 0;
  minusBtn.setAttribute('aria-label', '200 ml su azalt');
  minusBtn.addEventListener('click', () => callbacks.onSubtractWater(200));
  waterBtnGrid.appendChild(minusBtn);
  waterSec.appendChild(waterBtnGrid);

  const waterForm = makeEl('form', 'history-inline-edit');
  const waterInput = document.createElement('input');
  waterInput.type = 'number';
  waterInput.inputMode = 'numeric';
  waterInput.min = '0';
  waterInput.max = '15000';
  waterInput.step = '50';
  waterInput.placeholder = 'Toplam ml (ör. 1800)';
  waterInput.value = totalWaterMl > 0 ? String(totalWaterMl) : '';
  waterInput.setAttribute('aria-label', 'Günlük toplam su (ml)');
  const waterSaveBtn = makeEl('button', 'btn btn--soft', 'Kaydet');
  waterSaveBtn.type = 'submit';
  waterSaveBtn.disabled = isBusy;
  waterForm.appendChild(waterInput);
  waterForm.appendChild(waterSaveBtn);
  waterForm.addEventListener('submit', (e) => {
    e.preventDefault();
    callbacks.onSetWaterTotal(waterInput.value);
  });
  waterSec.appendChild(waterForm);
  bodyEl.appendChild(waterSec);

  // 3) Meals List (Clickable accordion with items, note, scaling, edit, delete)
  const mealsSec = makeEl('section', 'history-section');
  const mealsHead = makeEl('div', 'history-section-head');
  mealsHead.appendChild(makeEl('h3', 'history-section-title', 'Öğünler'));
  mealsHead.appendChild(makeEl('span', 'muted-meta tabular', `${(meals || []).length} kayıt`));
  mealsSec.appendChild(mealsHead);

  if (!meals || meals.length === 0) {
    mealsSec.appendChild(makeEl('p', 'empty-state', 'Bu gün için kayıtlı öğün yok.'));
  } else {
    const mealListEl = makeEl('div', 'history-meal-list');
    [...meals].forEach((meal) => {
      mealListEl.appendChild(
        createExpandableMealCard({
          meal,
          isExpanded: meal.id === expandedMealId,
          isBusy,
          tagName: 'div',
          callbacks,
        })
      );
    });
    mealsSec.appendChild(mealListEl);
  }
  bodyEl.appendChild(mealsSec);

  // 4) Steps Section
  const stepsSec = makeEl('section', 'history-section');
  const currentSteps = Math.min(MAX_STEPS_CAP, Math.max(0, Math.round(Number(dailyLog?.steps || 0))));
  const stepBonus = computeStepBonusKcal(currentSteps, profile);
  const stepsHead = makeEl('div', 'history-section-head');
  stepsHead.appendChild(makeEl('h3', 'history-section-title', 'Adım'));
  stepsHead.appendChild(
    makeEl(
      'span',
      'muted-meta tabular',
      `+${formatNumberTR(stepBonus)} kcal`
    )
  );
  stepsSec.appendChild(stepsHead);

  const stepsForm = makeEl('form', 'history-inline-edit');
  const stepsInput = document.createElement('input');
  stepsInput.type = 'number';
  stepsInput.inputMode = 'numeric';
  stepsInput.min = '0';
  stepsInput.max = String(MAX_STEPS_CAP);
  stepsInput.step = '100';
  stepsInput.placeholder = 'Adım sayısı';
  stepsInput.value = currentSteps > 0 ? String(currentSteps) : '';
  stepsInput.setAttribute('aria-label', 'Günlük adım sayısı');
  const stepsSaveBtn = makeEl('button', 'btn btn--soft', 'Kaydet');
  stepsSaveBtn.type = 'submit';
  stepsSaveBtn.disabled = isBusy;
  stepsForm.appendChild(stepsInput);
  stepsForm.appendChild(stepsSaveBtn);
  stepsForm.addEventListener('submit', (e) => {
    e.preventDefault();
    callbacks.onSaveSteps(stepsInput.value);
  });
  stepsSec.appendChild(stepsForm);
  bodyEl.appendChild(stepsSec);

  // 5) Weight Section
  const weightSec = makeEl('section', 'history-section');
  const weightHead = makeEl('div', 'history-section-head');
  weightHead.appendChild(makeEl('h3', 'history-section-title', 'Kilo'));
  if (weight) {
    const delWeightBtn = makeEl('button', 'inline-link-btn', 'Sil');
    delWeightBtn.type = 'button';
    delWeightBtn.disabled = isBusy;
    delWeightBtn.style.color = '#8f4731';
    delWeightBtn.addEventListener('click', () => callbacks.onDeleteWeight());
    weightHead.appendChild(delWeightBtn);
  }
  weightSec.appendChild(weightHead);

  const weightForm = makeEl('form', 'stack-form');
  weightForm.style.marginTop = '0';
  weightForm.style.gap = '8px';

  const weightRow = makeEl('div', 'history-inline-edit');
  const weightInput = document.createElement('input');
  weightInput.type = 'number';
  weightInput.inputMode = 'decimal';
  weightInput.min = '25';
  weightInput.max = '300';
  weightInput.step = '0.1';
  weightInput.placeholder = 'Örn: 61.4';
  weightInput.value = weight ? String(weight.weight_kg) : '';
  weightInput.setAttribute('aria-label', 'Kilo (kg)');
  const weightSaveBtn = makeEl('button', 'btn btn--soft', 'Kaydet');
  weightSaveBtn.type = 'submit';
  weightSaveBtn.disabled = isBusy;
  weightRow.appendChild(weightInput);
  weightRow.appendChild(weightSaveBtn);
  weightForm.appendChild(weightRow);

  const cycleLabel = makeEl('label', 'history-cycle-check');
  const cycleCheck = document.createElement('input');
  cycleCheck.type = 'checkbox';
  cycleCheck.checked = Boolean(weight?.is_cycle_bloat);
  cycleLabel.appendChild(cycleCheck);
  cycleLabel.appendChild(makeEl('span', null, 'Ödem / Regl dönemi'));
  weightForm.appendChild(cycleLabel);

  weightForm.addEventListener('submit', (e) => {
    e.preventDefault();
    callbacks.onSaveWeight(weightInput.value, cycleCheck.checked);
  });
  weightSec.appendChild(weightForm);
  bodyEl.appendChild(weightSec);

  // 6) Sports / Activities Section
  const workoutSec = makeEl('section', 'history-section');
  const workoutHead = makeEl('div', 'history-section-head');
  workoutHead.appendChild(makeEl('h3', 'history-section-title', 'Spor / Aktivite'));
  workoutHead.appendChild(
    makeEl('span', 'muted-meta tabular', `+${formatNumberTR(breakdown.activityKcal)} kcal`)
  );
  workoutSec.appendChild(workoutHead);

  if (workouts && workouts.length > 0) {
    const wList = makeEl('ul', 'meal-list');
    workouts.forEach((entry) => {
      const li = makeEl('li', 'meal-item');
      li.style.padding = '8px 0';
      const info = makeEl('div', 'meal-info');
      info.appendChild(makeEl('p', 'meal-name', entry.name || 'Aktivite'));
      const parts = [`+${formatNumberTR(entry.calories_burned)} kcal`];
      if (Number(entry.duration_min) > 0) parts.push(`${Math.round(entry.duration_min)} dk`);
      info.appendChild(makeEl('p', 'meal-meta', parts.join(' · ')));

      const delBtn = makeEl('button', 'icon-btn');
      delBtn.type = 'button';
      delBtn.disabled = isBusy;
      delBtn.setAttribute('aria-label', `${entry.name || 'Aktivite'} kaydını sil`);
      delBtn.appendChild(createTrashSvg());
      delBtn.addEventListener('click', () => callbacks.onDeleteWorkout(entry));

      li.appendChild(info);
      li.appendChild(delBtn);
      wList.appendChild(li);
    });
    workoutSec.appendChild(wList);
  }

  const wForm = makeEl('form', 'history-workout-form');
  const wNameInput = document.createElement('input');
  wNameInput.type = 'text';
  wNameInput.maxLength = 60;
  wNameInput.placeholder = 'Aktivite adı (ör. Zumba)';
  wNameInput.setAttribute('aria-label', 'Aktivite adı');
  const wKcalInput = document.createElement('input');
  wKcalInput.type = 'number';
  wKcalInput.inputMode = 'numeric';
  wKcalInput.min = '1';
  wKcalInput.max = '4000';
  wKcalInput.placeholder = 'kcal';
  wKcalInput.setAttribute('aria-label', 'Yakılan kalori');
  const wDurInput = document.createElement('input');
  wDurInput.type = 'number';
  wDurInput.inputMode = 'numeric';
  wDurInput.min = '1';
  wDurInput.max = '600';
  wDurInput.placeholder = 'dk';
  wDurInput.setAttribute('aria-label', 'Süre (dk)');

  const presetRow = makeEl('div', 'history-preset-row');
  ACTIVITY_PRESETS.forEach((p) => {
    const pBtn = makeEl('button', 'history-preset-chip', p.name);
    pBtn.type = 'button';
    pBtn.addEventListener('click', () => {
      wNameInput.value = p.name;
      wKcalInput.value = String(p.calories_burned);
      wDurInput.value = String(p.duration_min);
      wKcalInput.focus();
    });
    presetRow.appendChild(pBtn);
  });
  wForm.appendChild(presetRow);

  wForm.appendChild(wNameInput);
  const wGrid = makeEl('div', 'history-workout-grid');
  const wAddBtn = makeEl('button', 'btn btn--soft', 'Ekle');
  wAddBtn.type = 'submit';
  wAddBtn.disabled = isBusy;
  wGrid.appendChild(wKcalInput);
  wGrid.appendChild(wDurInput);
  wGrid.appendChild(wAddBtn);
  wForm.appendChild(wGrid);

  wForm.addEventListener('submit', (e) => {
    e.preventDefault();
    callbacks.onAddWorkout({
      name: wNameInput.value,
      calories_burned: wKcalInput.value,
      duration_min: wDurInput.value,
    });
  });

  workoutSec.appendChild(wForm);
  bodyEl.appendChild(workoutSec);
}
