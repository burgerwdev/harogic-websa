# Harogic WebSA

**面向 HAROGIC SAN-45／SAN-60／SAN-90 的浏览器频谱分析与 SDR 接收工具。**

[English](README.md) · [文档目录](docs/zh-CN/INDEX.md) · [构建与贡献](docs/zh-CN/DEVELOPMENT.md)

> **桌面版下载** — [Harogic WebSA Desktop](https://github.com/burgerwdev/harogic-websa-desktop) 提供集成运行环境和解码器的预编译桌面应用，支持 macOS（Apple Silicon）、Linux（x86_64 / ARM64）和 Windows（x64），无需自行编译。[下载最新版本 →](https://github.com/burgerwdev/harogic-websa-desktop/releases/latest)

![WebSA 频谱分析仪](screenshots/main_zh.png)

WebSA 由原生 Rust 采集／DSP 服务、连接 HAROGIC SDK 的 C++ 适配器及 TypeScript 浏览器界面组成。
Python 用于崩溃监护、离线工具和测试。

测量报告带宽、方法和有效状态，详见[信噪比定义与验证](docs/zh-CN/reference/SNR.md)。

## 主要功能

- 扫频及实时频谱、四条迹线、密度／瀑布、标记、信道功率、占用带宽、ACPR、谐波和相噪测量。
- 一个采集窗口内最多十六个独立调谐信道、本地混听、声像及整体监听 EQ、信道／解码悬浮窗，以及共享的十六个录制任务名额。
- AM／DSB／USB／LSB／CW／NFM／WFM／PM、FM 立体声／RDS、降噪、FT8、DRM／DRM+、
  SSTV 和无线电传真；可选外部 provider 扩展解码目录。
- IQ、音频及解码结果录制，文件试听／导出，信道预设，中英文界面、十二种外观主题及统一浮窗透明度。
- 带宽内信号发现、频谱／瀑布选区识别、临时试听及将结果加入已保存信道，详见[扫描与识别](docs/zh-CN/reference/SIGNAL_SCAN.md)。
- 向外部 SDR 客户端提供独占 SoapySDRServer 接管。

模式可用性取决于已安装 provider 和采集几何。十六路持续 RF 容量仍待验收；合成验证不构成硬件
性能保证。详见[已知限制](docs/zh-CN/OPERATIONS.md)。

## 功能截图

| 实时频谱与瀑布 | 测量与标记 |
|---|---|
| ![实时频谱与瀑布](screenshots/waterfall_rta_zh.png) | ![幅度测量与峰值标记](screenshots/measure_amplitude_zh.png) |
| 多信道接收与本地混听 | 信号发现与识别 |
| ![信道总览](screenshots/sdr_channels_zh.png) | ![带宽内扫描与识别](screenshots/sdr_scan_zh.png) |
| 录制、试听与导出 | 数字解码 |
| ![录制库](screenshots/sdr_recordings_zh.png) | ![FT8 解码器](screenshots/sdr_ft8_zh.png) |
| 浅色主题 | |
| ![浅色主题频谱分析仪](screenshots/main_light_zh.png) | |

解码和录制截图使用合成／回放 IQ，其余截图使用 SAN-90。

## 试用

首次 clone 后，准备 Linux 构建依赖并执行：

```bash
make setup                     # 构建前后端、安装全部外部解码器
make run                       # 启动硬件服务；无硬件用 WEBSA_FAKE=1 make run
make decoders-status           # 检查实际加载情况
```

解码器统一安装到 `~/.local/share/websa/decoders`，启动时自动发现，无需手动 `source`。
`make setup` 复用已安装的解码器；首次 GPS 源码构建较慢。依赖检查、SDK 和更新说明见
[快速开始](docs/zh-CN/GETTING_STARTED.md#首次安装)。

仓库包含 **Linux x86_64/glibc** 运行包。已提交捆绑版本为 v1.12.5，
`make build` 构建当前服务和前端。运行包要求 glibc 2.44、GLIBCXX 3.4.30、
CXXABI 1.3.15 和 `libfdk-aac.so.2`；系统不兼容时请源码构建。

```bash
./run.sh --fake                 # 合成输入，无需分析仪
./status.sh
./stop.sh
```

打开 **http://127.0.0.1:8080**。真实硬件需将单独取得的 HAROGIC SDK 安装于 `/opt/htraapi`，
然后运行 `./run.sh`。仓库不包含专有 SDK。[快速开始](docs/zh-CN/GETTING_STARTED.md)
说明依赖、独立实例及更新方式。

## 构建与测试

```bash
make native                    # Rust 服务，单构建任务
make frontend                  # 浏览器资源
make sdk-shim                  # 硬件适配器，需要厂商 SDK
./test.sh                      # 原生、Python 和前端测试
```

重任务分别执行，控制内存占用。重建原生服务后须重启目标实例，旧进程不会自动切换可执行文件。
完整依赖、模拟／浏览器检查和打包方法见[开发指南](docs/zh-CN/DEVELOPMENT.md)。

## 查找资料

| 任务 | 入口 |
|---|---|
| 调谐、监听、解码和录制 | [用户指南](docs/zh-CN/USER_GUIDE.md) |
| 排查设备或服务问题 | [运行与排障](docs/zh-CN/OPERATIONS.md) |
| 理解实现 | [架构](docs/zh-CN/ARCHITECTURE.md) |
| 对接客户端 | [接口](docs/zh-CN/reference/API.md)、[接收机](docs/zh-CN/reference/RECEIVERS.md)、[录制](docs/zh-CN/reference/RECORDINGS.md) |
| 发现信号与识别选定频段 | [扫描与识别](docs/zh-CN/reference/SIGNAL_SCAN.md) |
| 安装外部 provider | [工具](tools/README.md) |

`backend/` 负责服务及硬件边界，`dsp/` 负责共享信号处理内核，`frontend/` 负责浏览器交互，
`contracts/` 保存共享限制，`tests/` 和 `tools/` 保存回归样本及离线工具。

## 许可与致谢

项目自有代码采用 [Apache License 2.0](LICENSE)（`Apache-2.0`）许可。界面提供许可文本及本地构建对应的源码入口。

第三方代码、库、模型和独立解码程序保留原许可，详见[适用范围及历史 MIT 授权](LICENSING.md)、
[第三方声明](THIRD_PARTY_NOTICES.md)及[许可核对记录](docs/zh-CN/LICENSING.md)。
此前发布的 MIT 版本仍保留原 [MIT 授权](LICENSES/MIT-legacy.txt)。专有 HAROGIC SDK
不提交至源码仓库，源码构建时需单独获取。

作者：[好奇牛马 (Bilibili)](https://space.bilibili.com/28447213)。
