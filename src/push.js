#!/usr/bin/env node
/**
 * QQ 推送：通过 OneBot 11 协议 WebSocket（NapCat / go-cqhttp 等）发送私聊消息。
 */
'use strict';
const WebSocket = require('ws');

function pushQQ(cfg, message) {
  return new Promise((resolve, reject) => {
    const headers = {};
    if (cfg.push.onebotToken) headers.Authorization = 'Bearer ' + cfg.push.onebotToken;
    const ws = new WebSocket(cfg.push.onebotWs, { headers });
    let done = false;
    const finish = (ok, msg) => {
      if (done) return;
      done = true;
      try { ws.close(); } catch (e) { /* ignore */ }
      ok ? resolve(msg) : reject(new Error(msg));
    };
    ws.on('open', () => ws.send(JSON.stringify({
      action: 'send_private_msg',
      params: { user_id: Number(cfg.push.qq), message },
      echo: 'whut_electric',
    })));
    ws.on('message', raw => {
      let r;
      try { r = JSON.parse(raw.toString()); } catch (e) { return; }
      if (r.echo !== 'whut_electric') return;
      const rc = r.retcode !== undefined ? r.retcode : r.retid;
      finish(rc === 0, rc === 0 ? '推送成功' : '推送失败 ' + JSON.stringify(r).slice(0, 120));
    });
    ws.on('error', e => finish(false, 'WS错误: ' + e.message));
    setTimeout(() => finish(false, '推送超时'), 12000);
  });
}

module.exports = { pushQQ };
