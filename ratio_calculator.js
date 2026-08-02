const BASE_RATIOS = [
  { label: '1:1', value: 1 },
  { label: '6:5', value: 6 / 5 },
  { label: '3:2', value: 3 / 2 },
  { label: '9:5', value: 9 / 5 },
  { label: '2:1', value: 2 },
  { label: '5:2', value: 5 / 2 },
  { label: '3:1', value: 3 },
  { label: '1:-1', value: -1 }
];

const EPS = 1e-9;
const RATIO_VALUE_BY_LABEL = new Map(BASE_RATIOS.map(r => [r.label, r.value]));

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function sCurve(t, strength) {
  const amount = clamp(strength, 0, 100) / 100;
  if (amount < 1e-6) return t;

  const exponent = 1 + amount * 2;
  if (t < 0.5) {
    return 0.5 * Math.pow(t * 2, exponent);
  }
  return 1 - 0.5 * Math.pow((1 - t) * 2, exponent);
}

function applyBias(t, bias, strength, distributionMode, gearTolerance) {
  bias = -bias;
  const mag = Math.abs(bias) / 100;
  if (mag < 1e-6) return t;

  const amount = clamp(strength, 0, 100) / 100;
  const maxSharpness = distributionMode === 'sCurve' ? 2.4 : 16;
  const gamma = 1 + mag * (0.5 + amount * maxSharpness);
  const curved = bias < 0 ? Math.pow(t, gamma) : 1 - Math.pow(1 - t, gamma);

  if (distributionMode === 'sCurve') return curved;

  const linearSpacing = clamp(gearTolerance / 100, 0, 0.5);
  const curveWeight = 1 - linearSpacing;
  return lerp(t, curved, curveWeight);
}

function applyLinearSpacingFloor(t, curved, gearTolerance) {
  const linearSpacing = clamp(gearTolerance / 100, 0, 0.5);
  return lerp(t, curved, 1 - linearSpacing);
}

function pctError(actual, target) {
  return Math.abs(actual - target) / Math.max(Math.abs(target), EPS) * 100;
}

function formatRatio(value) {
  const sign = value < 0 ? '-' : '';
  return sign + Math.abs(value).toFixed(3).replace(/\.?0+$/, '');
}

function getAllowedRatios(settings, targets = []) {
  const usesNegativeTargets = settings.startRatio < 0
    || settings.endRatio < 0
    || targets.some(target => target < 0);
  return BASE_RATIOS.filter(r => usesNegativeTargets || r.value > 0);
}

function generateTargets(settings) {
  const out = [];
  const n = settings.usableGearCount;

  for (let i = 0; i < n; i++) {
    const t = n === 1 ? 0 : i / (n - 1);
    const biased = applyBias(
      t,
      settings.bias,
      settings.strength,
      settings.distributionMode,
      settings.gearTolerance
    );

    const shaped = settings.distributionMode === 'sCurve'
      ? applyLinearSpacingFloor(t, sCurve(biased, settings.strength), settings.gearTolerance)
      : biased;

    out.push(lerp(settings.startRatio, settings.endRatio, shaped));
  }

  return out;
}

function randomChoice(arr) {
  return arr[Math.floor(Math.random() * arr.length)];
}

function makeRandomGearbox(allowedRatios) {
  return {
    direction: Math.random() < 0.5 ? 'away' : 'toward',
    offLabel: randomChoice(allowedRatios).label,
    onLabel: randomChoice(allowedRatios).label
  };
}

function ratioValueByLabel(label) {
  return RATIO_VALUE_BY_LABEL.get(label) ?? 1;
}

function effectiveRatio(baseValue, direction) {
  if (baseValue === -1) return -1;
  return direction === 'away' ? baseValue : 1 / baseValue;
}

function maskToBits(mask, count) {
  const bits = new Array(count);
  for (let i = 0; i < count; i++) bits[i] = (mask >>> i) & 1;
  return bits;
}

function gearboxFingerprint(candidate) {
  return candidate.gearboxes
    .map(g => `${g.direction}:${g.offLabel}:${g.onLabel}`)
    .join('|');
}

function outputGearFingerprint(result) {
  return result.perGear.map(gear => formatRatio(gear.actual)).join('|');
}

function enumerateRatios(candidate) {
  const gearboxes = candidate.gearboxes;
  const count = gearboxes.length;
  const totalStates = 2 ** count;

  const off = new Float64Array(count);
  const on = new Float64Array(count);

  let baseRatio = 1;

  for (let i = 0; i < count; i++) {
    const g = gearboxes[i];
    off[i] = effectiveRatio(ratioValueByLabel(g.offLabel), g.direction);
    on[i] = effectiveRatio(ratioValueByLabel(g.onLabel), g.direction);
    baseRatio *= off[i];
  }

  const states = new Array(totalStates);

  states[0] = {
    ratio: baseRatio,
    absRatio: Math.abs(baseRatio),
    mask: 0
  };

  for (let mask = 1; mask < totalStates; mask++) {
    const bit = mask & -mask;
    const index = 31 - Math.clz32(bit);
    const prevMask = mask ^ bit;
    const ratio = states[prevMask].ratio / off[index] * on[index];

    states[mask] = {
      ratio,
      absRatio: Math.abs(ratio),
      mask
    };
  }

  return states;
}

function sortStatesForTargets(states, descending) {
  return descending
    ? states.sort((a, b) => b.absRatio - a.absRatio)
    : states.sort((a, b) => a.absRatio - b.absRatio);
}

function pickBestSubset(sortedStates, targets, settings) {
  const m = targets.length;
  const n = sortedStates.length;
  if (n < m) return null;

  const stride = n + 1;
  const take = new Uint8Array((m + 1) * stride);

  let prev = new Float64Array(stride);
  let curr = new Float64Array(stride);

  // Precompute per-state values once, instead of recomputing them inside the
  // m*n DP loop (Math.log and Math.sign in the hot loop dominated runtime).
  const stateAbs = new Float64Array(n);
  const stateLog = new Float64Array(n);
  const stateSign = new Int8Array(n);
  const dupPenalty = new Float64Array(n);

  for (let j = 0; j < n; j++) {
    const state = sortedStates[j];
    stateAbs[j] = state.absRatio;
    stateLog[j] = Math.log(Math.max(state.absRatio, EPS));
    stateSign[j] = state.ratio < 0 ? -1 : 1;

    if (settings.preferDistinct && j > 0 &&
        Math.abs(stateAbs[j - 1] - state.absRatio) < EPS) {
      dupPenalty[j] = 10;
    }
  }

  const endpointTolerance = settings.endpointTolerance;
  const gearTolerance = settings.gearTolerance;

  for (let i = 1; i <= m; i++) {
    curr[0] = Infinity;

    const target = targets[i - 1];
    const tAbs = Math.max(Math.abs(target), EPS);
    const tSign = target < 0 ? -1 : 1;
    const tLog = Math.log(tAbs);
    const pctScale = 100 / tAbs;
    const isEndpoint = i === 1 || i === m;
    const rowOffset = i * stride;

    for (let j = 1; j <= n; j++) {
      let best = curr[j - 1];
      const s = j - 1;

      if (stateSign[s] === tSign) {
        const aAbs = stateAbs[s];
        const logErr = Math.abs(stateLog[s] - tLog);
        const errPct = Math.abs(aAbs - tAbs) * pctScale;

        let cost = logErr * 100 + dupPenalty[s];

        if (isEndpoint && errPct > endpointTolerance) {
          cost += (errPct - endpointTolerance) * 5;
        }

        if (errPct > gearTolerance) {
          cost += (errPct - gearTolerance) * 1.5;
        }

        const alt = prev[j - 1] + cost;

        if (alt < best) {
          best = alt;
          take[rowOffset + j] = 1;
        }
      }

      curr[j] = best;
    }

    const tmp = prev;
    prev = curr;
    curr = tmp;
  }

  if (!Number.isFinite(prev[n])) return null;

  const picked = [];
  let i = m;
  let j = n;

  while (i > 0 && j > 0) {
    if (take[i * stride + j]) {
      picked.push(sortedStates[j - 1]);
      i--;
      j--;
    } else {
      j--;
    }
  }

  picked.reverse();

  if (picked.length !== m) return null;

  return {
    states: picked,
    rawScore: prev[n]
  };
}

function countDistinctEffectiveStates(states) {
  const distinct = new Set();
  for (const state of states) distinct.add(Math.round(state.absRatio * 1e6));
  return distinct.size;
}

function scoreCandidate(candidate, targets, settings) {
  const descending = Math.abs(targets[0]) >= Math.abs(targets[targets.length - 1]);
  const states = sortStatesForTargets(enumerateRatios(candidate), descending);
  const subset = pickBestSubset(states, targets, settings);
  if (!subset) return null;

  const gearCount = candidate.gearboxes.length;
  const perGear = new Array(subset.states.length);
  const actuals = new Set();

  let sumError = 0;
  let maxError = 0;

  for (let idx = 0; idx < subset.states.length; idx++) {
    const state = subset.states[idx];
    const target = targets[idx];
    const actual = state.ratio;
    const absActual = state.absRatio;
    const error = pctError(absActual, Math.abs(target));

    sumError += error;
    if (error > maxError) maxError = error;

    actuals.add(Math.round(absActual * 1e6));

    perGear[idx] = {
      target,
      actual,
      error,
      bits: maskToBits(state.mask, gearCount),
      mask: state.mask
    };
  }

  const endpointError = Math.max(
    perGear[0].error,
    perGear[perGear.length - 1].error
  );

  let penalty = subset.rawScore;

  if (actuals.size !== perGear.length) penalty += 50;

  const gearboxPairs = new Set();
  for (const g of candidate.gearboxes) {
    gearboxPairs.add(`${g.offLabel}->${g.onLabel}`);
  }

  penalty += (candidate.gearboxes.length - gearboxPairs.size) * 1.5;

  return {
    candidate,
    perGear,
    score: penalty,
    distinctStateCount: countDistinctEffectiveStates(states),
    avgError: sumError / perGear.length,
    maxError,
    endpointError
  };
}

function cloneCandidate(candidate) {
  return {
    gearboxes: candidate.gearboxes.map(g => ({
      direction: g.direction,
      offLabel: g.offLabel,
      onLabel: g.onLabel
    }))
  };
}

function mutateCandidate(candidate, allowedRatios) {
  const copy = cloneCandidate(candidate);
  const index = Math.floor(Math.random() * copy.gearboxes.length);
  const target = copy.gearboxes[index];
  const roll = Math.random();

  if (roll < 0.34) {
    target.direction = target.direction === 'away' ? 'toward' : 'away';
  } else if (roll < 0.67) {
    target.offLabel = randomChoice(allowedRatios).label;
  } else {
    target.onLabel = randomChoice(allowedRatios).label;
  }

  if (Math.random() < 0.18) {
    const second = copy.gearboxes[Math.floor(Math.random() * copy.gearboxes.length)];
    second.offLabel = randomChoice(allowedRatios).label;
    if (Math.random() < 0.5) second.onLabel = randomChoice(allowedRatios).label;
  }

  return copy;
}

function generateInitialPopulation(settings, allowedRatios) {
  const population = [];
  const targetRatioSpan = Math.abs(settings.startRatio) / Math.max(Math.abs(settings.endRatio), EPS);

  for (let i = 0; i < 36; i++) {
    const gearboxes = [];

    for (let g = 0; g < settings.gearboxCount; g++) {
      gearboxes.push(makeRandomGearbox(allowedRatios));
    }

    population.push({ gearboxes });
  }

  const allPos = allowedRatios.filter(r => r.value > 0);
  const sortedByValue = allPos.slice().sort((a, b) => a.value - b.value);
  const gearboxDenom = Math.max(settings.gearboxCount - 1, 1);
  const lastRatioIndex = sortedByValue.length - 1;

  for (let i = 0; i < 10; i++) {
    const gearboxes = [];

    for (let g = 0; g < settings.gearboxCount; g++) {
      const lower = sortedByValue[
        Math.floor((g / gearboxDenom) * lastRatioIndex)
      ];

      const upper = sortedByValue[
        Math.floor(((settings.gearboxCount - 1 - g) / gearboxDenom) * lastRatioIndex)
      ];

      gearboxes.push({
        direction: targetRatioSpan >= 1
          ? (g < settings.gearboxCount / 2 ? 'away' : 'toward')
          : 'away',
        offLabel: upper.label,
        onLabel: lower.label
      });
    }

    population.push({ gearboxes });
  }

  return population;
}

function searchSolutions(settings, targetOverrides = null) {
  const generatedTargets = generateTargets(settings);
  const targets = Array.isArray(targetOverrides)
    && targetOverrides.length === generatedTargets.length
    && targetOverrides.every(Number.isFinite)
    ? [...targetOverrides]
    : generatedTargets;
  const allowedRatios = getAllowedRatios(settings, targets);
  const population = generateInitialPopulation(settings, allowedRatios);
  const seen = new Set();

  let beam = [];
  let allBest = [];

  function consider(candidate) {
    const key = gearboxFingerprint(candidate);
    if (seen.has(key)) return;

    seen.add(key);

    const scored = scoreCandidate(candidate, targets, settings);

    if (scored) {
      // Cache fingerprints so the dedup pass doesn't rebuild these strings
      // for every surviving result on every iteration.
      scored.gearboxKey = key;
      scored.outputGearKey = outputGearFingerprint(scored);
      allBest.push(scored);
    }
  }

  population.forEach(consider);

  allBest.sort((a, b) => a.score - b.score);
  beam = allBest.slice(0, 16);

  for (let iter = 0; iter < settings.searchIterations; iter++) {
    const parents = beam.length ? beam : allBest.slice(0, 8);
    const next = [];

    for (const parent of parents) {
      next.push(parent.candidate);

      for (let m = 0; m < 5; m++) {
        next.push(mutateCandidate(parent.candidate, allowedRatios));
      }
    }

    if (Math.random() < 0.4) {
      next.push({
        gearboxes: Array.from(
          { length: settings.gearboxCount },
          () => makeRandomGearbox(allowedRatios)
        )
      });
    }

    next.forEach(consider);

    allBest.sort((a, b) => a.score - b.score);

    const dedup = [];
    const uniqueGearboxes = new Set();
    const uniqueOutputGears = new Set();
    const keepCount = Math.max(settings.resultCount * 8, 20);

    for (const item of allBest) {
      if (uniqueGearboxes.has(item.gearboxKey) || uniqueOutputGears.has(item.outputGearKey)) {
        continue;
      }

      uniqueGearboxes.add(item.gearboxKey);
      uniqueOutputGears.add(item.outputGearKey);
      dedup.push(item);

      if (dedup.length >= keepCount) break;
    }

    allBest = dedup;
    beam = allBest.slice(0, 16);
  }

  const results = [];
  const uniqueOutputGears = new Set();

  for (const item of allBest) {
    if (uniqueOutputGears.has(item.outputGearKey)) continue;

    uniqueOutputGears.add(item.outputGearKey);
    results.push(item);

    if (results.length >= settings.resultCount) break;
  }

  return {
    targets,
    results
  };
}
