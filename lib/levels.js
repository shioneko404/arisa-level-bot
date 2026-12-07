'use strict';

// 升到下一級需要的火力（跟 MEE6 同一條公式，前期升得快、後期越來越慢）：
// Lv0→1 要 100，Lv1→2 要 155，Lv10→11 要 1100……
function xpToNext(level) {
  return 5 * level * level + 50 * level + 100;
}

// 從「總火力」算出目前等級、這一級已累積多少、升下一級要多少
function levelFromXp(totalXp) {
  let level = 0;
  let remaining = Math.max(0, Math.floor(totalXp));
  while (remaining >= xpToNext(level)) {
    remaining -= xpToNext(level);
    level += 1;
  }
  return { level, current: remaining, needed: xpToNext(level) };
}

function stageOf(level, stages) {
  let result = stages[0];
  for (const s of stages) if (level >= s.minLevel) result = s;
  return result;
}

function progressBar(current, needed, size = 12) {
  const filled = Math.min(size, Math.floor((current / needed) * size));
  return '▰'.repeat(filled) + '▱'.repeat(size - filled);
}

module.exports = { xpToNext, levelFromXp, stageOf, progressBar };
