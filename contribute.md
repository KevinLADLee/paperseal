# 为纸印 Paperseal 贡献代码

首次参与可以先在本机打开一份示例 PDF，跑通盖章和导出流程。[返回项目首页](README.md)

## 在 Ubuntu 上运行

Ubuntu 以 22.04 x86-64 为构建基线。准备稳定版 Rust 和 Python 3，然后在仓库根目录运行下列命令。

```sh
sudo apt update
sudo apt install build-essential pkg-config libssl-dev libgtk-3-dev libwebkit2gtk-4.1-dev libayatana-appindicator3-dev librsvg2-dev
python3 tools/prepare.py
cargo run --locked -p pdf-seal
```

`prepare.py` 首次下载固定版本的 PDF.js 并校验 SHA-512，之后复用缓存。修改 `ui/` 后重新运行该脚本。

## 开发与测试网页版

按[自部署网页版](README.md#自部署网页版)安装 Rust 的 wasm32 目标和对应版本的 wasm-bindgen。网页构建时，`web/ui/` 覆盖 `ui/` 中的桌面入口、样式和平台适配。两端共用 `ui/dialogs.html` 和编辑逻辑。网页入口 `web/ui/workspace.js` 负责窄屏面板、缩放按钮、示例和印章状态。PDF.js、字体资源和 Rust WebAssembly 都从当前站点加载。新增功能时不要使用远程 CDN、统计脚本或上传接口。

在装有 Chrome 和 Node.js 的环境中运行以下命令。测试会启动只绑定回环地址的临时 HTTP 服务，按 GitHub Pages 的 `/paperseal/` 子路径加载网页。测试只使用合成文件，检查实际下载的 PDF、触摸拖动和翻页、撤销与重做、图库保存与删除，并拒绝静态文件清单以外的请求。

```sh
export PAPERSEAL_QA_DIR="$PWD/qa-output/fixtures"
cargo test --locked -p seal-core
python3 tools/prepare.py --web
npm install --prefix .local-tools/browser-test --no-audit --no-fund playwright-core@1.56.1
NODE_PATH="$PWD/.local-tools/browser-test/node_modules" PAPERSEAL_BROWSER=chrome node web/tests/browser.cjs
```

网页的[配色变量](web/ui/themes.css)取自 [tweakcn 浅色主题](https://github.com/jnsahaj/tweakcn/blob/a3b47b37cba97dd637de517aab52c45ec0f83456/utils/theme-presets.ts)和 [shadcn/ui 色板](https://github.com/shadcn-ui/ui/blob/4101ec98af37e2d812f859e3f540bceafbbc5200/apps/v4/registry/themes.ts)。更新配色后，按自部署说明启动本机预览，在另一个终端检查窄屏、禁用本地存储、刷新恢复和切换主题时的文档与印章位置。

```sh
NODE_PATH="$PWD/.local-tools/browser-test/node_modules" PAPERSEAL_BROWSER=chrome node web/tests/themes.cjs http://127.0.0.1:4173/
```

## 测试与 Debian 打包

用下列命令测试盖章布局及 PDF 导出，并生成本机的 Debian 安装包。

```sh
cargo test --locked -p seal-core
cargo build --locked --release -p pdf-seal
bash tools/package-deb.sh
```

## 在 Windows 上构建

Windows 使用稳定版 Rust 的 MSVC 工具链、Visual Studio C++ Build Tools、Windows SDK、Python 3 和 WebView2。在仓库根目录运行以下命令，默认产物为 `target/release/pdf-seal.exe`。

```powershell
python tools/prepare.py
cargo build --locked --release -p pdf-seal
```

## 代码结构

[布局模块](core/src/layout.rs) 计算预览和导出共用的印章位置与骑缝分组。[导出模块](core/src/export/mod.rs) 负责读取源 PDF、选择叠加或整页图像模式，以及保存时的密码处理。两种模式的页面写入分别位于 [overlay.rs](core/src/export/overlay.rs) 和 [raster.rs](core/src/export/raster.rs)。

[desktop/](desktop/) 负责 Tauri 窗口和本地文件操作，[ui/](ui/) 提供 PDF.js 预览与印章交互。[导出测试](core/tests/export.rs) 覆盖分组交接页、页面旋转与裁剪、透明印章、加密和整页图像输出。

前端从 [app.js](ui/app.js) 绑定事件并恢复上次选择的印章。排查交互时可从对应入口开始：

| 操作 | 从哪里看 |
| --- | --- |
| 选择或拖入 PDF、输入密码、确认未保存修改、导出副本 | [document-actions.js](ui/document-actions.js) 接收窗口事件并调用 Tauri 文件命令。 |
| 翻页、缩放、预览叠印 | [preview.js](ui/preview.js) 管理画布和渲染任务；快速翻页时会取消旧任务。 |
| 登记、选择和复用图片 | [image-library-ui.js](ui/image-library-ui.js) 处理选择和登记，[library.js](ui/library.js) 负责 IndexedDB。 |
| 放置、拖动、连续签章和撤销 | [placement.js](ui/placement.js) 处理指针与快捷键，[mark-editor.js](ui/mark-editor.js) 通过 `change` 调用 Rust 的 `plan` 并更新布局与历史记录。 |

当前文档、页码、印章与选中项由 [editor-state.js](ui/editor-state.js) 共享。[controls.js](ui/controls.js) 根据这些状态刷新控件；`work` 在操作进行时拦住重复触发，并在结束后恢复控件。

## 使用 GitNexus 分析改动

以下命令在仓库根目录运行，使用 GitNexus 1.6.12。准备带 npm 的 Node.js 22.18 或更高的 22.x 版本，也可以使用 Node.js 24.11 或更高版本。首次运行时，`npx` 会下载工具。Windows 和 WSL 共用同一个工作目录时，选择一侧建立和查询索引。

```sh
npx --yes gitnexus@1.6.12 analyze --index-only
npx --yes gitnexus@1.6.12 status
```

索引位于本地的 `.gitnexus/`，已加入 Git 忽略列表。切换分支、拉取更新或修改源码后，可用 `status` 查看索引状态，再用同一条 `analyze` 命令刷新。

例如，要改 PDF 导出，先找出谁调用了 `export_copy`，再查看修改布局函数 `layout` 会影响哪些调用方和测试：

```sh
npx --yes gitnexus@1.6.12 context export_copy --file core/src/export/mod.rs
npx --yes gitnexus@1.6.12 impact layout --file core/src/layout.rs --include-tests
```

提交前按差异范围检查影响。开发中用 `all` 查看工作区，暂存后用 `staged` 核对本次提交：

```sh
npx --yes gitnexus@1.6.12 detect-changes --scope all
npx --yes gitnexus@1.6.12 detect-changes --scope staged
```

遇到全文索引扩展（FTS）下载失败时，用 `rg` 按文本查找入口，已知符号仍可使用 `context` 和 `impact`。例如，追踪打开 PDF 时，可运行 `rg -n open_pdf ui desktop/src`，再对照前端调用和 Rust 命令。扩展恢复后可运行 `npx --yes gitnexus@1.6.12 analyze --index-only --repair-fts` 修复全文索引。

支持 MCP 的编辑器也可以通过标准输入输出连接同一索引，启动命令为 `npx --yes gitnexus@1.6.12 mcp`。若已索引多个项目，先用 `list_repos` 确认仓库名称，再在查询中指定 `repo`。[GitNexus 官方文档](https://github.com/abhigyanpatwari/GitNexus)

## 提交改动

提交拉取请求时，请说明改了什么、如何验证。涉及印章位置或骑缝分组时，注明样稿页数、所选页边和预期盖章位置，方便其他人复查。
