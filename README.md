# AgriHealth AI – Mango & Sugarcane Disease Checker

University machine-learning project. A web app (installable as an Android app) that finds
mango and sugarcane leaf diseases from a photo. **The ML model runs on the device. No server or API is used.**

## Machine learning
- **Model:** EfficientNet-B0 CNN (transfer learning in PyTorch, ImageNet pre-trained), exported to ONNX
- **Runtime:** ONNX Runtime Web (WebAssembly), runs inside the browser or app
- **Classes used:** 8 mango (7 diseases + healthy) and 10 sugarcane (9 diseases + healthy), plus a "not a leaf" check
- **Test accuracy:** Mango 100% (558 test photos), Sugarcane 97.9% (656 test photos)
- **Extras:** temperature-scaled confidence, "Not sure" warning under 50%, Grad-CAM heatmap

## Files
| Path | What it is |
|---|---|
| `index.html`, `detect.html`, `diseases.html`, `about.html` | App screens |
| `diseases/` | Full guide for each mango and sugarcane disease |
| `js/model.js` | ML pipeline: resize → normalise → CNN → classifier → softmax → heatmap |
| `js/detect.js` | The "Check a leaf" screen |
| `js/meta.js` | Model settings (classes, temperature, mean/std) |
| `js/data.js` | Short disease info for the result card |
| `model/model.onnx` | Trained EfficientNet-B0 feature extractor (16 MB) |
| `model/head.bin` | Trained classifier layer weights (1280 → 150) |
| `vendor/ort/` | ONNX Runtime Web |
| `sw.js` | Service worker: saves the app and model so it works offline |
| `site.webmanifest` | App name, icons, colours (lets the site install as an app) |

## Run
Host the folder on GitHub Pages (or any static host) and open it. On first visit everything,
including the model, is saved on the phone, so the app works without internet afterwards.
