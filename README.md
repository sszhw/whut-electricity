# WHUT Electricity Monitor

武汉理工大学宿舍电费自动查询工具。使用**统一账号（CAS）**自动登录，每天刷新 token，
查询当前电量、历史用电趋势，并基于近期用电速度预测剩余电量还能撑多久，最后推送到 QQ。

> 完全自动、无需手动更新 token。token 每天凌晨由统一账号重新登录换取，永不过期。

## 功能

- **统一账号 CAS 登录**：无头 Chromium 登录 `zhlgd.whut.edu.cn/tpass`，拿 ST ticket 兑换电费平台 `access_Jwt`
- **当前状态**：房间、剩余电量/金额、电表读数、电价、开关闸状态、抄表时间
- **用电预测**：按近 3/7/14 天用电量的**中位数**（抗异常值）预测剩余天数与耗尽日期
- **历史趋势**：近 6 个月每月用电量与电费
- **QQ 推送**：通过 OneBot 11 协议（NapCat / go-cqhttp）发送私聊
- **失败告警**：登录或查询失败也会推送 QQ 通知，避免静默断档
- **电量低提醒**：剩余电量低于阈值（默认 20 度）时提醒充值

## 原理：为什么统一账号能查电费

电费平台 `nyyzf.whut.edu.cn`（新中新 SoEasy）接入了学校统一认证 CAS。链路如下：

```
统一账号登录 zhlgd CAS  →  302 拿到 ST ticket
   →  nyyzf 后端 GetMobileIdentityAuthenticationInfo 验证 ticket
   →  返回 access_Jwt  →  携带 Bearer token 查询电费
```

关键接口（均公开在前端 JS 中，见 `docs/API.md`）：

| 用途 | 接口 |
|---|---|
| CAS 登录 | `GET /tpass/login?service=<电费平台地址>` |
| ticket 换 JWT | `GET /ICBS_V2_Server/v1/Authentication/GetMobileIdentityAuthenticationInfo` |
| 房间/电表 | `GET /v2/OnlineBusinesshall/QueryUserBindRoom` |
| 按日用电 | `GET /v2/OnlineBusinesshall/GetMeterDayValue` |
| 按月用电 | `GET /v3/XINTF/getMeterMonthValue` |

> 注意：电费平台另有 App 账密登录（`MobileSignIn`），但其认证服务在夜间常不可用，
> 且账号体系与统一账号不同，故本项目统一走 CAS 通道。

## 安装

环境要求：Node.js ≥ 18、Chromium/Chrome、一个可用的 OneBot 11 WebSocket 端点。

```bash
git clone <你的仓库地址> whut-electricity
cd whut-electricity
npm install

# 配置
cp config/config.example.json config/config.json
cp config/cas_cred.example.json config/cas_cred.json
# 编辑上面两个文件，填入你的统一账号密码和 QQ 号
```

也可不写文件，改用环境变量注入敏感信息（适合 CI / 更安全的场景）：

```bash
export WHUT_CAS_USER='你的学号'
export WHUT_CAS_PASS='你的统一账号密码'
export PUSH_QQ='你的QQ号'
export OB_WS='ws://127.0.0.1:3001'
export OB_TOKEN='你的OneBot令牌'
```

## 使用

```bash
npm start              # 完整流程：登录刷新 token → 查询 → 推送
npm run dry-run        # 只查询打印，不推送（调试用）
npm run login          # 只刷新 token
node src/index.js --no-login   # 不重新登录，用现有 token 查询
```

## 部署为定时任务（systemd）

```bash
# 假定部署在 /opt/whut-electricity
sudo cp -r whut-electricity /opt/whut-electricity
sudo cp systemd/whut-electric.service systemd/whut-electric.timer /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now whut-electric.timer
systemctl list-timers whut-electric.timer
```

默认每天 08:00 执行一次。修改时间编辑 `whut-electric.timer` 的 `OnCalendar`。

## 目录结构

```
whut-electricity/
├── src/
│   ├── index.js        # 主入口：登录→查询→预测→推送
│   ├── cas-login.js     # CAS 登录换 JWT
│   ├── api.js           # 电费平台 API 封装
│   ├── report.js        # 报告生成（当前+预测+趋势）
│   ├── push.js          # OneBot QQ 推送
│   └── config.js        # 配置加载（环境变量 > config.json > 默认值）
├── config/
│   ├── config.example.json      # 配置模板（可提交）
│   └── cas_cred.example.json    # 凭据模板（可提交）
├── systemd/             # systemd 单元模板
├── docs/API.md          # 接口逆向文档
├── .gitignore           # 忽略所有真实凭据/token
└── package.json
```

## 安全提示

- `config/config.json`、`config/cas_cred.json`、`config/token` 均已在 `.gitignore` 忽略，**首次提交前请用 `git status` 确认它们未被加入**。
- 建议使用环境变量注入密码，避免明文落盘；若写文件请确保权限 `600`：
  `chmod 600 config/cas_cred.json config/token`。
- 本项目仅供个人学习与自用，请遵守学校相关规定，不要高频请求或用于商业用途。

## License

MIT
