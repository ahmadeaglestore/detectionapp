/* =====================================================================
   AgriHealth AI – app.js
   Offline support (service worker), "Install App" button + popup,
   and the disease library search/filter.
   ===================================================================== */
(function () {
  "use strict";

  var root = document.documentElement.getAttribute("data-root") || "";

  // ---------- service worker: makes the app work offline ----------
  if ("serviceWorker" in navigator) {
    window.addEventListener("load", function () {
      navigator.serviceWorker.register(root + "sw.js", { scope: root || "./" }).catch(function () {});
    });
  }

  // ---------- install: popup on open + "Install App" button in the header ----------
  var installed = (window.matchMedia && window.matchMedia("(display-mode: standalone)").matches) || navigator.standalone === true;
  var deferred = null;
  var banner = document.getElementById("install");
  var btn = document.getElementById("btn-install");
  var help = document.getElementById("install-help");

  if (!installed && btn) btn.hidden = false;      // always offer install on the website

  // Is an APK uploaded in /app/ ? Then the help popup also shows a direct download.
  fetch(root + "app/AgriHealth-AI.apk", { method: "HEAD" }).then(function (r) {
    if (r.ok) document.getElementById("ih-apk").hidden = false;
  }).catch(function () {});

  function popupDismissed() { try { return sessionStorage.getItem("ah-install-no") === "1"; } catch (e) { return false; } }

  window.addEventListener("beforeinstallprompt", function (e) {
    e.preventDefault();
    deferred = e;
    if (banner && !installed && !popupDismissed()) banner.classList.add("show");
  });

  function install() {
    if (banner) banner.classList.remove("show");
    if (deferred) {
      deferred.prompt();
      deferred.userChoice.then(function () { deferred = null; });
    } else if (help) {
      help.hidden = false;                           // browser has no install popup: show the steps
    }
  }
  if (btn) btn.addEventListener("click", install);
  if (banner) {
    banner.querySelector(".yes").addEventListener("click", install);
    banner.querySelector(".no").addEventListener("click", function () {
      banner.classList.remove("show");
      try { sessionStorage.setItem("ah-install-no", "1"); } catch (e) {}
    });
  }
  if (help) {
    document.getElementById("ih-close").addEventListener("click", function () { help.hidden = true; });
    help.addEventListener("click", function (e) { if (e.target === help) help.hidden = true; });
  }
  window.addEventListener("appinstalled", function () {
    if (btn) btn.hidden = true;
    if (banner) banner.classList.remove("show");
  });

  // ---------- disease library: search + crop filter ----------
  var list = document.getElementById("d-list");
  if (list) {
    var search = document.getElementById("d-search");
    var chips = Array.prototype.slice.call(document.querySelectorAll(".chip[data-filter]"));
    var cards = Array.prototype.slice.call(list.querySelectorAll(".d-card"));
    var empty = document.getElementById("d-empty");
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
