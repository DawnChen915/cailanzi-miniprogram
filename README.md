# 菜篮子微信小程序

原生微信小程序版本。1.0 定位为家庭自用工具，使用微信云开发保存菜谱、家庭库存和采购清单。

## 云开发环境

- 环境 ID：`cloud1-4g1qwje8ea388b2f`
- 云函数目录：`cloudfunctions/`
- 小程序初始化入口：`app.js`

页面采用离线优先策略：先从 `wx.getStorageSync` 恢复界面，再从云端读取当前微信用户的数据；云端暂不可用时，库存和采购流程仍可在当前设备继续使用。

## 菜谱来源

扩展菜谱参考并改编自 [Anduin2017/HowToCook](https://github.com/Anduin2017/HowToCook)（Unlicense）。原始做法已按本项目的家庭库存匹配、人数换算和采购清单字段进行精简整理。

当前菜谱数据以云数据库 `recipes` 集合为准。`database/recipes.import.json` 已按微信云开发导入要求整理为 JSON Lines 格式（一行一个菜谱对象），可直接导入 `recipes` 集合；如果集合里已有同 `_id` 菜谱，导入前请清空 `recipes` 或选择覆盖/更新已有记录。这一版暂不维护菜谱图片字段，小程序会用文字徽标展示菜谱。

## 前端结构

小程序按真实页面拆分，不在单个页面里通过状态变量模拟 Tab：

- `pages/home/`：今日概览、库存提醒和菜谱建议
- `pages/pantry/`：库存筛选、增删改和数量调整
- `pages/recipes/`：人数调整、菜谱选择、详情、生成清单和做菜扣减
- `pages/shopping/`：采购勾选和确认入库
- `pages/profile/`：云同步状态、本地缓存说明、备案号、版本号和数据清空入口
- `services/auth-store.js`：微信身份登录、登录态缓存、头像上传和客户端权限守卫
- `custom-tab-bar/`：五个主页面的统一底部导航和采购数量角标
- `components/`：页面标题、分区标题和菜谱卡片等复用视图
- `services/kitchen-store.js`：唯一业务状态源，负责本地持久化、云同步队列、库存计算、菜谱匹配、采购和做菜流程
- `utils/layout.js`：胶囊安全区和 TabBar 状态等小程序布局适配

页面文件只负责展示和交互；库存、菜谱、采购和同步规则应继续放在 `services/kitchen-store.js`，数据库操作继续只通过云函数完成。

## 数据库集合

在云开发控制台创建以下集合，并将客户端权限设置为“仅管理端可读写”：

- `users`：微信用户档案、账号状态和角色；文档 ID 使用用户 OpenID
- `recipes`：公开菜谱，通过 `database/recipes.import.json` 导入；小程序启动后由 `kitchen/bootstrap` 查询已发布菜谱
- `kitchen_states`：每个微信用户一份厨房状态
- `orders`：后续商业化版本的用户订单
- `admins`：管理员授权名单；以 OpenID 为文档 ID，并设置 `enabled: true`

所有数据库读写均通过云函数执行，客户端不直接访问集合。

## 云函数

- `auth`：静默建立微信账号、读取当前用户、更新头像昵称并下发权限
- `kitchen`：初始化、云端同步、生成清单、采购入库、做菜扣减，并校验账号状态
- `orders`：后续商业化版本预留，当前小程序未调用
- `admin`：管理员订单和菜谱操作，以 `admins` 集合为最终授权依据

首次部署时，依次右键 `auth`、`kitchen` 云函数目录，选择“上传并部署：云端安装依赖”。启用订单或管理后台时，再部署 `orders`、`admin`。

## 登录与权限

- 小程序启动后通过 `wx.login` 刷新微信登录态，再由 `auth` 云函数使用可信的 `OPENID` 建立账号。
- 昵称与头像必须由用户在“我的”页面主动填写；头像上传至云存储，用户档案只保存云文件 ID。
- `user` 角色可管理自己的厨房数据和订单；`admin` 角色额外具备菜谱与订单管理权限。
- 角色、账号状态和权限仅由云函数返回，客户端不能提交或修改这些字段。
- `kitchen`、`orders`、`admin` 云函数均在服务端再次校验权限；客户端守卫只用于及时反馈，不作为安全边界。

## 本地运行

1. 用微信开发者工具导入本目录。
2. 确认工具当前云环境为 `cloud1-4g1qwje8ea388b2f`。
3. 创建 `users`、`recipes`、`kitchen_states` 集合，并将 `database/recipes.import.json` 导入 `recipes` 集合。
4. 部署 `auth`、`kitchen` 云函数。
5. 重新编译，进入“我的”页面查看云端同步状态，并在“菜谱”页面确认已加载云端菜谱。

旧的 `utils/api.js` 和 `utils/config.js` 仅作为原 NestJS 接口的迁移参考，当前页面不再依赖 HTTP API。
