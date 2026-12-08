'use strict';

require('dotenv').config();
// 魔女聊天的共用設定（Gemini 金鑰等）放在另一個檔案，.env 的 WITCH_CHAT_ENV 指向它
if (process.env.WITCH_CHAT_ENV) require('dotenv').config({ path: process.env.WITCH_CHAT_ENV });
const {
  Client,
  GatewayIntentBits,
  EmbedBuilder,
  SlashCommandBuilder,
  PermissionsBitField,
  ChannelType,
  MessageFlags,
  ActivityType,
  REST,
  Routes,
} = require('discord.js');
const config = require('./config.json');
const { getGuildConfig, setGuildConfig } = require('./lib/guildStore');
const store = require('./lib/levelStore');
const { levelFromXp, stageOf, progressBar } = require('./lib/levels');

const { createWitchChat } = require('./lib/witchChat');

// 魔女聊天：有填 Gemini 金鑰才要求 GuildMessages＋MessageContent（被 @ 或回覆時讀對話）
const chatOn = Boolean(process.env.GEMINI_CHAT_API_KEY);
const client = new Client({
  // 等級只需要知道「誰在哪個頻道發了訊息」，不讀訊息內容；
  // MessageContent（特權 Intent）是魔女聊天用的，有開聊天才要求。
  intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildMessages, ...(chatOn ? [GatewayIntentBits.MessageContent] : [])],
});
const chat = createWitchChat(client, { dir: __dirname });

const ADMIN = PermissionsBitField.Flags.ManageGuild;
const EPHEMERAL = MessageFlags.Ephemeral;

const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
const randInt = (min, max) => min + Math.floor(Math.random() * (max - min + 1));
const fill = (tpl, vars) =>
  tpl.replace(/\{(\w+)\}/g, (m, k) => (k in vars ? String(vars[k]) : m));

function applyPresence() {
  try {
    client.user?.setPresence({
      status: 'online',
      activities: [{ name: '誰的火燒得最旺', type: ActivityType.Watching }],
    });
  } catch (err) {
    console.error('setPresence failed:', err.message);
  }
}

// --- 火力累積 -----------------------------------------------------------------

async function onMessage(message) {
  if (!message.inGuild() || message.author.bot || message.system || message.webhookId) {
    return;
  }

  const gc = getGuildConfig(message.guildId);
  const noXp = gc.noXpChannelIds || [];
  const inNoXpThread =
    message.channel?.isThread?.() && noXp.includes(message.channel.parentId);
  if (noXp.includes(message.channelId) || inNoXpThread) return;

  const now = Date.now();
  const rec = {
    xp: 0,
    level: 0,
    lastAt: 0,
    messages: 0,
    ...store.getUser(message.guildId, message.author.id),
  };
  rec.messages += 1;

  // 冷卻中：只算發言數，不加火力（防止洗頻刷等）
  if (now - rec.lastAt < config.cooldownSeconds * 1000) {
    store.setUser(message.guildId, message.author.id, rec);
    return;
  }

  rec.xp += randInt(config.xpMin, config.xpMax);
  rec.lastAt = now;
  const oldLevel = rec.level;
  rec.level = levelFromXp(rec.xp).level;
  store.setUser(message.guildId, message.author.id, rec);

  if (rec.level > oldLevel) await onLevelUp(message, oldLevel, rec.level, gc);
}

async function onLevelUp(message, oldLevel, newLevel, gc) {
  const mode = gc.levelUpMode || 'same';
  if (mode === 'off') return;

  let channel = message.channel;
  if (mode === 'channel' && gc.levelUpChannelId) {
    const ch = await message.guild.channels.fetch(gc.levelUpChannelId).catch(() => null);
    if (ch?.isTextBased()) channel = ch;
  }

  const oldStage = stageOf(oldLevel, config.stages);
  const newStage = stageOf(newLevel, config.stages);
  const stageChanged = newStage.minLevel !== oldStage.minLevel;
  const mention = `<@${message.author.id}>`;
  const line = fill(pick(stageChanged ? config.stageUpLines : config.levelUpLines), {
    user: mention,
    level: newLevel,
    stage: newStage.name,
  });

  const embed = new EmbedBuilder()
    .setColor(config.color)
    .setAuthor({ name: '紫藤アリサ', iconURL: client.user?.displayAvatarURL() })
    .setDescription(`${newStage.emoji} ${line}`)
    .addFields(
      { name: '等級', value: `Lv.${oldLevel} → **Lv.${newLevel}**`, inline: true },
      { name: '火焰', value: `${newStage.emoji} ${newStage.name}`, inline: true }
    );

  await channel.send({
    content: config.pingOnLevelUp ? mention : undefined,
    embeds: [embed],
    allowedMentions: { users: config.pingOnLevelUp ? [message.author.id] : [] },
  });
}

// --- 斜線指令 -----------------------------------------------------------------

const commands = [
  new SlashCommandBuilder()
    .setName('rank')
    .setDescription('看看自己（或別人）的火力和等級')
    .addUserOption((o) => o.setName('成員').setDescription('要看誰的（不填就是自己）')),

  new SlashCommandBuilder()
    .setName('leaderboard')
    .setDescription('火力排行榜')
    .addIntegerOption((o) =>
      o.setName('頁數').setDescription('第幾頁（每頁 10 人）').setMinValue(1)
    ),

  new SlashCommandBuilder()
    .setName('arisa-setup')
    .setDescription('設定升級通知；不填任何選項就是查看目前設定（僅限管理員）')
    .setDefaultMemberPermissions(ADMIN)
    .addStringOption((o) =>
      o
        .setName('通知方式')
        .setDescription('升級通知要發在哪')
        .addChoices(
          { name: '在對方聊天的頻道', value: 'same' },
          { name: '固定發在指定頻道', value: 'channel' },
          { name: '關閉升級通知', value: 'off' }
        )
    )
    .addChannelOption((o) =>
      o
        .setName('通知頻道')
        .setDescription('固定發在哪個頻道（填了就會自動切成「固定發在指定頻道」）')
        .addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement)
    ),

  new SlashCommandBuilder()
    .setName('arisa-noxp')
    .setDescription('設定哪些頻道聊天不加火力（僅限管理員）')
    .setDefaultMemberPermissions(ADMIN)
    .addSubcommand((s) =>
      s
        .setName('add')
        .setDescription('這個頻道聊天不加火力（裡面的討論串也一樣）')
        .addChannelOption((o) => o.setName('頻道').setDescription('頻道').setRequired(true))
    )
    .addSubcommand((s) =>
      s
        .setName('remove')
        .setDescription('恢復這個頻道的火力')
        .addChannelOption((o) => o.setName('頻道').setDescription('頻道').setRequired(true))
    )
    .addSubcommand((s) => s.setName('list').setDescription('查看不加火力的頻道')),

  new SlashCommandBuilder()
    .setName('arisa-xp')
    .setDescription('手動調整成員火力（僅限管理員）')
    .setDefaultMemberPermissions(ADMIN)
    .addSubcommand((s) =>
      s
        .setName('set')
        .setDescription('把成員的總火力設成指定數字')
        .addUserOption((o) => o.setName('成員').setDescription('成員').setRequired(true))
        .addIntegerOption((o) =>
          o.setName('火力').setDescription('總火力').setRequired(true).setMinValue(0)
        )
    )
    .addSubcommand((s) =>
      s
        .setName('reset')
        .setDescription('把成員的火力歸零')
        .addUserOption((o) => o.setName('成員').setDescription('成員').setRequired(true))
    ),
];

async function registerCommands() {
  try {
    const rest = new REST({ version: '10' }).setToken(process.env.DISCORD_TOKEN);
    await rest.put(Routes.applicationCommands(process.env.CLIENT_ID), {
      body: commands.map((c) => c.toJSON()),
    });
    console.log(`已註冊斜線指令：${commands.map((c) => `/${c.name}`).join(' ')}`);
  } catch (err) {
    console.error('註冊指令失敗：', err.message);
  }
}

// 互動一定要在 3 秒內回，回不了（已失效）也只記 log，不能讓程式崩潰
async function safeRespond(interaction, content) {
  try {
    if (interaction.deferred) await interaction.editReply({ content });
    else if (interaction.replied) await interaction.followUp({ content, flags: EPHEMERAL });
    else await interaction.reply({ content, flags: EPHEMERAL });
  } catch (err) {
    console.error(`回覆 /${interaction.commandName} 失敗：`, err.code || err.message);
  }
}

function displayNameOf(interaction, user) {
  const member =
    interaction.options.getMember?.('成員') ??
    (user.id === interaction.user.id ? interaction.member : null);
  return member?.displayName ?? user.displayName ?? user.username;
}

async function handleRank(interaction) {
  const target = interaction.options.getUser('成員') ?? interaction.user;
  if (target.bot) {
    return interaction.reply({ content: '機器人哪來的火力啦。', flags: EPHEMERAL });
  }
  const name = displayNameOf(interaction, target);
  const rec = store.getUser(interaction.guildId, target.id);
  if (!rec || rec.xp <= 0) {
    const content =
      target.id === interaction.user.id
        ? '你連火種都還沒有。……去聊天啦。'
        : `${name} 連火種都還沒有。`;
    return interaction.reply({ content, flags: EPHEMERAL });
  }

  const { level, current, needed } = levelFromXp(rec.xp);
  const stage = stageOf(level, config.stages);
  const list = store.ranked(interaction.guildId);
  const position = list.findIndex(([id]) => id === target.id) + 1;

  const embed = new EmbedBuilder()
    .setColor(config.color)
    .setAuthor({ name: `${name} 的火力`, iconURL: target.displayAvatarURL() })
    .addFields(
      { name: '等級', value: `**Lv.${level}**`, inline: true },
      { name: '火焰', value: `${stage.emoji} ${stage.name}`, inline: true },
      { name: '排名', value: `#${position} / ${list.length}`, inline: true },
      { name: `升級進度 ${current} / ${needed}`, value: progressBar(current, needed) },
      { name: '總火力', value: String(rec.xp), inline: true },
      { name: '發言數', value: String(rec.messages), inline: true }
    )
    .setFooter({ text: `紫藤アリサ：「${pick(config.rankLines)}」` });
  return interaction.reply({ embeds: [embed] });
}

async function handleLeaderboard(interaction) {
  const list = store.ranked(interaction.guildId);
  if (list.length === 0) {
    return interaction.reply({
      content: '……還沒有人點火。你們是不是都不聊天？',
      flags: EPHEMERAL,
    });
  }
  const PER_PAGE = 10;
  const pages = Math.ceil(list.length / PER_PAGE);
  const page = Math.min(interaction.options.getInteger('頁數') ?? 1, pages);
  const medals = ['🥇', '🥈', '🥉'];

  const lines = list.slice((page - 1) * PER_PAGE, page * PER_PAGE).map(([id, r], i) => {
    const n = (page - 1) * PER_PAGE + i;
    const lvl = levelFromXp(r.xp).level;
    const st = stageOf(lvl, config.stages);
    return `${medals[n] ?? `**${n + 1}.**`} <@${id}> — Lv.${lvl} ${st.emoji} · ${r.xp} 火力`;
  });

  const embed = new EmbedBuilder()
    .setColor(config.color)
    .setTitle('🔥 火力排行榜')
    .setDescription(`*${pick(config.leaderboardLines)}*\n\n${lines.join('\n')}`)
    .setFooter({ text: `第 ${page} / ${pages} 頁 · 共 ${list.length} 人` });
  return interaction.reply({ embeds: [embed], allowedMentions: { parse: [] } });
}

function describeSetup(gc) {
  const mode = gc.levelUpMode || 'same';
  const modeText =
    mode === 'off'
      ? '關閉'
      : mode === 'channel'
        ? `固定發在 <#${gc.levelUpChannelId}>`
        : '在對方聊天的頻道';
  const noXp = (gc.noXpChannelIds || []).map((id) => `<#${id}>`).join(' ');
  return [
    `**升級通知**：${modeText}`,
    `**不加火力的頻道**：${noXp || '（沒有）'}`,
  ].join('\n');
}

async function handleSetup(interaction) {
  const guildId = interaction.guildId;
  const mode = interaction.options.getString('通知方式');
  const channel = interaction.options.getChannel('通知頻道');
  const gc = getGuildConfig(guildId);

  if (!mode && !channel) {
    return interaction.reply({ content: describeSetup(gc), flags: EPHEMERAL });
  }

  const patch = {};
  if (channel) {
    patch.levelUpChannelId = channel.id;
    patch.levelUpMode = mode && mode !== 'channel' ? mode : 'channel';
  } else {
    if (mode === 'channel' && !gc.levelUpChannelId) {
      return interaction.reply({
        content: '要固定發在哪個頻道？`通知頻道` 也要填啦。',
        flags: EPHEMERAL,
      });
    }
    patch.levelUpMode = mode;
  }
  const saved = setGuildConfig(guildId, patch);
  return interaction.reply({
    content: `……改好了。\n${describeSetup(saved)}`,
    flags: EPHEMERAL,
  });
}

async function handleNoXp(interaction) {
  const guildId = interaction.guildId;
  const sub = interaction.options.getSubcommand();
  const ids = new Set(getGuildConfig(guildId).noXpChannelIds || []);

  if (sub === 'list') {
    const text = [...ids].map((id) => `<#${id}>`).join(' ');
    return interaction.reply({
      content: text ? `**不加火力的頻道**：${text}` : '每個頻道都有火力。',
      flags: EPHEMERAL,
    });
  }

  const channel = interaction.options.getChannel('頻道', true);
  if (sub === 'add') ids.add(channel.id);
  else ids.delete(channel.id);
  setGuildConfig(guildId, { noXpChannelIds: [...ids] });
  return interaction.reply({
    content:
      sub === 'add'
        ? `${channel} 裡聊天不會加火力了。`
        : `${channel} 的火力恢復了。`,
    flags: EPHEMERAL,
  });
}

async function handleXp(interaction) {
  const guildId = interaction.guildId;
  const sub = interaction.options.getSubcommand();
  const user = interaction.options.getUser('成員', true);
  const name = displayNameOf(interaction, user);

  if (user.bot) {
    return interaction.reply({ content: '機器人哪來的火力啦。', flags: EPHEMERAL });
  }

  if (sub === 'reset') {
    store.deleteUser(guildId, user.id);
    return interaction.reply({ content: `${name} 的火熄了。歸零。`, flags: EPHEMERAL });
  }

  const xp = interaction.options.getInteger('火力', true);
  const rec = {
    xp: 0,
    level: 0,
    lastAt: 0,
    messages: 0,
    ...store.getUser(guildId, user.id),
  };
  rec.xp = xp;
  rec.level = levelFromXp(xp).level;
  store.setUser(guildId, user.id, rec);
  return interaction.reply({
    content: `……改好了。${name} 現在是 Lv.${rec.level}（${xp} 火力）。`,
    flags: EPHEMERAL,
  });
}

const handlers = {
  rank: handleRank,
  leaderboard: handleLeaderboard,
  'arisa-setup': handleSetup,
  'arisa-noxp': handleNoXp,
  'arisa-xp': handleXp,
};
const ADMIN_COMMANDS = new Set(['arisa-setup', 'arisa-noxp', 'arisa-xp']);

async function onInteraction(interaction) {
  if (!interaction.isChatInputCommand()) return;
  const handler = handlers[interaction.commandName];
  if (!handler) return;

  if (!interaction.inGuild()) {
    return safeRespond(interaction, '在伺服器裡用啦。');
  }
  if (ADMIN_COMMANDS.has(interaction.commandName) && !interaction.memberPermissions?.has(ADMIN)) {
    return safeRespond(interaction, '這是管理員用的。你不行。');
  }

  try {
    await handler(interaction);
  } catch (err) {
    console.error(`指令 /${interaction.commandName} 失敗：`, err);
    await safeRespond(interaction, '……出錯了。不是我的錯。再試一次。');
  }
}

// --- 事件綁定 -----------------------------------------------------------------

client.on('messageCreate', (message) => {
  chat.handle(message); // 魔女聊天（只在開放的伺服器、被 @ 或被回覆時）
  onMessage(message).catch((err) => console.error('火力處理失敗：', err));
});

client.on('interactionCreate', (interaction) => {
  onInteraction(interaction).catch((err) => console.error('處理互動失敗：', err));
});

client.once('clientReady', async () => {
  console.log(`紫藤アリサ 已登入：${client.user.tag}`);
  applyPresence();
  await registerCommands();
});

client.on('error', (err) => console.error('Discord client 錯誤：', err));
process.on('unhandledRejection', (err) => console.error('未處理的 Promise 錯誤：', err));

// pm2 restart/stop 會送 SIGINT，關機前把記憶體裡的火力寫回檔案
function shutdown(signal) {
  try {
    store.flush();
    console.log(`收到 ${signal}，火力已存檔`);
  } catch (err) {
    console.error('關機存檔失敗：', err.message);
  }
  process.exit(0);
}
process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));

if (require.main === module) {
  client.login(process.env.DISCORD_TOKEN);
}

module.exports = { onMessage, onInteraction, commands, client };
