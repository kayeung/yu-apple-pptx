# 制作工具

本包将判断方法与确定性制作分开：模型负责理解、提炼和页面设计；随包工具负责加载、检查、渲染和导出。安装与依赖说明见仓库根目录的 `README.md`。

## 页面合同

复制 `assets/template.html` 创建项目源文件，保留这些约定：

- 逻辑画布为 1920×1080；每页使用 `.slide`，置于 `.viewport` 内。
- 每页具有唯一的 `data-page` 标识。页数按实际内容决定，不写死 20 页。
- `window.yuDeck.show(index)` 显示从 0 起计的页面；`window.yuDeck.fit()` 适配窗口。
- `body.capture` 用于截图，隐藏导航并移除导航占位。
- 标题与正文使用原生 HTML；关系图和几何图形优先 SVG。
- 图片使用相对路径或嵌入资源，避免个人绝对路径。保留原始素材与来源记录。

不要将模板的演示内容当作用户的事实。替换内容时保留工具所需结构，具体布局可自由修改。

## 常用操作

在技能包目录中执行。具体选项以 `node scripts/deck.mjs --help` 为准。

```bash
node scripts/deck.mjs check --input path/to/deck.html --out path/to/output
node scripts/deck.mjs render --input path/to/deck.html --out path/to/output
node scripts/deck.mjs render --input path/to/deck.html --out path/to/output --pages 1,3 --scale 2
node scripts/deck.mjs pdf --input path/to/deck.html --out path/to/output
node scripts/deck.mjs pptx --input path/to/deck.html --out path/to/output [--font-map "PingFang SC=Noto Sans SC"]
node scripts/verify-pptx.mjs --input path/to/deck.html --pptx path/to/output/deck.pptx
```

- `check`：检查页面与资源，并生成报告。溢出等自动检测结果需要结合画面判断。
- `render`：渲染单页并生成总览。默认单页为 1920×1080；`--scale 2` 为 3840×2160。局部更新使用 `--pages`，全套最终总览需要完整页面缓存。
- `pdf`：导出 16:9 PDF，检查页数与页面尺寸；4K 画布对应 3840×2160 的 96 dpi 渲染尺寸。PDF 中原生文字与图形不受像素尺寸限制。
- `pptx`：导出原生可编辑 PPTX（`deck.pptx` + `pptx-report.json`）。文本、形状、可表达的 SVG 与渐变保持原生，少数复杂视觉回退为高清图片，详见下节。`--font-map` 仅对 `pptx` 有效。
- `verify-pptx.mjs`：逐页比对 HTML 可见文本与 PPTX 文本、校验页数与 16:9 尺寸、统计文本框 / 图片 / 自定义几何；任何文本缺失都以非零状态退出。

总览清晰度独立于单页导出；一张容纳很多页面的总览本来就应超过 4K。需要阅读小字时提高每个缩略页面的宽度，而非把已经模糊的总览再次放大。

## 导出注意事项

等字体与图片加载完成后再导出。打印样式必须显示所有页面、准确分页，并隐藏导航与总览界面；不能依赖浏览器当前只显示的活动页。

渐变文字可能在 PDF 中出现裁剪边缘细线。确认问题后，可将该处按高于最终目标的分辨率局部渲染，其他部分继续使用原生文字 / 矢量。局部图像清晰不代表源照片增加了真实细节。

最终 PDF 必须再渲染检查。HTML 截图正常并不能证明打印导出也正常。运行环境与字体变化后，至少复核命题页、复杂信息页和包含特殊效果的页面。

## PPTX 导出的可编辑边界

`pptx` 命令把每页拆解为文本框、形状与图片，写入标准 16:9 宽屏（13.333×7.5 英寸，页面尺寸 12192000×6858000 EMU），位置与字号按 1 逻辑像素 = 0.5 磅换算：

- **原生文本框**：标题、正文、数据、脚注以及 SVG 内的文字全部原生。按浏览器中的视觉行固化：行间写入显式换行、文本框不自动换行、行距取实测值，放映机不会重新断行。同一行内不同字号按行中心点归并；`inline-block` 编号和带水平外边距的行内短语拆成独立文本框以保留间距。
- **原生形状**：纯色背景、圆角卡片、统一边框转换为矩形 / 圆角矩形 / 椭圆；单侧边框线用细矩形表达；盒阴影映射为原生外阴影。
- **原生 SVG 几何**：不含圆弧（`A`）、`transform`、`clipPath` / `mask` / `filter`、`use` / `image`、径向渐变的 SVG，其路径与基本图形按 viewBox 缩放后转为自定义几何（`custGeom`），填充、描边、透明度、渐变填充与渐变描边保持原生；任一条件不满足时整个 SVG 回退为高清图片。
- **原生伪元素**：`::before` / `::after` 为绝对定位、尺寸确定、纯色或边框、仅旋转 / 平移时转原生形状（如人形符号、流程箭头）；其余回退为元素截图。
- **原生渐变**：文字渐变、背景线性渐变、SVG 线性渐变在导出后写入 `gradFill`，并校验写入数量；径向渐变取中间色。
- **字体**：采用本机浏览器实际渲染的字体（而不是字体栈首项），`pptx-report.json` 的 `fonts` 列出可用性；放映机缺少该字体时用 `--font-map "PingFang SC=Noto Sans SC,Helvetica Neue=Arial"` 映射。

仍存在的限制：字重只有常规 / 粗体两档；多层阴影与内阴影忽略；仅支持本地或内嵌图片；复杂布局非逐像素还原。交付前执行下一节的验收流程。

## PPTX 验收流水线

每次修改转换器或交付前，依次执行：

1. `node scripts/verify-pptx.mjs --input deck.html --pptx out/pptx/deck.pptx`：文本完整性 0 缺失、页数与尺寸正确，并查看文本框 / 图片 / 自定义几何数量（图片数即回退数量）。
2. `powershell -ExecutionPolicy Bypass -File scripts/render-office.ps1 -Pptx out/pptx/deck.pptx -OutDir out/office`：用 WPS（`Kwpp.Application`）或 PowerPoint（`-ProgId PowerPoint.Application`）真实打开并导出逐页 PNG。文件能在办公软件中正常打开本身就是一项验收。
3. `node scripts/deck.mjs render --input deck.html --out out/ref` 得到 HTML 基准页，再运行 `node scripts/visual-diff.mjs --reference out/ref/pages --compare out/office --out out/diff`：输出每页 MAE 与差异像素占比，`out/diff` 中红色越亮表示偏差越大。字体不一致会带来 3–5 的 MAE 基线，应重点关注非文字区域的差异与前后版本的变化，而不是绝对数值。
4. 逐页目检 `out/office`：渐变、阴影、图标、流程线、换行与间距。自动检查不能替代目检。

## 查看最终 PDF 的真实渲染

打开生成的 PDF，在 PDF 查看器中逐页检查；不要只检查浏览器截图。有 Poppler 的环境可生成逐页图像：

```sh
mkdir -p out/pdf-review
pdftoppm -r 96 -png out/final/deck.pdf out/pdf-review/page
```

本包的 PDF 页面在 96 dpi 下对应 3840×2160。随后检查全部页面：是否有空白、裁切、导航残留、字体替换、透明层或渐变边线。`pdftoppm` 属于可选的 Poppler 工具，不随 Node 依赖安装；没有它时可通过 PDF 查看器完成目检。渲染器的字体警告需要结合页面结果判断，不应仅凭日志宣布画面正常。
