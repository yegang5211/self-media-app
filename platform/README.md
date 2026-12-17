# 自媒体运营 Web 平台（self-media-platform）

老板 2026-12-08 09:2x 令：除飞书外加一个 Web 反馈渠道。需求见 `../需求-自媒体运营Web平台-20261208.md`。

## 怎么起

```bash
cd /srv/media/技术部门/self-media-platform
npm install            # 首次
npm run build          # 构建前端到 dist/
bash scripts/serve.sh  # 起只读后端：http://127.0.0.1:3101
```

`scripts/serve.sh` 会把 pid 写到 `../state/smp.pid`，日志 `../state/smp.log`；`bash scripts/serve.sh stop` 停。

## 硬红线

页面与后端都**只读盘上文件**，全项目零直连平台：`grep -rn "mp.toutiao.com\|cp.kuaishou.com\|mp.weixin.qq.com" src server` 必须为 0 行。
平台读取仍归平台线脚本，页面只读它们落盘的结果。

## P0（2026-12-10 前）

- [x] 只读 API：`/api/dashboard`、`/api/orders`、`/api/order`、`/api/machine`
- [x] 大盘首页：9 块数字，每块带「文件路径＋读取时刻」，读不到显示「待接」
- [x] 稿件状态机：唯一引擎在 `server/machine.mjs`，状态只从事件推导，点状态看证据链
- [x] 发布清单：今日／指定日期，按档列；标题新窗口打开平台链接
- [x] 验收三条：可追溯（9/9 来源齐全）、负样本（07:05 显示「退回草稿」、无读数显示「待接」）、零直连

## 事件来源

| 来源 | 文件 |
|---|---|
| 放行单 | `运营指挥部/放行/<日期>/*.json` |
| 读数 | `数据/读数-<日期>.json` |
| 排期 | `运营指挥部/排期-<日期>.md` |
| done-watch | `运营指挥部/state/done-watch-<日期>.json` |
| G29 | `技术部门/state/g29-liveness.json` |
| 平台真值 | `运营指挥部/state/platform-truth-*.json`（只读） |

## 已知边界（P1/P2 继续）

- 违规来源目前只有 G29；消息中心/处罚类还没接入。
- **粉丝**取 `运营指挥部/state/account-facts.json`（头条后台 total_fans_count 实读，2026-12-08 起）；**不再用 `daily.csv` 的 followers 列**（该列写 21／3，真值 26／4）。
- **可提现**取 `运营指挥部/state/money-snapshot.json` 最后一行 `withdrawable`；**不用 `daily.csv` 的 revenue 列**（那不是余额）。
- 快手播放取 `运营指挥部/state/ks-stats-<日期>.json`（`技术部门/tools/ks-stats-refresh.py` 每 10 分钟跑一次 `平台线/快手/tools/ks-stat.js`），页面本身仍零平台请求。
- 读数过期色阶：>30 分钟黄、>2 小时红；头条/公众号读数与快手播放各自标时刻，取最旧那一路判级。
- 明细层时间倒排、平台管理/账号管理/选题池/备稿/定时发布 = P1。
