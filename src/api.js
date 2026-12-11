#!/usr/bin/env node
/**
 * nyyzf 电费平台 API 封装
 * 所有接口均需 Authorization: Bearer <Access_Jwt>
 */
'use strict';
const http = require('http');

function apiGet(base, path, jwt) {
  return new Promise((resolve, reject) => {
    const req = http.get(base + path, {
      headers: {
        'Authorization': 'Bearer ' + jwt,
        'Accept': 'application/json, text/plain, */*',
      },
      timeout: 20000,
    }, res => {
      let buf = '';
      res.on('data', c => (buf += c));
      res.on('end', () => {
        try { resolve(JSON.parse(buf)); }
        catch (e) { reject(new Error('非JSON响应: ' + buf.slice(0, 160))); }
      });
    });
    req.on('timeout', () => req.destroy(new Error('请求超时')));
    req.on('error', reject);
  });
}

function httpGetText(url, extraHeaders = {}) {
  return new Promise((resolve, reject) => {
    const req = http.get(url, {
      headers: { 'Accept': 'application/json, text/plain, */*', ...extraHeaders },
      timeout: 20000,
    }, res => {
      let buf = '';
      res.on('data', c => (buf += c));
      res.on('end', () => resolve(buf));
    });
    req.on('timeout', () => req.destroy(new Error('请求超时')));
    req.on('error', reject);
  });
}

function nowCN(d = new Date()) {
  return d.toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai', hour12: false });
}
function cstDate(d = new Date()) {
  return new Date(d.getTime() + 8 * 3600000).toISOString().slice(0, 10);
}
function addDays(dateStr, n) {
  const d = new Date(dateStr + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
function mean(a) { return a.reduce((x, y) => x + y, 0) / a.length; }
function median(a) {
  const s = [...a].sort((x, y) => x - y);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

function tokenHoursLeft(jwt) {
  try {
    const pl = jwt.split('.')[1];
    const padded = pl.replace(/-/g, '+').replace(/_/g, '/');
    const d = JSON.parse(Buffer.from(padded, 'base64').toString('utf8'));
    if (!d.exp) return null;
    return (d.exp * 1000 - Date.now()) / 3600000;
  } catch (e) { return null; }
}

async function queryRoom(base, jwt) {
  const res = await apiGet(base, '/v2/OnlineBusinesshall/QueryUserBindRoom?HouseNo=', jwt);
  if (res.Code !== 0 || !res.Data || !res.Data.UserBindRooms || !res.Data.UserBindRooms.length) {
    throw new Error('查询失败: ' + (res.Data && res.Data.Msg ? res.Data.Msg : JSON.stringify(res).slice(0, 160)));
  }
  const room = res.Data.UserBindRooms[0];
  const meter = (room.meterList || [])[0] || {};
  const info = meter.hKAMInfo || {};
  return {
    room: room.housename || room.useraddr || room.house_no,
    meterId: meter.meterId || '',
    remain: parseFloat(info.remainPower),
    unit: info.remainName || '度',
    reading: info.ZVlaue,
    price: parseFloat(info.mG_price),
    state: info.state,
    valve: info.valve,
    readTime: info.readTime,
  };
}

async function queryDays(base, jwt, meterId, days) {
  const end = cstDate();
  const start = addDays(end, -(days + 1));
  const res = await apiGet(base,
    `/v2/OnlineBusinesshall/GetMeterDayValue?AmMeter_ID=${encodeURIComponent(meterId)}&startDate=${start}&endDate=${end}`, jwt);
  const list = (res.Data && res.Data.dayValueInfoList) || [];
  return list
    .filter(x => x.curDayTime !== end)
    .map(x => ({ date: x.curDayTime, kwh: parseFloat(x.dayValue), money: parseFloat(x.dayUseMeony) }))
    .filter(x => !isNaN(x.kwh) && x.kwh >= 0);
}

async function queryMonths(base, jwt, meterId, months) {
  const d = new Date();
  const endYm = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}`;
  const sd = new Date(d.getFullYear(), d.getMonth() - months, 1);
  const startYm = `${sd.getFullYear()}${String(sd.getMonth() + 1).padStart(2, '0')}`;
  const res = await apiGet(base,
    `/v3/XINTF/getMeterMonthValue?MeterID=${encodeURIComponent(meterId)}&startMonth=${startYm}&endMonth=${endYm}`, jwt);
  const list = (res.Data && res.Data.MonthValues) || [];
  return list.map(x => ({
    month: x.The_Month,
    kwh: parseFloat(x.ZGross),
    money: parseFloat(x.Rmb_count),
  })).filter(x => !isNaN(x.kwh)).sort((a, b) => a.month.localeCompare(b.month)).slice(-months);
}

module.exports = {
  apiGet, httpGetText, queryRoom, queryDays, queryMonths,
  nowCN, cstDate, addDays, mean, median, tokenHoursLeft,
};
