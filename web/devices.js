// The device models the person can pick in edit mode, with the screen size a browser's device list gives each of them
// (CSS pixels, upright). Plain data, like a browser's own list: the face draws the screen at that size and scales the
// whole device down to fit the stage, so a page lays out as it would on the real thing.
(function () {
  const list = [
    // iPhone
    ["iPhone", "iPhone SE", "phone", 375, 667],
    ["iPhone", "iPhone 13 mini", "phone", 375, 812],
    ["iPhone", "iPhone 14", "phone", 390, 844],
    ["iPhone", "iPhone 15", "phone", 393, 852],
    ["iPhone", "iPhone 15 Pro Max", "phone", 430, 932],
    ["iPhone", "iPhone 16 Pro", "phone", 402, 874],
    ["iPhone", "iPhone 16 Pro Max", "phone", 440, 956],
    ["iPhone", "iPhone XR", "phone", 414, 896],
    // Android
    ["Android", "Pixel 7", "phone", 412, 915],
    ["Android", "Galaxy S8+", "phone", 360, 740],
    ["Android", "Galaxy S20 Ultra", "phone", 412, 915],
    ["Android", "Galaxy A51", "phone", 412, 914],
    ["Android", "Galaxy Z Fold 5（閉じた形）", "phone", 344, 882],
    // tablets
    ["タブレット", "iPad mini", "phone", 768, 1024],
    ["タブレット", "iPad Air", "phone", 820, 1180],
    ["タブレット", "iPad Pro 12.9″", "phone", 1024, 1366],
    ["タブレット", "Surface Pro 7", "phone", 912, 1368],
    // computers, in a browser
    ["パソコン（ブラウザ）", "ノート 1366×768", "website", 1366, 768],
    ["パソコン（ブラウザ）", "ノート 1536×864", "website", 1536, 864],
    ["パソコン（ブラウザ）", "MacBook Air 13″（1440×900）", "website", 1440, 900],
    ["パソコン（ブラウザ）", "デスクトップ 1920×1080", "website", 1920, 1080],
    ["パソコン（ブラウザ）", "1280×800", "website", 1280, 800],
    // computers, an app of its own
    ["パソコンのアプリ", "Mac のアプリ（1440×900）", "desktop", 1440, 900],
    ["パソコンのアプリ", "Windows のアプリ（1366×768）", "desktop", 1366, 768],
    // watches
    ["時計", "Apple Watch 41mm", "watch", 176, 215],
    ["時計", "Apple Watch 45mm", "watch", 198, 242],
    // the rest: drawn as before, at the face's own size
    ["そのほか", "案内板・タッチパネル", "panel", 0, 0],
    ["そのほか", "端末の画面（ターミナル）", "terminal", 0, 0],
    ["そのほか", "小さな機器（IoT）", "iot", 0, 0],
  ];
  const BROWSERS = ["Chrome", "Edge", "Safari", "Firefox"];
  window.KuronDevices = {
    list: list.map(([group, name, frame, w, h]) => ({ group, name, frame, viewport: w && h ? { w, h } : null })),
    BROWSERS,
    // "MacBook Air 13″（1440×900） · Safari" → the model and the browser
    parse(platform) {
      const [model, browser] = String(platform || "").split(" · ");
      return { model: model || "", browser: BROWSERS.includes(browser) ? browser : "" };
    },
  };
})();
