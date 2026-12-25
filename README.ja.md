<div align="center">

<img src="docs/images/kuron-icon.png" alt="kuron" width="112" height="112">

# kuron（空論）

**作る前に、アイデアを本物のように使ってみる。**

作りたいシステムを言葉で伝えると、kuron は押せる・入力できる・飛び回れる画面にして、その振る舞いを AI が演じます。
アイデアのためのコードは 1 行も書きません。うまくいったものだけを選んで作るか、ファイルにして誰でも開けるように共有できます。

[![GitHub stars](https://img.shields.io/github/stars/Ag3497120/kuron?style=for-the-badge)](https://github.com/Ag3497120/kuron/stargazers)
[![MIT License](https://img.shields.io/badge/license-MIT-blue?style=for-the-badge)](LICENSE)

[English](README.md) · **日本語** · [中文](README.zh.md)

### [⬇ Mac 版をダウンロード](https://github.com/Ag3497120/kuron/releases/latest) · [▶ ブラウザで試す](https://ag3497120.github.io/kuron/try/) · [✦ 共有されたアイデア](https://ag3497120.github.io/kuron/share/)

![電波のない場所で伝言を中継する 4 台のスマホ。チャットアプリは存在せず、押すたびに AI が判断している](docs/images/mesh.gif)

*4 台のスマホ、電波なし。このチャットは誰もプログラムしていません。1 段落で説明しただけです。*

</div>

## kuron とは

v0、Bolt、Lovable のような道具は、言葉からコードを作ります。kuron は、アイデアのためのコードを書きません。

- **振る舞いを AI が演じる。** 押すたびに AI が、本物と同じようにシステムを変えます（データ、ほかの端末、時間、それぞれの人に見えるもの）。受付のタブレット、医師のパソコン、患者のスマホが 1 つの世界でつながります。
- **書くのは宣言だけ。** AI が書くのは、画面・ページ・データ・決まり・3D の場面・手元の小さなモデルが自分で演じられる「動き」の宣言だけです。動かすのは kuron の汎用の土台です。
- **方向を変えるのが安い。** 「一覧は左に置いたままに」は短い 1 往復（約 $0.2〜0.3）で、作り直しではありません。

![kuron の水中の場面。ケルプ、水面からの光、泡を、宣言だけから GPU で描いている](docs/images/scene.jpg)

*宣言だけから GPU で描く 3D の世界。WASD で飛び、ドラッグで見回せます。*

## どれだけ幅広いか

12 の分野に 1 つずつ依頼しました（3D の商店街、ホテルの業務一式、倉庫の在庫、複式簿記、ラーメン、食パン、巣箱、マフラー、AI の住人の村など）。追加の指示なしで **52 点中 47 点、どれも 1.3〜3.7 分で完成**しました。[測定の中身と依頼・採点のすべて（英語）](docs/breadth/2026-12-11/README.md)。

作るものを選んだら、**仕様書** ボタンで舞台を文書に書き出せます（画面・操作・決まり・データの形をすべて書いた SPEC.md と、ページの HTML）。Claude Code、Codex、Lovable、人にそのまま渡せます。

[倉庫・エレベーター・簿記をオフラインで試す](docs/breadth/2026-12-16/README.md)では、操作の決まりを補った3件を、モデルを呼ばずに動かせます。どこまで手元で動くかを操作ごとに記録しました。

## 得になるところ

| 場面 | Opus 単体 | kuron |
|---|---|---|
| ざっくりした依頼を、1 往復ずつ直して仕上げる | 10 往復、$13.12、24 項目中 12 | **$4.37（33%）**、24 項目中 21 |
| 試作で押した 570 回 | 毎回クラウドのモデル、1 回 7.0 秒 | **556 回を Mac の小さなモデルが演じる（高速モード）、1 回 0.7 秒** |

どちらも各 1 回の測定です。kuron が負けるところ（最初から完全な仕様があると費用が 1.47 倍、実装は 2〜4 倍の時間）は[測定の全体](docs/MEASURED.md)にあります。

## 試す

- **ブラウザで:** [ag3497120.github.io/kuron/try](https://ag3497120.github.io/kuron/try/)（GitHub でサインイン、1 日の上限内で無料）
- **Mac で:** [最新のリリース](https://github.com/Ag3497120/kuron/releases/latest)から `kuron-mac-*.zip` を落とし、`kuron.app` をアプリケーションフォルダへ（署名・公証つき）。macOS 13 以上、[Node.js](https://nodejs.org) 20 以上、ログイン済みの [Claude Code](https://claude.com/claude-code) か [Ollama](https://ollama.com) とモデルが要ります。

あとは、作りたいものを話し、押してみて、直したいところを言うだけです。

## もっと詳しく

[仕組み・Mac 版・部品カタログ・手元のモデルへの任せ方・コマンド（以前の README の全文）](docs/MORE.ja.md) ·
[測定の全体（英語）](docs/MEASURED.md) · [設計の決まり](docs/DESIGN.md) · [貢献のしかた](CONTRIBUTING.md)

作者は学生の個人開発者です。名前は「机上の空論」の空論から。作る前に本物のように試すのは、その反対をすることです。kuron が壊れるアイデアが、いちばん役に立つ issue です。

## ライセンス

MIT
