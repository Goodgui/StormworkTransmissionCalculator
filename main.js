const MAX_GEARBOX_COUNT = 10;

const DEFAULT_SETTINGS = {
  startRatio: 3,
  endRatio: 1,
  gearboxCount: 3,
  usableGearCount: 6,
  distributionMode: 'linear',
  bias: 0,
  strength: 25,
  endpointTolerance: 4,
  gearTolerance: 7.5,
  searchIterations: 10000,
  resultCount: 5,
  preferDistinct: true,
  matchGearboxCount: true
};

const TRANSMISSION_STORAGE_KEY = 'stormworksTransmissionCalculator.transmissionTarget';
const RESTORE_TOAST_DURATION_MS = 2000;

const TOOLTIPS = {
  first_gear_ratio_target: 'The first gear ratio of the transmission. If higher than the last gear ratio, will be a reduction',
  last_gear_ratio_target: 'The last gear ratio of the transmission. If higher than the first gear ratio, will be an overdrive',
  physical_gearboxes: 'The number of actual Stormworks gearbox blocks you want to use in the transmission',
  usable_gears: 'How many gears you want the transmission to have. The maximum number of gears is 2^(physical gearbox count). The closer this is to maximum, the harder it is to find a good match.',
  match_gearbox_count: 'When enabled, changing the number of physical gearboxes automatically scales the usable gear count by the same proportion. Convienient. Sometimes...',
  linear: 'Uses even spacing between gears',
  sCurve: 'Uses an S curve spacing between gears. Smaller changes at low and high gears. Not sure if this is useful at low biases.',
  strength: 'Controls the overall intensity of the distribution shaping.',
  bias: 'Skews the gear spacing toward one end of the range. A bias of 0 distributes gears according to the curve. A positive bias clusters more target gears closer to first gear, while a negative bias clusters more target gears closer to last gear.',
  endpoint_tolerance: 'How much mismatch is considered acceptable specifically for the first and last matched gears.',
  per_gear_tolerance: 'How much mismatch is considered acceptable for every matched gear in the transmission.',
  search_iterations: 'How many iterations should the solver check before presenting a solution. More iterations usually means better chances of finding a closer match, especially for larger gearbox counts or more demanding targets. The tradeoff is more compute time.',
  result_count: 'The number of solutions to display after the search completes.',
  prefer_distinct: 'Tells the solver to penalize solutions where different on/off combinations produce the same or nearly the same final ratio. This does not forbid duplicates completely, but it makes them less attractive.',
  target_curve_preview: 'A visual preview of the target transmission before the solver tries to match it. It shows the requested gear positions generated from your first and last gear targets, selected spacing model, and bias.',
  setup_number: 'A transmission setup found by the solver. Setup 1 is the best-scoring solution found according to the solver\'s penalty function.',
  score: 'The solver\'s internal penalty score for a candidate setup. Lower is better.',
  distinct_effective_states: 'How many unique final effective ratios exist among all raw on/off combinations for that setup, shown relative to the total state pool. If a setup shows 6/8 distinct effective states, that means 8 switch combinations exist but only 6 of them produce unique final ratios. The remaining ratios duplicate others.',
  avg_badge: 'The average error across the gears for this setup. Lower means the the transmission more closely follows your target curve.',
  max_badge: 'The worst error among the matched gears for this setup. High values means that at least one gear badly missed it\'s target.',
  endpoints_badge: 'The worst error of the first or last requested gears. Since the endpoints are the minimum and maximum ratios this can be important.',
  fit_preview: 'Blue dots represent the desired ratios, the green lines represent the achieved ratios for this setup.',
  gearboxes_section: 'This table describes the actual physical gearbox blocks the solver wants you to build for this setup. It shows each gearbox\'s mounting direction and its off/on assigned ratios.',
  gearbox_away: 'Away from engine',
  gearbox_toward: 'Toward engine',
  high_gearbox_warning: 'Warning, high numbers of physical gearboxes can drastically increase search time',
};

const TOOLTIP_SHOW_DELAY_MS = 800;
let tooltipEl = null;
let tooltipTimer = null;
let tooltipTarget = null;

function getTooltipEl() {
  if (!tooltipEl) {
    tooltipEl = document.createElement('div');
    tooltipEl.id = 'app-tooltip';
    tooltipEl.setAttribute('role', 'tooltip');
    document.body.appendChild(tooltipEl);
  }
  return tooltipEl;
}

function inferTooltipPlacement(el) {
  if (el.classList.contains('tooltip-above')) return 'above';
  if (el.closest('.actions') || el.closest('table th')) return 'above';
  if (el.matches('.badge, .btn-inline, .btn-primary, .btn-secondary')) return 'below-center';
  return 'below';
}

function positionTooltip(target, placement) {
  const tip = getTooltipEl();
  tip.style.visibility = 'hidden';
  tip.style.display = 'block';

  const rect = target.getBoundingClientRect();
  const tipRect = tip.getBoundingClientRect();
  const margin = 8;
  let left = rect.left;
  let top = placement === 'above'
    ? rect.top - tipRect.height - margin
    : rect.bottom + margin;

  if (placement === 'below-center') {
    left = rect.left + rect.width / 2 - tipRect.width / 2;
  }

  left = Math.max(margin, Math.min(left, window.innerWidth - tipRect.width - margin));
  top = Math.max(margin, Math.min(top, window.innerHeight - tipRect.height - margin));

  tip.style.left = `${Math.round(left)}px`;
  tip.style.top = `${Math.round(top)}px`;
  tip.style.visibility = '';
  tip.style.display = '';
}

function hideTooltip() {
  clearTimeout(tooltipTimer);
  tooltipTimer = null;
  tooltipTarget = null;
  tooltipEl?.classList.remove('app-tooltip-visible');
}

function showTooltipNow(target) {
  const text = target.getAttribute('data-tooltip-text');
  if (!text) return;

  tooltipTarget = target;
  const placement = inferTooltipPlacement(target);
  const tip = getTooltipEl();
  tip.textContent = text;
  tip.dataset.placement = placement;
  tip.classList.remove('app-tooltip-visible');
  positionTooltip(target, placement);
  tip.classList.add('app-tooltip-visible');
}

function scheduleShowTooltip(target) {
  hideTooltip();
  tooltipTimer = setTimeout(() => showTooltipNow(target), TOOLTIP_SHOW_DELAY_MS);
}

function bindTooltips(root = document) {
  root.querySelectorAll('[data-tip]:not([data-tooltip-bound])').forEach(el => {
    const text = TOOLTIPS[el.dataset.tip];
    if (!text) return;
    el.setAttribute('data-tooltip-text', text);
    el.classList.add('has-tooltip');
    el.setAttribute('data-tooltip-bound', '');

    el.addEventListener('mouseenter', () => scheduleShowTooltip(el));
    el.addEventListener('mouseleave', hideTooltip);
    el.addEventListener('focus', () => scheduleShowTooltip(el));
    el.addEventListener('blur', hideTooltip);
  });
}

window.addEventListener('scroll', () => {
  if (tooltipTarget && tooltipEl?.classList.contains('app-tooltip-visible')) {
    positionTooltip(tooltipTarget, tooltipEl.dataset.placement);
  }
}, true);

window.addEventListener('resize', () => {
  if (tooltipTarget && tooltipEl?.classList.contains('app-tooltip-visible')) {
    positionTooltip(tooltipTarget, tooltipEl.dataset.placement);
  }
});

const els = {
  startRatio: document.getElementById('startRatio'),
  endRatio: document.getElementById('endRatio'),
  gearboxCount: document.getElementById('gearboxCount'),
  usableGearCount: document.getElementById('usableGearCount'),
  maxUsableGearLabel: document.getElementById('maxUsableGearLabel'),
  matchGearboxCount: document.getElementById('matchGearboxCount'),
  resetBtn: document.getElementById('resetBtn'),
  distributionButtons: document.getElementById('distributionButtons'),
  bias: document.getElementById('bias'),
  biasValue: document.getElementById('biasValue'),
  strength: document.getElementById('strength'),
  strengthValue: document.getElementById('strengthValue'),
  endpointTolerance: document.getElementById('endpointTolerance'),
  gearTolerance: document.getElementById('gearTolerance'),
  searchIterations: document.getElementById('searchIterations'),
  resultCount: document.getElementById('resultCount'),
  preferDistinct: document.getElementById('preferDistinct'),
  searchBtn: document.getElementById('searchBtn'),
  emptySearchBtn: document.getElementById('emptySearchBtn'),
  resultsRoot: document.getElementById('resultsRoot'),
  targetBars: document.getElementById('targetBars'),
  targetMeta: document.getElementById('targetMeta')
};

let distributionMode = DEFAULT_SETTINGS.distributionMode;
let manualTargets = null;
let manualTargetScale = null;

function formatRatioFixed(value) {
  const sign = value < 0 ? '-' : '';
  return sign + Math.abs(value).toFixed(3);
}

function stepDecimals(step) {
  const stepText = String(step);
  if (!stepText.includes('.')) return 0;
  return stepText.split('.')[1]?.length || 0;
}

function stepNumberInput(input, direction) {
  const step = parseFloat(input.dataset.spinStep ?? input.step) || 1;
  const min = input.min !== '' ? parseFloat(input.min) : -Infinity;
  const max = input.max !== '' ? parseFloat(input.max) : Infinity;
  let value = parseFloat(input.value);
  if (Number.isNaN(value)) value = Number.isFinite(min) ? min : 0;
  value = clamp(value + direction * step, min, max);
  const decimals = stepDecimals(step);
  input.value = decimals > 0 ? value.toFixed(decimals) : String(Math.round(value));
  input.dispatchEvent(new Event('input', { bubbles: true }));
  input.dispatchEvent(new Event('change', { bubbles: true }));
}

function enhanceNumberInputs() {
  document.querySelectorAll('.field input[type="number"]').forEach(input => {
    if (input.closest('.number-input')) return;

    const wrapper = document.createElement('div');
    wrapper.className = 'number-input';
    input.parentNode.insertBefore(wrapper, input);
    wrapper.appendChild(input);

    const spin = document.createElement('div');
    spin.className = 'number-spin';
    const inputLabel = document.querySelector(`label[for="${input.id}"]`)?.textContent.trim() || 'number';

    ['up', 'down'].forEach(dir => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'number-spin-btn';
      btn.dataset.dir = dir;
      btn.tabIndex = -1;
      btn.setAttribute('aria-label', `${dir === 'up' ? 'Increase' : 'Decrease'} ${inputLabel}`);
      btn.addEventListener('click', () => stepNumberInput(input, dir === 'up' ? 1 : -1));
      spin.appendChild(btn);
    });

    wrapper.appendChild(spin);
  });
}

function formatDistributionMode(mode) {
  return mode === 'sCurve' ? 'S curve' : mode;
}

function syncDistributionButtons() {
  [...els.distributionButtons.querySelectorAll('button')].forEach(btn => {
    btn.classList.toggle('active', btn.dataset.mode === distributionMode);
  });
}

function getSettings() {
  const gearboxCount = clamp(Math.round(+els.gearboxCount.value || 1), 1, MAX_GEARBOX_COUNT);
  const maxStates = Math.pow(2, gearboxCount);
  return {
    startRatio: +els.startRatio.value,
    endRatio: +els.endRatio.value,
    gearboxCount,
    usableGearCount: clamp(Math.round(+els.usableGearCount.value || 2), 2, maxStates),
    distributionMode,
    bias: +els.bias.value,
    strength: clamp(+els.strength.value || 0, 0, 100),
    endpointTolerance: Math.max(0, +els.endpointTolerance.value || 0),
    gearTolerance: Math.max(0, +els.gearTolerance.value || 0),
    searchIterations: clamp(Math.round(+els.searchIterations.value || 1000), 100, 50000),
    resultCount: clamp(Math.round(+els.resultCount.value || 5), 1, 20),
    preferDistinct: els.preferDistinct.checked,
    matchGearboxCount: els.matchGearboxCount.checked
  };
}

const BAR_DOT_WIDTH = 14;
const BAR_ACTUAL_WIDTH = 20;

function barMarkerLeft(value, min, span, width) {
  const t = clamp((Math.abs(value) - min) / span, 0, 1);
  return `calc((100% - ${width}px) * ${t})`;
}

function makeTargetScale(targets) {
  const magnitudes = targets.map(value => Math.abs(value));
  let min = Math.min(...magnitudes);
  let max = Math.max(...magnitudes);

  if (max - min < 1e-9) {
    const padding = Math.max(Math.abs(max) * 0.5, 0.1);
    min = Math.max(0, min - padding);
    max += padding;
  }

  return { min, max };
}

function getPreviewTargets(settings) {
  const generatedTargets = generateTargets(settings);
  const targets = manualTargets?.length === generatedTargets.length
    ? manualTargets
    : generatedTargets;
  return { generatedTargets, targets };
}

function discardManualTargets() {
  manualTargets = null;
  manualTargetScale = null;
}

function ensureManualTargets(settings) {
  const generatedTargets = generateTargets(settings);
  if (!manualTargets || manualTargets.length !== generatedTargets.length) {
    manualTargets = [...generatedTargets];
  }
  if (!manualTargetScale) {
    manualTargetScale = makeTargetScale(generatedTargets);
  }
}

const DRAG_RATIO_STEP = 0.05;

function roundTarget(value, decimalPlaces) {
  return Number(value.toFixed(decimalPlaces));
}

function roundTargetToStep(value, step) {
  return Number((Math.round(value / step) * step).toFixed(stepDecimals(step)));
}

function setManualTarget(gearIndex, value, decimalPlaces) {
  const settings = getSettings();
  ensureManualTargets(settings);
  manualTargets[gearIndex] = roundTarget(value, decimalPlaces);
}

function expandManualTargetScale(value) {
  const magnitude = Math.abs(value);
  manualTargetScale.min = Math.min(manualTargetScale.min, magnitude);
  manualTargetScale.max = Math.max(manualTargetScale.max, magnitude);
}

function renderTargetPreview() {
  const settings = getSettings();
  const { generatedTargets, targets } = getPreviewTargets(settings);
  const scale = manualTargetScale || makeTargetScale(generatedTargets);
  const { min, max } = scale;
  const span = Math.max(max - min, 1e-9);

  els.targetBars.dataset.scaleMin = String(min);
  els.targetBars.dataset.scaleMax = String(max);
  els.targetMeta.textContent = `${settings.gearboxCount} gearboxes · ${settings.usableGearCount} gears · ${formatDistributionMode(settings.distributionMode)} · bias ${settings.bias} · strength ${settings.strength}`;
  els.targetBars.innerHTML = targets.map((ratio, idx) => {
    const left = barMarkerLeft(ratio, min, span, BAR_DOT_WIDTH);
    return `
      <div class="bar-row">
        <div class="mono">G${idx + 1}</div>
        <div class="bar-track">
          <div class="bar-target" data-gear-index="${idx}" style="left:${left};width:${BAR_DOT_WIDTH}px;touch-action:none" role="slider" tabindex="0" aria-label="Gear ${idx + 1} target" aria-valuenow="${ratio}"></div>
        </div>
        <div class="mono" data-target-value data-gear-index="${idx}" role="spinbutton" tabindex="0" aria-label="Gear ${idx + 1} target value" aria-valuenow="${ratio}" style="cursor:text">${formatRatioFixed(ratio)}</div>
      </div>
    `;
  }).join('');
}

function updateDraggedTarget(event, drag) {
  const usableWidth = Math.max(drag.trackRect.width - BAR_DOT_WIDTH, 1);
  const markerLeft = event.clientX - drag.grabOffset - drag.trackRect.left;
  const position = clamp(markerLeft / usableWidth, 0, 1);
  const magnitude = drag.min + position * (drag.max - drag.min);
  const value = roundTargetToStep(magnitude * drag.sign, DRAG_RATIO_STEP);
  const snappedPosition = clamp((Math.abs(value) - drag.min) / (drag.max - drag.min), 0, 1);
  setManualTarget(drag.gearIndex, value, stepDecimals(DRAG_RATIO_STEP));

  const marker = drag.marker;
  const valueEl = marker.closest('.bar-row').querySelector('[data-target-value]');
  marker.style.left = `calc((100% - ${BAR_DOT_WIDTH}px) * ${snappedPosition})`;
  marker.setAttribute('aria-valuenow', String(value));
  valueEl.textContent = formatRatioFixed(value);
  valueEl.setAttribute('aria-valuenow', String(value));
}

function startTargetDrag(event, marker, jumpToPointer = false) {
  if (event.button !== 0) return;
  event.preventDefault();

  const gearIndex = Number(marker.dataset.gearIndex);
  const settings = getSettings();
  ensureManualTargets(settings);
  const trackRect = marker.parentElement.getBoundingClientRect();
  const markerRect = marker.getBoundingClientRect();
  const currentValue = manualTargets[gearIndex];
  const drag = {
    marker,
    gearIndex,
    trackRect,
    grabOffset: jumpToPointer ? BAR_DOT_WIDTH / 2 : event.clientX - markerRect.left,
    min: Number(els.targetBars.dataset.scaleMin),
    max: Number(els.targetBars.dataset.scaleMax),
    sign: currentValue < 0 ? -1 : 1
  };

  marker.setPointerCapture(event.pointerId);
  if (jumpToPointer) updateDraggedTarget(event, drag);

  const move = moveEvent => updateDraggedTarget(moveEvent, drag);
  const finish = finishEvent => {
    marker.removeEventListener('pointermove', move);
    marker.removeEventListener('pointerup', finish);
    marker.removeEventListener('pointercancel', finish);
    if (marker.hasPointerCapture(finishEvent.pointerId)) {
      marker.releasePointerCapture(finishEvent.pointerId);
    }
    renderTargetPreview();
  };

  marker.addEventListener('pointermove', move);
  marker.addEventListener('pointerup', finish);
  marker.addEventListener('pointercancel', finish);
}

function selectTargetValue(valueEl) {
  const selection = window.getSelection();
  const range = document.createRange();
  range.selectNodeContents(valueEl);
  selection.removeAllRanges();
  selection.addRange(range);
}

function startTargetValueEdit(valueEl) {
  if (valueEl.dataset.editing === 'true') return;
  const gearIndex = Number(valueEl.dataset.gearIndex);
  const settings = getSettings();
  ensureManualTargets(settings);
  valueEl.dataset.editing = 'true';
  valueEl.dataset.startValue = String(manualTargets[gearIndex]);
  valueEl.contentEditable = 'true';
  valueEl.focus();
  selectTargetValue(valueEl);
}

function finishTargetValueEdit(valueEl, save, renderPreview = true) {
  if (valueEl.dataset.editing !== 'true') return;
  const gearIndex = Number(valueEl.dataset.gearIndex);
  const originalValue = Number(valueEl.dataset.startValue);
  const enteredText = valueEl.textContent.trim();
  const parsedValue = Number(enteredText);
  const value = save && enteredText !== '' && Number.isFinite(parsedValue)
    ? roundTarget(parsedValue, 3)
    : originalValue;

  setManualTarget(gearIndex, value, 3);
  expandManualTargetScale(value);
  valueEl.dataset.editing = 'false';
  valueEl.contentEditable = 'false';
  valueEl.textContent = formatRatioFixed(value);
  valueEl.setAttribute('aria-valuenow', String(value));
  if (renderPreview) renderTargetPreview();
}

els.targetBars.addEventListener('pointerdown', event => {
  const track = event.target.closest('.bar-track');
  if (!track) return;
  const marker = track.querySelector('.bar-target[data-gear-index]');
  if (marker) startTargetDrag(event, marker, event.target !== marker);
});

els.targetBars.addEventListener('click', event => {
  const valueEl = event.target.closest('[data-target-value]');
  if (valueEl) startTargetValueEdit(valueEl);
});

els.targetBars.addEventListener('keydown', event => {
  const valueEl = event.target.closest('[data-target-value]');
  if (!valueEl) return;

  if (valueEl.dataset.editing !== 'true' && (event.key === 'Enter' || event.key === ' ')) {
    event.preventDefault();
    startTargetValueEdit(valueEl);
  } else if (valueEl.dataset.editing === 'true' && event.key === 'Enter') {
    event.preventDefault();
    finishTargetValueEdit(valueEl, true);
  } else if (valueEl.dataset.editing === 'true' && event.key === 'Escape') {
    event.preventDefault();
    finishTargetValueEdit(valueEl, false);
  }
});

els.targetBars.addEventListener('focusout', event => {
  const valueEl = event.target.closest('[data-target-value]');
  if (!valueEl) return;
  finishTargetValueEdit(valueEl, true, false);
  requestAnimationFrame(() => {
    if (!els.targetBars.querySelector('[data-target-value][data-editing="true"]')) {
      renderTargetPreview();
    }
  });
});

function formatGearboxDirectionLabel(direction, flipDirections) {
  const displayDirection = flipDirections
    ? (direction === 'away' ? 'toward' : 'away')
    : direction;
  return displayDirection === 'away' ? 'Away from engine' : 'Toward engine';
}

function renderResults(results, targets, settings) {
  if (!results.length) {
    els.resultsRoot.className = 'panel empty';
    els.resultsRoot.innerHTML = '<button class="btn-primary" id="emptySearchBtn" type="button">Press to find gearbox setups</button>';
    document.getElementById('emptySearchBtn').addEventListener('click', runSearch);
    return;
  }

  const absTargets = targets.map(v => Math.abs(v));
  const min = Math.min(...absTargets, ...results.flatMap(r => r.perGear.map(x => Math.abs(x.actual))));
  const max = Math.max(...absTargets, ...results.flatMap(r => r.perGear.map(x => Math.abs(x.actual))));
  const span = Math.max(max - min, 1e-9);
  const flipGearboxDirections = Math.abs(settings.endRatio) > Math.abs(settings.startRatio);

  els.resultsRoot.className = 'result-list';
  els.resultsRoot.innerHTML = results.map((result, idx) => {
    const qualityClass = result.maxError <= settings.gearTolerance ? 'good' : result.maxError <= settings.gearTolerance * 1.8 ? 'warn' : 'bad';
    const gearboxCount = result.candidate.gearboxes.length;

    const switchCounts = result.candidate.gearboxes.map((_, i) => {
      let count = 0;
      for (let k = 1; k < result.perGear.length; k++) {
        if (result.perGear[k].bits[i] !== result.perGear[k - 1].bits[i]) count++;
      }
      return count;
    });

    const gearboxOrder = result.candidate.gearboxes
      .map((_, i) => i)
      .sort((a, b) => switchCounts[a] - switchCounts[b] || a - b);

    const offRatioCells = gearboxOrder
      .map(i => `<div class="gm-ratio mono">${result.candidate.gearboxes[i].offLabel}</div>`).join('');
    const onRatioCells = gearboxOrder
      .map(i => `<div class="gm-ratio mono">${result.candidate.gearboxes[i].onLabel}</div>`).join('');

    const boxCells = gearboxOrder.map(i => {
      const g = result.candidate.gearboxes[i];
      const directionLabel = formatGearboxDirectionLabel(g.direction, flipGearboxDirections);
      const isToward = directionLabel === 'Toward engine';
      const flipClass = isToward ? ' gm-flip' : '';
      const tip = isToward ? 'gearbox_toward' : 'gearbox_away';
      return `
        <div class="gm-box">
          <img class="gm-box-img${flipClass}" src="gearbox.svg" alt="${directionLabel}" data-tip="${tip}" />
        </div>
      `;
    }).join('');

    const gearStateRows = result.perGear.map((g, gearIndex) => {
      const cells = gearboxOrder.map(i => {
        const bit = g.bits[i];
        return `
        <div class="gm-state-cell">
          <div class="gm-state ${bit ? 'on' : 'off'}">${bit ? 'On' : 'Off'}</div>
        </div>
      `;
      }).join('');
      return `
        <div class="gm-rowlabel">Gear ${gearIndex + 1}</div>
        ${cells}
        <div class="gm-gear-ratio mono">${formatRatioFixed(flipGearboxDirections ? g.actual : 1 / g.actual)}</div>
      `;
    }).join('');

    const bars = result.perGear.map((g, i) => {
      const targetLeft = barMarkerLeft(g.target, min, span, BAR_DOT_WIDTH);
      const actualLeft = barMarkerLeft(g.actual, min, span, BAR_ACTUAL_WIDTH);
      return `
        <div class="bar-row fit-bar-row">
          <div class="mono">G${i + 1}</div>
          <div class="bar-track">
            <div class="bar-target" style="left:${targetLeft};width:${BAR_DOT_WIDTH}px"></div>
            <div class="bar-actual" style="left:${actualLeft};width:${BAR_ACTUAL_WIDTH}px"></div>
          </div>
          <div class="mono">${formatRatioFixed(g.target)}</div>
          <div class="mono">${formatRatioFixed(g.actual)}</div>
          <div class="mono">${g.error.toFixed(2)}</div>
        </div>
      `;
    }).join('');

    return `
      <article class="result-card">
        <div class="result-header">
          <div>
            <h2 data-tip="setup_number">Setup ${idx + 1}</h2>
            <p class="subtle"><span data-tip="score">Score ${result.score.toFixed(2)}</span> · <span data-tip="distinct_effective_states">${result.distinctStateCount}/${Math.pow(2, settings.gearboxCount)} distinct effective states</span></p>
          </div>
          <div class="badge-row">
            <span class="badge ${qualityClass}" data-tip="avg_badge">avg ${result.avgError.toFixed(2)}%</span>
            <span class="badge ${qualityClass}" data-tip="max_badge">max ${result.maxError.toFixed(2)}%</span>
            <span class="badge ${result.endpointError <= settings.endpointTolerance ? 'good' : 'warn'}" data-tip="endpoints_badge">endpoints ${result.endpointError.toFixed(2)}%</span>
          </div>
        </div>

        <div class="target-bar">
          <h3 data-tip="fit_preview">Fit preview</h3>
          <div class="fit-preview-header">
            <div>Gear</div>
            <div>Preview</div>
            <div>Target</div>
            <div>Actual</div>
            <div>Error%</div>
          </div>
          <div class="bars">${bars}</div>
        </div>

        <div>
          <h3 data-tip="gearboxes_section">Gearboxes</h3>
          <div class="gm-scroll">
            <div class="gearbox-matrix" style="--gm-cols:${gearboxCount}">
              <div class="gm-rowlabel">Off</div>
              ${offRatioCells}
              <div class="gm-pad"></div>

              <div class="gm-rowlabel gm-io">Input</div>
              ${boxCells}
              <div class="gm-rowlabel gm-io gm-output">Output</div>

              <div class="gm-rowlabel">On</div>
              ${onRatioCells}
              <div class="gm-pad"></div>

              ${gearStateRows}
            </div>
          </div>
        </div>
      </article>
    `;
  }).join('');
  bindTooltips(els.resultsRoot);
}

function updateBiasLabel() {
  const value = +els.bias.value;
  const label = value === 0 ? '0' : `${value > 0 ? '+' : ''}${value}`;
  els.biasValue.textContent = label;
}

function updateStrengthLabel() {
  els.strengthValue.textContent = String(Math.round(+els.strength.value || 0));
}

function updateMaxUsableGearLabel() {
  const gearboxCount = clamp(Math.round(+els.gearboxCount.value || 1), 1, MAX_GEARBOX_COUNT);
  const maxStates = Math.pow(2, gearboxCount);
  els.maxUsableGearLabel.textContent = `max ${maxStates}`;
  els.usableGearCount.max = String(maxStates);
  if ((+els.usableGearCount.value || 0) > maxStates) {
    els.usableGearCount.value = maxStates;
  }
}

function applyMatchGearboxCount(previousGearboxCount, nextGearboxCount) {
  if (!els.matchGearboxCount.checked || !previousGearboxCount || previousGearboxCount === nextGearboxCount) return;
  const currentUsable = Math.max(2, Math.round(+els.usableGearCount.value || 2));
  const scaled = Math.round(currentUsable * (nextGearboxCount / previousGearboxCount));
  const nextMax = Math.pow(2, nextGearboxCount);
  els.usableGearCount.value = clamp(scaled, 2, nextMax);
}

function getTransmissionTargetSettings() {
  return {
    startRatio: +els.startRatio.value,
    endRatio: +els.endRatio.value,
    gearboxCount: clamp(Math.round(+els.gearboxCount.value || 1), 1, MAX_GEARBOX_COUNT),
    usableGearCount: clamp(Math.round(+els.usableGearCount.value || 2), 2, Math.pow(2, clamp(Math.round(+els.gearboxCount.value || 1), 1, MAX_GEARBOX_COUNT))),
    distributionMode,
    bias: +els.bias.value,
    strength: clamp(+els.strength.value || 0, 0, 100),
    matchGearboxCount: els.matchGearboxCount.checked
  };
}

function applyTransmissionTargetSettings(settings) {
  discardManualTargets();
  els.startRatio.value = settings.startRatio;
  els.endRatio.value = settings.endRatio;
  els.gearboxCount.value = settings.gearboxCount;
  els.usableGearCount.value = settings.usableGearCount;
  distributionMode = settings.distributionMode;
  els.bias.value = settings.bias;
  els.strength.value = settings.strength;
  els.matchGearboxCount.checked = settings.matchGearboxCount;
  syncDistributionButtons();
  updateBiasLabel();
  updateStrengthLabel();
  updateMaxUsableGearLabel();
  renderTargetPreview();
}

function saveTransmissionTargets() {
  try {
    localStorage.setItem(TRANSMISSION_STORAGE_KEY, JSON.stringify(getTransmissionTargetSettings()));
  } catch {
    // Ignore quota or privacy-mode failures.
  }
}

function clearTransmissionTargets() {
  try {
    localStorage.removeItem(TRANSMISSION_STORAGE_KEY);
  } catch {
    // Ignore storage failures.
  }
}

function parseStoredTransmissionTargets(raw) {
  if (!raw) return null;
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!parsed || typeof parsed !== 'object') return null;

  const startRatio = +parsed.startRatio;
  const endRatio = +parsed.endRatio;
  const gearboxCount = clamp(Math.round(+parsed.gearboxCount), 1, MAX_GEARBOX_COUNT);
  const maxStates = Math.pow(2, gearboxCount);
  const usableGearCount = clamp(Math.round(+parsed.usableGearCount), 2, maxStates);
  const distributionModeValue = parsed.distributionMode === 'sCurve' ? 'sCurve' : 'linear';
  const bias = clamp(+parsed.bias, -100, 100);
  const strength = clamp(+parsed.strength, 0, 100);

  if (!Number.isFinite(startRatio) || !Number.isFinite(endRatio)) return null;
  if (startRatio === 0 || endRatio === 0) return null;

  return {
    startRatio,
    endRatio,
    gearboxCount,
    usableGearCount,
    distributionMode: distributionModeValue,
    bias,
    strength,
    matchGearboxCount: Boolean(parsed.matchGearboxCount)
  };
}

function loadTransmissionTargets() {
  try {
    const stored = parseStoredTransmissionTargets(localStorage.getItem(TRANSMISSION_STORAGE_KEY));
    if (!stored) return false;
    applyTransmissionTargetSettings(stored);
    showRestoreToast();
    return true;
  } catch {
    return false;
  }
}

function afterNextPaint(callback) {
  requestAnimationFrame(() => {
    requestAnimationFrame(callback);
  });
}

function createAppToast({ id, title, body, variant = 'restore', duration = RESTORE_TOAST_DURATION_MS, autoDismiss = true, showImmediately = false, spinner = false }) {
  const existing = document.getElementById(id);
  if (existing) existing.remove();

  const toast = document.createElement('div');
  toast.id = id;
  toast.className = `app-toast app-toast-${variant}`;
  toast.setAttribute('role', 'status');
  if (autoDismiss) {
    toast.style.setProperty('--app-toast-duration', `${duration}ms`);
  }
  toast.innerHTML = `
    <div class="app-toast-title">${title}${spinner ? '<span class="app-toast-spinner" aria-hidden="true"></span>' : ''}</div>
    ${body ? `<div class="app-toast-body">${body}</div>` : ''}
    <button class="app-toast-dismiss" type="button" aria-label="Dismiss">Dismiss</button>
    ${autoDismiss ? '<div class="app-toast-timeout" aria-hidden="true"><span class="app-toast-timeout-bar"></span></div>' : ''}
  `;

  let dismissed = false;
  const dismiss = () => {
    if (dismissed) return;
    dismissed = true;
    toast.classList.add('app-toast-hide');
    toast.addEventListener('transitionend', () => toast.remove(), { once: true });
  };

  toast.querySelector('.app-toast-dismiss').addEventListener('click', dismiss);
  document.body.appendChild(toast);
  if (showImmediately) {
    toast.offsetHeight;
    toast.classList.add('app-toast-visible');
  } else {
    requestAnimationFrame(() => toast.classList.add('app-toast-visible'));
  }
  if (autoDismiss) setTimeout(dismiss, duration);
  return dismiss;
}

function showRestoreToast() {
  createAppToast({
    id: 'restoreToast',
    title: 'Saved transmission target restored',
    body: 'Your last first/last gear targets, gearbox count, and distribution settings were loaded from this browser.'
  });
}

function showSearchStartedToast(iterations, resultCount) {
  const resultLabel = resultCount === 1 ? 'result' : 'results';
  return createAppToast({
    id: 'searchToast',
    title: 'searching...',
    body: `Analyzing ${iterations.toLocaleString()} iterations for ${resultCount} ${resultLabel}…`,
    variant: 'search',
    autoDismiss: false,
    showImmediately: true,
    spinner: true
  });
}

function showSearchCompleteToast() {
  createAppToast({
    id: 'searchToast',
    title: 'Search complete',
    variant: 'complete',
    showImmediately: true
  });
}

function showResetToast() {
  createAppToast({
    id: 'resetToast',
    title: 'Transmission target reset',
    body: 'First/last gear targets, gearbox count, and distribution settings were restored to defaults.',
    variant: 'reset'
  });
}

function resetDefaults() {
  discardManualTargets();
  els.startRatio.value = DEFAULT_SETTINGS.startRatio;
  els.endRatio.value = DEFAULT_SETTINGS.endRatio;
  els.gearboxCount.value = DEFAULT_SETTINGS.gearboxCount;
  els.usableGearCount.value = DEFAULT_SETTINGS.usableGearCount;
  distributionMode = DEFAULT_SETTINGS.distributionMode;
  els.bias.value = DEFAULT_SETTINGS.bias;
  els.strength.value = DEFAULT_SETTINGS.strength;
  els.endpointTolerance.value = DEFAULT_SETTINGS.endpointTolerance;
  els.gearTolerance.value = DEFAULT_SETTINGS.gearTolerance;
  els.searchIterations.value = DEFAULT_SETTINGS.searchIterations;
  els.resultCount.value = DEFAULT_SETTINGS.resultCount;
  els.preferDistinct.checked = DEFAULT_SETTINGS.preferDistinct;
  els.matchGearboxCount.checked = DEFAULT_SETTINGS.matchGearboxCount;
  syncDistributionButtons();
  updateBiasLabel();
  updateStrengthLabel();
  updateMaxUsableGearLabel();
  renderTargetPreview();
}

function runSearch(event) {
  event?.currentTarget?.blur();
  const settings = getSettings();
  if (!Number.isFinite(settings.startRatio) || !Number.isFinite(settings.endRatio)) {
    alert('Please enter valid first and last gear targets.');
    return;
  }
  if (settings.startRatio === 0 || settings.endRatio === 0) {
    alert('Zero ratios are not valid for this solver.');
    return;
  }
  els.searchBtn.disabled = true;
  els.searchBtn.textContent = 'Searching…';
  renderTargetPreview();
  const targetOverrides = manualTargets ? [...manualTargets] : null;
  showSearchStartedToast(settings.searchIterations, settings.resultCount);
  afterNextPaint(() => {
    const { targets, results } = searchSolutions(settings, targetOverrides);
    renderResults(results, targets, settings);
    showSearchCompleteToast();
    els.searchBtn.disabled = false;
    els.searchBtn.textContent = 'Find gearbox setups';
  });
}

function handleTransmissionTargetChange() {
  discardManualTargets();
  updateBiasLabel();
  updateStrengthLabel();
  renderTargetPreview();
  saveTransmissionTargets();
}

[els.startRatio, els.endRatio, els.usableGearCount, els.bias, els.strength].forEach(el => {
  el.addEventListener('input', handleTransmissionTargetChange);
  el.addEventListener('change', handleTransmissionTargetChange);
});

els.gearTolerance.addEventListener('input', () => {
  discardManualTargets();
  renderTargetPreview();
});
els.gearTolerance.addEventListener('change', () => {
  discardManualTargets();
  renderTargetPreview();
});

[...els.distributionButtons.querySelectorAll('button')].forEach(btn => {
  btn.addEventListener('click', () => {
    distributionMode = btn.dataset.mode;
    syncDistributionButtons();
    handleTransmissionTargetChange();
  });
});

els.matchGearboxCount.addEventListener('change', handleTransmissionTargetChange);

const HIGH_GEARBOX_WARNING_THRESHOLD = 8;
function createGearboxWarningIcon() {
  const wrapper = els.gearboxCount.closest('.number-input');
  if (!wrapper || wrapper.querySelector('.number-warning')) return;
  const warning = document.createElement('span');
  warning.className = 'number-warning';
  warning.setAttribute('data-tip', 'high_gearbox_warning');
  warning.setAttribute('tabindex', '0');
  warning.setAttribute('role', 'img');
  warning.setAttribute('aria-label', TOOLTIPS.high_gearbox_warning);
  warning.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none"><path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0Z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>';
  wrapper.insertBefore(warning, wrapper.querySelector('.number-spin'));
}

function updateGearboxWarning() {
  const wrapper = els.gearboxCount.closest('.number-input');
  if (!wrapper) return;
  const count = clamp(Math.round(+els.gearboxCount.value || 1), 1, MAX_GEARBOX_COUNT);
  wrapper.classList.toggle('has-warning', count >= HIGH_GEARBOX_WARNING_THRESHOLD);
}

let previousGearboxCount = DEFAULT_SETTINGS.gearboxCount;
function handleGearboxCountChange() {
  const nextGearboxCount = clamp(Math.round(+els.gearboxCount.value || 1), 1, MAX_GEARBOX_COUNT);
  applyMatchGearboxCount(previousGearboxCount, nextGearboxCount);
  previousGearboxCount = nextGearboxCount;
  updateMaxUsableGearLabel();
  updateGearboxWarning();
  handleTransmissionTargetChange();
}

els.gearboxCount.addEventListener('input', handleGearboxCountChange);
els.gearboxCount.addEventListener('change', handleGearboxCountChange);

els.searchBtn.addEventListener('click', runSearch);
if (els.emptySearchBtn) els.emptySearchBtn.addEventListener('click', runSearch);
els.resetBtn.addEventListener('click', () => {
  clearTransmissionTargets();
  resetDefaults();
  previousGearboxCount = DEFAULT_SETTINGS.gearboxCount;
  updateGearboxWarning();
  showResetToast();
});

enhanceNumberInputs();
createGearboxWarningIcon();
bindTooltips(document);
if (!loadTransmissionTargets()) {
  resetDefaults();
}
previousGearboxCount = clamp(Math.round(+els.gearboxCount.value || 1), 1, MAX_GEARBOX_COUNT);
updateGearboxWarning();
