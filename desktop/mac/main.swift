// kuron for Mac: a window around the kuron desktop host. It starts `kuron app` with Node, shows its page, and gives
// the page what a Mac app should have: a folder picker, recent folders, drag and drop, menus, notifications, a
// badge, and the list of windows the screen recorder can follow. The host itself decides nothing here.
import Cocoa
import WebKit
import UserNotifications

final class DropWebView: WKWebView {
    var onFolder: ((String) -> Void)?
    private func folder(_ info: NSDraggingInfo) -> String? {
        guard let urls = info.draggingPasteboard.readObjects(forClasses: [NSURL.self], options: [.urlReadingFileURLsOnly: true]) as? [URL], let url = urls.first else { return nil }
        var isDir: ObjCBool = false
        return FileManager.default.fileExists(atPath: url.path, isDirectory: &isDir) && isDir.boolValue ? url.path : nil
    }
    override func draggingEntered(_ sender: NSDraggingInfo) -> NSDragOperation {
        folder(sender) != nil ? .copy : super.draggingEntered(sender)
    }
    override func performDragOperation(_ sender: NSDraggingInfo) -> Bool {
        if let path = folder(sender) { onFolder?(path); return true }
        return super.performDragOperation(sender)
    }
}

final class AppDelegate: NSObject, NSApplicationDelegate, WKScriptMessageHandler, WKNavigationDelegate, WKUIDelegate, NSMenuDelegate {
    var window: NSWindow!
    var web: DropWebView!
    var server: Process?
    var host: String?
    var quitting = false
    let defaults = UserDefaults.standard
    let recentMenu = NSMenu()

    func applicationDidFinishLaunching(_ notification: Notification) {
        buildMenu()
        buildWindow()
        UNUserNotificationCenter.current().requestAuthorization(options: [.alert, .sound]) { _, _ in }
        startServer(folder: defaults.string(forKey: "lastFolder"))
    }
    func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool { true }
    func applicationWillTerminate(_ notification: Notification) {
        quitting = true
        server?.terminate()
    }

    // MARK: - where kuron and Node are
    func kuronRoot() -> String? {
        let candidates = [ProcessInfo.processInfo.environment["KURON_ROOT"], Bundle.main.object(forInfoDictionaryKey: "KuronRoot") as? String, Bundle.main.resourceURL?.appendingPathComponent("kuron").path]
        return candidates.compactMap { $0 }.first { FileManager.default.fileExists(atPath: $0 + "/bin/kuron.js") }
    }
    func nodePath() -> String? {
        for p in ["/opt/homebrew/bin/node", "/usr/local/bin/node", "/usr/bin/node"] where FileManager.default.isExecutableFile(atPath: p) { return p }
        let p = Process()
        p.executableURL = URL(fileURLWithPath: "/bin/zsh")
        p.arguments = ["-lc", "command -v node"]
        let pipe = Pipe()
        p.standardOutput = pipe
        try? p.run()
        p.waitUntilExit()
        let s = String(data: pipe.fileHandleForReading.readDataToEndOfFile(), encoding: .utf8)?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
        return s.isEmpty ? nil : s
    }

    // MARK: - the host
    func startServer(folder: String?) {
        guard let root = kuronRoot() else { return showMessage(L("kuron の場所が見つかりません", "Can't find kuron"), L("このアプリを作り直すか、環境変数 KURON_ROOT に kuron のフォルダを指定してください。", "Rebuild this app, or set the environment variable KURON_ROOT to the kuron folder.")) }
        guard let node = nodePath() else { return showMessage(L("Node.js が見つかりません", "Can't find Node.js"), L("Homebrew などで Node.js（v20 以上）を入れてから、もう一度開いてください。", "Install Node.js (v20 or later), with Homebrew for example, then open the app again.")) }
        showMessage(L("kuron を起動しています…", "Starting kuron…"), "")
        let p = Process()
        p.executableURL = URL(fileURLWithPath: node)
        var args = [root + "/bin/kuron.js", "app", "--port", "0", "--exit-with-stdin"]
        if let f = folder, FileManager.default.fileExists(atPath: f) { args += ["--folder", f] }
        p.arguments = args
        var env = ProcessInfo.processInfo.environment
        env["PATH"] = "/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin:" + (env["PATH"] ?? "")
        p.environment = env
        p.currentDirectoryURL = URL(fileURLWithPath: root)
        p.standardInput = Pipe() // the host leaves when this app does, even after a crash
        let out = Pipe(), err = Pipe()
        p.standardOutput = out
        p.standardError = err
        var pending = ""
        out.fileHandleForReading.readabilityHandler = { [weak self] h in
            guard let s = String(data: h.availableData, encoding: .utf8), !s.isEmpty else { return }
            pending += s
            while let r = pending.range(of: "\n") {
                let line = String(pending[..<r.lowerBound])
                pending.removeSubrange(..<r.upperBound)
                if line.hasPrefix("KURON_APP_URL ") {
                    let url = String(line.dropFirst("KURON_APP_URL ".count))
                    DispatchQueue.main.async { self?.load(url) }
                }
            }
        }
        err.fileHandleForReading.readabilityHandler = { h in
            let d = h.availableData
            if !d.isEmpty { FileHandle.standardError.write(d) }
        }
        p.terminationHandler = { [weak self] proc in
            DispatchQueue.main.async {
                guard let self = self, !self.quitting else { return }
                self.showMessage(self.L("kuron のサーバーが止まりました", "kuron's server stopped"), self.L("終了コード \(proc.terminationStatus)。表示 › 再読み込み（⌘R）で起動し直せます。", "Exit code \(proc.terminationStatus). View › Reload (⌘R) starts it again."))
                self.server = nil
            }
        }
        do { try p.run(); server = p } catch { showMessage(L("kuron を起動できません", "Can't start kuron"), error.localizedDescription) }
    }
    func load(_ url: String) {
        guard let u = URL(string: url) else { return }
        host = (u.host ?? "") + ":" + String(u.port ?? 0)
        web.load(URLRequest(url: u))
    }
    func showMessage(_ title: String, _ detail: String) {
        let esc = { (s: String) in s.replacingOccurrences(of: "&", with: "&amp;").replacingOccurrences(of: "<", with: "&lt;") }
        web.loadHTMLString("<html><body style=\"font:15px -apple-system;display:flex;align-items:center;justify-content:center;height:90vh;color:#5f5e66;background:transparent\"><div style=\"text-align:center\"><div style=\"font-size:18px;color:#1c1c1f;margin-bottom:8px\">\(esc(title))</div><div>\(esc(detail))</div></div></body></html>", baseURL: nil)
    }

    // MARK: - window
    func buildWindow() {
        let config = WKWebViewConfiguration()
        config.userContentController.add(self, name: "kuron")
        // The page's own storage does not outlive the app, so the language it chose comes back from here.
        if let kept = defaults.string(forKey: "lang") {
            let lang = kept == "en" ? "en" : "ja"
            config.userContentController.addUserScript(WKUserScript(source: "try { if (!localStorage.getItem('kuron.lang')) localStorage.setItem('kuron.lang', '" + lang + "') } catch (e) {}", injectionTime: .atDocumentStart, forMainFrameOnly: true))
        }
        config.websiteDataStore = .nonPersistent()
        web = DropWebView(frame: .zero, configuration: config)
        web.navigationDelegate = self
        web.uiDelegate = self
        if #available(macOS 13.3, *) { web.isInspectable = true }
        web.setValue(false, forKey: "drawsBackground")
        web.onFolder = { [weak self] path in self?.openFolder(path) }
        window = NSWindow(contentRect: NSRect(x: 0, y: 0, width: 1440, height: 900), styleMask: [.titled, .closable, .miniaturizable, .resizable], backing: .buffered, defer: false)
        window.title = "kuron"
        window.minSize = NSSize(width: 900, height: 600)
        window.contentView = web
        window.center()
        window.setFrameAutosaveName("KuronMainWindow")
        window.tabbingMode = .disallowed
        window.makeKeyAndOrderFront(nil)
        NSApp.activate(ignoringOtherApps: true)
    }
    // Only the host's own page stays in the window; any other link opens in the browser.
    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        guard let url = action.request.url else { return decisionHandler(.cancel) }
        if url.scheme == "about" || (url.host.map { $0 + ":" + String(url.port ?? 0) } == host) { return decisionHandler(.allow) }
        if url.scheme == "http" || url.scheme == "https" { NSWorkspace.shared.open(url) }
        decisionHandler(.cancel)
    }
    func webView(_ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration, for action: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
        if let url = action.request.url, url.scheme == "http" || url.scheme == "https" { NSWorkspace.shared.open(url) }
        return nil
    }
    func webView(_ webView: WKWebView, runJavaScriptAlertPanelWithMessage message: String, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping () -> Void) {
        let a = NSAlert(); a.messageText = message; a.runModal(); completionHandler()
    }
    func webView(_ webView: WKWebView, runJavaScriptConfirmPanelWithMessage message: String, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping (Bool) -> Void) {
        let a = NSAlert(); a.messageText = message; a.addButton(withTitle: "OK"); a.addButton(withTitle: L("キャンセル", "Cancel"))
        completionHandler(a.runModal() == .alertFirstButtonReturn)
    }
    func webView(_ webView: WKWebView, runJavaScriptTextInputPanelWithPrompt prompt: String, defaultText: String?, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping (String?) -> Void) {
        let a = NSAlert(); a.messageText = prompt; a.addButton(withTitle: "OK"); a.addButton(withTitle: L("キャンセル", "Cancel"))
        let field = NSTextField(frame: NSRect(x: 0, y: 0, width: 320, height: 24)); field.stringValue = defaultText ?? ""
        a.accessoryView = field
        completionHandler(a.runModal() == .alertFirstButtonReturn ? field.stringValue : nil)
    }

    // A file field of the page (＋ beside the message box, a file field on the stage): without this, WebKit opens nothing.
    func webView(_ webView: WKWebView, runOpenPanelWith parameters: WKOpenPanelParameters, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping ([URL]?) -> Void) {
        let panel = NSOpenPanel()
        panel.canChooseFiles = true
        panel.canChooseDirectories = parameters.allowsDirectories
        panel.allowsMultipleSelection = parameters.allowsMultipleSelection
        panel.beginSheetModal(for: window) { resp in completionHandler(resp == .OK ? panel.urls : nil) }
    }

    // MARK: - what the page asks of the Mac
    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
        guard let body = message.body as? [String: Any], let type = body["type"] as? String else { return }
        let id = body["id"] as? Int ?? 0
        switch type {
        case "pickFolder":
            pickFolder(toRead: body["read"] as? Bool ?? false) { path in self.reply(id, path) }
        case "setTitle":
            window.title = body["title"] as? String ?? "kuron"; reply(id, true)
        case "setBadge":
            let t = body["text"] as? String ?? ""
            NSApp.dockTile.badgeLabel = t.isEmpty ? nil : t; reply(id, true)
        case "notify":
            notify(body["title"] as? String ?? "kuron", body["body"] as? String ?? ""); reply(id, true)
        case "windows":
            reply(id, windows())
        case "reveal":
            if let p = body["path"] as? String { NSWorkspace.shared.activateFileViewerSelecting([URL(fileURLWithPath: p)]) }
            reply(id, true)
        case "openURL":
            if let s = body["url"] as? String, let u = URL(string: s), u.scheme == "http" || u.scheme == "https" { NSWorkspace.shared.open(u) }
            reply(id, true)
        case "setLang":
            let lang = (body["lang"] as? String) == "en" ? "en" : "ja"
            if defaults.string(forKey: "lang") != lang { defaults.set(lang, forKey: "lang"); buildMenu() }
            reply(id, true)
        default:
            reply(id, nil)
        }
    }
    func reply(_ id: Int, _ value: Any?) {
        let json: String
        if let v = value, let d = try? JSONSerialization.data(withJSONObject: v, options: [.fragmentsAllowed]), let s = String(data: d, encoding: .utf8) { json = s } else { json = "null" }
        web.evaluateJavaScript("window.kuronNative && window.kuronNative.resolve(\(id), \(json))")
    }
    func emit(_ type: String, _ payload: [String: Any] = [:]) {
        let d = (try? JSONSerialization.data(withJSONObject: payload)) ?? Data("{}".utf8)
        web.evaluateJavaScript("window.kuronNative && window.kuronNative.emit(\"\(type)\", \(String(data: d, encoding: .utf8) ?? "{}"))")
    }
    // toRead: a folder the designer may read beside the open one; it is not opened, so it is not remembered as one
    func pickFolder(toRead: Bool = false, _ done: @escaping (String?) -> Void) {
        let panel = NSOpenPanel()
        panel.canChooseDirectories = true
        panel.canChooseFiles = false
        panel.allowsMultipleSelection = false
        panel.canCreateDirectories = !toRead
        panel.prompt = toRead ? L("読ませる", "Let it read") : L("開く", "Open")
        panel.message = toRead ? L("設計役に読ませるフォルダを選んでください（書き換えはできません）", "Choose a folder the designer may read (it cannot change it)") : L("kuron で開くフォルダを選んでください", "Choose a folder to open in kuron")
        panel.beginSheetModal(for: window) { resp in
            guard resp == .OK, let url = panel.url else { return done(nil) }
            if !toRead { self.remember(url.path) }
            done(url.path)
        }
    }
    func openFolder(_ path: String) {
        remember(path)
        emit("openFolder", ["path": path])
    }
    func remember(_ path: String) {
        defaults.set(path, forKey: "lastFolder")
        var recent = defaults.stringArray(forKey: "recentFolders") ?? []
        recent.removeAll { $0 == path }
        recent.insert(path, at: 0)
        defaults.set(Array(recent.prefix(10)), forKey: "recentFolders")
    }
    func notify(_ title: String, _ body: String) {
        guard !NSApp.isActive else { return }
        let c = UNMutableNotificationContent()
        c.title = title
        c.body = body
        UNUserNotificationCenter.current().add(UNNotificationRequest(identifier: UUID().uuidString, content: c, trigger: nil))
    }
    // The windows the recorder can follow (their titles appear only once screen recording is allowed).
    func windows() -> [[String: Any]] {
        guard let info = CGWindowListCopyWindowInfo([.optionOnScreenOnly, .excludeDesktopElements], kCGNullWindowID) as? [[String: Any]] else { return [] }
        let me = ProcessInfo.processInfo.processIdentifier
        return info.compactMap { w in
            guard (w[kCGWindowLayer as String] as? Int) == 0, let id = w[kCGWindowNumber as String] as? Int, let owner = w[kCGWindowOwnerName as String] as? String, (w[kCGWindowOwnerPID as String] as? Int32) != me else { return nil }
            if let b = w[kCGWindowBounds as String] as? [String: Any], let width = b["Width"] as? Double, width < 120 { return nil }
            return ["id": id, "owner": owner, "name": w[kCGWindowName as String] as? String ?? ""]
        }
    }

    // MARK: - the Mac's own words, in the page's language (kept by setLang; until the page has said it, the system's)
    func L(_ ja: String, _ en: String) -> String {
        let lang = defaults.string(forKey: "lang") ?? (Locale.preferredLanguages.first?.hasPrefix("ja") == false ? "en" : "ja")
        return lang == "en" ? en : ja
    }

    // MARK: - menus
    func buildMenu() {
        let main = NSMenu()
        func item(_ title: String, _ action: Selector?, _ key: String = "", _ mods: NSEvent.ModifierFlags = .command, target: AnyObject? = nil) -> NSMenuItem {
            let i = NSMenuItem(title: title, action: action, keyEquivalent: key)
            i.keyEquivalentModifierMask = mods
            i.target = target
            return i
        }
        func menu(_ title: String, _ items: [NSMenuItem]) {
            let top = NSMenuItem()
            let m = NSMenu(title: title)
            items.forEach { m.addItem($0) }
            top.submenu = m
            main.addItem(top)
        }
        menu("kuron", [
            item(L("kuron について", "About kuron"), #selector(NSApplication.orderFrontStandardAboutPanel(_:)), target: NSApp),
            .separator(),
            item(L("設定…", "Settings…"), #selector(openSettings), ",", target: self),
            .separator(),
            item(L("kuron を隠す", "Hide kuron"), #selector(NSApplication.hide(_:)), "h", target: NSApp),
            item(L("ほかを隠す", "Hide Others"), #selector(NSApplication.hideOtherApplications(_:)), "h", [.command, .option], target: NSApp),
            item(L("すべてを表示", "Show All"), #selector(NSApplication.unhideAllApplications(_:)), target: NSApp),
            .separator(),
            item(L("kuron を終了", "Quit kuron"), #selector(NSApplication.terminate(_:)), "q", target: NSApp),
        ])
        let recent = NSMenuItem(title: L("最近のフォルダ", "Recent Folders"), action: nil, keyEquivalent: "")
        recentMenu.title = L("最近のフォルダ", "Recent Folders")
        recentMenu.delegate = self
        // A menu has one parent, and the menus are built again when the language changes: let go of the old one first.
        recentMenu.supermenu?.items.first(where: { $0.submenu === recentMenu })?.submenu = nil
        recent.submenu = recentMenu
        menu(L("ファイル", "File"), [
            item(L("フォルダを開く…", "Open Folder…"), #selector(openFolderMenu), "o", target: self),
            recent,
            .separator(),
            item(L("新しい会話", "New Conversation"), #selector(newConversation), "n", target: self),
            item(L("フォルダを Finder で表示", "Show Folder in Finder"), #selector(revealFolder), "r", [.command, .shift], target: self),
            .separator(),
            item(L("ウィンドウを閉じる", "Close Window"), #selector(NSWindow.performClose(_:)), "w"),
        ])
        menu(L("編集", "Edit"), [
            item(L("取り消す", "Undo"), Selector(("undo:")), "z"),
            item(L("やり直す", "Redo"), Selector(("redo:")), "z", [.command, .shift]),
            .separator(),
            item(L("カット", "Cut"), #selector(NSText.cut(_:)), "x"),
            item(L("コピー", "Copy"), #selector(NSText.copy(_:)), "c"),
            item(L("ペースト", "Paste"), #selector(NSText.paste(_:)), "v"),
            item(L("すべてを選択", "Select All"), #selector(NSText.selectAll(_:)), "a"),
        ])
        menu(L("表示", "View"), [
            item(L("再読み込み", "Reload"), #selector(reload), "r", target: self),
            item(L("実際のサイズ", "Actual Size"), #selector(zoomReset), "0", target: self),
            item(L("拡大", "Zoom In"), #selector(zoomIn), "+", target: self),
            item(L("縮小", "Zoom Out"), #selector(zoomOut), "-", target: self),
            .separator(),
            item(L("入力欄へ移動", "Go to Message Box"), #selector(focusComposer), "l", target: self),
            item(L("フルスクリーン", "Enter Full Screen"), #selector(NSWindow.toggleFullScreen(_:)), "f", [.command, .control]),
        ])
        menu(L("ウインドウ", "Window"), [
            item(L("しまう", "Minimize"), #selector(NSWindow.performMiniaturize(_:)), "m"),
            item(L("拡大／縮小", "Zoom"), #selector(NSWindow.performZoom(_:))),
            .separator(),
            item(L("すべてを手前に移動", "Bring All to Front"), #selector(NSApplication.arrangeInFront(_:)), target: NSApp),
        ])
        menu(L("ヘルプ", "Help"), [item(L("kuron の使い方", "kuron Help"), #selector(openHelp), target: self)])
        NSApp.mainMenu = main
    }
    func menuNeedsUpdate(_ menu: NSMenu) {
        menu.removeAllItems()
        let recent = defaults.stringArray(forKey: "recentFolders") ?? []
        if recent.isEmpty { menu.addItem(NSMenuItem(title: L("（まだありません）", "(none yet)"), action: nil, keyEquivalent: "")) }
        for p in recent {
            let i = NSMenuItem(title: p, action: #selector(openRecent(_:)), keyEquivalent: "")
            i.target = self
            i.representedObject = p
            menu.addItem(i)
        }
    }
    @objc func openRecent(_ sender: NSMenuItem) { if let p = sender.representedObject as? String { openFolder(p) } }
    @objc func openFolderMenu() { pickFolder { path in if let p = path { self.emit("openFolder", ["path": p]) } } }
    @objc func newConversation() { emit("newConversation") }
    @objc func openSettings() { emit("settings") }
    @objc func focusComposer() { emit("focusComposer") }
    @objc func revealFolder() { if let p = defaults.string(forKey: "lastFolder") { NSWorkspace.shared.activateFileViewerSelecting([URL(fileURLWithPath: p)]) } }
    @objc func reload() {
        if server == nil { startServer(folder: defaults.string(forKey: "lastFolder")) } else { web.reload() }
    }
    @objc func zoomReset() { web.pageZoom = 1 }
    @objc func zoomIn() { web.pageZoom = min(2, web.pageZoom + 0.1) }
    @objc func zoomOut() { web.pageZoom = max(0.6, web.pageZoom - 0.1) }
    @objc func openHelp() {
        if let root = kuronRoot() { NSWorkspace.shared.open(URL(fileURLWithPath: root + "/docs/DESKTOP.ja.md")) }
    }
}

let app = NSApplication.shared
let delegate = AppDelegate()
app.delegate = delegate
app.setActivationPolicy(.regular)
app.run()
