#!/usr/bin/env node
/**
 * 电量监测守护：更新时刻追踪 + 低电量分级告警
 *
 * 由 systemd timer 周期触发（默认每 10 分钟）：
 *   1) 追踪抄表时间 readTime 变化，记录每天数据更新的时刻
 *   2) 剩余电量跌破配置阈值（默认 50 / 20 / 10 度）时推送 QQ 告警；
 *      到达最低档后每 repeatGapHours 小时重复提醒，充值恢复后自动复位
 *   3) token 剩余不足时自动用统一账号重新登录；查询遇认证失败会重试一次
 *   4) 查询/登录异常也会告警，同类异常按 errorGapHours 限流，避免刷屏
 *
 * 用法:
 *   node src/watch.js                 # 正常监测（配合 timer 使用）
 *   node src/watch.js --dry-run       # 只打印不推送、不写状态与日志
 *   node src/watch.js --test-push     # 仅验证 QQ 推送链路
 *   WHUT_SIMULATE_REMAIN=8 node src/watch.js --dry-run   # 模拟电量验证告警分档
 */
'use strict';
const fs = require('fs');
const path = require('path');
const { loadConfig } = require('./config');
const { apiGet, nowCN, tokenHoursLeft } = require('./api');
const { pushQQ } = require('./push');
const { refreshToken } = require('./cas-login');

const DRY = process.argv.includes('--dry-run');
const TEST_PUSH = process.argv.includes('--test-push');
const SIM = process.env.WHUT_SIMULATE_REMAIN;

/** 把阈值列表（如 [50,20,10]）转成档位：阈值从高到低，level 越大越紧急 */
function buildTiers(thresholds) {
  const sorted = [...thresholds].sort((a, b) => b - a);
  return sorted.map((below, i) => ({
    level: i + 1,
    below,
    tag: `电量不足 ${below} 度`,
    hint: i === 0 ? '留意余额，可安排充值'
      : i === sorted.length - 1 ? '即将耗尽，请立即充值'
        : '建议尽快充值，避免临时断电',
  }));
}

/** 查询电表：区分「认证类错误」与普通查询错误，便于决定是否重新登录 */
async function queryMeter(cfg, jwt) {
  const res = await apiGet(cfg.api.base, '/v2/OnlineBusinesshall/QueryUserBindRoom?HouseNo=', jwt);
  const code = res.Code !== undefined ? res.Code : res.code;
  if (code !== 0 && code !== '0') {
    const msg = (res.Data && res.Data.Msg) || res.Msg || res.message || JSON.stringify(res).slice(0, 120);
    const err = new Error(`接口 Code=${code} ${msg}`);
    err.authLike = /token|登录|jwt|认证|授权|过期|失效/i.test(msg) || code === 401 || code === 403;
    throw err;
  }
  const rooms = (res.Data && res.Data.UserBindRooms) || [];
  const room = rooms[Number(cfg.report.roomIndex) || 0] || {};
  const info = ((room.meterList || [])[0] || {}).hKAMInfo || {};
  return {
    room: room.housename || room.useraddr || room.house_no || '',
    readTime: info.readTime || '',
    remain: parseFloat(info.remainPower),
  };
}

async function main() {
  const cfg = loadConfig();
  const w = cfg.watch;
  const tiers = buildTiers(w.thresholds);
  const topBelow = tiers[0].below;          // 最高阈值，也是告警复位线
  const bottomLevel = tiers.length;         // 最低档（最紧急）
  const pushEnabled = cfg.push.enabled && !DRY;

  fs.mkdirSync(path.dirname(w.logFile), { recursive: true });
  const log = line => {
    console.log(line);
    if (!DRY) fs.appendFileSync(w.logFile, line + '\n'); // 调试模式不污染监测日志
  };
  const push = async msg => {
    if (DRY) { console.log('[dry-run 未推送]\n' + msg); return; }
    if (!cfg.push.enabled) { console.log('[推送未启用] 跳过推送'); return; }
    await pushQQ(cfg, msg);
  };

  if (TEST_PUSH) {
    try {
      await push(`🔔 电量监测链路测试\n时间：${nowCN()}\n这是测试消息，非真实缺电。`);
      log(`[测试推送] ${nowCN()} | 成功`);
    } catch (e) {
      log(`[测试推送失败] ${nowCN()} | ${e.message}`);
      process.exit(1);
    }
    return;
  }

  let prev = {};
  try { prev = JSON.parse(fs.readFileSync(w.stateFile, 'utf8')); } catch (e) { prev = {}; }

  // ---- 取数据：必要时先刷新 token，认证失败再重试一次 ----
  let data;
  try {
    let jwt = fs.readFileSync(cfg.tokenFile, 'utf8').trim();
    const left = tokenHoursLeft(jwt);
    if (left == null || left < w.refreshWhenTokenHoursLeft) {
      log(`[刷新] ${nowCN()} | token ${left == null ? '无法解析' : '仅剩 ' + left.toFixed(1) + ' 小时'}`);
      await refreshToken(cfg);
      jwt = fs.readFileSync(cfg.tokenFile, 'utf8').trim();
    }
    try {
      data = await queryMeter(cfg, jwt);
    } catch (e) {
      if (!e.authLike) throw e;
      log(`[认证失败] ${nowCN()} | ${e.message} | 重新登录后重试`);
      await refreshToken(cfg);
      data = await queryMeter(cfg, fs.readFileSync(cfg.tokenFile, 'utf8').trim());
    }
  } catch (e) {
    const shouldAlert = Date.now() - (prev.lastErrorAt || 0) > w.errorGapHours * 3600000;
    log(`[查询失败] ${nowCN()} | ${e.message}${shouldAlert ? '' : '（同类异常已告警，跳过推送）'}`);
    if (shouldAlert && pushEnabled) {
      try {
        await push(`⚠️ 电量监测异常\n时间：${nowCN()}\n原因：${String(e.message).slice(0, 180)}\n监测会自动重试；若持续失败请检查服务器与凭据。`);
        log(`[告警] ${nowCN()} | 异常已推送`);
        prev.lastErrorAt = Date.now();
      } catch (pe) {
        log(`[告警失败] ${nowCN()} | ${pe.message}`);
      }
    }
    if (!DRY) fs.writeFileSync(w.stateFile, JSON.stringify(prev), { mode: 0o600 });
    process.exit(1);
  }

  // ---- 模拟电量（仅调试用，不落状态）----
  const realRemain = data.remain;
  let remain = realRemain;
  if (SIM !== undefined && SIM !== '') {
    remain = Number(SIM);
    console.log(`[模拟] 按剩余 ${SIM} 度评估告警（真实 ${realRemain} 度）`);
  }
  const shown = (SIM !== undefined && SIM !== '') ? String(remain) : String(realRemain);

  // ---- 1) 抄表时间变化追踪 ----
  if (!prev.readTime) {
    log(`[基线] ${nowCN()} | readTime=${data.readTime} | 剩余=${shown}`);
  } else if (prev.readTime !== data.readTime) {
    log(`[更新] 检测时刻 ${nowCN()} | readTime 由 ${prev.readTime} -> ${data.readTime} | 剩余=${shown}`);
  } else {
    console.log('[无变化]', `${nowCN()} | readTime=${data.readTime} | 剩余=${shown}`);
  }

  // ---- 2) 低电量分级告警 ----
  const curLevel = tiers.filter(t => remain < t.below).reduce((m, t) => Math.max(m, t.level), 0);
  const prevLevel = prev.alertLevel || 0;
  let alertLevel = prevLevel;
  let alertedAt = prev.alertedAt || null;
  let alertedAtMs = prev.alertedAtMs || 0;

  if (curLevel > prevLevel) {
    const t = tiers.find(x => x.level === curLevel);
    const msg = `⚠️ ${t.tag}\n房间：${data.room}\n剩余：${shown} 度\n抄表：${data.readTime}\n${t.hint}\n\n`
      + `（跌破更低阈值会再提醒；充值回 ${topBelow} 度以上后自动复位）`;
    try {
      await push(msg);
      log(`[低电告警] ${nowCN()} | 档位 ${curLevel}（<${t.below} 度）剩余=${remain} | 已推送`);
      alertLevel = curLevel;
      alertedAt = nowCN();
      alertedAtMs = Date.now();
    } catch (e) {
      log(`[低电告警失败] ${nowCN()} | 档位 ${curLevel} | ${e.message} | 下次运行重试`);
    }
  } else if (curLevel === bottomLevel && curLevel === prevLevel
    && Date.now() - alertedAtMs > w.repeatGapHours * 3600000) {
    const t = tiers.find(x => x.level === curLevel);
    const hrs = ((Date.now() - alertedAtMs) / 3600000).toFixed(0);
    try {
      await push(`⏰ 重复提醒：${t.tag}\n房间：${data.room}\n剩余：${shown} 度\n抄表：${data.readTime}\n`
        + `距上次提醒 ${hrs} 小时，${t.hint}\n\n（每 ${w.repeatGapHours} 小时提醒一次，直到充值恢复）`);
      log(`[重复告警] ${nowCN()} | 档位 ${curLevel} 剩余=${remain} | 距上次 ${hrs}h | 已推送`);
      alertedAt = nowCN();
      alertedAtMs = Date.now();
    } catch (e) {
      log(`[重复告警失败] ${nowCN()} | ${e.message}`);
    }
  } else if (curLevel === 0 && prevLevel > 0) {
    log(`[已恢复] ${nowCN()} | 剩余=${shown} 已回到 ${topBelow} 度以上，告警复位`);
    try {
      await push(`✅ 电量已恢复\n房间：${data.room}\n剩余：${shown} 度\n抄表：${data.readTime}\n低电量告警已复位。`);
    } catch (e) { /* 恢复通知失败不影响监测 */ }
    alertLevel = 0;
    alertedAt = null;
    alertedAtMs = 0;
  }

  // ---- 3) 落状态 ----
  if (DRY || (SIM !== undefined && SIM !== '')) {
    console.log('[调试模式] 未写入状态文件');
    return;
  }
  fs.writeFileSync(w.stateFile, JSON.stringify({
    readTime: data.readTime,
    remain: realRemain,
    checkedAt: nowCN(),
    alertLevel,
    alertedAt,
    alertedAtMs,
    lastErrorAt: prev.lastErrorAt || 0,
  }), { mode: 0o600 });
}

main().catch(e => { console.error('监测失败:', e.message); process.exit(1); });
