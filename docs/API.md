# 电费平台接口文档（逆向记录）

记录武汉理工电费平台 `nyyzf.whut.edu.cn` 与统一认证 CAS 的相关接口，供二次开发参考。

Base URL：`http://nyyzf.whut.edu.cn/ICBS_V2_Server`

所有电费接口需在请求头携带：`Authorization: Bearer <access_Jwt>`

## 认证

### 1. CAS 登录拿 ST ticket

```
GET https://zhlgd.whut.edu.cn/tpass/login?service=http://nyyzf.whut.edu.cn/MobileWebOnlineHall/
```

登录页表单字段：`ul`（RSA 加密账号）、`pl`（RSA 加密密码）、`lt`、`execution`、`_eventId=submit`。
登录成功后 302 到 `service` 地址，URL 带 `?ticket=ST-xxx-tpass`。

> 本项目采用无头浏览器在页面上直接输入明文账号密码（页面 JS 负责加密），
> 规避了纯脚本模拟时 CAS 对请求指纹的校验。

### 2. ticket 换 access_Jwt

```
GET /v1/Authentication/GetMobileIdentityAuthenticationInfo
    ?url=<CAS serviceValidate 完整地址，含 ticket>
    &sysid=1
    &serviceUrl=service=<电费平台 service 地址>
```

返回 `Data.access_Jwt`，即后续查询用的 Bearer token。

### 3. refresh token（备用）

```
POST /v1/Authentication/GetNewJwt    body: {"refresh_Jwt": "..."}
```

> 实测：重新登录会使 refresh token 失效（被顶号），故不推荐作为自动续期方案。

## 查询

### 房间与电表

```
GET /v2/OnlineBusinesshall/QueryUserBindRoom?HouseNo=
```

`Data.UserBindRooms[0].meterList[0].hKAMInfo` 内含：

| 字段 | 含义 |
|---|---|
| `remainPower` | 剩余电量 |
| `remainName` | 单位（度） |
| `ZVlaue` | 电表读数 |
| `mG_price` | 电价（元/度） |
| `state` / `valve` | 开关闸状态 |
| `readTime` | 抄表时间 |

### 按日用电

```
GET /v2/OnlineBusinesshall/GetMeterDayValue?AmMeter_ID=<电表ID>&startDate=YYYY-MM-DD&endDate=YYYY-MM-DD
```

`Data.dayValueInfoList[]`：`curDayTime` / `dayValue`（度） / `dayUseMeony`（元）。
当天数据未抄完，需剔除。

### 按月用电

```
GET /v3/XINTF/getMeterMonthValue?MeterID=<电表ID>&startMonth=YYYYMM&endMonth=YYYYMM
```

`Data.MonthValues[]`：`The_Month` / `ZGross`（用电量） / `Rmb_count`（金额） / 起止读数与日期。
当月未结算时接口不返回，故历史数据一般截止到上月。

### 抄表记录

```
GET /v2/OnlineBusinesshall/QueryZValueRecord?StudentId=<学号>&pageSize=20&pageNo=1
```

## 备注

- CAS 主机有两个地址可用：`http://zhlgd.whut.edu.cn/tpass/` 与 `https://zhlgd.whut.edu.cn/tpass/`。
- 电价全程为 ¥0.58/度（截至整理时）。
- CAS 的 ST ticket 是一次性的，验证后立即失效。
