// The sites' languages: English as written in the pages, Japanese and Chinese from the tables below. An element with
// data-t="key" takes the table's text for that key (data-t-alt / data-t-title for those attributes). The language is the
// one chosen here before (localStorage "kuron.site.lang"), else the browser's. Choosing one here also sets the try page
// (kuron for Mac's own page, in Japanese or English: "kuron.lang"). Pages written by visitors (shared stages) are never
// translated. share.js and the try page read window.kuronT(key, values) for their own words.
(function () {
  const T = {
    ja: {
      "nav.home": "ホーム", "nav.try": "試す", "nav.share": "共有された舞台", "nav.download": "ダウンロード",
      "top.title": "机上の空論を、まず舞台に。",
      "top.lead": "kuron は、思いついたことを AI が演じる「舞台」にして、触って確かめ、そのまま実装まで運ぶアプリです。ボタンを押すたびに AI が判断して画面が動くので、コードを書く前に、使い心地を確かめられます。",
      "top.download": "Mac 版をダウンロード", "top.try": "ブラウザで試す", "top.shared": "共有された舞台を見る",
      "top.needs": "Mac 版は署名と Apple の公証つきです。Node.js 20 以上と、Claude Code（Pro・Max・Team のサブスク）か Ollama が要ります。",
      "top.s1.h": "話すと、舞台ができる",
      "top.s1.p": "左で要望を話すと、設計役の AI が真ん中の舞台に画面を作ります。舞台のボタンを押すと、演じる AI がそのたびに判断して画面を動かします。決まった画面の絵ではなく、触れる試作です。",
      "top.s1.cap": "<b>会話と舞台</b>要望を書くと設計役が舞台を作り、押すと演じる AI が動かします。",
      "top.s2.h": "触って直す",
      "top.s2.p": "「編集」を押すと、舞台そのものが直す場所になります。動かす・広げる・文字を直す・印を付けて頼む。直したことは、送るボタンを押したときだけ設計役に届きます。",
      "top.s2.c1": "<b>編集モード</b>要素を選んで動かし、角を引っ張って広げます。",
      "top.s2.c2": "<b>顕微鏡</b>画面の重なりを立体の断面にして、角度を変えて見られます。",
      "top.s2.c3": "<b>実機の大きさ</b>iPhone・Android・パソコンのブラウザなど、本物の画面の大きさで見られます。",
      "top.s3.h": "形にしたものは、ホームに並ぶ",
      "top.s3.p": "ホーム「机上の空論」に、舞台にしたアイデアと実装まで進めたものが並びます。カードにマウスを乗せると、書き出す・共有するボタンが出ます。",
      "top.s3.cap": "<b>ホーム</b>アイデアごとのカード。共有された舞台には、アイデアの持ち主の名前が付きます。",
      "top.s4.h": "舞台を共有する",
      "top.s4.p": "舞台は kuron 形式のファイル（.kuron.json）に書き出して、共有サイトに載せられます。誰のアイデアかはファイルに残り、手を加えて共有し直しても、もとの持ち主の名前は消えません。",
      "top.s4.b1": "<b>開くときは、別の場所で</b><p class=\"muted small\">他の人の舞台は、あなたのフォルダとは別の場所で開きます。中の文や画面は AI への指示として扱わず、ファイルを読む・実装する・ウェブで調べることもしません。</p>",
      "top.s4.b2": "<b>ページの中のスクリプトは動かない</b><p class=\"muted small\">舞台のページは、スクリプトや外への読み込みを取り除いてから描き、さらにページ全体で kuron 自身のスクリプト以外を動かさない設定にしています。</p>",
      "top.s4.b3": "<b>古い舞台も開ける</b><p class=\"muted small\">前の版の kuron で作った舞台も、新しい版で作った舞台も、読める部分を壊さずに開きます。</p>",
      "top.s4.how": "舞台を共有するには",
      "foot.top": "kuron は MIT ライセンスの個人プロジェクトです。Anthropic やその他の会社とは関係ありません。",
      "share.title": "共有された舞台",
      "share.lead": "kuron で形にされたアイデアです。開くと、kuron と同じ部品で下見できます。kuron for Mac で開くと、押すたびに AI が演じます。カードの名前は、そのアイデアの持ち主です。",
      "share.how": "舞台を共有するには", "share.loading": "読み込んでいます…", "share.none": "まだ共有された舞台はありません。最初の一つを共有してみませんか。",
      "share.fail": "一覧を読み込めませんでした。", "share.idea": "アイデア: {owner}", "share.noOwner": "アイデアの持ち主は書かれていません",
      "share.screens": "画面 {n}", "foot.share": "共有された舞台は、それぞれのアイデアの持ち主のものです。",
      "view.pill": "共有された舞台", "view.download": "ファイルをダウンロード", "view.copy": "アドレスをコピー", "view.copied": "コピーしました",
      "view.open": "kuron for Mac のホームの「共有された舞台を開く…」に、ファイルを落とすか、アドレスを貼ると開けます。あなたのフォルダとは別の場所で開き、中の文は AI への指示として扱いません。",
      "view.brief": "舞台の説明（作った人が書いたもの）", "view.note": "下見です。押しても動きません（動かすのは kuron の AI です）。",
      "view.owner": "このアイデアは {owner} のものです", "view.changed": "手を加えた人: {names}", "view.noBrief": "（説明はありません）",
      "view.other": "別の版の kuron で作られた舞台です。読めない部分は外して表示しています（{n} か所）。",
      "view.facts": "画面 {screens}（{devices}）", "view.pages": "ページ {n}", "view.data": "データ {c} 種・{r} 件", "view.device": "端末",
      "view.missing": "舞台が指定されていません", "view.cant": "舞台を読み込めませんでした", "view.bad": "この舞台は開けません",
      "view.preview": "舞台の下見", "foot.view": "この舞台は、上に名前のあるアイデアの持ち主のものです。", "foot.list": "共有された舞台の一覧",
      "submit.title": "舞台を共有するには",
      "submit.lead": "共有された舞台は、GitHub の kuron のリポジトリに置かれ、このサイトに並びます。あなたの GitHub アカウントから出すので、誰が共有したかがはっきり残ります。",
      "submit.s1": "<b>kuron for Mac で書き出す</b><br><span class=\"muted small\">ホームのカードにマウスを乗せて「共有」を押します。アイデアの持ち主としてあなたの名前を入れると、.kuron.json が「ダウンロード」フォルダに書き出され、このページが開きます。</span>",
      "submit.s2": "<b>GitHub に上げる</b><br><span class=\"muted small\"><a href=\"https://github.com/Ag3497120/kuron/upload/main/pages/share/stages\">共有された舞台の置き場</a>を開き、書き出したファイルを落として「Propose changes」を押します（GitHub が、あなたのアカウントに写しを作って、変更の提案を出します）。</span>",
      "submit.s3": "<b>載るのを待つ</b><br><span class=\"muted small\">中身を確かめたあと、このサイトに並びます。kuron 形式でないファイルや、人の情報が入っているものは載せません。</span>",
      "submit.whose.h": "誰のアイデアか",
      "submit.whose.p": "ファイルには、アイデアの持ち主（最初に作った人）がずっと残ります。誰かの舞台に手を加えて共有し直すと、あなたの名前は「手を加えた人」として後ろに加わり、もとの持ち主の名前は消えません。",
      "submit.safe.h": "安全のために",
      "submit.safe.p": "共有する前に、ページやデータに名前・連絡先・パスワードなどが入っていないか確かめてください。他の人の舞台を kuron で開くと、あなたのフォルダとは別の場所で開き、中の文は AI への指示として扱いません。",
      "try.title": "kuron をブラウザで試す",
      "try.lead": "kuron for Mac と同じ舞台を、ブラウザで試せます。話すと設計役の AI が舞台を作り、舞台のボタンを押すたびに AI が演じます。設計役は {design}、演じる役は {press} です。",
      "try.n1": "18 歳以上の方が対象です。Claude が提供されている国と地域からご利用ください。",
      "try.n2": "AI（{design} と {press}）が答えます。まちがうことがあります。",
      "try.n3": "kuron は個人のプロジェクトで、Anthropic とは関係ありません。",
      "try.n4": "書いたことと舞台の中身は、答えを作るために Anthropic の API に送られます。名前・連絡先・パスワードなど、人の情報は書かないでください。",
      "try.n5": "会話と舞台は、このブラウザにだけ残ります。アカウントは要りません。サーバーは、使った量の上限のために、つないでいる住所（IP アドレス）から作った番号と使った額だけを記録します。",
      "try.n6": "用意したクレジットの分だけ、早い者勝ちで使えます。おひとりが全部を使い切らないように、ゆるい上限があります。",
      "try.agree": " 上のことに同意します", "try.signin": "GitHub でサインインして始める", "try.start": "始める", "try.mac": "Mac 版をダウンロード",
      "try.preparing": "試すサイトのサーバーを準備しています。それまでは Mac 版か、共有された舞台の下見でお試しください。",
      "try.region": "この国・地域からは使えません。Claude が提供されている国と地域だけで動きます。", "try.offline": "サーバーにつながりません。少し待ってから開き直してください。", "try.closed": "今は、AI に作ってもらえる期間の外です。下の見本は、いつでも触れます。", "try.budget": "今回の分のクレジットを使い切りました。ありがとうございました。下の見本は、このあとも触れます。",
      "try.mine": "おひとりが使える分を使い切りました。下の見本は、このあとも触れます。", "try.first": "AI に頼む前に、上の説明を読んで同意してください。",
      "try.left": "残り ${usd}（${of} のうち）。早い者勝ちで、{until} までです。", "try.samples": "完成済みの見本を触る（AI を使わないので、すぐ動きます。同意もいりません）",
    },
    zh: {
      "nav.home": "首页", "nav.try": "试用", "nav.share": "共享的舞台", "nav.download": "下载",
      "top.title": "先把空想放上舞台。",
      "top.lead": "kuron 把你的想法变成由 AI 扮演的“舞台”，让你亲手试用、确认，然后一路推进到实现。每次按下按钮，AI 都会判断并让画面动起来，所以在写代码之前，你就能确认用起来的感觉。",
      "top.download": "下载 Mac 版", "top.try": "在浏览器中试用", "top.shared": "查看共享的舞台",
      "top.needs": "Mac 版带有签名并经过 Apple 公证。需要 Node.js 20 以上，以及 Claude Code（Pro、Max、Team 订阅）或 Ollama。",
      "top.s1.h": "说出来，舞台就出现",
      "top.s1.p": "在左边说出你的需求，设计者 AI 会在中间的舞台上搭出画面。每次按下舞台上的按钮，扮演系统的 AI 都会判断并让画面变化。这不是固定的效果图，而是能亲手操作的原型。",
      "top.s1.cap": "<b>对话与舞台</b>写下需求，设计者搭建舞台；按下按钮，AI 扮演系统。",
      "top.s2.h": "直接触碰来修改",
      "top.s2.p": "按下“编辑”，舞台本身就成为修改的地方：移动、拉伸、改字、做标记后提出修改。手动修改只有在按下发送按钮时才会交给设计者。",
      "top.s2.c1": "<b>编辑模式</b>选中元素移动，拉动角落放大。",
      "top.s2.c2": "<b>显微镜</b>把画面的层次变成 3D 剖面，从不同角度观察。",
      "top.s2.c3": "<b>真实设备尺寸</b>以 iPhone、Android、电脑浏览器等真实画面尺寸显示。",
      "top.s3.h": "做出来的想法都在首页",
      "top.s3.p": "首页“机上的空论”列出你放上舞台的想法和已经实现的想法。鼠标悬停在卡片上，会出现导出和共享按钮。",
      "top.s3.cap": "<b>首页</b>每个想法一张卡片。共享的舞台会标出想法所有者的名字。",
      "top.s4.h": "共享舞台",
      "top.s4.p": "舞台可以导出为 kuron 格式的文件（.kuron.json），放到共享网站上。文件会记录这是谁的想法；即使修改后再次共享，原所有者的名字也不会消失。",
      "top.s4.b1": "<b>在别处打开</b><p class=\"muted small\">别人的舞台会在与你的文件夹分开的地方打开。其中的文字和画面不会被当作给 AI 的指令，也不会读取文件、实现或上网搜索。</p>",
      "top.s4.b2": "<b>页面中的脚本不会运行</b><p class=\"muted small\">舞台页面在显示前会去掉脚本和外部加载，整个页面也设置为只运行 kuron 自己的脚本。</p>",
      "top.s4.b3": "<b>旧舞台也能打开</b><p class=\"muted small\">无论是旧版还是新版 kuron 做的舞台，都会在不损坏可读部分的情况下打开。</p>",
      "top.s4.how": "如何共享舞台",
      "foot.top": "kuron 是采用 MIT 许可的个人项目，与 Anthropic 或其他公司无关。",
      "share.title": "共享的舞台",
      "share.lead": "这些是用 kuron 做出来的想法。打开后可以用与 kuron 相同的部件预览；在 kuron for Mac 中打开，每次按下按钮都由 AI 扮演。卡片上的名字是想法的所有者。",
      "share.how": "如何共享舞台", "share.loading": "加载中…", "share.none": "还没有共享的舞台。来共享第一个吧。",
      "share.fail": "无法加载列表。", "share.idea": "想法：{owner}", "share.noOwner": "未写明想法的所有者",
      "share.screens": "画面 {n}", "foot.share": "共享的舞台属于各自想法的所有者。",
      "view.pill": "共享的舞台", "view.download": "下载文件", "view.copy": "复制地址", "view.copied": "已复制",
      "view.open": "在 kuron for Mac 首页的“打开共享的舞台…”中拖入文件或粘贴地址即可打开。它会在与你的文件夹分开的地方打开，其中的文字不会被当作给 AI 的指令。",
      "view.brief": "舞台说明（作者所写）", "view.note": "这是预览，按下不会有反应（让它动起来的是 kuron 的 AI）。",
      "view.owner": "这个想法属于 {owner}", "view.changed": "修改者：{names}", "view.noBrief": "（没有说明）",
      "view.other": "这个舞台由另一版本的 kuron 制作，无法读取的部分已省略（{n} 处）。",
      "view.facts": "画面 {screens}（{devices}）", "view.pages": "页面 {n}", "view.data": "数据 {c} 种・{r} 条", "view.device": "设备",
      "view.missing": "未指定舞台", "view.cant": "无法加载舞台", "view.bad": "无法打开这个舞台",
      "view.preview": "舞台预览", "foot.view": "这个舞台属于上方写明的想法所有者。", "foot.list": "共享的舞台列表",
      "submit.title": "如何共享舞台",
      "submit.lead": "共享的舞台放在 GitHub 上的 kuron 仓库中，并显示在本站。因为从你自己的 GitHub 账号提交，谁共享的会清楚地保留下来。",
      "submit.s1": "<b>在 kuron for Mac 中导出</b><br><span class=\"muted small\">把鼠标悬停在首页的卡片上，按“共享”。填写你的名字作为想法的所有者后，.kuron.json 会导出到“下载”文件夹，并打开本页。</span>",
      "submit.s2": "<b>上传到 GitHub</b><br><span class=\"muted small\">打开<a href=\"https://github.com/Ag3497120/kuron/upload/main/pages/share/stages\">共享舞台的存放处</a>，拖入导出的文件并按“Propose changes”（GitHub 会在你的账号中创建副本并提出修改）。</span>",
      "submit.s3": "<b>等待上架</b><br><span class=\"muted small\">确认内容后会显示在本站。不是 kuron 格式的文件或含有个人信息的文件不会上架。</span>",
      "submit.whose.h": "这是谁的想法",
      "submit.whose.p": "文件会一直记录想法的所有者（最先做出它的人）。修改别人的舞台后再次共享，你的名字会作为“修改者”加在后面，原所有者的名字不会消失。",
      "submit.safe.h": "为了安全",
      "submit.safe.p": "共享前请确认页面和数据中没有姓名、联系方式、密码等。在 kuron 中打开别人的舞台时，会在与你的文件夹分开的地方打开，其中的文字不会被当作给 AI 的指令。",
      "try.title": "在浏览器中试用 kuron",
      "try.lead": "在浏览器中试用与 kuron for Mac 相同的舞台。说出想法，设计者 AI 会搭建舞台；每次按下舞台上的按钮，AI 都会扮演系统。设计者是 {design}，扮演者是 {press}。",
      "try.n1": "仅限 18 岁以上用户。请在提供 Claude 的国家和地区使用。",
      "try.n2": "由 AI（{design} 和 {press}）回答，可能会出错。",
      "try.n3": "kuron 是个人项目，与 Anthropic 无关。",
      "try.n4": "你写的内容和舞台内容会发送到 Anthropic 的 API 以生成回答。请不要填写姓名、联系方式、密码等个人信息。",
      "try.n5": "对话和舞台只保存在这个浏览器中。无需账号。服务器只为用量上限记录由 IP 地址生成的编号和使用金额。",
      "try.n6": "按准备好的额度先到先得。为避免一个人用完全部，每人有一个宽松的上限。",
      "try.agree": " 我同意以上内容", "try.signin": "用 GitHub 登录并开始", "try.start": "开始", "try.mac": "下载 Mac 版",
      "try.preparing": "试用网站的服务器正在准备中。在此之前，请试用 Mac 版或预览共享的舞台。",
      "try.region": "此国家或地区无法使用。仅在提供 Claude 的国家和地区运行。", "try.offline": "无法连接服务器。请稍后重新打开。", "try.closed": "现在不在 AI 试用期内。下面的样例随时可以试。", "try.budget": "这次准备的额度已经用完，谢谢大家。下面的样例之后也能试。",
      "try.mine": "你可以使用的额度已经用完。下面的样例之后也能试。", "try.first": "在请 AI 制作之前，请先阅读并同意上面的说明。",
      "try.left": "还剩 ${usd}（共 ${of}）。先到先得，截止到 {until}。", "try.samples": "试用已完成的样例（不使用 AI，立即可用，也无需同意）",
    },
  };
  // English, for the words share.js and the try page write themselves
  const EN = {
    "share.loading": "Loading…", "share.none": "No shared stages yet. Why not share the first one?", "share.fail": "The list could not be loaded.",
    "share.idea": "Idea: {owner}", "share.noOwner": "No owner given", "share.screens": "{n} screen(s)",
    "view.copied": "Copied", "view.owner": "This idea belongs to {owner}", "view.changed": "Changed by: {names}", "view.noBrief": "(no brief)",
    "view.other": "Made by another version of kuron: what this one cannot read is left out ({n} place(s)).",
    "view.facts": "{screens} screen(s) ({devices})", "view.pages": "{n} page(s)", "view.data": "{c} kind(s) of data, {r} item(s)", "view.device": "device",
    "view.missing": "No stage given", "view.cant": "The stage could not be loaded", "view.bad": "This stage cannot be opened",
    "try.title": "Try kuron in your browser",
    "try.lead": "Try the same stage as kuron for Mac, in your browser. Describe an idea and the designer AI builds it on a stage; every button you press there is played by the AI. The designer is {design} and the player is {press}.",
    "try.n1": "For people aged 18 or over, in a country or region where Claude is offered.",
    "try.n2": "An AI ({design} and {press}) answers. It can be wrong.",
    "try.n3": "kuron is a personal project, not affiliated with Anthropic.",
    "try.n4": "What you write and what is on the stage are sent to Anthropic's API to make the answers. Do not write personal details such as names, contacts or passwords.",
    "try.n5": "Your conversations and stages stay in this browser only. No account is needed. For the limits, the server records only a number made from your IP address and what you spent.",
    "try.n6": "First come, first served, while the credits set aside for this last. A loose cap per person keeps one visitor from using them all.",
    "try.agree": " I agree to the above", "try.signin": "Sign in with GitHub to start", "try.start": "Start", "try.mac": "Download for Mac",
    "try.preparing": "The try site's server is being set up. Until then, try the Mac app or the previews of shared stages.",
    "try.region": "This country or region is not served. It works only where Claude is offered.", "try.offline": "The server cannot be reached. Please open this page again in a moment.", "try.closed": "The AI is not open right now. The finished examples below always work.", "try.budget": "The credits set aside for this are used up. Thank you! The finished examples below keep working.",
    "try.mine": "You have used your share of the credits. The finished examples below keep working.", "try.first": "Before you ask the AI, please read and agree to the notes above.",
    "try.left": "${usd} left of ${of}. First come, first served, until {until}.", "try.samples": "Play with a finished example (no AI, so it answers at once; nothing to agree to)",
  };
  const pick = () => {
    try { const s = localStorage.getItem("kuron.site.lang"); if (s === "en" || s === "ja" || s === "zh") return s; } catch {}
    const n = String(navigator.language || "en").toLowerCase();
    return n.startsWith("ja") ? "ja" : n.startsWith("zh") ? "zh" : "en";
  };
  let lang = pick();
  window.kuronT = (key, vals = {}) => String((lang === "en" ? EN[key] : T[lang]?.[key]) ?? EN[key] ?? T.ja[key] ?? key).replace(/\{(\w+)\}/g, (m, k) => (k in vals ? vals[k] : m));
  const orig = new WeakMap();
  function apply() {
    document.documentElement.lang = lang === "zh" ? "zh-Hans" : lang;
    for (const n of document.querySelectorAll("[data-t]")) {
      if (!orig.has(n)) orig.set(n, n.innerHTML);
      n.innerHTML = lang === "en" ? orig.get(n) : T[lang]?.[n.dataset.t] ?? orig.get(n);
    }
    for (const attr of ["alt", "title"]) for (const n of document.querySelectorAll(`[data-t-${attr}]`)) {
      const k = "o" + attr[0].toUpperCase() + attr.slice(1); // the attribute as written in the page (English)
      if (!n.dataset[k]) n.dataset[k] = n.getAttribute(attr) || "";
      n.setAttribute(attr, lang === "en" ? n.dataset[k] : T[lang]?.[n.dataset["t" + attr[0].toUpperCase() + attr.slice(1)]] ?? n.dataset[k]);
    }
    for (const b of document.querySelectorAll("[data-lang]")) b.classList.toggle("on", b.dataset.lang === lang);
    document.dispatchEvent(new CustomEvent("kuron-lang", { detail: lang }));
  }
  window.kuronLang = () => lang;
  window.kuronSetLang = (l) => {
    lang = l;
    try { localStorage.setItem("kuron.site.lang", l); localStorage.setItem("kuron.lang", l === "ja" ? "ja" : "en"); } catch {}
    apply();
  };
  const start = () => { for (const b of document.querySelectorAll("[data-lang]")) b.onclick = () => window.kuronSetLang(b.dataset.lang); apply(); };
  document.readyState === "loading" ? document.addEventListener("DOMContentLoaded", start) : start();
})();
