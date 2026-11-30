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
    let recentMenu = NSMenu(title: "最近のフォルダ")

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
        guard let root = kuronRoot() else { return showMessage("kuron の場所が見つかりません", "このアプリを作り直すか、環境変数 KURON_ROOT に kuron のフォルダを指定してください。") }
        guard let node = nodePath() else { return showMessage("Node.js が見つかりません", "Homebrew などで Node.js（v20 以上）を入れてから、もう一度開いてください。") }
        showMessage("kuron を起動しています…", "")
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
                self.showMessage("kuron のサーバーが止まりました", "終了コード \(proc.terminationStatus)。表示 › 再読み込み（⌘R）で起動し直せます。")
                self.server = nil
            }
        }
        do { try p.run(); server = p } catch { showMessage("kuron を起動できません", error.localizedDescription) }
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
        let a = NSAlert(); a.messageText = message; a.addButton(withTitle: "OK"); a.addButton(withTitle: "キャンセル")
        completionHandler(a.runModal() == .alertFirstButtonReturn)
    }
    func webView(_ webView: WKWebView, runJavaScriptTextInputPanelWithPrompt prompt: String, defaultText: String?, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping (String?) -> Void) {
        let a = NSAlert(); a.messageText = prompt; a.addButton(withTitle: "OK"); a.addButton(withTitle: "キャンセル")
        let field = NSTextField(frame: NSRect(x: 0, y: 0, width: 320, height: 24)); field.stringValue = defaultText ?? ""
        a.accessoryView = field
        completionHandler(a.runModal() == .alertFirstButtonReturn ? field.stringValue : nil)
    }

    // MARK: - what the page asks of the Mac
    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
        guard let body = message.body as? [String: Any], let type = body["type"] as? String else { return }
        let id = body["id"] as? Int ?? 0
        switch type {
        case "pickFolder":
            pickFolder { path in self.reply(id, path) }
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
    func pickFolder(_ done: @escaping (String?) -> Void) {
        let panel = NSOpenPanel()
        panel.canChooseDirectories = true
        panel.canChooseFiles = false
        panel.allowsMultipleSelection = false
        panel.canCreateDirectories = true
        panel.prompt = "開く"
        panel.message = "kuron で開くフォルダを選んでください"
        panel.beginSheetModal(for: window) { resp in
            guard resp == .OK, let url = panel.url else { return done(nil) }
            self.remember(url.path)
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
            item("kuron について", #selector(NSApplication.orderFrontStandardAboutPanel(_:)), target: NSApp),
            .separator(),
            item("設定…", #selector(openSettings), ",", target: self),
            .separator(),
            item("kuron を隠す", #selector(NSApplication.hide(_:)), "h", target: NSApp),
            item("ほかを隠す", #selector(NSApplication.hideOtherApplications(_:)), "h", [.command, .option], target: NSApp),
            item("すべてを表示", #selector(NSApplication.unhideAllApplications(_:)), target: NSApp),
            .separator(),
            item("kuron を終了", #selector(NSApplication.terminate(_:)), "q", target: NSApp),
        ])
        let recent = NSMenuItem(title: "最近のフォルダ", action: nil, keyEquivalent: "")
        recentMenu.delegate = self
        recent.submenu = recentMenu
        menu("ファイル", [
            item("フォルダを開く…", #selector(openFolderMenu), "o", target: self),
            recent,
            .separator(),
            item("新しい会話", #selector(newConversation), "n", target: self),
            item("フォルダを Finder で表示", #selector(revealFolder), "r", [.command, .shift], target: self),
            .separator(),
            item("ウィンドウを閉じる", #selector(NSWindow.performClose(_:)), "w"),
        ])
        menu("編集", [
            item("取り消す", Selector(("undo:")), "z"),
            item("やり直す", Selector(("redo:")), "z", [.command, .shift]),
            .separator(),
            item("カット", #selector(NSText.cut(_:)), "x"),
            item("コピー", #selector(NSText.copy(_:)), "c"),
            item("ペースト", #selector(NSText.paste(_:)), "v"),
            item("すべてを選択", #selector(NSText.selectAll(_:)), "a"),
        ])
        menu("表示", [
            item("再読み込み", #selector(reload), "r", target: self),
            item("実際のサイズ", #selector(zoomReset), "0", target: self),
            item("拡大", #selector(zoomIn), "+", target: self),
            item("縮小", #selector(zoomOut), "-", target: self),
            .separator(),
            item("入力欄へ移動", #selector(focusComposer), "l", target: self),
            item("フルスクリーン", #selector(NSWindow.toggleFullScreen(_:)), "f", [.command, .control]),
        ])
        menu("ウインドウ", [
            item("しまう", #selector(NSWindow.performMiniaturize(_:)), "m"),
            item("拡大／縮小", #selector(NSWindow.performZoom(_:))),
            .separator(),
            item("すべてを手前に移動", #selector(NSApplication.arrangeInFront(_:)), target: NSApp),
        ])
        menu("ヘルプ", [item("kuron の使い方", #selector(openHelp), target: self)])
        NSApp.mainMenu = main
    }
    func menuNeedsUpdate(_ menu: NSMenu) {
        menu.removeAllItems()
        let recent = defaults.stringArray(forKey: "recentFolders") ?? []
        if recent.isEmpty { menu.addItem(NSMenuItem(title: "（まだありません）", action: nil, keyEquivalent: "")) }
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
