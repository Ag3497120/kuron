<div align="center">

<img src="docs/images/kuron-icon.png" alt="kuron" width="112" height="112">

# kuron（空论）

**在任何人为它写代码之前，先把你的想法用起来。**

用普通的话描述一个系统，kuron 会把它变成可以点击、输入、自由飞行穿梭的画面，由 AI 扮演它的行为。
不为你的想法写一行代码。只把行得通的挑出来去实现，或者存成文件分享给任何人打开。

[![GitHub stars](https://img.shields.io/github/stars/Ag3497120/kuron?style=for-the-badge)](https://github.com/Ag3497120/kuron/stargazers)
[![MIT License](https://img.shields.io/badge/license-MIT-blue?style=for-the-badge)](LICENSE)

[English](README.md) · [日本語](README.ja.md) · **中文**

### [⬇ 下载 Mac 版](https://github.com/Ag3497120/kuron/releases/latest) · [▶ 在浏览器中试用](https://ag3497120.github.io/kuron/try/) · [✦ 分享的想法](https://ag3497120.github.io/kuron/share/)

![没有信号的地方，四台手机互相转发消息。这个聊天应用并不存在：每次点击都由 AI 决定。](docs/images/mesh.gif)

*四台手机，没有信号。没有人编写这个聊天应用：它只用一段话描述。*

</div>

## 它是什么

v0、Bolt、Lovable 这类工具把提示变成代码。kuron 完全不为你的想法写代码：

- **由 AI 扮演行为。** 每次点击，AI 都像真实系统一样改变它：数据、其他设备、时间、每个人看到的内容。前台平板、医生的电脑和患者的手机处在同一个世界里。
- **只写声明。** AI 只写声明（画面、页面、数据、规则、3D 场景，以及本地小模型可以自己执行的“动作”），由 kuron 的通用引擎运行。
- **改变方向很便宜。** “列表保持在左边”只是一次简短的往返（约 $0.2–0.3），不是重做。

![kuron 中的水下场景：海带、水面透下的光和气泡，仅凭声明在 GPU 上绘制](docs/images/scene.jpg)

*仅凭声明在 GPU 上绘制的 3D 世界。用 WASD 飞行，拖动鼠标环视。*

## 覆盖面有多广

在 12 个领域各提一个请求（3D 商店街、酒店整套业务系统、仓库库存、复式记账、拉面、吐司、鸟屋、围巾、AI 居民的村庄等）：不追加指示，**52 项中 47 项做到，每个在 1.3–3.7 分钟内完成**。[测量详情、请求与每项判定（英文）](docs/breadth/2026-12-11/README.md)。

选好要实现的方案后，**规格书** 按钮会把舞台写成文档（列出所有画面、操作、规则和数据结构的 SPEC.md，以及页面 HTML），可直接交给 Claude Code、Codex、Lovable 或开发者。

## 值得之处

| 场景 | 仅用 Opus | kuron |
|---|---|---|
| 粗略的想法一轮轮修改到满意 | 10 轮，$13.12，24 项中满足 12 项 | **$4.37（33%）**，满足 21 项 |
| 原型中记录的 570 次点击 | 每次都用云端模型，7.0 秒 | **556 次由 Mac 上的小模型执行（快速模式），每次 0.7 秒** |

每项比较只测了一次。kuron 吃亏的地方（事先有完整规格时费用为 1.47 倍，实现需要 2–4 倍时间）见[完整测量](docs/MEASURED.md)。

## 试用

- **浏览器：** [ag3497120.github.io/kuron/try](https://ag3497120.github.io/kuron/try/)（用 GitHub 登录，每日额度内免费）。
- **Mac：** 从[最新版本](https://github.com/Ag3497120/kuron/releases/latest)下载 `kuron-mac-*.zip`，把 `kuron.app` 移到“应用程序”（已签名并公证）。需要 macOS 13+、[Node.js](https://nodejs.org) 20+，以及已登录的 [Claude Code](https://claude.com/claude-code) 或带模型的 [Ollama](https://ollama.com)。

## 更多

[工作原理、Mac 应用、部件目录、交给本地模型、命令行（以前的 README 全文）](docs/MORE.zh.md) ·
[完整测量（英文）](docs/MEASURED.md) · [设计规则](docs/DESIGN.md) · [参与贡献](CONTRIBUTING.md)

作者是一名学生、独立开发者。名字来自日语“空论”（纸上谈兵）：在动手之前真实地试一试，正是它的反面。

## 许可证

MIT
