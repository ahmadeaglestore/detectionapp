/* =====================================================================
   AgriHealth AI – app.js
   Offline support (service worker), one-tap "Install App" and the
   disease library search/filter.
   ===================================================================== */
(function () {
  "use strict";

  var root = document.documentElement.getAttribute("data-root") || "";
  var $ = function (id) { return document.getElementById(id); };

  // ---------- service worker: makes the app installable + offline ----------
  if ("serviceWorker" in navigator) {
    navigator.serviceWorker.register(root + "sw.js", { scope: root || "./" }).catch(function () {});
  }

  // ---------- install ----------
  var ua = navigator.userAgent || "";
  var isIOS = /iPad|iPhone|iPod/.test(ua) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  var isAndroid = /Android/i.test(ua);
  // apps that open links inside themselves (WhatsApp, Facebook, Instagram…) cannot install web apps
  var inApp = /FBAN|FBAV|Instagram|Line\/|MicroMessenger|Snapchat|TikTok|; wv\)/i.test(ua);
  var installed = (window.matchMedia && window.matchMedia("(display-mode: standalone)").matches) || navigator.standalone === true;

  var deferred = null;
  var banner = $("install"), btn = $("btn-install"), help = $("install-help"), body = $("ih-body"), toast = $("toast");

  if (!installed && btn) btn.hidden = false;

  function showToast(html, ms) {
    if (!toast) return;
    toast.innerHTML = html;
    toast.classList.add("show");
    clearTimeout(showToast.t);
    showToast.t = setTimeout(function () { toast.classList.remove("show"); }, ms || 7000);
  }

  var shortcutTip = '<p class="small muted" style="margin:10px 0 0">No icon after installing? Open your phone <b>Settings → Apps → Chrome → Permissions</b> and allow <b>Home screen shortcuts</b>, then install again. Also check your app list.</p>';

  function chromeIntentUrl() {
    return "intent://" + location.host + location.pathname + location.search + "#Intent;scheme=https;package=com.android.chrome;end";
  }

  function renderHelp() {
    var h = "";
    if (deferred) {
      h = '<p>Tap the button to add AgriHealth AI to your home screen.</p><button class="btn btn-mango btn-full" type="button" id="ih-install">Install now</button>' + (isAndroid ? shortcutTip : "");
    } else if (inApp && isAndroid) {
      h = "<p>This page is open inside another app (like WhatsApp or Facebook), which cannot install apps. Open it in Chrome:</p>" +
          '<a class="btn btn-mango btn-full" href="' + chromeIntentUrl() + '">Open in Chrome</a>' +
          '<p class="small muted" style="margin:10px 0 0">Or tap the menu <b>⋮</b> and choose <b>Open in Chrome</b>.</p>';
    } else if (isIOS) {
      h = '<ol class="install-steps"><li>Open this page in <b>Safari</b>.</li><li>Tap the <b>Share</b> button (square with arrow).</li><li>Choose <b>Add to Home Screen</b>, then <b>Add</b>.</li></ol>';
    } else if (isAndroid) {
      h = '<p id="ih-wait">Getting the app ready… the Install button appears in a few seconds.</p>' +
          '<ol class="install-steps"><li>If it does not appear, tap the Chrome menu <b>⋮</b> (top right).</li><li>Tap <b>Install app</b> or <b>Add to Home screen</b>.</li><li>Tap <b>Install</b>.</li></ol>' + shortcutTip;
    } else {
      h = '<ol class="install-steps"><li>Click the install icon in the address bar, or open the browser menu.</li><li>Choose <b>Install AgriHealth AI</b>.</li></ol>';
    }
    body.innerHTML = h;
    var b = $("ih-install");
    if (b) b.addEventListener("click", doPrompt);
  }

  function doPrompt() {
    if (!deferred) return;
    var e = deferred;
    deferred = null;
    if (help) help.hidden = true;
    if (banner) banner.classList.remove("show");
    e.prompt();
    e.userChoice.then(function (c) {
      if (c && c.outcome === "accepted") {
        showToast("<b>Installing AgriHealth AI…</b> It will appear on your home screen in a few seconds.");
      }
    }).catch(function () {});
  }

  function onInstallClick() {
    if (deferred) { doPrompt(); return; }
    renderHelp();
    if (help) help.hidden = false;
  }

  window.addEventListener("beforeinstallprompt", function (e) {
    e.preventDefault();
    deferred = e;
    if (help && !help.hidden) renderHelp();                 // turn the waiting popup into "Install now"
    var dismissed = false;
    try { dismissed = sessionStorage.getItem("ah-install-no") === "1"; } catch (err) {}
    if (banner && !installed && !dismissed) banner.classList.add("show");
  });

  window.addEventListener("appinstalled", function () {
    installed = true;
    deferred = null;
    if (btn) btn.hidden = true;
    if (banner) banner.classList.remove("show");
    if (help) help.hidden = true;
    showToast("<b>✓ AgriHealth AI is installed.</b> Open it from your home screen or app list.", 9000);
  });

  if (btn) btn.addEventListener("click", onInstallClick);
  if (banner) {
    banner.querySelector(".yes").addEventListener("click", onInstallClick);
    banner.querySelector(".no").addEventListener("click", function () {
      banner.classList.remove("show");
      try { sessionStorage.setItem("ah-install-no", "1"); } catch (err) {}
    });
  }
  // inside WhatsApp/Facebook: show the "Open in Chrome" popup straight away
  if (!installed && inApp && isAndroid && banner) {
    banner.querySelector("p").innerHTML = "<strong>Install AgriHealth AI</strong><br>Open in Chrome to install the app.";
    banner.classList.add("show");
  }
  if (help) {
    $("ih-close").addEventListener("click", function () { help.hidden = true; });
    help.addEventListener("click", function (e) { if (e.target === help) help.hidden = true; });
  }

  // ---------- disease library: search + crop filter ----------
  var list = $("d-list");
  if (list) {
    var search = $("d-search");
    var chips = Array.prototype.slice.call(document.querySelectorAll(".chip[data-filter]"));
    var cards = Array.prototype.slice.call(list.querySelectorAll(".d-card"));
    var empty = $("d-empty");
    var filter = new URLSearchParams(location.search).get("crop") || "all";

    function apply() {
      var q = (search.value || "").trim().toLowerCase();
      var shown = 0;
      cards.forEach(function (c) {
        var okCrop = filter === "all" || c.getAttribute("data-crop") === filter ||
          (filter === "ai" && c.getAttribute("data-ai") === "1");
        var okText = !q || c.getAttribute("data-search").indexOf(q) !== -1;
        var show = okCrop && okText;
        c.hidden = !show;
        if (show) shown++;
      });
      chips.forEach(function (ch) { ch.setAttribute("aria-pressed", String(ch.getAttribute("data-filter") === filter)); });
      empty.hidden = shown !== 0;
    }
    chips.forEach(function (ch) {
      ch.addEventListener("click", function () { filter = ch.getAttribute("data-filter"); apply(); });
    });
    search.addEventListener("input", apply);
    apply();
  }
})();
