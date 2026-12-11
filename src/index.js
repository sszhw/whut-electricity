#!/usr/bin/env node
/**
 * 武汉理工宿舍电费工具 —— 主入口
 *
 * 完整流程: CAS 自动登录刷新 token -> 查询当前电费 -> 历史趋势 + 用电预测 -> QQ 推送
 * 登录或查询失败也会通过 QQ 告警，避免断档而无人知晓。
 *
 * 用法:
 *   node src/index.js               # 完整流程（登录+查询+推送）
 *   node src/index.js --dry-run     # 仅查询打印，不推送
 *   node src/index.js --no-login    # 不刷新 token，直接用现有 token 查询
 */
'use strict';
const fs = require('fs');
const { loadConfig } = require('./config');
const { queryRoom, queryDays, queryMonths, tokenHoursLeft, nowCN } = require('./api');
const { buildReport } = require('./report');
const { pushQQ } = require('./push');
const { refreshToken, mask } = require('./cas-login');

const DRY = process.argv.includes('--dry-run');
const NO_LOGIN = process.argv.includes('--no-login');

async function main() {
  const cfg = loadConfig();
  const doPush = cfg.push.enabled && !DRY;

  // QQ 告警：即使主流程失败也尽力发出
  const alert = async reason => {
    if (!doPush) return;
    try {
      console.log(await pushQQ(cfg, `⚡ 电费任务异常\n原因：${reason}\n时间：${nowCN()}`));
    } catch (e) {
      console.error('告警推送失败:', e.message);
    }
  };

  try {
    // 1) 刷新 token（CAS 登录）
    if (!NO_LOGIN) {
      console.log('--- 刷新 token (CAS 登录) ---');
      await refreshToken(cfg);
    }
    const jwt = fs.readFileSync(cfg.tokenFile, 'utf8').trim();
    if (!jwt) throw new Error('token 为空，请先运行 CAS 登录');

    // 2) 查询当前电费
    const d = await queryRoom(cfg.api.base, jwt);

    // 3) 历史数据（失败不影响主流程）
    let days = [], months = [];
    try { days = await queryDays(cfg.api.base, jwt, d.meterId, cfg.report.dayWindow); }
    catch (e) { console.error('按日用电查询失败:', e.message); }
    try { months = await queryMonths(cfg.api.base, jwt, d.meterId, cfg.report.months); }
    catch (e) { console.error('按月用电查询失败:', e.message); }

    // 4) 生成报告
    const hoursLeft = tokenHoursLeft(jwt);
    const msg = buildReport(cfg, d, days, months, hoursLeft);
    console.log('\n=== 电费报告 ===\n' + msg);
    if (hoursLeft != null) console.log(`\n[token 剩余 ${hoursLeft.toFixed(1)} 小时]`);

    // 5) 推送
    if (DRY) { console.log('\n[dry-run] 未推送'); return; }
    if (!cfg.push.enabled) { console.log('\n[推送未启用] 跳过'); return; }
    console.log(`\n正在推送到 QQ ${mask(cfg.push.qq)} ...`);
    console.log(await pushQQ(cfg, msg));
  } catch (e) {
    console.error('任务失败:', e.message);
    await alert(e.message);
    process.exit(1);
  }
}

main();
