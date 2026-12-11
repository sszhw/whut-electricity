#!/usr/bin/env node
/**
 * 电费报告生成：当前状态 + 用电预测(中位数抗异常) + 近 N 月趋势
 */
'use strict';
const {
  nowCN, cstDate, addDays, mean, median,
} = require('./api');

function buildReport(cfg, d, days, months, hoursLeft) {
  const R = cfg.report;
  const lines = [
    '⚡ 宿舍电费报告',
    `房间：${d.room}`,
    `剩余：${d.remain.toFixed(2)} ${d.unit}（约 ¥${(d.remain * d.price).toFixed(2)}）`,
  ];
  if (d.reading) lines.push(`读数：${d.reading} 度  |  电价：¥${d.price.toFixed(2)}/度`);
  if (d.state) lines.push(`状态：${d.state}${d.valve ? ' / ' + d.valve : ''}`);
  if (d.readTime) lines.push(`抄表：${d.readTime}`);

  // 预测：按近 3/7/14 天，用中位数消除异常值
  const windows = R.thresholds.map(n => ({ n, arr: days.slice(-n) })).filter(w => w.arr.length > 0);
  if (windows.length) {
    lines.push('', '📊 用电预测');
    const wMain = windows.find(w => w.n === 7) || windows[windows.length - 1];
    const kMain = median(wMain.arr.map(x => x.kwh));
    const avgMain = mean(wMain.arr.map(x => x.kwh));
    if (!isNaN(d.remain) && kMain > 0) {
      const estDays = d.remain / kMain;
      const exhaustDate = addDays(cstDate(), Math.floor(estDays));
      lines.push(`近${wMain.n}天日均：${avgMain.toFixed(1)} 度（中位数 ${kMain.toFixed(1)}）`);
      lines.push(`按当前速度预计还可用 ≈ ${estDays.toFixed(1)} 天（约 ${exhaustDate} 前后）`);
    }
    const brief = windows.map(w => {
      const m = mean(w.arr.map(x => x.kwh));
      return `${w.n}天 ${m.toFixed(1)}度/天→${m > 0 ? (d.remain / m).toFixed(1) : '-'}天`;
    }).join('，');
    lines.push(`多窗口参考：${brief}`);
  }

  // 近 N 月趋势
  if (months.length) {
    lines.push('', `📈 近${R.months}月用电`);
    for (const m of months) {
      const mm = m.month.slice(4);
      lines.push(`${mm}月 ${m.kwh.toFixed(1)}度 ¥${isNaN(m.money) ? '-' : m.money.toFixed(2)}`);
    }
  }

  if (!isNaN(d.remain) && d.remain < R.lowBattery) {
    lines.push(`\n⚠️ 电量偏低（<${R.lowBattery}度），建议尽快充值`);
  }
  lines.push(`\n查询时间：${nowCN()}`);
  return lines.join('\n');
}

module.exports = { buildReport };
