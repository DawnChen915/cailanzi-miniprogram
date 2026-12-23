# 待办

## 给 50 道新菜生成专属封面（暂缓）

- **现状**：后加的 25 道汤和 25 道素菜（`sortOrder` 51–100）没有专属照片，用的是分类封面。25 道新汤显示同一张图，部分素菜的配图和菜对不上，例如豆角炖土豆配的是土豆丝。
- **影响**：家人是看图点菜的，建议在找家庭试用之前补上。
- **已经准备好的**：每道菜的画面描述在 `scripts/recipe-cover-catalog.mjs`，步骤见 [recipe-cover-generation.md](recipe-cover-generation.md)。原有 50 张封面会原样保留。
- **还需要**：OpenAI API Key，生成费用由 Key 的所有者承担。Key 只放在本机环境变量里，不要提交到仓库。
- **完成标准**：`node scripts/recipe-cover-pipeline.mjs verify` 不再列出缺少专属封面的菜；部署 `admin` 后执行 `seedRecipeCoversV2`，新菜在首页、菜谱页和家人点菜页都显示自己的照片。
