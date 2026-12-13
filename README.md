# ChatGPT Voyager

**面向 ChatGPT 网页端的浏览器扩展，主要提供三个功能：问题导航、对话导出、公式复制。**

在长对话中快速找到之前的问题，将需要的问答保存下来，把回答中的数学公式复制到 Word、WPS 或 Markdown 中继续使用。

适用于 Chrome、Edge 等 Chromium 浏览器，目前仅支持 [chatgpt.com](https://chatgpt.com/) 网页端。

![ChatGPT Voyager 宣传图](assets/chatgpt-voyager-hero.png)

## 主要功能

| 核心功能 | 可以做什么 | 使用入口 |
| --- | --- | --- |
| **问题导航** | 按关键词搜索用户问题，自动/深度采集历史条目，点击精准跳转并高亮 | 页面右侧 Voyager 菜单 → 目录 |
| **对话导出** | 选择需要的用户提问和 ChatGPT 回答，复制或下载 Markdown，也可导出 PDF、PNG | Voyager 面板 → 导出 → 对话 |
| **公式复制** | 将公式复制为 Word UnicodeMath、WPS LaTeX 或 Markdown LaTeX | 悬停公式或选中公式文本 → 复制公式 |

另外提供本地会话文件夹、提示词库和基础设置，作为辅助整理工具。

## 当前版本：v0.5

2026 年 12 月 13 日发布。可从 [v0.5 发布页](https://github.com/121209/chatgpt-voyager/releases/tag/v0.5)下载，或直接下载 [chatgpt-voyager-v0.5.zip](https://github.com/121209/chatgpt-voyager/releases/download/v0.5/chatgpt-voyager-v0.5.zip)。本版本对核心性能、跨对话加载、长对话深度采集与远距离跳转、目录精简及导出交互进行了全面重构与打磨。

### 本次修复与改进

| 此前的问题 | 当前处理 |
| --- | --- |
| 切换历史对话时先闪烁显示上一个对话的问题，加载缓慢 | 接入 0ms SPA 路由监听（兼容 `?src=history_search`）与旧 DOM 隔离守卫，阻断跨对话污染；新增 `<1ms` 同步缓存水合与采集完成自愈覆盖 |
| 超长对话深度采集耗时长、远距离点击跳转卡死或白屏 | 自适应大步长 + 事件唤醒采集（60 问采集 `43.4s → ~0.4s`）；重构 O(1) 直查、错窗即时早退、密度/割线收敛与保底逐段扫描，配合 `ResizeObserver` 同帧防漂移锁定 |
| 点击目录项时面板卡住等待、与后台自动采集争抢滚动 | 点击条目立即收起面板并抢占取消后台采集，支持手动滚动即时让权 |
| 目录面板顶部状态区与条目下方“一句话概览”冗余杂乱 | 精简为单行计数与“深度采集 / 暂停”按钮，移除每条问题下方的概览文案，过滤官方导航误收的“对话”按钮 |
| 导出“对话”模式下的消息复选框不可见 | 显式修复复选框样式以抵御 ChatGPT 页面 Tailwind `appearance: none` 重置 |
| 公式复制菜单冗余、热路径重排与 MathML 安全风险 | 移除无用的“原始 LaTeX”（保留 Word UnicodeMath、WPS LaTeX、Markdown LaTeX），`pointermove` 节流并新增 MathML XSS 清理 |

发布前已通过 `npm run build`（架构门禁 24 文件、12 项单元与边界测试、6 项静态防回归、构建 `dist/`）、8 个公开无头 Chrome 浏览器夹具场景（0 未捕获异常）以及虚拟化采集/严重漂移远跳性能基准（`400 ms` / `57 ms`）。**重新加载扩展后的真实 ChatGPT 页面完整人工验收，以及 Word/WPS 公式粘贴验收仍为 PENDING**。详细记录见 [REGRESSION_LOG.md](REGRESSION_LOG.md)。

## 安装

### 首次安装

1. 下载上面的 `chatgpt-voyager-v0.5.zip`，解压到一个固定文件夹。普通使用无需安装 Node.js 或运行构建命令。
2. 打开 Chrome 的 `chrome://extensions/` 或 Edge 的 `edge://extensions/`，开启“开发者模式”。
3. 点击“加载已解压的扩展程序”，选择包含 `manifest.json` 的目录（不是 ZIP 文件）。
4. 确认扩展已启用，打开或刷新 [ChatGPT](https://chatgpt.com/) 中已有问答的对话页，在页面右侧寻找 Voyager 菜单入口。

**安装后必须刷新已经打开的 ChatGPT 页面。** 更新源码或替换扩展文件后，也需要先在扩展管理页点击“重新加载”，再刷新 ChatGPT 页面。

### 从旧版更新

1. 下载并解压 v0.5 安装包，将新版本扩展文件更新到原来加载的文件夹。
2. 在扩展管理页点击该扩展的“重新加载”，确认详情中的版本为 **0.5.0**。
3. 回到 ChatGPT 对话页刷新，再打开 Voyager 目录和导出面板。

如果改用新的文件夹安装，请先禁用旧版，再加载新目录，避免两个版本同时运行。文件夹和提示词保存在原扩展的浏览器本地存储中，不会通过 GitHub 安装包自动同步。

开发者也可直接加载克隆或解压后的源码根目录；需要生成 `dist/` 时，见下方“开发与检查”。

## 使用

### 1. 问题导航

点击或悬停右侧官方问题导航附近的 Voyager 菜单入口，打开“目录”。输入关键词筛选问题，点击条目跳转；拖动面板边缘或四角可调整尺寸。右侧问题横线及其跳转由 ChatGPT 官方导航提供。

目录会在进入对话与滚动浏览时实时记录问题，已访问过的对话通过本地同步缓存秒开，并支持自动或手动补充长历史对话条目；相同文本的不同提问分别保留。可使用顶部单行工具栏中的“深度采集”与“暂停 / 继续”按钮控制采集（采集过程中可随时取消，点击条目跳转也会自动让权）。

### 2. 对话导出

打开“导出”标签页，**需要同时导出提问和回答时，先切换到“对话”模式**，勾选条目，再点击导出按钮。可用“全选”或“清空”调整范围。

| 模式 | 导出范围 | 可用格式 |
| --- | --- | --- |
| 问题（默认） | 目录中已记录的问题清单，不包含 ChatGPT 回答 | Markdown、PDF、PNG |
| 对话 | 当前页面已加载的用户和助手消息，不包含尚未加载的历史回复 | Markdown、PDF、PNG |

两种模式均可复制 Markdown 或下载 `.md`；“导出 PDF”打开打印预览，选择保存为 PDF；“导出图片”生成并下载 PNG。对话 PDF 会尽量保留代码块和公式结构，PNG 需要当前活动标签页的截图权限，导出时请保持 ChatGPT 标签页处于活动状态，内容过长时请分批导出。

**已记录的问题数量不代表已加载的回答数量。** 深度采集用于补充问题索引，不保证保留所有历史回答；导出问答前，请先加载需要的历史段落，再在“对话”模式中核对消息数量和正文、勾选所需内容。

### 3. 公式复制

悬停公式或选中公式文本，打开“复制公式”工具条并选择格式：

| 格式 | 用法 |
| --- | --- |
| Word UnicodeMath（推荐） | 在 Word 中按 `Alt+=` 打开公式编辑器后粘贴 |
| WPS LaTeX | 在 WPS 的 LaTeX 公式输入中粘贴 |
| Markdown LaTeX | 复制带行内或块级分隔符的 LaTeX |

### 辅助功能：文件夹与提示词

点击浏览器工具栏中的插件图标，可新建、删除文件夹，将当前会话链接保存到文件夹，并调整基础设置。点击其中的 `Options` 可新增或删除提示词；提示词库目前仅提供本地管理，暂不支持页面内一键插入。文件夹、提示词和设置保存在当前浏览器本地。

## 安装后网页没有反应？

1. **检查网址和浏览器**：请在安装扩展的同一个 Chrome 或 Edge 中打开 `https://chatgpt.com/`，进入已有问答的对话页。
2. **检查版本和加载目录**：在扩展管理页确认 ChatGPT Voyager 已启用、版本为 **0.5.0**、没有报错，加载的是包含 `manifest.json` 的解压目录。旧版安装包不包含本次性能重构、跨对话隔离与跳转/导出修复。
3. **重新加载并刷新**：在扩展管理页点击“重新加载”，然后回到 ChatGPT 页面刷新；仅下载 ZIP 或打开插件弹窗不会完成页面内功能的加载。
4. **检查网站访问权限**：在扩展详情中确认允许访问 `chatgpt.com`，再到页面右侧寻找 Voyager 菜单；公式工具条在悬停公式或选中公式文本后出现。
5. **入口出现但内容缺失**：先确认当前对话已加载问答，再尝试滚动历史内容或“深度采集”。如果已有问答仍无法识别，可能是 ChatGPT 页面结构兼容性问题，请通过 [Issue](https://github.com/121209/chatgpt-voyager/issues) 提交浏览器版本、插件版本、复现步骤和截图。

## 当前限制

- ChatGPT 页面结构变化可能影响目录、跳转和公式识别。
- 长对话的已记录问题不等于完整对话正文；导出前请确认模式、识别数量和选择范围。
- 公式复制依赖页面保留的 LaTeX 或 MathML。缺少可靠源码时可能提示无法转换或回退为文本；复杂公式在 Word/WPS 中仍可能需要手动调整。

## 开发与检查

在源码仓库中运行（需要 Node.js 和 npm）：

```bash
npm run check                  # 回归日志、架构门禁、单元测试与静态回归检查
npm run build                  # 执行全部检查并生成 dist/
npm run check:browser-fixture  # 运行 8 个无头 Chrome 浏览器夹具场景
npm run bench                  # 运行核心热点性能基准
```

加载构建产物时，在扩展管理页选择 `dist/`。仅重新打包可运行 `npm run build:dist`。

人工验收记录检查为 `npm run check:stage0-acceptance`，它通过只表示记录及自动输出校验通过；完整验收状态见[阶段 0 验收说明](https://github.com/121209/chatgpt-voyager/blob/main/docs/STAGE0_ACCEPTANCE.md)。

开发前请阅读 [AGENTS.md](AGENTS.md)，修复记录写入 [REGRESSION_LOG.md](REGRESSION_LOG.md)。验收步骤见[人工测试清单](https://github.com/121209/chatgpt-voyager/blob/main/docs/MANUAL_TEST_CHECKLIST.md)，开发方向见[项目计划](https://github.com/121209/chatgpt-voyager/blob/main/docs/VOYAGER_PLAN.md)。

## 反馈与来源

遇到问题或有功能建议，请提交 [Issue](https://github.com/121209/chatgpt-voyager/issues)。报告问题时请附浏览器和插件版本、操作步骤、预期与实际结果，以及截图；导航问题请注明点击入口和对话大致轮数。

本项目是针对 ChatGPT 的独立实现，功能设计参考 [Nagi-ovo/gemini-voyager](https://github.com/Nagi-ovo/gemini-voyager)。来源说明见 [NOTICE.md](NOTICE.md)。
