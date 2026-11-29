# PaperSeal 开发约定

涉及多个函数、Tauri 命令或导出流程时，在仓库根目录使用 GitNexus 查看调用关系。首次使用和索引过期时的命令见[贡献指南](contribute.md#使用-gitnexus-分析改动)。

- 修改已有函数前，用 `context` 查看调用方和已有测试，用 `impact` 核对上游影响。同名符号用 `--file` 指定源码路径。
- 跨越 WebView 和 Rust 时，按命令名核对 `ui/` 中的 `invoke(...)`、`desktop/src/main.rs` 中的命令实现和 `generate_handler!` 注册。图谱可能漏掉按字符串分发的调用。
- 准备提交时，用 `detect-changes --scope staged` 检查暂存改动。修改盖章布局或 PDF 导出后，运行 `cargo test --locked -p seal-core`；修改桌面交互后，通过桌面窗口验证相关操作。
