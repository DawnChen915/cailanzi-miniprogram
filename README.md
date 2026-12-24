# 菜篮子微信小程序

原生微信小程序版本。打开就有今晚的一桌菜：按人数配好荤菜、素菜和汤，发到家庭群让家人点，定下来自动生成买菜清单。不需要录入或维护食材库存。使用微信云开发保存数据。

## 界面预览

<p align="center">
  <img src="docs/screenshots/home.png" alt="今晚菜单" width="31%">
  <img src="docs/screenshots/table.png" alt="家人点菜" width="31%">
  <img src="docs/screenshots/votes.png" alt="看到家人想吃什么" width="31%">
</p>

<p align="center">
  <img src="docs/screenshots/shopping.png" alt="买菜清单" width="31%">
  <img src="docs/screenshots/recipes.png" alt="菜谱" width="31%">
  <img src="docs/screenshots/profile.png" alt="个人与家庭设置" width="31%">
</p>

以上为用页面代码渲染的效果图，不是真机截图。

## 云开发环境

- 环境 ID：从本地 `.env` 的 `CLOUD_ENV_ID` 读取，不提交到仓库
- 云函数目录：`cloudfunctions/`
- 小程序初始化入口：`app.js`

## 本地配置

小程序运行时不能直接读取 Node.js 的 `process.env`。首次运行前复制 `.env.example` 为 `.env`，填入本地环境值，然后执行：

```bash
node scripts/configure-local.mjs
```

脚本会生成被 Git 忽略的 `utils/local-config.js`，并同步本地微信开发者工具项目配置中的 AppID。`.env` 和生成文件不要提交；公开仓库只保留 `.env.example`。

页面采用离线优先策略：先从 `wx.getStorageSync` 恢复界面，再从云端读取当前微信用户的数据；云端暂不可用时，配菜、定菜和买菜清单仍可在当前设备继续使用，只有“发给家人选”和记录买菜花费需要联网。

## 菜谱来源

现有 112 道公共菜谱：荤菜 28、素菜 41、汤 31、主食 6、完整一餐 6，其中 12 道是带营养数据的[轻食](docs/light-meal-recipes.md)。`source` 为 `adapted-from-howtocook` 的菜谱参考并改编自 [Anduin2017/HowToCook](https://github.com/Anduin2017/HowToCook)（Unlicense）。原始做法已按本项目的人数换算和买菜清单字段进行精简整理。`source` 为 `cailanzi-original` 的是按家常做法自己写的。

公共菜谱数据以云数据库 `recipes` 集合为准。`database/recipes.import.json` 已按微信云开发导入要求整理为 JSON Lines 格式（一行一个菜谱对象），首次部署时可直接导入 `recipes` 集合。公共菜谱缺少人工维护的热量时，会根据食材、用量和基础份数展示“约千卡/人”的估算值。家庭成员自建的餐谱保存在 `custom_recipes` 集合，可记录成品图和每人份热量，并只对当前家庭可见；公共菜谱的家庭成品图保存在 `recipe_household_images`，同一家庭共享、不同家庭隔离。

### 给已上线的环境补新菜谱

不要在控制台重新导入整个文件，那样可能冲掉已有菜谱的封面。请这样做：

1. 改 `database/recipes.import.json`，再把它复制为 `cloudfunctions/admin/recipes.jsonl`（两份必须一致，自动测试会检查）。
2. 上传并部署 `admin` 云函数，把它的超时时间调到 60 秒以上。
3. 用管理员账号在微信开发者工具的控制台执行：

```js
wx.cloud.callFunction({ name: 'admin', data: { action: 'addMissingRecipes' } }).then((res) => console.log(res.result))
```

它只新增数据库里没有的菜，并配上分类封面；已有菜谱的内容、封面和上下架状态都不会改。中途超时可以直接再执行一次。如果以前从数据库里彻底删除过某道公共菜谱，它会被重新加回来；不想要的菜请把 `published` 改为 `false`，不要删除。

## 前端结构

小程序按真实页面拆分，不在单个页面里通过状态变量模拟 Tab：

- `pages/home/`：今晚菜单，包含换菜、调人数、发给家人、定菜和看做法
- `pages/table/`：家人从分享卡片打开的点菜页，不需要加入家庭
- `pages/recipes/`：按类别浏览、按菜名或食材搜索、加到今晚、私房菜
- `pages/shopping/`：今晚的买菜清单，调料折叠为“家里应该有”
- `pages/profile/`：云同步状态、本地缓存说明、备案号、版本号和数据清空入口
- `pages/pantry/`：可选的食材库存，从“我的”进入，不影响配菜
- `pages/family/`：家庭厨房成员、邀请加入、退出和近期协作记录
- `pages/reminders/`：每位成员独立设置菜单提醒和临期提醒的时间、开关和订阅消息授权
- `pages/preferences/`：忌口、常用做饭时长、收藏和减少推荐管理
- `services/auth-store.js`：微信身份登录、登录态缓存、头像上传和客户端权限守卫
- `custom-tab-bar/`：四个主页面（今晚、菜谱、清单、我的）的底部导航和待买数量角标
- `components/`：页面标题、菜谱卡片、用量与做法等复用视图
- `services/dinner-store.js`：今晚菜单的状态源，负责每天换新、换菜、分享、合并家人选择、定菜和同步
- `services/kitchen-store.js`：菜谱、买菜清单和可选库存的状态源，负责本地持久化和云同步队列
- `utils/dinner-planner.js`：配菜规则（荤素汤分类、按人数配菜、避开最近吃过的、用量换算），纯函数
- `utils/layout.js`：胶囊安全区和 TabBar 状态等小程序布局适配

页面文件只负责展示和交互；配菜规则放在 `utils/dinner-planner.js`，业务状态和同步放在 `services/`，数据库操作只通过云函数完成。

## 今晚菜单怎么工作

- 每天自动配一桌：1 人一荤一素；2–3 人一荤一素一汤；4 人两荤一素一汤；5–6 人两荤两素一汤；7–8 人三荤两素一汤。面、饭、粥、饺子和“完整一餐”不会自动配，可以自己加。
- 前两天吃过的菜只有在同类没有别的可选时才会再出现，一周内吃过的很少再出现；忌口和“减少推荐”的菜不会配，收藏和喜欢的更常出现，超过常用时长的更少出现。
- 用量按人数换算。菜谱原本是单独一道菜的量，所以菜多时每道会相应减量，个数取整。
- “完整一餐”（如柠檬鸡胸糙米饭）按每人一份算用量。加到已经配好的一桌时会先问：只吃它，还是留着其他菜、只给一个人做一份。
- “发给家人选”会带上今晚的菜和每类一道备选。打开链接的人不会加入家庭，只能看到这一桌并选择想吃的菜；链接只在当天有效，拿到链接的人都能点菜。
- 同一家庭每天只有一桌菜，成员看到的是同一份。家庭成员在菜谱里点“想吃”，也会出现在今晚菜单里。
- 定菜后生成买菜清单；之后换菜或改人数，清单会跟着更新，已勾选、已买好和手动添加的项目会保留。
- 清单可以生成图片保存到相册，超过 24 项时自动分页；首次使用需要用户授予相册写入权限。
- 私房菜由家庭成员自建，可上传成品图、填写食材与步骤，同样参与配菜和清单。图片会以 60% 质量再次压缩，仍超过 5MB 时阻止上传。公共菜谱也可以上传自己家的成品图，只有本家庭可见。

## 食材库存（可选）

库存不再是主流程，配菜和清单都不依赖它。以前记录的数据原样保留，从“我的 → 食材库存”进入；有库存记录时，“我的 → 提醒”里会多出临期提醒，清单页也会多一个“买好了，并记入库存”。

## 买菜花费

在清单页点“买好了”会弹出一个小窗，可以填这次一共花了多少，不填也能完成。金额在“我的 → 花费报告”按月历和年度查看，全家共用。统计规则见 [买菜花费说明](docs/expense-reports.md)。

## 数据库集合

在云开发控制台创建以下集合，并将客户端权限设置为“仅管理端可读写”：

- `users`：微信用户档案、账号状态和角色；文档 ID 使用用户 OpenID
- `recipes`：公开菜谱，通过 `database/recipes.import.json` 导入；小程序启动后由 `kitchen/bootstrap` 查询已发布菜谱
- `custom_recipes`：家庭自建私房菜，包含成品图云文件 ID、每人份热量、食材和步骤，仅通过云函数按家庭 ID 读写
- `recipe_household_images`：公共菜谱的家庭成品图覆盖记录，按家庭 ID 和公共菜谱 ID 隔离
- `households`：家庭厨房主体，包含名称、所有者和成员数
- `household_members`：成员关系；文档 ID 使用成员 OpenID，当前一名用户只加入一个家庭
- `household_invites`：七天有效、限制使用次数的家庭邀请
- `dinner_tables`：每个家庭每天一桌菜；文档 ID 为 `家庭ID_日期`，包含菜单、备选、状态和分享 token
- `dinner_votes`：每个人在每桌菜上的选择；文档 ID 由桌子和 OpenID 哈希得到，同一人重复提交只保留最新一次
- `kitchen_states`：每个家庭一份厨房状态；文档 ID 使用家庭 ID，旧的个人状态会在首次建立家庭时自动迁移
- `kitchen_expenses`：每次买菜的花费，按家庭共享；首次记账时由 `kitchen` 自动创建，创建后同样要把权限设为“仅管理端可读写”
- `kitchen_operations`：家庭食材、清单和今晚菜单增量同步的幂等操作记录
- `operation_logs`：厨房状态同步和成员管理的内部审计记录，不直接展示给家庭成员
- `meal_wishes`：每位成员当天想吃的菜；同一成员、日期和菜谱只有一条当前记录
- `family_activities`：想吃、定菜、买菜和家庭成员变更等用户可读动态
- `notification_preferences`：每位成员的菜单提醒和临期提醒设置，以及各自可用的订阅次数
- `reminder_sends`：按成员、家庭和日期去重的提醒发送记录
- `app_settings`：云端功能配置；菜单提醒使用 `dinner_reminder_template` 文档，临期提醒使用 `reminder_template` 文档，上传和小票识别的开关与额度使用 `security` 文档
- `security_counters`：每人每分钟的调用次数和每日额度；第一次调用时自动创建，创建后同样要把权限设为“仅管理端可读写”
- `security_uploads`：图片上传凭证，创建方式和权限同上
- `recipe_preferences`：每位成员自己的收藏、反馈、忌口和做饭时长偏好
- `cooking_history`：旧版的做菜记录，新版不再写入，避开重复改用 `dinner_tables`
- `orders`：后续商业化版本的用户订单
- `admins`：管理员授权名单；以 OpenID 为文档 ID，并设置 `enabled: true`

所有数据库读写均通过云函数执行，客户端不直接访问集合。

## 云函数

- `auth`：静默建立微信账号、读取当前用户、更新头像昵称并下发权限
- `dinner`：今晚菜单的读取与保存、免加入的点菜链接、家人选择，以及仅管理员可用的使用统计
- `kitchen`：初始化、菜谱读取、清单与库存同步、完成采购与花费报告、小票识别，并校验账号状态
- `household`：创建个人家庭、生成邀请、加入/退出家庭、管理成员和维护当日想吃状态
- `reminders`：保存个人提醒设置、登记订阅授权，并由定时触发器发送菜单提醒和临期提醒
- `recommendations`：保存个人菜谱偏好，并保留旧版做菜记录接口
- `orders`：后续商业化版本预留，当前小程序未调用
- `admin`：管理员订单和菜谱操作，包括补齐新菜谱，以 `admins` 集合为最终授权依据

所有云函数都有调用频率限制，上传图片和识别小票另有每日额度，规则和临时关闭方法见 [防滥用说明](docs/abuse-protection.md)。

给已上线的环境更新时，按 [上线清单](docs/release-checklist.md) 的顺序做。首次部署时，依次右键 `auth`、`household`、`dinner`、`kitchen`、`reminders`、`recommendations` 云函数目录，选择“上传并部署：云端安装依赖”。`kitchen` 云函数包含 `config.json`，用于声明 `ocr.printedText` 云调用权限；`reminders` 的 `config.json` 会声明订阅消息云调用权限并创建每 10 分钟触发一次的定时器。使用“扫小票入库”前，需要确认当前云环境已支持 OCR 云调用。小票图片会先在客户端压缩，云函数只接受 2MB 以内的 JPG/PNG，并在识别后尽力删除临时云文件。真实小票 OCR 会记录到当前用户的 `users` 文档里，默认每人每天最多识别 30 次，另有每家和全部用户的上限。调试解析规则时，可以在云函数测试里调用 `kitchen` 的 `scanReceipt`，直接传 `{ "action": "scanReceipt", "lines": ["生菜 400g", "鸡腿肉 260克", "2x 鸡蛋", "大米 1袋", "青椒 半斤"] }`，这种文本调试不会调用 OCR，也不会消耗每日额度。启用订单或管理后台时，再部署 `orders`、`admin`。

小票和菜谱图片必须先调用 `kitchen/createUploadPath`，头像必须先调用 `auth/createUploadPath`，领取绑定当前用户的上传凭证；云函数会在保存前复核凭证、文件大小和图片格式。重新生成家庭邀请时，新的邀请会使该家庭此前的邀请链接失效。

建议在云数据库为以下查询创建复合索引：`household_members(householdId, status)`、`custom_recipes(householdId, updatedAt desc)`、`operation_logs(householdId, createdAt desc)`、`cooking_history(householdId, createdAt desc)`、`family_activities(householdId, createdAt desc)`、`meal_wishes(householdId, targetDate, recipeId)`、`kitchen_expenses(householdId, _id, dateKey)`、`kitchen_expenses(householdId, type, dateKey desc, _id desc)`、`dinner_tables(householdId, status, date)`、`dinner_tables(tokens)`、`dinner_votes(tableId)`。所有新增集合继续保持“仅管理端可读写”，小程序端不直接访问。

## 菜单提醒

用户点“就吃这些”时，手机会顺便把后面三天的菜配好存到云端，并请用户允许一次提醒。第二天到点（默认 16:00）把菜名发给他，点开看到的就是同一桌。

- 微信一次性订阅：允许一次只能发一条。每天最多问一次，存够三次就不再问，拒绝后一周内不再问。
- 当天的菜已经定好就不发，次数留着。没再打开的人最多连收三天，之后不再打扰。
- 用户可以在“我的 → 提醒”里改时间或关掉。
- 定时器每 10 分钟扫描一次。发送失败会重试，超过设定时间两小时就放弃当天的提醒。

**模板没配置好之前，这个功能不会出现，也不影响其他功能。** 开通步骤：

1. 在微信公众平台的“订阅消息”里选一个**一次性订阅**模板。至少要有一个能放菜名的“事物”字段（`thing`，最多 20 个字）。
2. 在云开发控制台的 `app_settings` 集合新增文档，文档 ID 为 `dinner_reminder_template`。`fields` 要写全模板里的每个字段，少一个微信就会拒绝发送：

```json
{
  "templateId": "你的模板 ID",
  "fields": {
    "thing1": "{menu}",
    "time2": "{date} 18:00",
    "thing3": "点开看做法和买菜清单"
  }
}
```

`{menu}` 会换成菜名，`{date}` 会换成当天日期，其他文字原样发送。字段名（如 `thing1`）以模板详情里的为准。

3. 重新部署 `dinner` 和 `reminders`，并把 `reminders` 的超时时间调到 20 秒以上。首次启用还要右键 `reminders` 上传触发器。

用体验版测试时，可在文档里加上 `"miniprogramState": "trial"`，正式发布后去掉。

## 忌口

在“我的 → 推荐偏好”里设置。家里任何一个人设了，全家的菜单、家人点菜的候选菜和菜单提醒都会避开；页面会显示一共避开多少道、还能配多少道。

- 按食材的实际含义匹配：选“辣椒”会避开香辣酱、豆瓣酱、小米辣；写“猪肉”会避开五花肉、排骨；写“海鲜”会避开所有水产和蚝油。规则在 `utils/diet-rules.js`，拿不准时宁可多避开。
- 葱、姜、蒜、香菜只是配料时照样配菜，菜名下和做法里会提示别放，买菜清单里也不再列出。菜名里就有它（如蒜蓉虾），或每人用量超过 30 克时，仍然整道避开。写成“蒜过敏”则一律整道避开。
- 新加的忌口会马上换掉今晚没定的菜和后几天已经配好的菜。已经定好或发给家人的菜单不会自动改，会在菜名下面标出“有人忌口”。
- 匹配只看菜谱里写的食材，看不出调料成分和加工时的交叉接触，**不能当作过敏防护**。
- 其他成员只能看到忌口的食材，看不到是谁设的。

## 自动学口味

不需要用户做任何设置，按家庭学习最近 60 天的记录：

- 点“换一道”换掉的菜，一周内很少再出现；反复换掉的会越来越少。
- 多次换掉含同一种主料的菜，含这种主料的菜都会减少。
- 点“就吃这些”定下的菜，以后会多出现一些，但不会天天重复。
- 换一次只算一点提示，不会让菜消失。“换一桌”和“今晚不做”不算不喜欢。

规则在 `utils/dinner-planner.js` 的 `learnTaste` 和 `tasteWeight`。

## 食用提醒模板配置

项目已内置“保质期到期提醒”（模板编号 7153）的字段配置，位于 `cloudfunctions/reminders/template-config.js`。重新部署 `reminders` 云函数后即可使用，不强制创建 `app_settings/reminder_template`：

```json
{
  "templateId": "QbvGhacz1XN1R0qeeFe88ZexDRIltQGblvob1ucjZlg",
  "countKey": "number7",
  "dateKey": "date2",
  "nameKey": "thing1",
  "oneTime": true,
  "miniprogramState": "formal"
}
```

发送时，“商品数量”填写本次聚合后的提醒食材种数，“到期日期”填写其中最近的明确保质期，“物品名称”最多展示前三种食材；已选择继续保留的物品不会发送。若不同云环境需要切换模板或把 `miniprogramState` 改为 `developer` / `trial`，可在 `app_settings` 集合新增文档 ID `reminder_template`，只填写需要覆盖的字段。

`oneTime: true` 表示按微信一次性订阅处理，每成功发送一次会消耗一次可用提醒；若账号获得长期订阅模板，可设为 `false`。用户必须在“我的 → 提醒”页主动点击授权，服务端不能代替用户申请订阅。定时器每 10 分钟扫描一次，因此消息可能比用户设置的分钟晚 0～9 分钟；同一成员、同一家庭、同一天最多发送一条，没有临期食材则不发送。

## 家庭与个性化验收

1. 用账号 A 首次进入，确认自动得到个人家庭且旧库存仍在；生成邀请并分享给账号 B。
2. 账号 B 加入后，两端修改不同库存行，重新进入页面确认增量合并且家庭活动有记录。
3. 账号 B 退出，确认回到新的个人厨房；账号 A 的家庭库存不被带走。
4. 在菜谱详情收藏、喜欢或减少推荐，再进入“我的 → 推荐偏好”设置忌口和做饭时长，确认今晚菜单不再配到这些菜。
5. 账号 A 在今晚菜单点“发给家人选”，发到有账号 C 的聊天；账号 C 打开后不加入家庭就能点菜，回到账号 A 下拉刷新，能看到谁想吃什么。
6. 账号 A 点“按大家选的来”，再点“就吃这些”，确认清单页出现食材、调料折叠在“家里应该有”；账号 C 重新打开链接看到已定的菜。
7. 账号 A 在菜谱里点“想吃”，账号 B 重新进入今晚菜单后应能看到。
8. 第二天打开，确认换了新的一桌，昨天的链接提示已经吃过。
9. 配置好菜单提醒模板后，点“就吃这些”并允许提醒，确认第二天到点收到消息，点开后的菜和消息里一致。
10. 账号 B 在“推荐偏好”里设一样忌口（如鸡蛋），账号 A 在今晚菜单下拉刷新，确认没定的菜里不再有这种食材；已定的菜会标出“有人忌口”。再设“葱”，确认红烧肉这类菜还会配到，菜名下提示“别放葱”，买菜清单里没有葱。

## 看有没有人真的在用

在微信开发者工具里用管理员账号（OpenID 已加入 `admins` 集合且 `enabled: true`）登录，在控制台执行：

```js
wx.cloud.callFunction({ name: 'dinner', data: { action: 'stats' } }).then((res) => console.log(res.result.data))
```

返回最近四周的数据：`activeHouseholds` 是当周分享或定过菜的家庭数，`nightsPerHousehold` 是这些家庭平均每周定了几晚的菜，`householdsWith3Nights` 是一周定菜三晚以上的家庭数，`returningHouseholds` 是上一周也用过的家庭数，`remindersSent` 和 `remindersFollowed` 是发出的菜单提醒数和收到后当天定了菜的次数，`guestsPerShare` 是平均每次分享带来几个外部家人点菜，`guestsWhoMadeOwnTable` 是点过菜的人里后来自己开桌的人数。只打开看看、没有分享也没有定菜的家庭不会计入。

## 自动测试

```bash
node --test tests/*.test.js
```

需要 Node.js 22，不用安装依赖。测试会用内存数据库运行真实的云函数，并模拟多台手机走完配菜、分享、点菜、定菜和买菜流程；真机上的分享卡片和昵称填写仍需手动验收。

“扫小票入库”入口统一放在“我的 → 食材库存”页面，复用同一套识别、确认和批量入库流程。调味品不会成为可入库候选；确认入库按当天批次跳过重复食材，不会与更早日期的同种食材合并，也不修改采购清单。

小票图片仅作为 OCR 临时输入使用：客户端上传后由 `kitchen/scanReceipt` 下载识别，云函数会在 `finally` 中删除临时云文件，客户端也会在调用结束后兜底删除同一个文件；食材管理只保存用户确认后的轻量记录，不保存小票图片。

小票入库验收时，先重新上传并部署 `kitchen` 云函数，再用云函数测试 payload 确认文本解析能返回非调味品候选项；随后在开发者工具或真机里拍一张真实小票，确认能看到候选食材、OCR 行数、今日识别次数，并在确认入库后看到食材新增、采购清单保持不变。

如果小票里出现件数、重量或包装单位，解析器会尽量提取数量与单位；确认页允许用户修正名称、数量、单位、分类和存放方式，确认后将数量写入对应的当天入库批次。

## 登录与权限

- 小程序启动后通过 `wx.login` 刷新微信登录态，再由 `auth` 云函数使用可信的 `OPENID` 建立账号。
- 昵称与头像必须由用户在“我的”页面主动填写；头像上传至云存储，用户档案只保存云文件 ID。
- `user` 角色可管理自己的厨房数据和订单；`admin` 角色额外具备菜谱与订单管理权限。
- 角色、账号状态和权限仅由云函数返回，客户端不能提交或修改这些字段。
- `kitchen`、`orders`、`admin` 云函数均在服务端再次校验权限；客户端守卫只用于及时反馈，不作为安全边界。

## 本地运行

1. 用微信开发者工具导入本目录。
2. 执行“本地配置”章节中的命令，并确认开发者工具使用 `.env` 中的云环境。
3. 创建“数据库集合”章节列出的集合，将权限设为“仅管理端可读写”，并将 `database/recipes.import.json` 导入 `recipes` 集合。
4. 部署 `auth`、`household`、`dinner`、`kitchen`、`reminders`、`recommendations` 云函数，再配置提醒模板文档和复合索引。
5. 重新编译，进入“我的”页面查看云端同步状态，并在“菜谱”页面确认已加载云端菜谱。

上传代码前，`project.config.json` 会从小程序主包排除生成脚本、菜谱导入文件、未引用的品牌图标源文件和本说明文档；这些文件仍保留在本地，不影响云函数部署与后续维护。使用“保存到手机相册”前，还需在微信公众平台的用户隐私保护指引中如实声明相册写入用途。

旧的 `utils/api.js` 和 `utils/config.js` 仅作为原 NestJS 接口的迁移参考，当前页面不再依赖 HTTP API。
