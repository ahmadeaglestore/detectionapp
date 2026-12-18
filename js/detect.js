/* =====================================================================
   AgriHealth AI – detect.js
   The "Check a Leaf" screen: choose crop, take/choose a photo,
   run the on-device ML model (model.js) and show the result.
   ===================================================================== */
(function () {
  "use strict";

  var D = window.AH_DATA.diseases;
  var $ = function (id) { return document.getElementById(id); };

  var crop = new URLSearchParams(location.search).get("crop") === "sugarcane" ? "sugarcane" : "mango";
  var photo = null;            // <img> of the chosen photo
  var lastResult = null;

  var cropBtns = Array.prototype.slice.call(document.querySelectorAll(".seg button"));
  var drop = $("drop"), stage = $("stage"), img = $("photo"), heat = $("heat");
  var btnCheck = $("btn-check"), statusText = $("status-text"), bar = $("progress-bar"), progressWrap = $("progress");
  var result = $("result");

  // ---------- crop switch ----------
  function setCrop(c) {
    crop = c;
    cropBtns.forEach(function (b) { b.setAttribute("aria-pressed", String(b.getAttribute("data-crop") === c)); });
    $("crop-name").textContent = c === "mango" ? "mango" : "sugarcane";
    hideResult();
    if (photo && AHModel.isReady()) runCheck();
  }
  cropBtns.forEach(function (b) { b.addEventListener("click", function () { setCrop(b.getAttribute("data-crop")); }); });
  setCrop(crop);

  // ---------- load the ML model (once; cached for offline use) ----------
  function setStatus(text, p) {
    statusText.textContent = text;
    progressWrap.hidden = p == null;
    if (p != null) bar.style.width = Math.round(p * 100) + "%";
  }
  setStatus("Loading AI model…", 0);
  var ready = AHModel.load("", function (p) { setStatus("Loading AI model… " + Math.round(p * 100) + "%", p); })
    .then(function () {
      setStatus("AI model ready – runs on this device, no internet needed.", null);
      btnCheck.disabled = !photo;
    })
    .catch(function () {
      setStatus("Could not load the AI model. Check your internet once, then reopen this page.", null);
    });

  // ---------- choose photo ----------
  function onFile(e) {
    var file = e.target.files && e.target.files[0];
    e.target.value = "";
    if (!file) return;
    if (!/^image\//.test(file.type)) { alert("Please choose a photo (JPG or PNG)."); return; }
    var url = URL.createObjectURL(file);
    var im = new Image();
    im.onload = function () {
      photo = im;
      img.src = url;
      drop.classList.add("has-photo");
      $("drop-empty").hidden = true;
      stage.hidden = false;
      heat.style.opacity = 0;
      hideResult();
      btnCheck.disabled = !AHModel.isReady();
      if (AHModel.isReady()) runCheck();
    };
    im.onerror = function () { alert("This photo could not be opened. Please try another one."); };
    im.src = url;
  }
  $("in-camera").addEventListener("change", onFile);
  $("in-gallery").addEventListener("change", onFile);
  drop.addEventListener("click", function () { if (!photo) $("in-gallery").click(); });

  // ---------- run the model ----------
  function runCheck() {
    if (!photo) return;
    btnCheck.disabled = true;
    stage.classList.add("scanning");
    ready.then(function () {
      // small delay so the scanning animation is visible
      return new Promise(function (r) { setTimeout(r, 450); });
    }).then(function () {
      return AHModel.predict(photo, crop);
    }).then(function (r) {
      lastResult = r;
      stage.classList.remove("scanning");
      btnCheck.disabled = false;
      showResult(r);
    }).catch(function (err) {
      stage.classList.remove("scanning");
      btnCheck.disabled = false;
      alert("Something went wrong: " + err.message);
    });
  }
  btnCheck.addEventListener("click", runCheck);

  // ---------- heatmap ----------
  function placeHeatmap() {
    if (!lastResult || !lastResult.valid) return;
    // area where the photo is actually drawn (object-fit: contain)
    var bw = img.clientWidth, bh = img.clientHeight;
    var r = Math.min(bw / img.naturalWidth, bh / img.naturalHeight);
    var w = Math.round(img.naturalWidth * r), h = Math.round(img.naturalHeight * r);
    heat.style.left = Math.round((bw - w) / 2) + "px";
    heat.style.top = Math.round((bh - h) / 2) + "px";
    heat.style.width = w + "px";
    heat.style.height = h + "px";
    AHModel.drawHeatmap(heat, lastResult.cam, w, h);
  }
  window.addEventListener("resize", placeHeatmap);

  // ---------- result card ----------
  function hideResult() { result.classList.remove("show"); heat.style.opacity = 0; lastResult = null; }

  function pct(v) { return Math.round(v * 1000) / 10; }

  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); }

  function showResult(r) {
    var html = "";
    if (!r.valid) {
      html =
        '<div class="card"><div class="note red"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="9"/><path d="M12 8v5M12 16h.01"/></svg>' +
        "<p><strong>This does not look like a " + crop + " leaf.</strong> The AI found it " + pct(r.notLeaf) +
        "% likely to be something else (a person, wall, ground…). Please take a clear photo of one leaf.</p></div></div>";
      result.innerHTML = html;
      result.classList.add("show");
      return;
    }
    if (r.notThisCrop && !r.forced) {
      var name = crop === "mango" ? "mango" : "sugarcane";
      html = '<div class="card"><div class="note red"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="9"/><path d="M12 8v5M12 16h.01"/></svg>';
      if (r.otherCrop) {
        html += "<p><strong>This looks like a " + r.otherCrop + " leaf, not " + name + ".</strong> Switch the crop to check it correctly.</p></div>";
        html += '<div class="res-actions"><button class="btn btn-primary" type="button" id="btn-switch">Check as ' + r.otherCrop + '</button><button class="btn btn-ghost" type="button" id="btn-force">Show ' + name + " result anyway</button></div></div>";
      } else {
        html += "<p><strong>This does not look like a " + name + " leaf.</strong> The AI is only " + pct(r.cropMatch) + "% sure it is one. Please take a clear, close photo of a single " + name + " leaf.</p></div>";
        html += '<div class="res-actions"><button class="btn btn-primary" type="button" id="btn-again">Take another photo</button><button class="btn btn-ghost" type="button" id="btn-force">Show result anyway</button></div></div>';
      }
      result.innerHTML = html;
      result.classList.add("show");
      var sw = $("btn-switch"), fo = $("btn-force"), ag = $("btn-again");
      if (sw) sw.addEventListener("click", function () { setCrop(r.otherCrop); });
      if (fo) fo.addEventListener("click", function () { r.forced = true; showResult(r); });
      if (ag) ag.addEventListener("click", function () { $("in-camera").click(); });
      return;
    }
    var top = r.predictions[0], info = D[top.slug];
    var healthy = /healthy$/.test(top.slug);
    var color = r.uncertain ? "var(--mango)" : healthy ? "var(--green-600)" : "var(--red)";
    html += '<div class="card">';
    html += '<div class="res-top"><div class="ring" style="--p:' + pct(top.confidence) + ";--ring:" + color + '"><span>' + Math.round(top.confidence * 100) + "%</span></div>";
    html += '<div><div class="res-label">' + (healthy ? "Result" : "Most likely") + "</div><h2>" + esc(info.name) + "</h2><p>" + esc(info.type) + " · " + esc(info.short) + "</p></div></div>";

    if (r.uncertain) {
      html += '<div class="note amber" style="margin-top:14px"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 9v4M12 17h.01"/><path d="M10.3 3.9 2 18a2 2 0 0 0 1.7 3h16.6a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z"/></svg><p><strong>Not sure.</strong> The AI is less than 50% confident. Take a closer, sharper photo of one leaf in daylight and check again.</p></div>';
    }

    html += '<div class="bars">';
    r.predictions.slice(0, 3).forEach(function (p) {
      html += '<div class="bar-row"><div class="bar-name"><span>' + esc(D[p.slug].name) + "</span><span>" + pct(p.confidence) + '%</span></div><div class="bar"><i style="width:' + pct(p.confidence) + '%"></i></div></div>';
    });
    html += "</div>";

    if (info.todo && info.todo.length) {
      html += "<h3 style=\"font-size:1rem\">" + (healthy ? "Keep it healthy" : "What to do now") + "</h3><ul class=\"list\">";
      info.todo.slice(0, 3).forEach(function (t) { html += "<li>" + esc(t) + "</li>"; });
      html += "</ul>";
    }

    html += '<label class="toggle"><span>Show where the AI looked (heatmap)</span><span class="switch"><input type="checkbox" id="heat-on"><span></span></span></label>';
    html += '<div class="legend">Low <i></i> High attention</div>';
    html += '<div class="res-actions"><a class="btn btn-primary" href="diseases/' + top.slug + '.html">Full guide</a><button class="btn btn-ghost" type="button" id="btn-again">Check another leaf</button></div>';
    html += '<p class="meta-line">Checked on this device in ' + r.ms + " ms · EfficientNet-B0 · no data leaves your phone</p>";
    html += "</div>";

    result.innerHTML = html;
    result.classList.add("show");
    placeHeatmap();
    var on = $("heat-on");
    on.addEventListener("change", function () { heat.style.opacity = on.checked ? 1 : 0; });
    $("btn-again").addEventListener("click", function () { $("in-camera").click(); });
    result.scrollIntoView({ behavior: "smooth", block: "start" });
  }
})();
