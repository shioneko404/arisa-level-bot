'use strict';

// 每位成員的火力（經驗值）存在 data/levels.json：
//   { [guildId]: { [userId]: { xp, level, lastAt, messages } } }
//
// 每則訊息都寫檔太浪費（大伺服器一分鐘幾百則），所以只在記憶體改，
// 每 15 秒有變動才整包寫一次；關機（pm2 restart/stop 送 SIGINT）時再補寫一次。
// 寫檔先寫 .tmp 再 rename，寫到一半斷電也不會把舊檔弄壞。

const fs = require('fs');
const path = require('path');

const DATA_DIR = path.join(__dirname, '..', 'data');
const FILE = path.join(DATA_DIR, 'levels.json');
const SAVE_INTERVAL_MS = 15_000;

let data = load();
let dirty = false;

function load() {
  if (!fs.existsSync(FILE)) return {};
  try {
    return JSON.parse(fs.readFileSync(FILE, 'utf8'));
  } catch (err) {
    // 檔案壞掉時不能直接當成空的覆蓋掉——先改名留底，再從空的開始
    const backup = `${FILE}.corrupt-${Date.now()}`;
    fs.renameSync(FILE, backup);
    console.error(`levels.json 讀取失敗（${err.message}），已改名保留為 ${backup}`);
    return {};
  }
}

function flush() {
  if (!dirty) return;
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const tmp = `${FILE}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(data));
  fs.renameSync(tmp, FILE);
  dirty = false;
}

setInterval(() => {
  try {
    flush();
  } catch (err) {
    console.error('火力存檔失敗：', err.message);
  }
}, SAVE_INTERVAL_MS).unref();

function getUser(guildId, userId) {
  return data[guildId]?.[userId] || null;
}

function setUser(guildId, userId, record) {
  if (!data[guildId]) data[guildId] = {};
  data[guildId][userId] = record;
  dirty = true;
}

function deleteUser(guildId, userId) {
  if (data[guildId]?.[userId]) {
    delete data[guildId][userId];
    dirty = true;
  }
}

// 依火力由高到低排好的 [userId, record] 陣列
function ranked(guildId) {
  return Object.entries(data[guildId] || {})
    .filter(([, r]) => r.xp > 0)
    .sort((a, b) => b[1].xp - a[1].xp);
}

module.exports = { getUser, setUser, deleteUser, ranked, flush };
