# 🔥 紫藤亞里沙（聊天等級機器人）

> 粉絲自製，與《魔法少女ノ魔女裁判》官方無關；角色圖片版權屬於原作，這裡不附頭像。其他魔女在 [witch-bots](https://github.com/shioneko404/witch-bots)。

「越聊火越旺。」在伺服器聊天就會累積「火力」（經驗值）升級，亞里沙會用她嘴硬的口吻發升級通知。

## 怎麼運作

- 每則訊息隨機加 15～25 火力，同一個人 60 秒內只算一次（洗頻沒用）。
- 火焰階段：🪵 火種（Lv0）→ 🕯️ 小火苗（Lv5）→ 🔥 營火（Lv10）→ ❤️‍🔥 烈焰（Lv20）→ 🌋 業火（Lv35）→ 🟣 魔女之火（Lv50）

## 指令

| 指令 | 誰能用 | 說明 |
|---|---|---|
| `/rank [成員]` | 所有人 | 看自己（或別人）的火力和等級 |
| `/leaderboard [頁數]` | 所有人 | 火力排行榜 |
| `/arisa-setup [通知方式] [通知頻道]` | 管理伺服器 | 升級通知要發在哪（不填就是查看目前設定） |
| `/arisa-noxp add / remove / list` | 管理伺服器 | 哪些頻道聊天不加火力 |
| `/arisa-xp set / reset` | 管理伺服器 | 手動調整或歸零成員的火力 |

## 架設

照 [共通架設教學](https://github.com/shioneko404/witch-bots#共通架設教學nodejs-的機器人) 做，這隻要注意：

- **特權 Intent**：不用開（只計算有人發言，不讀訊息內容）。
- **邀請權限數字**：`274877926400`（看頻道、發訊息、嵌入連結、在討論串發言）
- `.env` 填 `DISCORD_TOKEN`、`CLIENT_ID`。

## 調整數值和台詞

都在 `config.json`：

- `xpMin`、`xpMax`：每則訊息加多少火力；`cooldownSeconds`：同一人幾秒內只算一次。
- `stages`：等級階段的名稱和 emoji。
- `levelUpLines`、`stageUpLines`：升級、換階段時的台詞，`{user}`、`{level}`、`{stage}` 會自動換掉。
- `rankLines`、`leaderboardLines`：查等級、排行榜時的台詞。

大家的火力存在 `data/levels.json`，各伺服器設定存在 `guildConfig.json`。

## 授權

MIT
