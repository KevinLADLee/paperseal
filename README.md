![纸印 Paperseal · 离线 PDF 盖章工具](docs/images/paperseal-cover.png)

# 纸印 Paperseal

在手机、iPad 或电脑上给 PDF 盖章。支持普通章、跨页骑缝章和签字图片。文档和印章在当前设备处理，导出时生成新 PDF，保留原文件。

[打开网页版](https://kevinladlee.github.io/paperseal/) · [下载桌面版](https://github.com/KevinLADLee/paperseal/releases/latest) · [反馈问题](https://github.com/KevinLADLee/paperseal/issues)

## 在浏览器中盖章

打开[网页版纸印](https://kevinladlee.github.io/paperseal/)，点「试用示例文档」即可用三页示例协议和示例章试盖。换成自己的 PDF 时不会沿用示例章。

1. 点「选择 PDF 文件」，电脑上也可以直接把 PDF 拖进窗口。
2. 在「印章库」中导入 PNG 或 JPG，填写实物宽度，圆章填直径。建议先裁去多余空白。为控制移动设备的内存用量，网页会将长边超过 2048 像素的图片等比缩小后使用。
3. 轻点 PDF 放置普通章，按住印章拖动。可双指缩放查看细节。多页 PDF 默认加盖骑缝章，在「盖章设置」中可以关闭或更改参与页，在「更多设置」中可改页边和分组。
4. 检查每一页，点「导出 PDF」。如需整页图片或新密码，可先展开「导出设置」。

手机和较窄的平板上，印章库、设置和导出位于屏幕底部。电脑上可按 Ctrl+Z 撤销、Ctrl+Shift+Z 重做，Mac 使用 Command 键。

点右上角的调色板可以切换薄荷绿、雾蓝、黑白和松石绿。浏览器会在本机记住配色。切换时无需重新打开文件，PDF、印章和导出的颜色保持不变。

![浏览器版纸印在示例协议中放置普通章和骑缝章](docs/images/paperseal-web.png)

### 本地图库和隐私

PDF、印章、签字图片和密码不会上传。导入的图片默认只在当前标签页使用。登记印章时可勾选「保存到此浏览器，方便下次使用」，也可以在导入前选择保存后续图片。印章名称、图片和实物宽度会保存在当前站点的 IndexedDB 中。页面只把印章选择和外观等偏好写入 localStorage。

图库不会跨设备、浏览器或不同网站同步。共用设备请勿保存。点「印章库 → 管理」可单独移除或清空图库。清除站点数据或结束隐私浏览可能丢失图库，请保留原图。

### 自部署网页版

自部署需要 Rust、Python 3.9+ 和与锁文件匹配的 wasm-bindgen CLI。构建后，将 `dist-web/` 的内容放入任意 HTTPS 静态目录（本地调试可用 localhost），将 `.wasm` 作为 `application/wasm` 提供。静态主机只提供程序资源。

```sh
rustup target add wasm32-unknown-unknown
cargo install wasm-bindgen-cli --version 0.2.130 --locked
python3 tools/prepare.py --web
python3 -m http.server 4173 --bind 127.0.0.1 --directory dist-web
```

在本机打开 [http://127.0.0.1:4173](http://127.0.0.1:4173/)。多设备使用时，将同一份静态文件部署到自己的 HTTPS 站点。建议使用独立站点，避免与无关应用共享同源存储。

## 桌面版第一次盖章

1. 打开纸印，点击「选择 PDF 文件」。当前源码构建的桌面版也支持将一份 PDF 拖入窗口：Windows 原生版可直接从资源管理器拖入。保存位置默认是「源文件夹」。
2. 在「印章图片」旁点「导入…」，选择一张已裁去多余空白的 PNG 或 JPEG，填入章名和实物宽度（圆章填直径，单位为毫米）。以后选这枚章就会沿用登记尺寸。旧版已缓存的章首次选用时补填即可。
3. 保留默认的「加盖骑缝章」和「自定义加印章」，翻到签章页，点击预览中的落章位置。同一页再点一次就能调整位置。签章栏较小时，可在预览上方选「适合宽度」或放大后再定位。
4. 点「盖章」，再点「打开输出文件夹」查看副本。源文件会保留，同名副本会自动编号。

![纸印桌面实拍。左侧设置 45 毫米印章，右侧预览「印样交接单」，可同时看到完整样章与页边切片。](docs/images/paperseal-workspace.png)

## 骑缝章怎样跨页

下面是同一份三页样稿导出后的右页边。按页码把三段红印拼在一起，就能读出完整的「纸印样章」。

![从实际导出 PDF 截取的三个右页边，以及依页码拼回的完整样章](docs/images/seam-detail.png)

骑缝章至少需要两页。可选上、下、左、右任一页边，拖动或输入百分比调整位置。默认每枚章最多跨 8 个参与页。例如 15 页会分成 **1–8 页**和 **8–15 页**，第 8 页同时保留前后两枚章的切片。

## 印章与导出

| 想做什么 | 在哪里设置 |
| --- | --- |
| 同页盖多枚章，或连续在多页落章 | 打开「连续签章」，每点一次放一枚，按 Esc 结束。 |
| 追加手写签名，只放在指定页 | 展开「追加印章或签字图片」，选中标记后打开「页码与外观」，可输入 `1,3-6,9`。 |
| 换另一枚章 | 在下拉框选章后点预览追加。已放置的章保留原印样和尺寸。需要同时更换自动普通章和骑缝章时，点「替换本合同主章」。 |
| 校准印章尺寸 | 点「管理当前印章…」修改实物宽度。普通章、骑缝章和连续签章都使用登记尺寸。 |
| 保留原有可搜索文字 | 使用默认的「叠加」输出。 |
| 导出整页图像 | 选择「合并为图片」，可设 72、150、300 或 600 DPI。此模式会移除原文字层、链接与交互表单。 |
| 给副本设密码 | 在「导出设置」中沿用源文件保护、取消加密或设置新的 AES-256 打开密码。 |

签字图片只呈现手写签名的外观。已有数字签名的 PDF 经修改后，原签名的验证结果可能改变。

## 下载安装

从 [GitHub Releases](https://github.com/KevinLADLee/paperseal/releases/latest) 选择与你的系统匹配的文件，也可以使用下表直接下载 v0.4.0。

| 系统 | 下载 v0.4.0 | 启动方式 |
| --- | --- | --- |
| Windows 11 x64 | [便携版 EXE](https://github.com/KevinLADLee/paperseal/releases/download/v0.4.0/Paperseal-Windows-11-x64.exe) | 双击运行，需要 Microsoft Edge WebView2 运行时。 |
| Ubuntu 22.04 x86-64 | [AppImage 压缩包](https://github.com/KevinLADLee/paperseal/releases/download/v0.4.0/Paperseal-Ubuntu-22.04-x86_64.tar.gz) | 解开 `.tar.gz`，运行其中的 AppImage。 |
| Ubuntu 24.04 x86-64 | [AppImage 压缩包](https://github.com/KevinLADLee/paperseal/releases/download/v0.4.0/Paperseal-Ubuntu-24.04-x86_64.tar.gz) | 解开 `.tar.gz`，运行其中的 AppImage。 |

Ubuntu 缺少 FUSE 2 时，可在解压目录运行以下命令，24.04 用户将文件名中的版本替换为 `24.04`。

```sh
APPIMAGE_EXTRACT_AND_RUN=1 ./Paperseal-Ubuntu-22.04-x86_64.AppImage
```

纸印自身代码采用 [GNU AGPL 第 3 版](LICENSE)（AGPL-3.0-only）。第三方组件适用各自的许可证。

[参与贡献](contribute.md)
