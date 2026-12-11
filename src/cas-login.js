#!/usr/bin/env node
/**
 * 统一账号(CAS)自动登录 -> ST ticket -> nyyzf access_Jwt
 *
 * 流程:
 *   无头 Chromium 打开 zhlgd CAS 登录页 -> 填入统一账号密码 -> 302 得到 ST ticket
 *   -> 调 GetMobileIdentityAuthenticationInfo 兑换 access_Jwt -> 写入 token 文件(600)
 *
 * 账号密码来源(优先级): 环境变量 WHUT_CAS_USER / WHUT_CAS_PASS > 凭据文件 > config
 * 凭据文件默认 config/cas_cred.json (已在 .gitignore 中忽略)，格式:
 *   { "user": "学号", "pass": "统一账号密码" }
 */
'use strict';
const fs = require('fs');
const puppeteer = require('puppeteer-core');
const { httpGetText } = require('./api');

function loadCred(cfg) {
  const user = process.env.WHUT_CAS_USER;
  const pass = process.env.WHUT_CAS_PASS;
  if (user && pass) return { user, pass };
  if (fs.existsSync(cfg.credFile)) {
    const c = JSON.parse(fs.readFileSync(cfg.credFile, 'utf8'));
    if (c.user && c.pass) return { user: c.user, pass: c.pass };
  }
  if (cfg.cas && cfg.cas.user && cfg.cas.pass) {
    return { user: cfg.cas.user, pass: cfg.cas.pass };
  }
  throw new Error('缺少 CAS 凭据: 请设置 WHUT_CAS_USER/WHUT_CAS_PASS，或创建 ' + cfg.credFile);
}

async function getTicket(cfg, user, pass) {
  const service = cfg.api.casService;
  const loginUrl = `${cfg.api.casLoginUrl}?service=${encodeURIComponent(service)}`;
  const browser = await puppeteer.launch({
    executablePath: cfg.browser.chromiumPath,
    headless: cfg.browser.headless,
    args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage', '--ignore-certificate-errors'],
  });
  try {
    const page = await browser.newPage();
    await page.setUserAgent(cfg.api.ua);
    let ticket = null;
    page.on('response', r => {
      if (/\/tpass\/login/.test(r.url())) {
        const loc = r.headers()['location'] || '';
        const m = loc.match(/[?&]ticket=(ST-[^&#]+)/);
        if (m) ticket = m[1];
      }
    });
    await page.goto(loginUrl, { waitUntil: 'networkidle2', timeout: 30000 });
    await page.waitForSelector('#un', { timeout: 10000 });
    await page.type('#un', user, { delay: 20 });
    await page.type('#pd', pass, { delay: 20 });
    await page.click('#index_login_btn');
    for (let i = 0; i < 30 && !ticket; i++) await new Promise(r => setTimeout(r, 500));
    return ticket;
  } finally {
    await browser.close();
  }
}

async function ticketToJwt(cfg, ticket) {
  const validateUrl = `http://zhlgd.whut.edu.cn/tpass/serviceValidate?ticket=${ticket}`;
  const url = `${cfg.api.base}/v1/Authentication/GetMobileIdentityAuthenticationInfo`
    + `?url=${encodeURIComponent(validateUrl)}`
    + `&sysid=${encodeURIComponent(cfg.api.sysid)}`
    + `&serviceUrl=${encodeURIComponent('service=' + cfg.api.casService)}`;
  const body = await httpGetText(url, { 'Origin': 'http://nyyzf.whut.edu.cn' });
  let j;
  try { j = JSON.parse(body); }
  catch (e) { throw new Error('兑换响应非JSON: ' + body.slice(0, 120)); }
  if (j.Code !== 0 || !j.Data || !j.Data.access_Jwt) {
    throw new Error('兑换失败: ' + JSON.stringify(j).slice(0, 160));
  }
  return j.Data.access_Jwt;
}

async function refreshToken(cfg) {
  const cred = loadCred(cfg);
  console.log('CAS 登录:', mask(cred.user), '| 密码长度:', (cred.pass || '').length);
  const ticket = await getTicket(cfg, cred.user, cred.pass);
  if (!ticket) throw new Error('未获取到 ST ticket（账号密码错误，或被要求验证码）');
  console.log('✅ 拿到 ticket:', ticket.slice(0, 32) + '...');
  const jwt = await ticketToJwt(cfg, ticket);
  console.log('✅ 兑换 JWT 成功，长度', jwt.length);
  fs.writeFileSync(cfg.tokenFile, jwt.trim());
  fs.chmodSync(cfg.tokenFile, 0o600);
  console.log('✅ token 已更新:', cfg.tokenFile);
  return jwt;
}

function mask(s) {
  s = String(s || '');
  return s.length <= 4 ? '****' : s.slice(0, 2) + '****' + s.slice(-2);
}

module.exports = { loadCred, getTicket, ticketToJwt, refreshToken, mask };

if (require.main === module) {
  const { loadConfig } = require('./config');
  refreshToken(loadConfig()).catch(e => { console.error('❌', e.message); process.exit(1); });
}
