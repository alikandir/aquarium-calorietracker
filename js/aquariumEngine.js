/**
 * Living Aquarium Engine.
 * Handles:
 *   1. Neglect murkiness from calendar daysGap (death strictly at >= RESET_AFTER_EMPTY_DAYS)
 *   2. Tiered overfeeding reaction from today's calorie overshoot:
 *        over <= 100      : clear (level 0)
 *        101 <= over <= 350: light overfeeding (level 1, softened if water >= 100%)
 *        351 <= over <= 800: moderate overfeeding (level 2, plump & slower)
 *        over > 800       : heavy overfeeding (level 3, sluggish, tired badge, dense pellets)
 *   3. Combined murkiness: Math.max(neglectLevel, overfeedLevel)
 */

import { RESET_AFTER_EMPTY_DAYS, STEPS_TO_ADULT } from './config.js';
import { diffCalendarDays, formatNumberTR, getTodayLocal } from './dateUtils.js';
import {
  createFishElement,
  getSpeciesMeta,
  getStageIdFromStep,
  getStageMeta,
} from './assets/fishRegistry.js';
import { createDecorElement, getDecorMeta } from './assets/decorRegistry.js';

/**
 * Resolve visual lighting phase from local clock hour (never UTC).
 *   Morning: 06:00–10:59 | Day: 11:00–16:59 | Sunset: 17:00–19:59 | Night: 20:00–05:59
 */
export function getTimeOfDayPhase(date = new Date()) {
  const hour = date.getHours();
  if (hour >= 6 && hour < 11) return 'morning';
  if (hour >= 11 && hour < 17) return 'day';
  if (hour >= 17 && hour < 20) return 'sunset';
  return 'night';
}

/**
 * Evaluate overfeeding tier solely from today's overshoot (calories - dailyTarget).
 */
export function evaluateOverfeeding(overKcal = 0, waterPct = 0) {
  const over = Math.round(Number(overKcal) || 0);
  const waterFilterBoost = waterPct >= 100;

  if (over <= 100) {
    return {
      over,
      overfeedLevel: 0,
      tier: 'clear',
      pelletCount: 0,
      waterFilterBoost,
      captionTr:
        over > 0
          ? `Küçük bir esneme (+${formatNumberTR(over)} kcal) — su hâlâ berrak ve balıklar mutlu.`
          : '',
    };
  }

  if (over <= 350) {
    return {
      over,
      overfeedLevel: 1,
      tier: 'light',
      pelletCount: 5,
      waterFilterBoost,
      captionTr: waterFilterBoost
        ? `Biraz fazla yem düştü (+${formatNumberTR(over)} kcal) — büyüme bugün durakladı · su hedefin filtreyi hafifletti.`
        : `Biraz fazla yem düştü (+${formatNumberTR(over)} kcal) — büyüme bugün durakladı`,
    };
  }

  if (over <= 800) {
    return {
      over,
      overfeedLevel: 2,
      tier: 'moderate',
      pelletCount: 11,
      waterFilterBoost: false,
      captionTr: `Akvaryumda yem birikti (+${formatNumberTR(over)} kcal) — su bulanıklaşıyor`,
    };
  }

  return {
    over,
    overfeedLevel: 3,
    tier: 'heavy',
    pelletCount: 18,
    waterFilterBoost: false,
    captionTr: `Çok fazla yem eklendi (+${formatNumberTR(over)} kcal) — filtre zorlanıyor`,
  };
}

/**
 * Compute combined aquarium mood from calendar neglect + today's overfeeding.
 */
export function evaluateAquariumMood(
  aquariumState,
  { simulatedDaysGap = null, overKcal = 0, waterPct = 0 } = {}
) {
  const today = getTodayLocal();
  const realDaysGap = aquariumState?.last_activity_date
    ? Math.max(0, diffCalendarDays(aquariumState.last_activity_date, today))
    : 0;

  const daysGap = simulatedDaysGap !== null ? simulatedDaysGap : realDaysGap;
  const isDead = daysGap >= RESET_AFTER_EMPTY_DAYS;

  let neglectLevel = 0;
  let neglectCaptionTr =
    daysGap === 0
      ? 'Bugünkü kaydınla akvaryum ışıl ışıl.'
      : 'Su hâlâ berrak — küçük bir öğün kaydı balığını büyütür.';

  if (daysGap === 2) {
    neglectLevel = 1;
    neglectCaptionTr = 'Suda hafif bir pus oluştu; bugün bir kayıtla hemen tazeleyebilirsin.';
  } else if (daysGap === 3) {
    neglectLevel = 2;
    neglectCaptionTr = 'Su biraz yeşillenmeye ve camlarda yosun belirmeye başladı.';
  } else if (daysGap === 4) {
    neglectLevel = 3;
    neglectCaptionTr = 'Su oldukça bulanık — balıklar yavaşça dipten yüzüyor.';
  } else if (isDead) {
    neglectLevel = 4;
    neglectCaptionTr = 'Akvaryum dinlenmeye geçti; istediğin zaman taze suyla yeniden başlayabilirsin.';
  }

  const overfeed = evaluateOverfeeding(overKcal, waterPct);
  const murkiness = isDead ? 4 : Math.max(neglectLevel, overfeed.overfeedLevel);

  let captionTr = neglectCaptionTr;
  if (!isDead && overfeed.overfeedLevel > 0) {
    captionTr =
      neglectLevel > overfeed.overfeedLevel
        ? `${neglectCaptionTr} (${overfeed.captionTr})`
        : overfeed.captionTr;
  } else if (!isDead && overfeed.over > 0 && neglectLevel === 0) {
    captionTr = overfeed.captionTr;
  }

  return {
    daysGap,
    realDaysGap,
    neglectLevel,
    overfeedLevel: isDead ? 0 : overfeed.overfeedLevel,
    overfeedTier: isDead ? 'clear' : overfeed.tier,
    overKcal: overfeed.over,
    pelletCount: isDead ? 0 : overfeed.pelletCount,
    waterFilterBoost: !isDead && overfeed.overfeedLevel === 1 && overfeed.waterFilterBoost,
    murkiness,
    isDead,
    isSimulated: simulatedDaysGap !== null,
    captionTr,
  };
}

export class AquariumEngine {
  constructor({ tankEl, decorLayerEl = null, fishLayerEl, pelletLayerEl, bubbleLayerEl, onFishTap }) {
    this.tankEl = tankEl;
    this.decorLayerEl = decorLayerEl;
    this.fishLayerEl = fishLayerEl;
    this.pelletLayerEl = pelletLayerEl;
    this.bubbleLayerEl = bubbleLayerEl;
    this.onFishTap = onFishTap;

    this.actors = [];
    this.rafId = null;
    this.lastFrameTs = 0;
    this.currentMood = null;
    this.isWorkout = false;
    this.stateSignature = '';
    this.pelletSignature = '';
    this.decorSignature = '';
    this.reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    this.handleTankPointerDown = this.handleTankPointerDown.bind(this);
    this.tick = this.tick.bind(this);

    this.tankEl.addEventListener('pointerdown', this.handleTankPointerDown);
    this.seedAmbientBubbles();
    this.startLoop();
  }

  seedAmbientBubbles() {
    this.bubbleLayerEl.textContent = '';
    const count = 8;
    for (let i = 0; i < count; i += 1) {
      const bubble = document.createElement('span');
      bubble.className = 'bubble bubble--ambient';
      const size = 4 + Math.round(Math.random() * 6);
      bubble.style.width = `${size}px`;
      bubble.style.height = `${size}px`;
      bubble.style.left = `${8 + Math.random() * 84}%`;
      bubble.style.setProperty('--dur', `${4.2 + Math.random() * 3.8}s`);
      bubble.style.setProperty('--drift', `${(Math.random() - 0.5) * 18}px`);
      bubble.style.animationDelay = `${-Math.random() * 6}s`;
      this.bubbleLayerEl.appendChild(bubble);
    }

    // Sparse gentle micro-bubbles rising from the sandbed & coral edge
    const microPositions = [18, 22, 69, 78, 84, 86];
    microPositions.forEach((pct, idx) => {
      const micro = document.createElement('span');
      micro.className = 'bubble bubble--ambient bubble--micro';
      const size = 2.5 + (idx % 3) * 0.8;
      micro.style.width = `${size}px`;
      micro.style.height = `${size}px`;
      micro.style.left = `${pct + (Math.random() - 0.5) * 2.5}%`;
      micro.style.bottom = '18px';
      micro.style.setProperty('--dur', `${5.6 + Math.random() * 3.4}s`);
      micro.style.setProperty('--drift', `${(Math.random() - 0.5) * 12}px`);
      micro.style.animationDelay = `${-Math.random() * 7}s`;
      this.bubbleLayerEl.appendChild(micro);
    });
  }

  triggerFilterSparkleBurst() {
    if (!this.tankEl || !this.bubbleLayerEl) return;
    this.tankEl.classList.remove('is-filter-sparkle');
    // Force reflow so rapid re-triggers restart cleanly
    void this.tankEl.offsetWidth;
    this.tankEl.classList.add('is-filter-sparkle');
    window.setTimeout(() => {
      this.tankEl.classList.remove('is-filter-sparkle');
    }, 1800);

    if (this.reducedMotion) return;

    const tankRect = this.tankEl.getBoundingClientRect();
    const width = tankRect.width || 340;
    const height = tankRect.height || 214;

    const ripple = document.createElement('span');
    ripple.className = 'tank-ripple tank-ripple--sparkle';
    ripple.style.left = `${width * 0.5}px`;
    ripple.style.top = `${height * 0.52}px`;
    this.bubbleLayerEl.appendChild(ripple);
    window.setTimeout(() => ripple.remove(), 950);

    const burstCount = 18;
    for (let i = 0; i < burstCount; i += 1) {
      const bubble = document.createElement('span');
      bubble.className = 'bubble bubble--sparkle';
      const size = 4 + Math.round(Math.random() * 7);
      bubble.style.width = `${size}px`;
      bubble.style.height = `${size}px`;
      bubble.style.left = `${10 + Math.random() * 80}%`;
      bubble.style.bottom = `${18 + Math.random() * 24}px`;
      bubble.style.setProperty('--dur', `${1.4 + Math.random() * 1.1}s`);
      bubble.style.setProperty('--drift', `${(Math.random() - 0.5) * 30}px`);
      bubble.style.setProperty('--rise', `${-(height * (0.78 + Math.random() * 0.2))}px`);
      bubble.style.animationDelay = `${i * 35}ms`;
      this.bubbleLayerEl.appendChild(bubble);
      window.setTimeout(() => bubble.remove(), 3000);
    }
  }

  reclampActors() {
    const tankWidth = this.tankEl.clientWidth || 340;
    const tankHeight = this.tankEl.clientHeight || 214;
    const isDead = this.currentMood?.isDead ?? false;

    this.actors.forEach((actor) => {
      const minX = 10;
      const maxX = Math.max(minX + 16, tankWidth - actor.w - 10);
      if (actor.spec.stageId === 'egg') {
        actor.x = Math.min(maxX, Math.max(minX, tankWidth * 0.5 - actor.w * 0.5));
        actor.y = isDead ? 14 : tankHeight - actor.h - 18;
        actor.baseY = actor.y;
        this.applyActorTransform(actor);
        return;
      }
      // Spread proportionally when switching between compact tank and fullscreen overlay
      actor.x = minX + Math.random() * (maxX - minX);
      const minY = isDead ? 16 : Math.max(24, tankHeight * 0.14);
      const maxY = Math.max(minY + 18, tankHeight - actor.h - Math.max(40, tankHeight * 0.14));
      actor.baseY = isDead
        ? 16 + (actor.spec.index % 3) * 14
        : minY + Math.random() * (maxY - minY);
      actor.y = actor.baseY;
      this.applyActorTransform(actor);
    });
  }

  renderPellets(count) {
    const nextSig = String(count);
    if (nextSig === this.pelletSignature || !this.pelletLayerEl) return;
    this.pelletSignature = nextSig;
    this.pelletLayerEl.textContent = '';

    for (let i = 0; i < count; i += 1) {
      const pellet = document.createElement('span');
      const isSinking = i < Math.ceil(count * 0.35);
      pellet.className = isSinking ? 'food-pellet is-sinking' : 'food-pellet';
      const size = 4 + (i % 3);
      pellet.style.width = `${size}px`;
      pellet.style.height = `${size}px`;
      // Spread pellets calmly across the tank floor and lower column
      const leftPct = 10 + ((i * 37) % 80);
      pellet.style.left = `${leftPct}%`;
      if (isSinking) {
        pellet.style.bottom = `${36 + ((i * 23) % 90)}px`;
        pellet.style.setProperty('--sink-dur', `${3.8 + (i % 4) * 0.7}s`);
        pellet.style.setProperty('--pellet-drift', `${(i % 2 === 0 ? 1 : -1) * (3 + (i % 4))}px`);
        pellet.style.animationDelay = `${-(i * 0.6)}s`;
      } else {
        pellet.style.bottom = `${18 + (i % 4) * 3}px`;
      }
      this.pelletLayerEl.appendChild(pellet);
    }
  }

  renderDecorations(unlockedDecorations = []) {
    if (!this.decorLayerEl) return;
    const validIds = Array.isArray(unlockedDecorations)
      ? Array.from(new Set(unlockedDecorations.filter((id) => Boolean(getDecorMeta(id))))).sort()
      : [];
    const nextSig = JSON.stringify(validIds);
    if (nextSig === this.decorSignature) return;
    this.decorSignature = nextSig;
    this.decorLayerEl.textContent = '';

    validIds.forEach((id) => {
      const meta = getDecorMeta(id);
      const svg = createDecorElement(id, { className: 'decor-svg' });
      if (!meta || !svg) return;
      const wrap = document.createElement('span');
      wrap.className = `tank-decor ${meta.positionClass}`;
      wrap.setAttribute('aria-hidden', 'true');
      wrap.appendChild(svg);
      this.decorLayerEl.appendChild(wrap);
    });
  }

  spawnTapEffects(localX, localY) {
    const ripple = document.createElement('span');
    ripple.className = 'tank-ripple';
    ripple.style.left = `${localX}px`;
    ripple.style.top = `${localY}px`;
    this.bubbleLayerEl.appendChild(ripple);
    window.setTimeout(() => ripple.remove(), 750);

    const tankRect = this.tankEl.getBoundingClientRect();
    for (let i = 0; i < 4; i += 1) {
      const bubble = document.createElement('span');
      bubble.className = 'bubble';
      const size = 5 + Math.round(Math.random() * 6);
      bubble.style.width = `${size}px`;
      bubble.style.height = `${size}px`;
      bubble.style.left = `${localX + (Math.random() - 0.5) * 26}px`;
      bubble.style.bottom = `${Math.max(18, tankRect.height - localY)}px`;
      bubble.style.setProperty('--dur', `${1.6 + Math.random() * 1.1}s`);
      bubble.style.setProperty('--drift', `${(Math.random() - 0.5) * 22}px`);
      this.bubbleLayerEl.appendChild(bubble);
      window.setTimeout(() => bubble.remove(), 2900);
    }
  }

  handleTankPointerDown(event) {
    if (event.target.closest('.tank-reset-overlay')) return;
    const rect = this.tankEl.getBoundingClientRect();
    this.spawnTapEffects(event.clientX - rect.left, event.clientY - rect.top);
  }

  render(
    aquariumState,
    { isWorkout = false, simulatedDaysGap = null, overKcal = 0, waterPct = 0 } = {}
  ) {
    const mood = evaluateAquariumMood(aquariumState, {
      simulatedDaysGap,
      overKcal,
      waterPct,
    });
    this.currentMood = mood;
    this.isWorkout = Boolean(isWorkout);

    this.tankEl.setAttribute('data-time-of-day', getTimeOfDayPhase());
    this.tankEl.setAttribute('data-murk', String(mood.murkiness));
    this.tankEl.setAttribute('data-overfeed', String(mood.overfeedLevel));
    this.tankEl.setAttribute('data-water-filter', mood.waterFilterBoost ? 'boosted' : 'normal');
    this.tankEl.classList.toggle('is-workout', this.isWorkout && !mood.isDead && mood.overfeedLevel < 2);
    this.tankEl.classList.toggle('is-dead', mood.isDead);

    this.renderPellets(mood.pelletCount);
    this.renderDecorations(aquariumState?.unlocked_decorations);

    const raisedFish = Array.isArray(aquariumState?.fish_list) ? aquariumState.fish_list : [];
    const currentSpecies = aquariumState?.current_fish_species || 'goldfish';
    const currentStep = Number(aquariumState?.current_growth_stage || 0);
    const currentStageId = getStageIdFromStep(currentStep, STEPS_TO_ADULT);

    const nextSig = JSON.stringify({
      raisedFish: raisedFish.map((f) => f.id || f.species),
      currentSpecies,
      currentStageId,
      isDead: mood.isDead,
      overfeedLevel: mood.overfeedLevel,
    });

    if (nextSig !== this.stateSignature) {
      this.stateSignature = nextSig;
      this.rebuildActors(raisedFish, currentSpecies, currentStageId, mood.isDead, mood.overfeedLevel);
    }

    return mood;
  }

  rebuildActors(raisedFish, currentSpecies, currentStageId, isDead, overfeedLevel = 0) {
    this.fishLayerEl.textContent = '';
    this.actors = [];

    const tankWidth = this.tankEl.clientWidth || 340;
    const tankHeight = this.tankEl.clientHeight || 214;

    const specs = [];
    // Cap visible aquarium population to 8 total (max 7 adults + 1 active fish)
    const visibleAdults = raisedFish.slice(-7);
    visibleAdults.forEach((fish, idx) => {
      specs.push({
        speciesId: fish.species || 'goldfish',
        stageId: 'adult',
        isCurrent: false,
        index: idx,
      });
    });

    specs.push({
      speciesId: currentSpecies,
      stageId: currentStageId,
      isCurrent: true,
      index: specs.length,
    });

    specs.forEach((spec) => {
      const speciesMeta = getSpeciesMeta(spec.speciesId);
      const stageMeta = getStageMeta(spec.stageId);
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'fish-actor';
      if (spec.stageId === 'egg') btn.classList.add('is-egg');
      if (isDead) btn.classList.add('is-dead');
      if (!isDead && overfeedLevel === 2) btn.classList.add('is-plump-mod');
      if (!isDead && overfeedLevel === 3) btn.classList.add('is-plump-heavy');

      btn.setAttribute('aria-label', `${speciesMeta.nameTr} — ${stageMeta.labelTr}`);
      btn.appendChild(createFishElement(spec.speciesId, spec.stageId));

      // Small calm tired indicator on heavy overfeeding (fish remain alive!)
      if (!isDead && overfeedLevel === 3 && spec.stageId !== 'egg') {
        const tired = document.createElement('span');
        tired.className = 'fish-tired-badge';
        tired.setAttribute('aria-hidden', 'true');
        tired.textContent = 'zZ';
        btn.appendChild(tired);
      }

      btn.addEventListener('pointerdown', (e) => {
        const rect = this.tankEl.getBoundingClientRect();
        this.spawnTapEffects(e.clientX - rect.left, e.clientY - rect.top);
      });

      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        if (typeof this.onFishTap === 'function') {
          this.onFishTap({
            speciesId: spec.speciesId,
            speciesNameTr: speciesMeta.nameTr,
            stageId: spec.stageId,
            stageLabelTr: stageMeta.labelTr,
            isDead,
            isCurrent: spec.isCurrent,
            overfeedLevel,
          });
        }
      });

      this.fishLayerEl.appendChild(btn);

      const actorW = stageMeta.size * 1.25 + 12;
      const actorH = stageMeta.size + 12;
      const minX = 12;
      const maxX = Math.max(minX + 20, tankWidth - actorW - 12);

      let x = minX + Math.random() * (maxX - minX);
      let y;
      let vx;

      if (spec.stageId === 'egg') {
        x = Math.min(maxX, Math.max(minX, tankWidth * 0.5 - actorW * 0.5));
        y = tankHeight - actorH - 18;
        vx = 0;
      } else {
        const minY = isDead ? 16 : 22;
        const maxY = Math.max(minY + 18, tankHeight - actorH - 36);
        y = isDead
          ? 16 + (spec.index % 3) * 14
          : minY + Math.random() * (maxY - minY);
        const dir = Math.random() > 0.5 ? 1 : -1;
        vx = dir * (18 + Math.random() * 20);
        if (vx < 0) btn.classList.add('is-facing-left');
      }

      const actor = {
        el: btn,
        spec,
        x,
        y,
        baseY: y,
        vx,
        w: actorW,
        h: actorH,
        phase: Math.random() * Math.PI * 2,
        bobAmp: spec.stageId === 'egg' ? 0 : overfeedLevel === 3 ? 2.5 : 4 + Math.random() * 5,
      };
      this.applyActorTransform(actor);
      this.actors.push(actor);
    });
  }

  applyActorTransform(actor) {
    actor.el.style.transform = `translate3d(${actor.x.toFixed(1)}px, ${actor.y.toFixed(1)}px, 0)`;
  }

  startLoop() {
    if (this.reducedMotion) return;
    this.lastFrameTs = performance.now();
    this.rafId = requestAnimationFrame(this.tick);
  }

  tick(ts) {
    const dt = Math.min(0.05, Math.max(0.001, (ts - this.lastFrameTs) / 1000));
    this.lastFrameTs = ts;

    const tankWidth = this.tankEl.clientWidth || 340;
    const tankHeight = this.tankEl.clientHeight || 214;
    const murk = this.currentMood?.murkiness ?? 0;
    const overfeed = this.currentMood?.overfeedLevel ?? 0;
    const isDead = this.currentMood?.isDead ?? false;

    const neglectSpeed =
      murk === 3 ? 0.52 : murk === 2 ? 0.76 : 1;
    const overfeedSpeed =
      overfeed === 3 ? 0.36 : overfeed === 2 ? 0.6 : overfeed === 1 ? 0.84 : 1;

    const speedFactor = isDead
      ? 0.2
      : Math.min(neglectSpeed, overfeedSpeed) * (this.isWorkout && overfeed < 2 ? 1.2 : 1);

    const tSec = ts * 0.001;

    this.actors.forEach((actor) => {
      if (actor.spec.stageId === 'egg') {
        const targetY = isDead ? 14 : tankHeight - actor.h - 18;
        actor.y = targetY + Math.sin(tSec * 1.1 + actor.phase) * (isDead ? 2.5 : 0.8);
        this.applyActorTransform(actor);
        return;
      }

      const minX = 8;
      const maxX = Math.max(minX + 16, tankWidth - actor.w - 8);

      actor.x += actor.vx * speedFactor * dt;

      if (actor.x <= minX) {
        actor.x = minX;
        actor.vx = Math.abs(actor.vx);
        actor.el.classList.remove('is-facing-left');
      } else if (actor.x >= maxX) {
        actor.x = maxX;
        actor.vx = -Math.abs(actor.vx);
        actor.el.classList.add('is-facing-left');
      }

      const bottomSwimTarget = Math.max(30, tankHeight - actor.h - 38);
      const topRestTarget = 22;

      let preferredY = actor.baseY;
      if (isDead) {
        preferredY = 16 + (actor.spec.index % 3) * 10;
      } else if (overfeed === 3) {
        // Heavy overfeeding: sluggish fish rest near bottom or top
        preferredY = actor.spec.index % 2 === 0 ? bottomSwimTarget : topRestTarget;
      } else if (murk === 3 || overfeed === 2) {
        preferredY = Math.min(bottomSwimTarget, actor.baseY + (bottomSwimTarget - actor.baseY) * 0.58);
      }

      actor.y =
        preferredY + Math.sin(tSec * (isDead || overfeed === 3 ? 0.8 : 1.5) + actor.phase) * actor.bobAmp;
      this.applyActorTransform(actor);
    });

    this.rafId = requestAnimationFrame(this.tick);
  }

  destroy() {
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    this.tankEl.removeEventListener('pointerdown', this.handleTankPointerDown);
  }
}
