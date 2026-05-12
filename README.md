# 校园顺风车小程序

基于**微信小程序 + 云开发**的校园顺风车拼车平台，支持离校/返校双向拼车、司机/乘客双角色、认证审核、行程管理、实时聊天等功能。

## 功能概览

- **双向拼车** — 离校 / 返校，车找人 / 人找车
- **地图选点** — 出发地、上车点、目的地基于微信地图选择
- **学生认证** — 上传学生证明，管理员审核
- **司机认证** — 身份证 + 驾驶证 + 行驶证三重认证
- **行程管理** — 发布、编辑、满员、取消、完成、下架
- **拼车申请** — 申请/通过/拒绝/确认上车全流程
- **实时聊天** — 行程内点对点聊天（轮询 + 乐观更新）
- **信用评分** — 行程结束后互评
- **举报 & 拉黑** — 管理员审核举报，用户可申诉
- **管理后台** — 审核认证、处理举报/申诉、管理员管理

## 技术栈

| 层 | 技术 |
|---|---|
| 客户端 | 微信小程序原生框架（基础库 3.x+） |
| 后端 | 微信云开发（云函数 + 云数据库 + 云存储） |
| 运行时 | Node.js（云函数） |
| 数据 | 云数据库（文档型） |

## 项目结构

```
├── app.js / app.json / app.wxss   # 应用入口与全局样式
├── pages/                          # 页面（含分包）
│   ├── index/                      # 首页 · 行程列表
│   ├── publish/                    # 发布行程
│   ├── detail/                     # 行程详情
│   ├── map/                        # 地图视图
│   ├── profile/                    # 我的
│   ├── messages/                   # 消息
│   ├── ride-chat/                  # 行程聊天
│   ├── ride-manage/                # 申请管理（司机）
│   ├── my-joins/                   # 我参与的
│   ├── favorites/                  # 收藏
│   ├── rate/                       # 评价
│   ├── verify/                     # 学生认证
│   ├── driver-verify/              # 司机认证
│   ├── admin/                      # 管理后台
│   ├── settings/                   # 设置
│   ├── login/                      # 登录
│   ├── edit-ride/                  # 编辑行程
│   ├── agreement/                  # 用户协议
│   └── privacy/                    # 隐私政策
├── components/                     # 公共组件
├── services/                       # 业务逻辑层
├── utils/                          # 工具函数
├── cloudfunctions/                 # 云函数（43 个）
├── custom-tab-bar/                 # 自定义 TabBar
└── assets/                         # 图标资源
```

## 快速开始

### 前置条件

1. [微信开发者工具](https://developers.weixin.qq.com/miniprogram/dev/devtools/download.html)
2. 注册微信小程序并开通**云开发**（云函数 + 云数据库 + 云存储）

### 配置步骤

1. **克隆仓库**

```bash
git clone <repo-url>
cd campus-ride-miniapp
```

2. **替换 AppID**

编辑 `project.config.json`，将 `YOUR_APPID` 替换为你的小程序 AppID。

3. **配置云环境**

编辑 `utils/config.js`，将 `YOUR_CLOUD_ENV_ID` 替换为你的云开发环境 ID。

4. **安装云函数依赖**

每个云函数目录需独立安装依赖：

```bash
for d in cloudfunctions/*/; do
  (cd "$d" && npm install)
done
```

> 云函数目录下已有 `package.json`，请勿提交 `node_modules`。

5. **创建云数据库集合**

在微信云开发控制台创建以下集合：

| 集合名 | 用途 |
|---|---|
| `rides` | 行程数据 |
| `booking_applications` | 拼车申请 |
| `chat_conversations` | 聊天会话 |
| `chat_messages` | 聊天消息 |
| `student_cert_apps` | 学生认证申请 |
| `driver_cert_apps` | 司机认证申请 |
| `user_reports` | 用户举报 |
| `block_records` | 拉黑记录 |
| `block_appeals` | 拉黑申诉 |
| `user_profiles` | 用户资料 |
| `system_notices` | 系统通知 |
| `app_admins` | 管理员列表 |
| `ratings` | 用户评分 |

6. **上传云函数**

在微信开发者工具中，右键点击 `cloudfunctions/` 下的每个云函数目录，选择「上传并部署：云端安装依赖」。

7. **初始化管理员**

在云数据库 `app_admins` 集合中手动插入一条记录：

```json
{
  "openid": "<你的 openid>",
  "role": "super_admin",
  "added_by": "init",
  "created_at": 0
}
```

> 你的 openid 可在运行小程序后，进入「设置」页面复制。

8. **(可选) 配置订阅消息模板**

若需微信推送通知，在微信公众平台申请订阅消息模板，将模板 ID 填入 `utils/config.js` 的 `SUBSCRIBE_TMPL_IDS` 数组，并按 `utils/subscribe-tmpl.js` 中的注释同步云函数 `subscribeNotify` 的字段映射。

### 运行

在微信开发者工具中打开项目目录，编译预览即可。

## 安全说明

- 所有数据写入操作均在**云函数**中通过 `wxContext.OPENID` 校验用户身份
- 客户端不可直写云数据库（已配置安全规则）
- 管理后台权限由云数据库 `app_admins` 控制，前端仅做展示性拦截

## 许可证

[MIT](LICENSE)
