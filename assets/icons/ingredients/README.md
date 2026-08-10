# 食材 SVG 图标

这套图标统一使用 `64×64` 画布、`3px` 深绿描边、圆角端点和透明背景。

新增或修改批量图标时，编辑 `scripts/generate-ingredient-icons.mjs`，然后在 `wechat-miniprogram` 目录执行：

```powershell
node scripts/generate-ingredient-icons.mjs
```

脚本会同步生成 SVG 文件、`utils/ingredient-icon-catalog.js` 中文名称映射和 `docs/ingredient-icons-preview.html` 预览页。最初的 12 枚手绘图标不会被脚本覆盖。
