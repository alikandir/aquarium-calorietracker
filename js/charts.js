/**
 * Lightweight responsive inline SVG weight chart.
 * Displays raw daily measurements as dots and a smooth 7-day moving average line.
 */

import { diffCalendarDays, formatShortTurkishDate } from './dateUtils.js';

function computeMovingAverages(sortedEntries) {
  return sortedEntries.map((entry, idx) => {
    const windowValues = [];
    for (let j = idx; j >= 0; j -= 1) {
      const candidate = sortedEntries[j];
      const gap = diffCalendarDays(candidate.log_date, entry.log_date);
      if (gap <= 6) {
        windowValues.push(Number(candidate.weight_kg));
      } else {
        break;
      }
    }
    const avg = windowValues.reduce((sum, v) => sum + v, 0) / windowValues.length;
    return {
      log_date: entry.log_date,
      weight_kg: Number(entry.weight_kg),
      avg7: Math.round(avg * 100) / 100,
      is_cycle_bloat: Boolean(entry.is_cycle_bloat),
    };
  });
}

function buildSmoothPath(points) {
  if (points.length === 0) return '';
  if (points.length === 1) return `M ${points[0].x.toFixed(1)} ${points[0].y.toFixed(1)}`;
  if (points.length === 2) {
    return `M ${points[0].x.toFixed(1)} ${points[0].y.toFixed(1)} L ${points[1].x.toFixed(1)} ${points[1].y.toFixed(1)}`;
  }

  let d = `M ${points[0].x.toFixed(1)} ${points[0].y.toFixed(1)}`;
  for (let i = 0; i < points.length - 1; i += 1) {
    const p0 = points[i === 0 ? i : i - 1];
    const p1 = points[i];
    const p2 = points[i + 1];
    const p3 = points[i + 2 < points.length ? i + 2 : i + 1];

    const cp1x = p1.x + (p2.x - p0.x) / 6;
    const cp1y = p1.y + (p2.y - p0.y) / 6;
    const cp2x = p2.x - (p3.x - p1.x) / 6;
    const cp2y = p2.y - (p3.y - p1.y) / 6;

    d += ` C ${cp1x.toFixed(1)} ${cp1y.toFixed(1)}, ${cp2x.toFixed(1)} ${cp2y.toFixed(1)}, ${p2.x.toFixed(1)} ${p2.y.toFixed(1)}`;
  }
  return d;
}

export function renderWeightChart({ containerEl, tooltipEl, summaryEl, cycleNoteEl, entries }) {
  containerEl.textContent = '';

  const sorted = [...(entries || [])]
    .filter((e) => e && e.log_date && Number.isFinite(Number(e.weight_kg)))
    .sort((a, b) => a.log_date.localeCompare(b.log_date));

  if (sorted.length === 0) {
    const empty = document.createElement('p');
    empty.className = 'empty-state';
    empty.textContent = 'Henüz kilo kaydı yok. Yukarıdan bugünkü kilonu ekleyerek grafiğini başlatabilirsin.';
    containerEl.appendChild(empty);
    summaryEl.textContent = 'Veriler toplandıkça haftalık ortalama çizgisi belirir.';
    tooltipEl.textContent = '';
    if (cycleNoteEl) {
      cycleNoteEl.textContent = '';
      cycleNoteEl.classList.add('hidden');
    }
    return;
  }

  const series = computeMovingAverages(sorted);

  // Gentle Turkish trend summary comparing latest 7-day average vs earlier entry
  const latest = series[series.length - 1];
  const weekBackCandidate = [...series]
    .reverse()
    .find((p) => diffCalendarDays(p.log_date, latest.log_date) >= 6);

  if (weekBackCandidate) {
    const delta = Math.round((latest.avg7 - weekBackCandidate.avg7) * 10) / 10;
    const absText = Math.abs(delta).toFixed(1).replace('.', ',');
    if (Math.abs(delta) < 0.15) {
      summaryEl.textContent = '7 günlük ortalaman bu hafta oldukça dengeli seyrediyor.';
    } else if (delta < 0) {
      summaryEl.textContent = `7 günlük ortalama son haftada -${absText} kg yönünde yumuşak bir eğilimde.`;
    } else {
      summaryEl.textContent = `7 günlük ortalama son haftada +${absText} kg değişti — küçük dalgalanmalar doğaldır.`;
    }
  } else {
    summaryEl.textContent = `Şu an ${series.length} kayıt var; 7 günlük ortalama çizgisi oluşuyor.`;
  }

  const width = 340;
  const height = 198;
  const padL = 38;
  const padR = 14;
  const padT = 16;
  const padB = 30;
  const plotW = width - padL - padR;
  const plotH = height - padT - padB;

  const allVals = series.flatMap((p) => [p.weight_kg, p.avg7]);
  const minRaw = Math.min(...allVals);
  const maxRaw = Math.max(...allVals);
  const span = Math.max(0.8, maxRaw - minRaw);
  const yMin = Math.floor((minRaw - span * 0.25) * 10) / 10;
  const yMax = Math.ceil((maxRaw + span * 0.25) * 10) / 10;

  const xFor = (idx) => {
    if (series.length === 1) return padL + plotW / 2;
    return padL + (idx / (series.length - 1)) * plotW;
  };
  const yFor = (val) => padT + ((yMax - val) / (yMax - yMin || 1)) * plotH;

  const svgNS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(svgNS, 'svg');
  svg.setAttribute('viewBox', `0 0 ${width} ${height}`);
  svg.setAttribute('class', 'weight-chart-svg');
  svg.setAttribute('role', 'img');
  svg.setAttribute('aria-label', 'Günlük kilo ve 7 günlük ortalama grafiği');

  // Horizontal dashed gridlines & Y labels
  const tickCount = 3;
  for (let t = 0; t <= tickCount; t += 1) {
    const val = yMin + ((yMax - yMin) * t) / tickCount;
    const y = yFor(val);

    const line = document.createElementNS(svgNS, 'line');
    line.setAttribute('x1', String(padL));
    line.setAttribute('x2', String(width - padR));
    line.setAttribute('y1', y.toFixed(1));
    line.setAttribute('y2', y.toFixed(1));
    line.setAttribute('stroke', 'rgba(19, 49, 61, 0.08)');
    line.setAttribute('stroke-dasharray', t === 0 ? 'none' : '3 4');
    svg.appendChild(line);

    const label = document.createElementNS(svgNS, 'text');
    label.setAttribute('x', String(padL - 8));
    label.setAttribute('y', (y + 3.5).toFixed(1));
    label.setAttribute('text-anchor', 'end');
    label.setAttribute('fill', '#658390');
    label.setAttribute('font-size', '10');
    label.textContent = val.toFixed(1).replace('.', ',');
    svg.appendChild(label);
  }

  // Soft area under moving average line
  const avgPoints = series.map((p, idx) => ({ x: xFor(idx), y: yFor(p.avg7) }));
  const smoothLineD = buildSmoothPath(avgPoints);

  if (avgPoints.length >= 2) {
    const areaD = `${smoothLineD} L ${avgPoints[avgPoints.length - 1].x.toFixed(1)} ${(padT + plotH).toFixed(1)} L ${avgPoints[0].x.toFixed(1)} ${(padT + plotH).toFixed(1)} Z`;
    const area = document.createElementNS(svgNS, 'path');
    area.setAttribute('d', areaD);
    area.setAttribute('fill', 'rgba(14, 143, 163, 0.11)');
    svg.appendChild(area);
  }

  // Moving average path
  const avgPath = document.createElementNS(svgNS, 'path');
  avgPath.setAttribute('d', smoothLineD);
  avgPath.setAttribute('fill', 'none');
  avgPath.setAttribute('stroke', '#0e8fa3');
  avgPath.setAttribute('stroke-width', '2.6');
  avgPath.setAttribute('stroke-linecap', 'round');
  avgPath.setAttribute('stroke-linejoin', 'round');
  svg.appendChild(avgPath);

  // Interactive daily measurement dots
  const activeRing = document.createElementNS(svgNS, 'circle');
  activeRing.setAttribute('r', '7.5');
  activeRing.setAttribute('fill', 'rgba(14, 143, 163, 0.18)');
  activeRing.setAttribute('visibility', 'hidden');
  svg.appendChild(activeRing);

  const showDetail = (point, cx, cy) => {
    activeRing.setAttribute('cx', cx.toFixed(1));
    activeRing.setAttribute('cy', cy.toFixed(1));
    activeRing.setAttribute('fill', point.is_cycle_bloat ? 'rgba(109, 120, 201, 0.22)' : 'rgba(14, 143, 163, 0.18)');
    activeRing.setAttribute('visibility', 'visible');
    const wStr = point.weight_kg.toFixed(1).replace('.', ',');
    const avgStr = point.avg7.toFixed(1).replace('.', ',');
    const cycleSuffix = point.is_cycle_bloat ? ' · Ödem / Regl' : '';
    tooltipEl.textContent = `${formatShortTurkishDate(point.log_date)}: ${wStr} kg · 7 gün ort. ${avgStr} kg${cycleSuffix}`;
  };

  series.forEach((point, idx) => {
    const cx = xFor(idx);
    const cy = yFor(point.weight_kg);

    if (point.is_cycle_bloat) {
      const halo = document.createElementNS(svgNS, 'circle');
      halo.setAttribute('cx', cx.toFixed(1));
      halo.setAttribute('cy', cy.toFixed(1));
      halo.setAttribute('r', '7.2');
      halo.setAttribute('fill', 'rgba(118, 128, 209, 0.2)');
      halo.setAttribute('stroke', 'rgba(109, 120, 201, 0.55)');
      halo.setAttribute('stroke-width', '1.2');
      svg.appendChild(halo);
    }

    const dot = document.createElementNS(svgNS, 'circle');
    dot.setAttribute('cx', cx.toFixed(1));
    dot.setAttribute('cy', cy.toFixed(1));
    dot.setAttribute('r', '4');
    dot.setAttribute('fill', point.is_cycle_bloat ? '#eef0fb' : '#ffffff');
    dot.setAttribute('stroke', point.is_cycle_bloat ? '#6d78c9' : '#0e8fa3');
    dot.setAttribute('stroke-width', '1.9');
    svg.appendChild(dot);

    // Larger invisible hit circle for thumb ergonomics
    const hit = document.createElementNS(svgNS, 'circle');
    hit.setAttribute('cx', cx.toFixed(1));
    hit.setAttribute('cy', cy.toFixed(1));
    hit.setAttribute('r', '14');
    hit.setAttribute('fill', 'transparent');
    hit.style.cursor = 'pointer';
    hit.addEventListener('pointerdown', () => showDetail(point, cx, cy));
    hit.addEventListener('mouseenter', () => showDetail(point, cx, cy));
    svg.appendChild(hit);
  });

  // Start, middle, end X date labels
  const xLabelIndices =
    series.length === 1
      ? [0]
      : series.length === 2
        ? [0, 1]
        : [0, Math.floor((series.length - 1) / 2), series.length - 1];

  xLabelIndices.forEach((idx) => {
    const tx = document.createElementNS(svgNS, 'text');
    tx.setAttribute('x', xFor(idx).toFixed(1));
    tx.setAttribute('y', String(height - 8));
    tx.setAttribute('text-anchor', idx === 0 && series.length > 1 ? 'start' : idx === series.length - 1 && series.length > 1 ? 'end' : 'middle');
    tx.setAttribute('fill', '#658390');
    tx.setAttribute('font-size', '10');
    tx.textContent = formatShortTurkishDate(series[idx].log_date);
    svg.appendChild(tx);
  });

  containerEl.appendChild(svg);
  showDetail(latest, xFor(series.length - 1), yFor(latest.weight_kg));

  if (cycleNoteEl) {
    if (latest.is_cycle_bloat) {
      cycleNoteEl.textContent =
        'Son tartı ödem/döngü dönemine işaretli — 7 günlük ortalama daha gerçekçi resmi gösterir.';
      cycleNoteEl.classList.remove('hidden');
    } else {
      cycleNoteEl.textContent = '';
      cycleNoteEl.classList.add('hidden');
    }
  }
}
