/**
 * 配置加载：环境变量 > config/config.json > 内置默认值。
 * config/config.json 已在 .gitignore 中忽略，源码不含任何真实凭据。
 */
'use strict';
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const CONFIG_FILE = process.env.WHUT_CONFIG_FILE || path.join(ROOT, 'config', 'config.json');

function deepMerge(base, extra) {
  const out = { ...base };
  for (const key of Object.keys(extra || {})) {
    const v = extra[key];
    if (v && typeof v === 'object' && !Array.isArray(v)) {
      out[key] = deepMerge(base[key] && typeof base[key] === 'object' ? base[key] : {}, v);
    } else {
      out[key] = v;
    }
  }
  return out;
}

function resolvePath(p) {
  return path.isAbsolute(p) ? p : path.join(ROOT, p);
}

// 内置默认值——仅含公开的接口地址，无任何账号/凭据
const DEFAULTS = {
  api: {
    base: 'http://nyyzf.whut.edu.cn/ICBS_V2_Server',
    casLoginUrl: 'https://zhlgd.whut.edu.cn/tpass/login',
    casServiceValidate: 'http://zhlgd.whut.edu.cn/tpass/serviceValidate',
    casService: 'http://nyyzf.whut.edu.cn/MobileWebOnlineHall/',
    sysid: '1',
    ua: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
  },
  browser: {
    chromiumPath: '/usr/bin/chromium',
    headless: true,
  },
  // 凭据与 token 文件路径（相对项目根；均已 gitignore）
  credFile: 'config/cas_cred.json',
  tokenFile: 'config/token',
  // CAS 凭据也可直接写在这里（仍会被 gitignore），或用环境变量
  cas: { user: '', pass: '' },
  push: {
    enabled: true,
    qq: '',
    onebotWs: 'ws://127.0.0.1:3001',
    onebotToken: '',
  },
  report: {
    months: 6,
    dayWindow: 14,
    thresholds: [3, 7, 14],
    lowBattery: 20,
    roomIndex: 0,
  },
  // 电量监测守护（src/watch.js）相关配置
  watch: {
    thresholds: [50, 20, 10],        // 低电量告警阈值（度），到达任一阈值告警一次
    repeatGapHours: 6,               // 到达最低阈值后，每隔多少小时重复提醒
    errorGapHours: 6,                // 同类查询/登录异常最短告警间隔
    refreshWhenTokenHoursLeft: 1.5,  // token 剩余不足该小时数时自动重新登录
    stateFile: 'config/watch_state.json',
    logFile: 'config/watch.log',
  },
};

function loadConfig() {
  let fileCfg = {};
  if (fs.existsSync(CONFIG_FILE)) {
    try {
      fileCfg = JSON.parse(fs.readFileSync(CONFIG_FILE, 'utf8'));
    } catch (e) {
      throw new Error(`配置文件解析失败 ${CONFIG_FILE}: ${e.message}`);
    }
  }
  const cfg = deepMerge(DEFAULTS, fileCfg);

  // 环境变量覆盖（优先级最高，便于服务器/CI 注入，不落盘）
  const envMap = {
    WHUT_API_BASE: 'api.base',
    WHUT_CAS_LOGIN_URL: 'api.casLoginUrl',
    WHUT_CAS_SERVICE: 'api.casService',
    CHROMIUM_PATH: 'browser.chromiumPath',
    WHUT_CRED_FILE: 'credFile',
    WHUT_TOKEN_FILE: 'tokenFile',
    WHUT_CAS_USER: 'cas.user',
    WHUT_CAS_PASS: 'cas.pass',
    PUSH_QQ: 'push.qq',
    OB_WS: 'push.onebotWs',
    OB_TOKEN: 'push.onebotToken',
  };
  for (const [env, keyPath] of Object.entries(envMap)) {
    if (process.env[env] !== undefined) {
      const keys = keyPath.split('.');
      let cur = cfg;
      for (let i = 0; i < keys.length - 1; i++) cur = cur[keys[i]];
      cur[keys[keys.length - 1]] = process.env[env];
    }
  }
  if (process.env.WHUT_PUSH_ENABLED !== undefined) {
    cfg.push.enabled = /^(1|true|yes)$/i.test(process.env.WHUT_PUSH_ENABLED);
  }
  if (process.env.WHUT_WATCH_THRESHOLDS) {
    const list = process.env.WHUT_WATCH_THRESHOLDS.split(',').map(Number).filter(n => !isNaN(n) && n > 0);
    if (list.length) cfg.watch.thresholds = list;
  }

  cfg.credFile = resolvePath(cfg.credFile);
  cfg.tokenFile = resolvePath(cfg.tokenFile);
  cfg.watch.stateFile = resolvePath(cfg.watch.stateFile);
  cfg.watch.logFile = resolvePath(cfg.watch.logFile);
  cfg._configFile = CONFIG_FILE;
  return cfg;
}

module.exports = { loadConfig, ROOT, CONFIG_FILE };
