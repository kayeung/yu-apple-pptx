# 宇苹果 · Yu Apple

**让你的判断，成为一套有节奏的演示。**

作者：**廷宇** · 版本：**0.3.0** · [MIT 许可](LICENSE)

宇苹果是一套面向 AI Agent 的演示稿制作技能。它把内容提炼、叙事、Apple 式克制视觉与可重复执行的制作流程放在一起，用于客户提案、观点演讲和业务介绍。

它适合这样的需求：有材料、有判断，但还没有形成适合当面讲述的页序与页面；希望每页有变化，同时保持整套的字体、颜色、密度与语气一致。

![宇苹果公开试跑样例](examples/preview.png)

## 能做什么

- 从材料中提炼每页的主张、证据与前后连接。
- 在黑场命题、图文、流程、数字、对照与信息整合之间安排节奏。
- 合并重复前提，让文字、图标和真实素材各自承担信息。
- 交付可修改的 HTML 源稿、单页 PNG、高清总览、16:9 PDF 和原生可编辑 PPTX。
- 检查缺失图片与明显溢出，辅助逐页视觉复核；支持局部更新预览。

已实现路线是 **HTML → PNG / 总览 / PDF / PPTX**。PPTX 由 `pptxgenjs` 生成真实 OOXML 文件：标题、正文、数据等文本框，纯色容器、圆角卡片等形状，以及不含圆弧 / 变换 / 裁切的 SVG 图形和常见 CSS 伪元素装饰，都是 PowerPoint / WPS 中可直接编辑的原生对象；渐变文字、渐变背景与渐变描边写入原生渐变，盒阴影近似映射。公开样例与模板导出后已无整块栅格图。无法原生表达的复杂图形才回退为高清图片。它不是把整页截图换扩展名。AI 模型、输入质量、素材和人的反馈仍会影响结果。

## 给第一次使用的伙伴

1. 下载并解压整个 `yu-apple` 文件夹。
2. 把文件夹交给你使用的 AI 编程助手，说：

   > 请阅读这个文件夹的 README 和 SKILL.md，帮我安装「宇苹果」。请保留整个文件夹里的参考规则、模板和脚本。

3. 安装完成后，用一份材料开始：

   > 用 $yu-apple 把这份材料做成 10 页客户提案。受众是业务负责人，保留我的核心判断。先给我一张命题页、一张图文页和一张复杂信息页确认风格，再推进整套。最后交付高清总览和 PDF。

不需要 GitHub 账号也能使用本地包。账号用于以后托管、维护和分享项目。

## Codex 本地安装

本包提供不依赖额外库的安装器。需要 Node.js 20.9 或更高版本。在解压后的文件夹执行：

```sh
node scripts/install.mjs
```

安装器默认使用 `$CODEX_HOME/skills`；未配置时使用 `~/.codex/skills`，安装目录名为 `yu-apple`。已有同名目录时会停止；明确使用 `--replace` 才会备份旧版后替换。也可通过 `--dest` 指定其他技能目录。

新开一轮对话，通过 `$yu-apple` 调用。其他支持 `SKILL.md` 的工具可使用相同规则，但其技能目录、自动发现和工具权限需要按各自环境配置，未宣称逐一验证。

## 制作工具准备

方法规则本身不要求运行本包脚本。要实际渲染、检查和导出，在技能文件夹中安装依赖与浏览器：

```sh
npm ci
npx playwright install chromium
```

Linux 系统可能还需要 Playwright 的系统依赖。安装报错时，请让你的 AI 助手按实际系统检查，不要假定所有机器都具备中文字体。

中文优先使用苹方，兼容微软雅黑与 Noto Sans CJK SC；英文使用系统无衬线字体。**字体不随包分发**，不同字体会改变断行，换设备后应重新检查布局。

## 第一次试跑

无需自己准备材料，可以先交给 AI：

> 用 $yu-apple 完成 examples/brief.md 的要求。源材料是虚构练习，不要补造市场数据。请直接完成整套并检查后输出。

[公开试跑源材料](examples/brief.md) · [演示稿源文件](examples/nearby-library.html) · [样例 PDF](examples/nearby-library.pdf) · [测试记录](docs/validation.md)

## 手动使用工具

先复制 `assets/template.html` 作为工作文件，再修改内容与构图。模板是一个可运行起点，不限定整套必须使用固定布局。

```sh
node scripts/deck.mjs check --input examples/nearby-library.html --out out/check
node scripts/deck.mjs render --input examples/nearby-library.html --out out/preview --tile-width 1920
node scripts/deck.mjs render --input examples/nearby-library.html --out out/4k --scale 2
node scripts/deck.mjs pdf --input examples/nearby-library.html --out out/final
node scripts/deck.mjs pptx --input examples/nearby-library.html --out out/pptx
# 放映机缺少导出所用字体时，映射为放映机上可用且风格接近的字体
node scripts/deck.mjs pptx --input examples/nearby-library.html --out out/pptx --font-map "PingFang SC=Noto Sans SC,Helvetica Neue=Arial"

# PPTX 验收：文本完整性、办公软件真实渲染、与 HTML 渲染的逐页像素差异
node scripts/verify-pptx.mjs --input examples/nearby-library.html --pptx out/pptx/deck.pptx
powershell -ExecutionPolicy Bypass -File scripts/render-office.ps1 -Pptx out/pptx/deck.pptx -OutDir out/office
node scripts/deck.mjs render --input examples/nearby-library.html --out out/ref
node scripts/visual-diff.mjs --reference out/ref/pages --compare out/office
```

单页更新可追加 `--pages 2,5`。工具会检查缓存是否仍对应当前材料，避免把不同版本的页面混在同一张总览里。具体参数、页面约定与 PDF 再渲染方法见 [工具说明](references/tooling.md)。

4K 单页为 3840×2160 像素。PDF 使用 16:9 的 4K 等效画布，保留可行的原生文字和矢量图形；为规避浏览器导出时的渐变边线，渐变文字局部使用高分辨率渲染。照片能呈现的细节取决于原始素材，不通过扩大画布虚构细节。

PPTX 使用标准 16:9 宽屏画布（13.333×7.5 英寸），按 1 逻辑像素 = 0.5 磅换算位置与字号。文本按浏览器中的视觉行固化，行距取实测值；渐变文字、渐变背景与 SVG 渐变描边写入原生 `gradFill`；盒阴影映射为原生外阴影。字体采用本机浏览器实际渲染的字体，`pptx-report.json` 的 `fonts` 字段列出所用字体与本机可用性，`nativeSvgShapes` / `nativePseudoShapes` / `rasterImages` 反映可编辑覆盖率；命令与转换细节见 [工具说明](references/tooling.md)。

## 已知限制

**PPTX 导出（v0.3.0）**

- **视觉行已固化**：换行按浏览器渲染结果写入显式换行，文本框不自动换行。版式稳定，但在 PowerPoint / WPS 中把某行改长后不会自动重排，需要手动换行或重新导出。
- **SVG 原生化有边界**：含圆弧（`A` 命令）、`transform`、`clipPath` / `mask` / `filter`、`use` / `image`、径向渐变的 SVG 会整体回退为高清图片，不可二次编辑；SVG 内文字在原生化的插图中是独立可编辑文本框。
- **伪元素装饰有边界**：仅 `::before` / `::after` 为绝对定位、尺寸确定、纯色或边框、仅旋转/平移时可转原生形状；其余情况（流式伪元素、渐变、缩放、复杂 transform）回退为元素截图。
- **字重只有两档**：OOXML 文本只有常规 / 粗体，`font-weight: 600` 会呈现为粗体，比浏览器里的 Semibold 更重；黑底大字页尤其明显。
- **阴影与渐变是近似**：盒阴影按首个外阴影映射（多层、内阴影忽略）；仅支持线性渐变，径向渐变取中间色。
- **字体跟随导出机器**：PPTX 采用本机浏览器实际渲染的字体。放映机缺少该字体时会被替换，用 `--font-map` 映射为放映机可用字体；映射后仍可能因字形差异产生版式偏差。
- 仅支持本地或内嵌图片；远程图片会记录为警告。
- 已在 WPS Office 12.1 中实际打开并逐页渲染验证；**Microsoft PowerPoint 未实测**（OOXML 由 pptxgenjs 生成，属标准结构）。交付前请在目标办公软件中打开复核。

**整套制作与交付**

- 字体不随包分发：中文优先苹方，回退微软雅黑 / Noto Sans CJK SC；换设备后断行可能变化，应重新检查布局。
- PDF 中渐变文字可能出现裁剪边线，需局部高分辨率渲染；最终 PDF 必须重渲染逐页目检，浏览器截图正常不代表打印导出正常。
- 照片细节取决于原始素材，扩大画布不会产生新细节；自动检查（溢出、缺图、画布偏移）辅助定位，不能替代人工目检。
- 验证环境：v0.1 于 macOS、v0.2 与 v0.3 于 Windows + WPS Office 12.1；未宣称所有 AI 产品、模型与操作系统逐一验证。
- 交付物不包含可编辑的原生图表对象；数据图表建议在办公软件中用原生图表重建，或以图片形式插入。

## 这套方法如何使用

入口在 [SKILL.md](SKILL.md)，详细判断放在 `references/`。可以替换字体、强调色、受众和语气；在保持几何与信息层级稳定的前提下，页面可以自由变化。

新项目的反馈应沉淀成可迁移的判断，例如“共用资源只说明一次”。不要把客户名、页码、预算和某个笑话变成所有项目的固定要求。

## 分享和发布

现阶段可直接把 ZIP 发给伙伴。[GitHub 发布说明](docs/github-publish.md) 提供注册后上传仓库的步骤；本包不包含任何远程账号、访问令牌或客户项目。

本项目由廷宇提出与校准创意、审美和方法标准，借助 AI 完成规则整理、工具实现及测试。采用 MIT 许可，欢迎使用、修改与再分发，请保留版权和许可声明。

本包中的公开样例为虚构项目；图形为代码绘制。依赖包保留各自许可，使用者后续加入的照片、商标和字体按其各自授权处理。完整说明见 [作者、样例与依赖](docs/attribution.md)。项目名称中的“苹果”表达审美取向，与 Apple Inc. 无隶属关系。
