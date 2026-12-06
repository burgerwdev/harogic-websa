# 许可落实与核对记录

项目方有权授权的自有代码采用 **Apache License 2.0**（`Apache-2.0`）许可。
请合并阅读[适用范围](../../LICENSING.md)、[标准 Apache-2.0 正文](../../LICENSE)和
[第三方清单](../../THIRD_PARTY_NOTICES.md)。

## 依据与授权边界

项目记录作者为 Tommy Wang。导入材料和独立许可的贡献保留原条款。

原根目录 MIT 文件逐字节保存在 [LICENSES/MIT-legacy.txt](../../LICENSES/MIT-legacy.txt)，
此前 MIT 授权不撤回。第三方 MIT、Apache、BSD、OFL、LGPL 与 GPL 声明继续适用于
其原材料。

## 链接与分发边界

| 依赖 | 仓库依据 | 保持的边界 |
|---|---|---|
| HAROGIC SDK | `Makefile` 将 `backend/sdk/san90_sdk.cpp` 链接至外部 `libhtraapi.so`；Rust 加载项目适配库。 | SDK 头文件与库不提交至本源码仓库；官方桌面发行包仅在 HAROGIC 厂商授权范围内打包分发运行时库。 |
| FDK AAC | `dsp/core/build.rs` 原生端调用 `pkg-config --libs fdk-aac`（未用 `--static`）；wasm32 使用静态 `libfdk.a`。 | 与 `Apache-2.0` 兼容；Fraunhofer 完整 NOTICE 及源码、专利条件继续适用。 |
| libxaac | 同一构建脚本只在 wasm32 静态链接其归档库。 | 保留 Apache-2.0 及 LICENSE／NOTICE。 |
| ggmorse／DeepFilterNet／其他 Rust 库 | C++ 编译归档及 Cargo 依赖 | 保留上游 MIT／Apache-2.0／BSD 条款与声明。 |
| ONNX Runtime／模型 | 原生降噪动态加载库／模型图 | 原 MIT 库及模型许可和声明继续适用。 |
| RTTY、DTMB、FFmpeg、GNSS-SDR、OnAir 与 Soapy 驱动 | 独立伴生可执行文件及 LGPL／GPL 进程边界 | 保持独立可执行文件并通过管道／网络通信（聚合分发）；发行包保留上游声明与对应源码链接。 |

采用 `Apache-2.0` 后，项目自有代码与 HAROGIC SDK 或 FDK AAC 组合链接不再需要自定义
Copyleft 链接例外。第三方自身的许可与源码义务（如 FDK AAC NOTICE、`libusb`／`SoapyHarogic`
的 LGPL-2.1 以及独立伴生工具的 GPL-2.0／3.0）继续独立适用于各自组件。

## 源码入口与打包

`npm run build`（或 `npm run dev`）通过 Vite 调用 `tools/prepare_legal.py`，
准备本地许可／声明副本和带版本的源码归档。归档是生成产物，不提交 Git。
页脚链接至许可页及本次构建源码，源码链接标题包含版本标识。

版本标识按实际文件内容、路径和可执行位计算，包含未提交修改和新增项目源文件。
`source-manifest.json` 记录 Git 基准、文件哈希和归档摘要。归档包括仓库源码、锁文件、
fixture 和构建输入，排除 runtime 输出、生成的许可包、Git 内部文件以及 `htra_api.py`。
不收集 `/opt/htraapi` 的任何文件。解压后的归档可以凭其中的 `SOURCE-MANIFEST.json`
在没有 Git 的情况下重新构建。

打包前应从匹配的输入构建服务和前端。`tools/package-runtime.sh` 将前端许可／源码包
一起纳入 runtime，检查快照与当前项目输入一致，继续不复制 SDK 库。

## 需要法律与来源核对的具体问题

| 项目 | 具体依据 | 状态 |
|---|---|---|
| 项目自有代码许可 | 由 AGPL-3.0-only + 自定义例外切换为标准 `Apache-2.0`；历史 MIT 授权保留在 `LICENSES/MIT-legacy.txt`。 | 已清理，与 `harogic-websa-desktop` 统一协议且无链接例外负担。 |
| HAROGIC SDK | 专有运行时（`libhtraapi`、`libDigitalSigDemod`）；已就官方桌面发行包随包分发取得厂商合伙人沟通许可；附带 Intel MKL（ISSL）、Arm RAL（`Apache-2.0`）与 liquid-dsp（`MIT`）。 | 不入 Git 源码仓；仅在官方桌面 Release 产物中附完整声明分发。 |
| FDK AAC | [NOTICE](../../dsp/core/fdk/NOTICE) 第 2 节要求保留完整声明并向二进制接收者提供完整源码入口；第 3 节不授予专利。 | 与 `Apache-2.0` 兼容；二进制分发保留 NOTICE 与源码链接。 |
| DRM 辅助函数 | `dsp/core/src/digital/drm/dsp/util.rs` 已按标准教科书数学公式在 `Apache-2.0` 下干净重写。 | 已解决。 |
| DFN3 模型 | 已提交 `DeepFilterNet3_onnx.tar.gz` 与上游 v0.5.6（`MIT OR Apache-2.0`）逐字节一致。 | 已核验。 |
| CTY 国家数据 | `tools/fixtures/cty.dat`／`frontend/src/sdr/ctyData.ts`（AD1C／country-files.com）。 | MIT 许可，保留署名并继续集成。 |
| 字体 | LXGW WenKai v1.522 WOFF2 子集与上游 v1.522 OFL-1.1 文本一致（无保留字体名）。 | 已核验。 |
| 独立 GPL／LGPL 伴生工具 | OnAir、DTMB、FFmpeg、GNSS-SDR、multimon-ng、rtl_433、SoapyHarogic 均以独立进程／动态插件方式运行。 | 在桌面版 Release 中保留上游 `LICENSES/` 与对应源码清单。 |

## 2026-12-06 后续更新记录

已将项目自有代码切换至 `Apache-2.0`，重写 `dsp/core/src/digital/drm/dsp/util.rs`，
确认 `cty.dat` 的 MIT 许可并对齐 `harogic-websa` 与 `harogic-websa-desktop` 的打包元数据。
