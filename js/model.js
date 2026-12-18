/* =====================================================================
   AgriHealth AI – model.js
   The machine-learning part. Everything runs inside the phone/browser:
   no server and no API.

   1. Photo  -> resized to 256x256 (same bilinear method as training, PIL)
   2. ONNX Runtime Web runs EfficientNet-B0 -> 1280 feature maps (8x8)
   3. Average pool + linear classifier (head.bin) -> 150 class scores
   4. Temperature scaling + softmax -> calibrated probabilities
   5. "Not a leaf" check, then only the chosen crop's classes are compared
   6. Class Activation Map (Grad-CAM for this head) -> heatmap
   ===================================================================== */
(function () {
  "use strict";

  var META = window.AH_META;
  var session = null;
  var head = null;          // { weight: Float32Array(classes*features), bias: Float32Array(classes) }
  var loading = null;

  // ------------------------------------------------------------ loading
  function fetchWithProgress(url, onProgress) {
    return fetch(url).then(function (res) {
      if (!res.ok) throw new Error("Could not load " + url);
      var total = Number(res.headers.get("content-length")) || 0;
      if (!res.body || !total || !onProgress) return res.arrayBuffer();
      var reader = res.body.getReader();
      var chunks = [], got = 0;
      function pump() {
        return reader.read().then(function (r) {
          if (r.done) {
            var out = new Uint8Array(got), pos = 0;
            chunks.forEach(function (c) { out.set(c, pos); pos += c.length; });
            return out.buffer;
          }
          chunks.push(r.value); got += r.value.length;
          onProgress(Math.min(1, got / total));
          return pump();
        });
      }
      return pump();
    });
  }

  function load(base, onProgress) {
    if (loading) return loading;
    base = base || "";
    ort.env.wasm.wasmPaths = new URL(base + "vendor/ort/", location.href).href;
    ort.env.wasm.numThreads = 1;
    loading = Promise.all([
      fetchWithProgress(base + "model/model.onnx", onProgress),
      fetchWithProgress(base + "model/head.bin")
    ]).then(function (files) {
      var h = new Float32Array(files[1]);
      var n = META.numClasses * META.features;
      head = { weight: h.subarray(0, n), bias: h.subarray(n, n + META.numClasses) };
      return ort.InferenceSession.create(files[0], { executionProviders: ["wasm"], graphOptimizationLevel: "all" });
    }).then(function (s) {
      session = s;
      return true;
    }).catch(function (err) {
      loading = null;
      throw err;
    });
    return loading;
  }

  // ------------------------------------------------------------ resize (same as PIL Image.resize BILINEAR)
  function coeffs(inSize, outSize) {
    var scale = inSize / outSize;
    var filterscale = Math.max(scale, 1);
    var support = filterscale;               // bilinear filter support = 1.0
    var list = [];
    for (var xx = 0; xx < outSize; xx++) {
      var center = (xx + 0.5) * scale;
      var ss = 1 / filterscale;
      var xmin = Math.max(Math.trunc(center - support + 0.5), 0);
      var xmax = Math.min(Math.trunc(center + support + 0.5), inSize) - xmin;
      var w = new Float64Array(xmax), sum = 0;
      for (var x = 0; x < xmax; x++) {
        var t = Math.abs((x + xmin - center + 0.5) * ss);
        var v = t < 1 ? 1 - t : 0;
        w[x] = v; sum += v;
      }
      if (sum) for (x = 0; x < xmax; x++) w[x] /= sum;
      list.push({ start: xmin, w: w });
    }
    return list;
  }

  function clip8(v) { v = Math.round(v); return v < 0 ? 0 : v > 255 ? 255 : v; }

  // rgba: Uint8ClampedArray (w*h*4) -> Uint8Array (size*size*3)
  function resizeRGB(rgba, w, h, size) {
    var cx = coeffs(w, size), cy = coeffs(h, size);
    var tmp = new Uint8Array(size * h * 3);             // horizontal pass
    for (var y = 0; y < h; y++) {
      for (var xx = 0; xx < size; xx++) {
        var c = cx[xx], r = 0, g = 0, b = 0;
        for (var k = 0; k < c.w.length; k++) {
          var p = (y * w + c.start + k) * 4, wt = c.w[k];
          r += rgba[p] * wt; g += rgba[p + 1] * wt; b += rgba[p + 2] * wt;
        }
        var q = (y * size + xx) * 3;
        tmp[q] = clip8(r); tmp[q + 1] = clip8(g); tmp[q + 2] = clip8(b);
      }
    }
    var out = new Uint8Array(size * size * 3);          // vertical pass
    for (var yy = 0; yy < size; yy++) {
      var cyy = cy[yy];
      for (var x2 = 0; x2 < size; x2++) {
        var r2 = 0, g2 = 0, b2 = 0;
        for (var k2 = 0; k2 < cyy.w.length; k2++) {
          var p2 = ((cyy.start + k2) * size + x2) * 3, wt2 = cyy.w[k2];
          r2 += tmp[p2] * wt2; g2 += tmp[p2 + 1] * wt2; b2 += tmp[p2 + 2] * wt2;
        }
        var q2 = (yy * size + x2) * 3;
        out[q2] = clip8(r2); out[q2 + 1] = clip8(g2); out[q2 + 2] = clip8(b2);
      }
    }
    return out;
  }

  // Draw the photo (browser already applies the EXIF rotation) and read its pixels.
  // Very large camera photos are first shrunk to max 1600px to save phone memory.
  function pixelsOf(img) {
    var w = img.naturalWidth || img.width, h = img.naturalHeight || img.height;
    var limit = 1600, k = Math.min(1, limit / Math.max(w, h));
    var cw = Math.max(1, Math.round(w * k)), ch = Math.max(1, Math.round(h * k));
    var canvas = document.createElement("canvas");
    canvas.width = cw; canvas.height = ch;
    var ctx = canvas.getContext("2d", { willReadFrequently: true });
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(img, 0, 0, cw, ch);
    return { data: ctx.getImageData(0, 0, cw, ch).data, w: cw, h: ch };
  }

  function toTensor(rgb, size) {
    var plane = size * size, arr = new Float32Array(3 * plane);
    var m = META.mean, s = META.std;
    for (var i = 0; i < plane; i++) {
      arr[i] = (rgb[i * 3] / 255 - m[0]) / s[0];
      arr[plane + i] = (rgb[i * 3 + 1] / 255 - m[1]) / s[1];
      arr[2 * plane + i] = (rgb[i * 3 + 2] / 255 - m[2]) / s[2];
    }
    return new ort.Tensor("float32", arr, [1, 3, size, size]);
  }

  // ------------------------------------------------------------ predict
  function predict(img, crop) {
    if (!session) return Promise.reject(new Error("Model is not loaded yet"));
    var px = pixelsOf(img);
    var rgb = resizeRGB(px.data, px.w, px.h, META.size);
    var feeds = {}; feeds[session.inputNames[0]] = toTensor(rgb, META.size);
    var t0 = performance.now();
    return session.run(feeds).then(function (out) {
      var f = out[session.outputNames[0]];
      var C = f.dims[1], H = f.dims[2], W = f.dims[3], hw = H * W, feats = f.data;

      // average pool -> 1280 numbers
      var pooled = new Float64Array(C);
      for (var c = 0; c < C; c++) {
        var s = 0, o = c * hw;
        for (var i = 0; i < hw; i++) s += feats[o + i];
        pooled[c] = s / hw;
      }
      // linear classifier -> 150 scores
      var N = META.numClasses, logits = new Float64Array(N), Wt = head.weight;
      for (var n = 0; n < N; n++) {
        var z = head.bias[n], row = n * C;
        for (c = 0; c < C; c++) z += Wt[row + c] * pooled[c];
        logits[n] = z / META.temperature;
      }
      // softmax over all classes
      var mx = -Infinity;
      for (n = 0; n < N; n++) if (logits[n] > mx) mx = logits[n];
      var probs = new Float64Array(N), sum = 0;
      for (n = 0; n < N; n++) { probs[n] = Math.exp(logits[n] - mx); sum += probs[n]; }
      for (n = 0; n < N; n++) probs[n] /= sum;

      var ms = Math.round(performance.now() - t0);
      var notLeaf = probs[META.notLeafIndex];
      if (notLeaf > META.notLeafLimit) {
        return { valid: false, notLeaf: notLeaf, predictions: [], ms: ms };
      }

      // keep only the chosen crop's classes and re-normalise
      var list = META.crops[crop], total = 0, other = 0, otherCrop = null;
      list.forEach(function (e) { total += probs[e.index]; });
      Object.keys(META.crops).forEach(function (c) {
        if (c === crop) return;
        var m = 0;
        META.crops[c].forEach(function (e) { m += probs[e.index]; });
        if (m > other) { other = m; otherCrop = c; }
      });
      var preds = list.map(function (e) {
        return { slug: e.slug, index: e.index, confidence: probs[e.index] / total };
      }).sort(function (a, b) { return b.confidence - a.confidence; });

      // Class Activation Map for the top class
      var top = preds[0].index, cam = new Float64Array(hw), row2 = top * C;
      for (c = 0; c < C; c++) {
        var wc = Wt[row2 + c] / hw, o2 = c * hw;
        for (i = 0; i < hw; i++) cam[i] += wc * feats[o2 + i];
      }
      var lo = Infinity, hi = -Infinity;
      for (i = 0; i < hw; i++) { cam[i] = Math.max(cam[i], 0); lo = Math.min(lo, cam[i]); hi = Math.max(hi, cam[i]); }
      for (i = 0; i < hw; i++) cam[i] = hi - lo > 1e-8 ? (cam[i] - lo) / (hi - lo) : 0;

      return {
        valid: true,
        predictions: preds,
        uncertain: preds[0].confidence < 0.5,
        cropMatch: total,                                // how sure the model is that this is a leaf of the chosen crop
        notThisCrop: total < META.cropMatchLimit,        // e.g. a chart, a person, or another crop's leaf
        otherCrop: other > 0.5 ? otherCrop : null,       // looks like the other crop -> suggest switching
        cam: { data: cam, w: W, h: H },
        ms: ms
      };
    });
  }

  // jet colour heatmap drawn over the photo
  function drawHeatmap(canvas, cam, width, height) {
    var small = document.createElement("canvas");
    small.width = cam.w; small.height = cam.h;
    var sctx = small.getContext("2d"), id = sctx.createImageData(cam.w, cam.h);
    for (var i = 0; i < cam.w * cam.h; i++) {
      var v = cam.data[i];
      id.data[i * 4] = 255 * Math.min(1, Math.max(0, 1.5 - Math.abs(4 * v - 3)));
      id.data[i * 4 + 1] = 255 * Math.min(1, Math.max(0, 1.5 - Math.abs(4 * v - 2)));
      id.data[i * 4 + 2] = 255 * Math.min(1, Math.max(0, 1.5 - Math.abs(4 * v - 1)));
      id.data[i * 4 + 3] = v < 0.2 ? 0 : Math.round(Math.pow((v - 0.2) / 0.8, 1.2) * 185);
    }
    sctx.putImageData(id, 0, 0);
    canvas.width = width; canvas.height = height;
    var ctx = canvas.getContext("2d");
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    ctx.clearRect(0, 0, width, height);
    ctx.drawImage(small, 0, 0, width, height);
  }

  window.AHModel = { load: load, predict: predict, drawHeatmap: drawHeatmap, isReady: function () { return !!session; } };
})();
