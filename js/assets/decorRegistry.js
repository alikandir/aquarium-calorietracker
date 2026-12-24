/**
 * Permanent Aquarium Milestone Decoration Registry.
 * Decorations and discovered species survive the 5-empty-day tank reset.
 */

import { formatNumberTR } from '../dateUtils.js';

export const DECORATIONS = [
  {
    id: 'shell',
    nameTr: 'Deniz Kabuğu',
    requirementTr: 'Tek bir günde 10.000+ adıma ulaş',
    positionClass: 'tank-decor--shell',
    viewBox: '0 0 64 48',
    svgWidth: 38,
    svgHeight: 28,
    markup: `
      <g>
        <path d="M10 34 C8 16, 20 8, 32 8 C44 8, 56 16, 54 34 Q46 40 32 41 Q18 40 10 34 Z" fill="#f7dfd4" stroke="#d49e8a" stroke-width="1.8"/>
        <path d="M32 41 L32 10 M32 41 L21 12 M32 41 L43 12 M32 41 L14 20 M32 41 L50 20" stroke="#dfa995" stroke-width="1.5" stroke-linecap="round"/>
        <path d="M22 39 Q32 44 42 39" fill="none" stroke="#c78a74" stroke-width="2" stroke-linecap="round"/>
        <circle cx="24" cy="18" r="2.6" fill="#ffffff" fill-opacity="0.65"/>
      </g>
    `,
  },
  {
    id: 'coral',
    nameTr: 'Renkli Mercan',
    requirementTr: 'Toplam 7 gün su hedefine ulaş',
    positionClass: 'tank-decor--coral',
    viewBox: '0 0 64 64',
    svgWidth: 44,
    svgHeight: 44,
    markup: `
      <g>
        <path d="M30 58 C30 46, 28 38, 22 30 C19 26, 17 22, 18 17" fill="none" stroke="#e9847c" stroke-width="6.5" stroke-linecap="round"/>
        <path d="M32 58 C33 44, 38 35, 45 26 C48 22, 49 17, 46 13" fill="none" stroke="#f0a283" stroke-width="6" stroke-linecap="round"/>
        <path d="M25 36 C19 36, 14 33, 11 28" fill="none" stroke="#e9847c" stroke-width="5" stroke-linecap="round"/>
        <path d="M37 37 C43 37, 49 36, 53 31" fill="none" stroke="#f4b792" stroke-width="4.8" stroke-linecap="round"/>
        <path d="M31 44 C31 32, 33 23, 31 12" fill="none" stroke="#e16e74" stroke-width="5.5" stroke-linecap="round"/>
        <circle cx="18" cy="17" r="2.2" fill="#ffd6cf"/>
        <circle cx="31" cy="12" r="2.2" fill="#ffd6cf"/>
        <circle cx="46" cy="13" r="2" fill="#ffe4cc"/>
        <ellipse cx="32" cy="57" rx="14" ry="4" fill="#d9c39b" opacity="0.65"/>
      </g>
    `,
  },
  {
    id: 'glowing_plant',
    nameTr: 'Parlayan Bitki',
    requirementTr: 'Toplam 3 yetişkin balık büyüt',
    positionClass: 'tank-decor--glowing_plant',
    viewBox: '0 0 64 76',
    svgWidth: 40,
    svgHeight: 48,
    markup: `
      <g>
        <ellipse cx="32" cy="30" rx="22" ry="24" fill="#a8f5e2" fill-opacity="0.28"/>
        <path d="M32 69 C28 54, 21 40, 24 22 C26 14, 29 10, 32 7 C35 12, 36 19, 34 29 C32 42, 32 54, 32 69 Z" fill="#5ce0be" stroke="#2c9c85" stroke-width="1.4"/>
        <path d="M31 68 C24 58, 13 47, 13 33 C17 35, 24 41, 28 52 Z" fill="#7cebd0" stroke="#2e9f87" stroke-width="1.2"/>
        <path d="M33 68 C40 57, 51 46, 51 31 C46 34, 40 42, 36 52 Z" fill="#6be5c8" stroke="#2e9f87" stroke-width="1.2"/>
        <circle cx="30" cy="20" r="2.6" fill="#ecfff9" fill-opacity="0.9"/>
        <circle cx="17" cy="38" r="2" fill="#ecfff9" fill-opacity="0.85"/>
        <circle cx="47" cy="36" r="2.1" fill="#ecfff9" fill-opacity="0.85"/>
      </g>
    `,
  },
  {
    id: 'pearl_clam',
    nameTr: 'İnci İstiridyesi',
    requirementTr: '6 yetişkin balık büyüt veya 14 gün su hedefine ulaş',
    positionClass: 'tank-decor--pearl_clam',
    viewBox: '0 0 64 52',
    svgWidth: 42,
    svgHeight: 34,
    markup: `
      <g>
        <path d="M12 31 C11 13, 21 6, 32 6 C43 6, 53 13, 52 31 Q32 25 12 31 Z" fill="#c9bce2" stroke="#8b7cb2" stroke-width="1.6"/>
        <path d="M32 26 L32 8 M32 26 L22 10 M32 26 L42 10" stroke="#9e8fc5" stroke-width="1.3" stroke-linecap="round"/>
        <ellipse cx="32" cy="31" rx="18" ry="8" fill="#efe9fb" opacity="0.9"/>
        <circle cx="32" cy="26" r="8.2" fill="#fffdf8" fill-opacity="0.45"/>
        <circle cx="32" cy="26" r="6" fill="#fdfaf5" stroke="#d9cfe8" stroke-width="1"/>
        <circle cx="30" cy="23.8" r="1.9" fill="#ffffff"/>
        <path d="M9 32 Q32 45 55 32 Q50 44 32 45 Q14 44 9 32 Z" fill="#b7a7d8" stroke="#7c6ca5" stroke-width="1.6"/>
      </g>
    `,
  },
];

const DECOR_MAP = new Map(DECORATIONS.map((d) => [d.id, d]));

export function getDecorMeta(decorId) {
  return DECOR_MAP.get(decorId) || null;
}

/**
 * Create an inline SVG element for a decoration (for both tank & modal preview).
 */
export function createDecorElement(decorId, { className = 'decor-svg', size = null } = {}) {
  const meta = getDecorMeta(decorId);
  if (!meta) return null;

  const svgNS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(svgNS, 'svg');
  svg.setAttribute('viewBox', meta.viewBox);
  svg.setAttribute('width', String(size || meta.svgWidth));
  svg.setAttribute('height', String(size || meta.svgHeight));
  svg.setAttribute('class', className);
  svg.setAttribute('aria-hidden', 'true');
  // Static trusted SVG markup defined in this module
  svg.innerHTML = meta.markup;
  return svg;
}

/**
 * Evaluate progress and unlock eligibility for each milestone decoration.
 */
export function evaluateDecorationProgress({
  aquariumState,
  maxDailySteps = 0,
  waterGoalDays = 0,
} = {}) {
  const unlockedSet = new Set(
    Array.isArray(aquariumState?.unlocked_decorations) ? aquariumState.unlocked_decorations : []
  );
  const totalRaised = Math.max(0, Number(aquariumState?.total_fish_raised || 0));
  const bestSteps = Math.max(0, Math.round(Number(maxDailySteps) || 0));
  const waterDays = Math.max(0, Math.round(Number(waterGoalDays) || 0));

  return DECORATIONS.map((decor) => {
    let met = false;
    let progressTr = '';

    switch (decor.id) {
      case 'shell':
        met = bestSteps >= 10000;
        progressTr = `En yüksek: ${formatNumberTR(Math.min(bestSteps, 10000))} / 10.000 adım`;
        break;
      case 'coral':
        met = waterDays >= 7;
        progressTr = `${Math.min(waterDays, 7)} / 7 gün su hedefi`;
        break;
      case 'glowing_plant':
        met = totalRaised >= 3;
        progressTr = `${Math.min(totalRaised, 3)} / 3 yetişkin balık`;
        break;
      case 'pearl_clam':
        met = totalRaised >= 6 || waterDays >= 14;
        progressTr = `${Math.min(totalRaised, 6)} / 6 balık · ${Math.min(waterDays, 14)} / 14 gün su`;
        break;
      default:
        break;
    }

    const isUnlocked = unlockedSet.has(decor.id) || met;
    return {
      ...decor,
      met,
      isUnlocked,
      wasAlreadyUnlocked: unlockedSet.has(decor.id),
      progressTr,
    };
  });
}

/**
 * Compute newly unlocked decorations and newly discovered species without mutating input.
 */
export function computeMilestoneUnlocks({
  aquariumState,
  maxDailySteps = 0,
  waterGoalDays = 0,
  validSpeciesIds = null,
} = {}) {
  const existingDecor = Array.isArray(aquariumState?.unlocked_decorations)
    ? aquariumState.unlocked_decorations.filter((id) => DECOR_MAP.has(id))
    : [];
  const decorSet = new Set(existingDecor);
  const evals = evaluateDecorationProgress({ aquariumState, maxDailySteps, waterGoalDays });
  const newDecorIds = [];

  evals.forEach((item) => {
    if (item.met && !decorSet.has(item.id)) {
      decorSet.add(item.id);
      newDecorIds.push(item.id);
    }
  });

  const existingSpecies = Array.isArray(aquariumState?.discovered_species)
    ? aquariumState.discovered_species
    : [];
  const speciesSet = new Set(
    validSpeciesIds ? existingSpecies.filter((s) => validSpeciesIds.has(s)) : existingSpecies
  );
  const newSpeciesIds = [];

  const fishList = Array.isArray(aquariumState?.fish_list) ? aquariumState.fish_list : [];
  fishList.forEach((f) => {
    const sp = f?.species;
    if (!sp) return;
    if (validSpeciesIds && !validSpeciesIds.has(sp)) return;
    if (!speciesSet.has(sp)) {
      speciesSet.add(sp);
      newSpeciesIds.push(sp);
    }
  });

  return {
    nextUnlockedDecorations: Array.from(decorSet),
    newDecorIds,
    nextDiscoveredSpecies: Array.from(speciesSet),
    newSpeciesIds,
  };
}
