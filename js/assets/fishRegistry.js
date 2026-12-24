/**
 * Centralized Fish Asset Registry.
 * Switch RENDER_MODE to 'png' when custom PNG sprites are placed under
 * ./assets/fish/{species}_{stage}.png (missing PNGs gracefully fall back to SVG).
 */

export const RENDER_MODE = 'svg';

export const GROWTH_STAGES = [
  { id: 'egg', labelTr: 'Yumurta', size: 30 },
  { id: 'fry', labelTr: 'Yavru', size: 42 },
  { id: 'juvenile', labelTr: 'Genç', size: 54 },
  { id: 'adult', labelTr: 'Yetişkin', size: 68 },
];

export const FISH_SPECIES = [
  { id: 'goldfish', nameTr: 'Japon Balığı', accent: '#f38c5a', secondary: '#fcd59e', belly: '#fff1d9' },
  { id: 'clownfish', nameTr: 'Palyaço Balığı', accent: '#f0783c', secondary: '#ffffff', belly: '#ffd2b2' },
  { id: 'koi', nameTr: 'Koi', accent: '#e85d4a', secondary: '#fffaf2', belly: '#f7ece0' },
  { id: 'betta', nameTr: 'Beta', accent: '#d95b8c', secondary: '#6e72c9', belly: '#f5b8d0' },
  { id: 'blue_tang', nameTr: 'Mavi Tang', accent: '#3c85cf', secondary: '#f2cf4e', belly: '#9ac6f0' },
  { id: 'angelfish', nameTr: 'Melek Balığı', accent: '#e8dcc4', secondary: '#4d6775', belly: '#faf6ee' },
  { id: 'puffer', nameTr: 'Kirpi Balığı', accent: '#dfbf67', secondary: '#fff4d4', belly: '#fcf8ec' },
  { id: 'tetra', nameTr: 'Gökkuşağı Tetra', accent: '#33b5c4', secondary: '#e86862', belly: '#d7f4f7' },
];

const SPECIES_MAP = new Map(FISH_SPECIES.map((s) => [s.id, s]));
const STAGE_MAP = new Map(GROWTH_STAGES.map((st) => [st.id, st]));

export function getSpeciesMeta(speciesId) {
  return SPECIES_MAP.get(speciesId) || FISH_SPECIES[0];
}

export function getStageMeta(stageId) {
  return STAGE_MAP.get(stageId) || GROWTH_STAGES[0];
}

export function getRandomSpeciesId(excludeIds = null, fallbackExcludeId = null) {
  const excluded = new Set();
  if (typeof excludeIds === 'string' && excludeIds) {
    excluded.add(excludeIds);
  } else if (excludeIds && typeof excludeIds[Symbol.iterator] === 'function') {
    for (const id of excludeIds) {
      if (id) excluded.add(id);
    }
  }

  let pool = FISH_SPECIES.filter((s) => !excluded.has(s.id));
  if (pool.length === 0) {
    const fallbackId = fallbackExcludeId || (typeof excludeIds === 'string' ? excludeIds : null);
    pool = fallbackId
      ? FISH_SPECIES.filter((s) => s.id !== fallbackId)
      : FISH_SPECIES;
  }

  const pick = pool[Math.floor(Math.random() * pool.length)];
  return pick ? pick.id : 'goldfish';
}

/**
 * Resolve numeric step index (0..STEPS_TO_ADULT) into stage id.
 */
export function getStageIdFromStep(stepIndex, stepsToAdult = 3) {
  if (stepIndex <= 0) return 'egg';
  if (stepIndex >= stepsToAdult) return 'adult';
  if (stepIndex === 1) return 'fry';
  return 'juvenile';
}

function buildEggMarkup(species) {
  return `
    <g>
      <circle cx="40" cy="30" r="16" fill="${species.belly}" fill-opacity="0.72" stroke="${species.accent}" stroke-width="2" />
      <circle cx="40" cy="30" r="9.5" fill="${species.accent}" fill-opacity="0.58" />
      <circle cx="43.5" cy="28" r="2.2" fill="#13313d" />
      <circle cx="34" cy="22" r="3.4" fill="#ffffff" fill-opacity="0.75" />
    </g>
  `;
}

function buildEye(cx, cy, r = 3.2) {
  return `
    <circle cx="${cx}" cy="${cy}" r="${r}" fill="#ffffff" />
    <circle cx="${cx + r * 0.22}" cy="${cy}" r="${(r * 0.58).toFixed(2)}" fill="#13313d" />
    <circle cx="${cx - r * 0.14}" cy="${cy - r * 0.24}" r="${(r * 0.26).toFixed(2)}" fill="#ffffff" />
  `;
}

/**
 * Builds distinct right-facing inline SVG artwork for each species.
 */
function buildSpeciesSvgMarkup(speciesId, stageId) {
  const species = getSpeciesMeta(speciesId);
  if (stageId === 'egg') {
    return buildEggMarkup(species);
  }

  const isFry = stageId === 'fry';
  const isJuvenile = stageId === 'juvenile';
  const tailScale = isFry ? 0.72 : isJuvenile ? 0.88 : 1;
  const finOpacity = isFry ? 0.72 : 0.94;

  switch (species.id) {
    case 'clownfish':
      return `
        <g>
          <path d="M22 30 L${(22 - 14 * tailScale).toFixed(1)} ${(30 - 11 * tailScale).toFixed(1)} Q${(22 - 10 * tailScale).toFixed(1)} 30 ${(22 - 14 * tailScale).toFixed(1)} ${(30 + 11 * tailScale).toFixed(1)} Z" fill="${species.accent}" stroke="#c25220" stroke-width="1" />
          <path d="M31 18 Q40 9 50 18 Z" fill="${species.accent}" opacity="${finOpacity}" />
          <path d="M32 41 Q40 48 48 41 Z" fill="${species.accent}" opacity="${finOpacity}" />
          <ellipse cx="43" cy="30" rx="22" ry="${isFry ? 12 : 14}" fill="${species.accent}" />
          <path d="M35 17 Q39 30 35 43 L41 43 Q45 30 41 17 Z" fill="#ffffff" stroke="#13313d" stroke-opacity="0.18" stroke-width="0.9" />
          <path d="M51 18 Q54 30 51 42 L55.5 41 Q58.5 30 55.5 19 Z" fill="#ffffff" stroke="#13313d" stroke-opacity="0.18" stroke-width="0.9" />
          <path d="M26 23 Q29 30 26 37 L29.5 37 Q32.5 30 29.5 23 Z" fill="#ffffff" />
          <ellipse cx="42" cy="35" rx="6" ry="3.2" fill="${species.accent}" stroke="#ffffff" stroke-width="1" opacity="0.85" />
          ${buildEye(58, 27, isFry ? 3.5 : 3.1)}
        </g>
      `;

    case 'koi':
      return `
        <g>
          <path d="M21 30 L${(21 - 16 * tailScale).toFixed(1)} ${(30 - 13 * tailScale).toFixed(1)} Q${(21 - 8 * tailScale).toFixed(1)} 30 ${(21 - 16 * tailScale).toFixed(1)} ${(30 + 13 * tailScale).toFixed(1)} Z" fill="#f7ece0" stroke="#dfd2c3" stroke-width="1" />
          <path d="M32 19 Q42 9 53 19 Z" fill="#f5e7d8" opacity="${finOpacity}" />
          <path d="M38 38 Q34 49 46 44 Z" fill="#f5e7d8" opacity="0.85" />
          <ellipse cx="44" cy="30" rx="23" ry="${isFry ? 10.5 : 12.8}" fill="${species.secondary}" />
          <ellipse cx="36" cy="25" rx="9" ry="6" fill="${species.accent}" />
          <ellipse cx="52" cy="23" rx="6.5" ry="5" fill="${species.accent}" />
          <circle cx="44" cy="33" r="3.4" fill="#3a4c56" opacity="0.72" />
          ${buildEye(59, 27.5, isFry ? 3.4 : 2.9)}
        </g>
      `;

    case 'betta':
      return `
        <g>
          <path d="M27 30 C16 12, 4 12, 6 24 C3 30, 3 34, 7 40 C5 50, 17 50, 27 30 Z" fill="${species.accent}" opacity="${finOpacity}" />
          <path d="M25 23 C19 10, 32 4, 48 16 Z" fill="${species.secondary}" opacity="0.84" />
          <path d="M27 36 C21 48, 34 54, 48 42 Z" fill="${species.secondary}" opacity="0.82" />
          <ellipse cx="45" cy="30" rx="20" ry="${isFry ? 10 : 12}" fill="${species.accent}" />
          <ellipse cx="45" cy="33" rx="14" ry="6" fill="${species.belly}" opacity="0.45" />
          <path d="M41 33 Q34 40 42 42" fill="${species.secondary}" opacity="0.7" />
          ${buildEye(58.5, 27.5, isFry ? 3.4 : 3)}
        </g>
      `;

    case 'blue_tang':
      return `
        <g>
          <path d="M22 30 L8 18 Q13 30 8 42 Z" fill="${species.secondary}" />
          <path d="M30 16 Q42 7 56 17 Z" fill="${species.accent}" />
          <path d="M32 43 Q43 51 55 42 Z" fill="${species.accent}" />
          <ellipse cx="44" cy="30" rx="22" ry="${isFry ? 13 : 16}" fill="${species.accent}" />
          <path d="M26 24 C35 19, 46 21, 56 26 C46 27, 36 27, 26 30 Z" fill="#18324a" opacity="0.85" />
          <path d="M26 34 C35 37, 45 36, 51 32 C43 34, 34 34, 26 32 Z" fill="#18324a" opacity="0.75" />
          <ellipse cx="46" cy="36" rx="7" ry="4" fill="${species.secondary}" opacity="0.9" />
          ${buildEye(59, 26.5, isFry ? 3.5 : 3.1)}
        </g>
      `;

    case 'angelfish':
      return `
        <g>
          <path d="M24 30 L10 21 Q15 30 10 39 Z" fill="${species.accent}" stroke="${species.secondary}" stroke-width="0.9" />
          <path d="M31 20 L25 3 C36 6, 46 14, 52 21 Z" fill="${species.accent}" opacity="${finOpacity}" />
          <path d="M31 40 L25 57 C36 54, 46 46, 52 39 Z" fill="${species.accent}" opacity="${finOpacity}" />
          <path d="M24 30 Q43 8 64 30 Q43 52 24 30 Z" fill="${species.belly}" stroke="${species.secondary}" stroke-opacity="0.22" stroke-width="1" />
          <path d="M33 20 Q36 30 33 40 L37.5 40 Q40.5 30 37.5 20 Z" fill="${species.secondary}" opacity="0.75" />
          <path d="M46 18 Q49 30 46 42 L50 41 Q53 30 50 19 Z" fill="${species.secondary}" opacity="0.78" />
          ${buildEye(56.5, 28, isFry ? 3.3 : 2.9)}
        </g>
      `;

    case 'puffer':
      return `
        <g>
          <path d="M24 30 L12 22 Q16 30 12 38 Z" fill="${species.secondary}" stroke="${species.accent}" stroke-width="1" />
          <path d="M39 14 L42 9 L45 14 M48 16 L52 11 L54 17 M31 18 L29 12 L35 15 M40 46 L42 51 L45 46 M30 42 L29 48 L35 45" fill="${species.accent}" />
          <ellipse cx="44" cy="30" rx="${isFry ? 17 : 20}" ry="${isFry ? 15 : 17.5}" fill="${species.accent}" />
          <path d="M26 33 Q44 48 63 32 Q44 43 26 33 Z" fill="${species.belly}" />
          <ellipse cx="44" cy="39" rx="14" ry="7" fill="${species.belly}" opacity="0.88" />
          <circle cx="34" cy="24" r="2.2" fill="#a8873c" opacity="0.55" />
          <circle cx="42" cy="21" r="1.8" fill="#a8873c" opacity="0.5" />
          <circle cx="39" cy="29" r="2" fill="#a8873c" opacity="0.45" />
          <circle cx="62" cy="33" r="1.8" fill="#b79144" opacity="0.7" />
          ${buildEye(55, 26.5, isFry ? 3.8 : 3.5)}
        </g>
      `;

    case 'tetra':
      return `
        <g>
          <path d="M20 30 L7 21 Q12 30 7 39 Z" fill="${species.accent}" opacity="0.75" />
          <path d="M36 20 Q43 12 49 20 Z" fill="${species.accent}" opacity="0.65" />
          <path d="M37 39 Q43 46 49 39 Z" fill="${species.secondary}" opacity="0.72" />
          <ellipse cx="43" cy="30" rx="23" ry="${isFry ? 9 : 11}" fill="#e2f6f8" />
          <path d="M22 28 Q42 23 64 27 L63 31 Q42 28 22 31 Z" fill="${species.accent}" />
          <path d="M24 32 Q42 35 60 32 L58 37 Q41 40 25 36 Z" fill="${species.secondary}" />
          ${buildEye(58, 27, isFry ? 3.3 : 2.9)}
        </g>
      `;

    case 'goldfish':
    default:
      return `
        <g>
          <path d="M22 30 L${(22 - 15 * tailScale).toFixed(1)} ${(30 - 13 * tailScale).toFixed(1)} Q${(22 - 8 * tailScale).toFixed(1)} 30 ${(22 - 15 * tailScale).toFixed(1)} ${(30 + 13 * tailScale).toFixed(1)} Z" fill="${species.accent}" opacity="${finOpacity}" />
          <path d="M32 18 Q42 8 53 19 Z" fill="${species.secondary}" opacity="${finOpacity}" />
          <path d="M39 39 Q34 48 45 43 Z" fill="${species.secondary}" opacity="0.88" />
          <ellipse cx="44" cy="30" rx="22" ry="${isFry ? 12 : 14.5}" fill="${species.accent}" />
          <ellipse cx="45" cy="35.5" rx="16" ry="7" fill="${species.belly}" opacity="0.78" />
          <ellipse cx="42" cy="22" rx="10" ry="3.6" fill="#ffd9bc" opacity="0.45" />
          ${buildEye(58.5, 27, isFry ? 3.5 : 3.1)}
        </g>
      `;
  }
}

/**
 * Create a right-facing fish DOM element using RENDER_MODE.
 * In 'png' mode, automatically falls back to inline SVG if the PNG fails to load.
 */
export function createFishElement(speciesId, stageId) {
  const species = getSpeciesMeta(speciesId);
  const stage = getStageMeta(stageId);
  const width = Math.round(stage.size * 1.25);
  const height = stage.size;

  const wrapper = document.createElement('span');
  wrapper.className = 'fish-sprite-wrap';

  const makeSvg = () => {
    const svgNS = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(svgNS, 'svg');
    svg.setAttribute('viewBox', '0 0 80 60');
    svg.setAttribute('width', String(width));
    svg.setAttribute('height', String(height));
    svg.setAttribute('class', 'fish-svg');
    svg.setAttribute('aria-hidden', 'true');
    // Static trusted markup from this registry only
    svg.innerHTML = buildSpeciesSvgMarkup(species.id, stage.id);
    return svg;
  };

  if (RENDER_MODE === 'png') {
    const img = document.createElement('img');
    img.src = `./assets/fish/${species.id}_${stage.id}.png`;
    img.alt = `${species.nameTr} (${stage.labelTr})`;
    img.width = width;
    img.height = height;
    img.className = 'fish-img';
    img.onerror = () => {
      wrapper.replaceChildren(makeSvg());
    };
    wrapper.appendChild(img);
  } else {
    wrapper.appendChild(makeSvg());
  }

  return wrapper;
}
