# AI 菜谱封面生成与发布

这套流水线处理 `database/recipes.import.json` 中的公开菜谱。112 道菜都已有专属封面：最早的 50 张由这套流水线生成，后加的 50 张用 Google Flow 手动生成，在 `manifest.json` 里标为 `promptVersion: "flow-manual"`；12 道轻食标为 `bright-home-kitchen-light-v1`，右上角的抹布已经修掉。再加新菜时，先在 `scripts/recipe-cover-catalog.mjs` 写好视觉描述。家庭成员上传的菜谱图片仍然优先，原来的 12 张分类封面继续作为最后兜底。

## 1. 准备环境

API Key 只放在当前 PowerShell 会话，不要写进仓库、JSONL 或 `.env`：

```powershell
$env:OPENAI_API_KEY = '在本机填写你的 OpenAI API Key'
```

流水线会优先使用 Codex 随附的 Python。首次运行如果提示缺少依赖，可执行：

```powershell
$python = "$env:USERPROFILE\.cache\codex-runtimes\codex-primary-runtime\dependencies\python\python.exe"
& $python -m pip install openai pillow
```

检查环境，不会调用付费接口：

```powershell
node scripts/recipe-cover-pipeline.mjs doctor
```

## 2. 生成 6 张样片

先生成任务清单并离线检查最终 API 请求：

```powershell
node scripts/recipe-cover-pipeline.mjs prepare
node scripts/recipe-cover-pipeline.mjs generate pilot --dry-run
```

确认后生成 6 张中清样片：

```powershell
node scripts/recipe-cover-pipeline.mjs generate pilot
```

样片和联系表分别输出到：

- `output/imagegen/recipe-covers-v2/source/`
- `output/imagegen/recipe-covers-v2/release-preview/`
- `output/imagegen/recipe-covers-v2/contact-sheet.jpg`

按菜品准确性、统一桌面、统一光线、统一器皿材质检查联系表。针对单道菜返工时必须显式写菜谱 ID，避免误覆盖整批：

```powershell
node scripts/recipe-cover-pipeline.mjs generate tomato-egg --force
```

网络或限流错误由官方 CLI 最多重试 3 次；内容返工由上述命令人工触发，不会自动消耗额度。

## 3. 生成剩余图片并发布文件

```powershell
node scripts/recipe-cover-pipeline.mjs generate <菜谱ID,菜谱ID>
node scripts/recipe-cover-pipeline.mjs publish
node scripts/recipe-cover-pipeline.mjs verify
```

`generate remaining` 会生成本机没有源图的所有菜，包括已发布过的；只补新菜时请写明菜谱 ID，`verify` 会列出还没有专属封面的菜。已发布的封面会原样保留，不需要重新提供源图。

`publish` 只有在每道菜都有封面时才会向 `cloudfunctions/admin/recipe-covers-v2/` 写入发布版。发布版固定为 720×480 WebP，单张不得超过 150 KB，并生成带 SHA-256 的 `manifest.json`。

## 4. 上传云存储并切换数据库

和其他改动一起上线时，按 [上线清单](release-checklist.md) 的顺序做；只更新封面时用下面的步骤。

1. 重新上传并部署 `admin` 云函数，确保生成的 `recipe-covers-v2` 目录被包含。
2. 在云开发控制台打开 `admin` 云函数的“详情 → 高级设置”，将超时时间从默认 3 秒调整为 300 秒。上传和验证全部图片无法在默认时限内完成。
3. 以管理员身份调用：

```js
wx.cloud.callFunction({
  name: 'admin',
  data: { action: 'seedRecipeCoversV2' },
})
```

首次执行时，云函数会自动创建用于保存发布快照和回滚信息的 `recipe_cover_runs` 集合；无需提前在控制台手工创建。

云函数会先校验本地哈希，再以 5 路并发上传全部图片，验证云文件可访问后才更新 `recipes.imageFileId`。任何阶段失败都会恢复更新前的封面映射并清理未启用文件。成功返回的 `runId` 用于回滚：

如果调用曾因超时中断，可以在调高超时时间后直接重试。所有图片都使用固定的 `recipe-covers/v2/{recipeId}.webp` 路径，同路径上传会覆盖写，不会产生重复文件；超时前创建的 `status: "uploading"` 历史记录可以保留用于排查。

```js
wx.cloud.callFunction({
  name: 'admin',
  data: { action: 'rollbackRecipeCoversV2', runId: 'seed 返回的 runId' },
})
```

回滚只允许对状态为 `active` 的发布执行一次。
