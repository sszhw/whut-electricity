# WHUT Electricity Monitor

武汉理工大学宿舍电费自动查询工具：自动登录刷新 token，查询当前电量、历史用电趋势，预测剩余电量还能用多久，并推送到 QQ。

> 自动运行、无需手动更新 token。

---

## ⚠️ 免责声明

- 本项目仅供**个人学习与技术交流**使用，与武汉理工大学及任何官方系统无关。
- 请遵守学校相关规定及所在网络环境的使用条款，**不得高频请求、不得用于商业用途或任何可能影响系统正常运行的行为**。
- 使用者需自行承担因使用本项目产生的一切后果与风险，作者不对任何直接或间接损失负责。
- 请妥善保管自己的账号密码，不要将其提交到公开仓库或分享给他人。

---

## 环境要求

- Node.js ≥ 18
- Chromium / Chrome（用于自动登录）
- 一个可用的 OneBot 11 WebSocket 端点（如 NapCat、go-cqhttp，用于 QQ 推送；不用推送可跳过）

## 安装

```bash
git clone https://github.com/sszhw/whut-electricity.git
cd whut-electricity
npm install

# 准备配置
cp config/config.example.json config/config.json
cp config/cas_cred.example.json config/cas_cred.json
```

## 配置

编辑 `config/cas_cred.json`，填入统一账号：

```json
{
  "user": "你的学号",
  "pass": "你的统一账号密码"
}
```

编辑 `config/config.json`，设置 QQ 推送：

```json
{
  "push": {
    "enabled": true,
    "qq": "接收推送的QQ号",
    "onebotWs": "ws://127.0.0.1:3001",
    "onebotToken": "你的OneBot访问令牌"
  }
}
```

> 也可以不写文件，改用环境变量注入（更安全，密码不落盘）：
>
> ```bash
> export WHUT_CAS_USER='你的学号'
> export WHUT_CAS_PASS='你的统一账号密码'
> export PUSH_QQ='你的QQ号'
> export OB_WS='ws://127.0.0.1:3001'
> export OB_TOKEN='你的OneBot令牌'
> ```

## 使用

```bash
npm start                      # 完整流程：登录 → 查询 → 预测 → 推送
npm run dry-run                # 只查询打印，不推送（调试用）
npm run login                  # 只刷新 token
node src/index.js --no-login   # 用现有 token 查询，不重新登录
```

## 定时自动运行（systemd）

```bash
# 假定部署到 /opt/whut-electricity
sudo cp -r whut-electricity /opt/whut-electricity
sudo cp systemd/whut-electric.service systemd/whut-electric.timer /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now whut-electric.timer

systemctl list-timers whut-electric.timer   # 查看下次执行时间
```

默认每天 08:00 运行一次，可编辑 `systemd/whut-electric.timer` 的 `OnCalendar` 调整。

## 安全提示

- `config/config.json`、`config/cas_cred.json`、`config/token` 已在 `.gitignore` 中忽略，**切勿提交真实凭据**。
- 建议用环境变量注入密码；若使用文件，请设置权限 `600`：
  `chmod 600 config/cas_cred.json config/token`。

## License

MIT
