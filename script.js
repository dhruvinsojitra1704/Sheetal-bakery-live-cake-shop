let pendingOrderId = "";

function ensureBakeryLogosLoaded() {
    document.querySelectorAll('img[src*="logo.jpeg"], .premium-brand img, .empty-cart-logo, .sheetal-coming-logo, .bakery-details-logo').forEach(function (img) {
        if (window.SHEETAL_LOGO_DATA_URI && (!img.getAttribute("src") || img.getAttribute("src").indexOf("logo.jpeg") !== -1)) {
            img.addEventListener("error", function () {
                if (img.dataset.logoFbDone === "1") return;
                img.dataset.logoFbDone = "1";
                img.src = window.SHEETAL_LOGO_DATA_URI;
            });
            if (img.complete && img.naturalWidth === 0 && img.dataset.logoFbDone !== "1") {
                img.dataset.logoFbDone = "1";
                img.src = window.SHEETAL_LOGO_DATA_URI;
            }
        }
    });
}
document.addEventListener("DOMContentLoaded", ensureBakeryLogosLoaded);
window.addEventListener("load", ensureBakeryLogosLoaded);
/* =====================================================
   SHEETAL BAKERY & LIVE CAKE SHOP
   COMPLETE JAVASCRIPT
===================================================== */


/* =====================================================
   WHATSAPP
===================================================== */

let WHATSAPP_NUMBER = "917874131575";


/* =====================================================
   PRODUCTS
===================================================== */

let products = window.SHEETAL_DEFAULT_PRODUCTS || [];
const photoSearchEmbeddingCache = new Map();
let photoSearchModelPromise = null;

// Receives live product updates from firebase-client.js without replacing
// the existing cart, checkout, filters, or product-card implementation.
// Admin data may store availability as a boolean, a string or a number,
// possibly under a different field name. Convert it to one boolean.
function isProductAvailable(product) {
    const offValues = ["false", "0", "no", "unavailable", "not available", "notavailable", "out of stock"];
    return ![product.available, product.isAvailable, product.inStock, product.availability]
        .some(function (value) {
            return value !== undefined && value !== null &&
                offValues.includes(String(value).trim().toLowerCase());
        });
}

window.setSheetalLiveProducts = function (nextProducts) {
    if (!Array.isArray(nextProducts)) return;
    products = nextProducts.map(function (product) {
        return { ...product, available: isProductAvailable(product) };
    });
    updateWishlistCount();
    console.log("Live products received:", products.map(function (p) {
        return p.name + " = " + (p.available ? "Available" : "Unavailable");
    }));
    cart = cart
        .filter(function (item) {
            const liveProduct = products.find(function (product) {
                return String(product.id) === String(item.productId);
            });
            return !liveProduct || (liveProduct.available !== false && !liveProduct.hidden);
        })
        .map(function (item) {
            const liveProduct = products.find(function (product) {
                return String(product.id) === String(item.productId);
            });
            return liveProduct ? { ...item, image: liveProduct.image || item.image } : item;
        });
    saveCart();
    if (typeof renderProducts === "function") renderProducts();
    if (typeof updateCartUI === "function") updateCartUI();
};

// The Firebase module may finish its initial read before this classic script.
if (Array.isArray(window.SHEETAL_LIVE_PRODUCTS_PENDING)) {
    window.setSheetalLiveProducts(window.SHEETAL_LIVE_PRODUCTS_PENDING);
    delete window.SHEETAL_LIVE_PRODUCTS_PENDING;
}

/* =====================================================
   STATE
===================================================== */

let cart = [];
let deliveryChargeAmount = 30;

let selectedCategory = "All";
let photoSearchResultNames = null;

let selectedProduct = null;
let modalImageIndex = 0;

function normalizeImageUrl(rawUrl) {
    let url = String(rawUrl || "").trim();
    if (!url) return "";
    if (url.startsWith("data:") || url.startsWith("blob:")) return url;

    url = url.replace(/\\/g, "/");

    const driveFileMatch = url.match(/drive\.google\.com\/file\/d\/([^/?#]+)/i);
    const driveIdMatch = url.match(/drive\.google\.com\/(?:open|uc)\?(?:[^#]*&)?id=([^&#]+)/i);
    const driveId = (driveFileMatch && driveFileMatch[1]) || (driveIdMatch && driveIdMatch[1]);
    if (driveId) {
        return "https://drive.google.com/thumbnail?id=" + encodeURIComponent(driveId) + "&sz=w1000";
    }

    if (window.location && window.location.protocol === "https:" && /^http:\/\//i.test(url)) {
        url = url.replace(/^http:\/\//i, "https://");
    }

    return url;
}

function handleSheetalImageError(img, fallbackSrc = "./images/home.jpeg") {
    if (!img) return;

    const queue = (img.dataset.fallbacks || "")
        .split("|")
        .map(item => item.trim())
        .filter(Boolean);

    if (queue.length > 0) {
        const nextUrl = queue.shift();
        img.dataset.fallbacks = queue.join("|");
        if (nextUrl && img.getAttribute("src") !== nextUrl) {
            img.src = nextUrl;
            return;
        }
    }

    if (img.dataset.homeFallbackTried !== "true") {
        img.dataset.homeFallbackTried = "true";
        img.src = fallbackSrc;
        return;
    }

    if (img.dataset.iconFallbackTried !== "true") {
        img.dataset.iconFallbackTried = "true";
        img.src = "./images/icon-192.png";
        return;
    }

    img.onerror = null;
    img.style.display = "none";
}

window.handleSheetalImageError = handleSheetalImageError;

function getProductImages(product) {
    if (!product) return [];

    const source = Array.isArray(product.images)
        ? product.images
        : [];

    const images = source
        .concat(product.image ? [product.image] : [])
        .map(normalizeImageUrl)
        .filter(Boolean);

    return [...new Set(images)];
}

function loadPhotoSearchScript(source, globalName) {
    if (window[globalName]) return Promise.resolve();

    return new Promise(function (resolve, reject) {
        const script = document.createElement("script");
        script.src = source;
        script.async = true;
        script.onload = function () {
            if (window[globalName]) {
                resolve();
            } else {
                reject(new Error("The on-device image recognition library did not load."));
            }
        };
        script.onerror = function () {
            reject(new Error("Could not load on-device image recognition. Check your connection and try again."));
        };
        document.head.appendChild(script);
    });
}

function getPhotoSearchModel() {
    if (!photoSearchModelPromise) {
        photoSearchModelPromise = loadPhotoSearchScript(
            "https://cdn.jsdelivr.net/npm/@tensorflow/tfjs@4.22.0/dist/tf.min.js",
            "tf"
        )
            .then(function () {
                return loadPhotoSearchScript(
                    "https://cdn.jsdelivr.net/npm/@tensorflow-models/mobilenet@2.1.1/dist/mobilenet.min.js",
                    "mobilenet"
                );
            })
            .then(async function () {
                await window.tf.ready();
                return window.mobilenet.load({ version: 2, alpha: 1.0 });
            })
            .catch(function (error) {
                photoSearchModelPromise = null;
                throw error;
            });
    }

    return photoSearchModelPromise;
}

function createPhotoSearchCanvas(image, cropRatio) {
    const width = image.naturalWidth || image.videoWidth || image.width;
    const height = image.naturalHeight || image.videoHeight || image.height;
    if (!width || !height) throw new Error("The image has no readable dimensions.");

    const canvas = document.createElement("canvas");
    canvas.width = 224;
    canvas.height = 224;
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Photo matching is not supported by this browser.");

    const cropSize = Math.min(width, height) * cropRatio;
    context.fillStyle = "#fff";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(
        image,
        (width - cropSize) / 2,
        (height - cropSize) / 2,
        cropSize,
        cropSize,
        0,
        0,
        canvas.width,
        canvas.height
    );
    return canvas;
}

function createPhotoSearchSignature(image) {
    const canvas = document.createElement("canvas");
    canvas.width = 32;
    canvas.height = 32;
    const context = canvas.getContext("2d", { willReadFrequently: true });
    if (!context) throw new Error("Photo matching is not supported by this browser.");
    context.drawImage(image, 0, 0, canvas.width, canvas.height);

    const pixels = context.getImageData(0, 0, canvas.width, canvas.height).data;
    const colorHistogram = new Float32Array(16 * 3 * 8);
    const grayscaleCells = new Float32Array(64);
    for (let y = 0; y < 32; y += 1) {
        for (let x = 0; x < 32; x += 1) {
            const pixelIndex = (y * 32 + x) * 4;
            const red = pixels[pixelIndex];
            const green = pixels[pixelIndex + 1];
            const blue = pixels[pixelIndex + 2];
            const colorCell = Math.floor(y / 8) * 4 + Math.floor(x / 8);

            [red, green, blue].forEach(function (value, channelIndex) {
                const bin = Math.min(7, Math.floor(value / 32));
                colorHistogram[(colorCell * 3 + channelIndex) * 8 + bin] += 1;
            });

            const grayscaleCell = Math.floor(y / 4) * 8 + Math.floor(x / 4);
            grayscaleCells[grayscaleCell] += red * 0.299 + green * 0.587 + blue * 0.114;
        }
    }

    let averageGrayscale = 0;
    for (let index = 0; index < grayscaleCells.length; index += 1) {
        averageGrayscale += grayscaleCells[index] / 16;
    }
    averageGrayscale /= grayscaleCells.length;

    const grayscaleHash = new Uint8Array(64);
    for (let index = 0; index < grayscaleCells.length; index += 1) {
        grayscaleHash[index] = grayscaleCells[index] / 16 >= averageGrayscale ? 1 : 0;
    }
    for (let group = 0; group < 16 * 3; group += 1) {
        for (let bin = 0; bin < 8; bin += 1) {
            colorHistogram[group * 8 + bin] /= 64;
        }
    }

    return { grayscaleHash: grayscaleHash, colorHistogram: colorHistogram };
}

function comparePhotoSearchSignatures(left, right) {
    let differentHashBits = 0;
    for (let index = 0; index < left.grayscaleHash.length; index += 1) {
        if (left.grayscaleHash[index] !== right.grayscaleHash[index]) differentHashBits += 1;
    }

    let histogramDistance = 0;
    for (let group = 0; group < 16 * 3; group += 1) {
        let channelDistance = 0;
        for (let bin = 0; bin < 8; bin += 1) {
            const histogramIndex = group * 8 + bin;
            channelDistance += Math.abs(
                left.colorHistogram[histogramIndex] - right.colorHistogram[histogramIndex]
            );
        }
        histogramDistance += channelDistance / 2;
    }

    return (
        (differentHashBits / left.grayscaleHash.length) * 0.35 +
        (histogramDistance / (16 * 3)) * 0.65
    );
}

async function getPhotoSearchFeatures(model, image, cropRatio) {
    const canvas = createPhotoSearchCanvas(image, cropRatio);
    const embedding = model.infer(canvas, true);
    try {
        return {
            embedding: Array.from(await embedding.data()),
            signature: createPhotoSearchSignature(canvas)
        };
    } finally {
        embedding.dispose();
    }
}

function comparePhotoSearchEmbeddings(left, right) {
    let dotProduct = 0;
    let leftMagnitude = 0;
    let rightMagnitude = 0;
    for (let index = 0; index < left.length; index += 1) {
        dotProduct += left[index] * right[index];
        leftMagnitude += left[index] * left[index];
        rightMagnitude += right[index] * right[index];
    }

    if (!leftMagnitude || !rightMagnitude) return 1;
    const similarity = dotProduct / Math.sqrt(leftMagnitude * rightMagnitude);
    return Math.max(0, Math.min(1, (1 - similarity) / 2));
}

function comparePhotoSearchClassifications(left, right) {
    const leftTotal = left.reduce(function (total, prediction) {
        return total + prediction.probability;
    }, 0);
    const rightTotal = right.reduce(function (total, prediction) {
        return total + prediction.probability;
    }, 0);
    if (!leftTotal || !rightTotal) return 1;

    const rightProbabilities = new Map(
        right.map(function (prediction) {
            return [
                String(prediction.className).toLowerCase(),
                prediction.probability / rightTotal
            ];
        })
    );
    const sharedProbability = left.reduce(function (total, prediction) {
        const leftProbability = prediction.probability / leftTotal;
        const rightProbability =
            rightProbabilities.get(String(prediction.className).toLowerCase()) || 0;
        return total + Math.min(leftProbability, rightProbability);
    }, 0);

    return Math.max(0, Math.min(1, 1 - sharedProbability));
}

function loadPhotoSearchImage(source) {
    return new Promise(function (resolve, reject) {
        const image = new Image();
        let resolvedUrl;

        try {
            resolvedUrl = new URL(source, window.location.href);
        } catch (error) {
            reject(error);
            return;
        }

        if (
            (resolvedUrl.protocol === "http:" || resolvedUrl.protocol === "https:") &&
            resolvedUrl.origin !== window.location.origin
        ) {
            image.crossOrigin = "anonymous";
        }

        image.onload = function () {
            resolve(image);
        };
        image.onerror = function () {
            reject(new Error("A store product photo could not be loaded."));
        };
        image.src = resolvedUrl.href;
    });
}

function getCachedPhotoSearchFeatures(source, model) {
    if (!photoSearchEmbeddingCache.has(source)) {
        const embeddingPromise = loadPhotoSearchImage(source).then(async function (image) {
            const embeddings = [];
            for (const cropRatio of [0.82, 1]) {
                embeddings.push(await getPhotoSearchFeatures(model, image, cropRatio));
            }
            return {
                embeddings: embeddings,
                classifications: await model.classify(image, 5)
            };
        });
        photoSearchEmbeddingCache.set(source, embeddingPromise);
    }
    return photoSearchEmbeddingCache.get(source);
}

function decodePhotoSearchFile(file) {
    if (typeof window.createImageBitmap === "function") {
        return window.createImageBitmap(file);
    }

    return new Promise(function (resolve, reject) {
        const objectUrl = URL.createObjectURL(file);
        const image = new Image();
        image.onload = function () {
            URL.revokeObjectURL(objectUrl);
            resolve(image);
        };
        image.onerror = function () {
            URL.revokeObjectURL(objectUrl);
            reject(new Error("This photo could not be opened. Try another image."));
        };
        image.src = objectUrl;
    });
}

async function findProductByPhoto(file, onProgress) {
    if (!file.type || !file.type.startsWith("image/")) {
        throw new Error("Choose a valid image file.");
    }
    if (file.size > 12 * 1024 * 1024) {
        throw new Error("Choose an image smaller than 12 MB.");
    }

    const candidates = [];
    products.forEach(function (product) {
        if (!product || product.hidden || !product.name) return;
        getProductImages(product).forEach(function (imageUrl) {
            candidates.push({ product: product, imageUrl: imageUrl });
        });
    });

    if (candidates.length === 0) return { kind: "no-catalog-images" };

    onProgress(-1, candidates.length);
    const model = await getPhotoSearchModel();
    const decodedImage = await decodePhotoSearchFile(file);
    const queryFeatures = [];
    let queryClassifications;
    try {
        for (const cropRatio of [1, 0.82, 0.64, 0.5]) {
            queryFeatures.push(await getPhotoSearchFeatures(model, decodedImage, cropRatio));
        }
        queryClassifications = await model.classify(
            createPhotoSearchCanvas(decodedImage, 1),
            5
        );
    } finally {
        if (typeof decodedImage.close === "function") decodedImage.close();
    }

    const productScores = new Map();
    let completed = 0;
    let failed = 0;
    let nextCandidate = 0;

    async function checkNextCandidate() {
        while (nextCandidate < candidates.length) {
            const candidate = candidates[nextCandidate];
            nextCandidate += 1;

            try {
                const catalogFeatures = await getCachedPhotoSearchFeatures(
                    candidate.imageUrl,
                    model
                );
                const classificationDistance = comparePhotoSearchClassifications(
                    queryClassifications,
                    catalogFeatures.classifications
                );
                const cropScores = queryFeatures.map(function (queryFeature) {
                    let bestCropDistance = Infinity;
                    catalogFeatures.embeddings.forEach(function (catalogFeature) {
                        const embeddingDistance = comparePhotoSearchEmbeddings(
                            queryFeature.embedding,
                            catalogFeature.embedding
                        );
                        const visualDistance = comparePhotoSearchSignatures(
                            queryFeature.signature,
                            catalogFeature.signature
                        );
                        const combinedDistance =
                            embeddingDistance * 0.58 +
                            visualDistance * 0.3 +
                            classificationDistance * 0.12;
                        bestCropDistance = Math.min(bestCropDistance, combinedDistance);
                    });
                    return bestCropDistance;
                });

                cropScores.sort(function (left, right) {
                    return left - right;
                });
                const bestDistance = (cropScores[0] + cropScores[1]) / 2;
                const productKey = String(candidate.product.name).trim().toLowerCase();
                const currentScore = productScores.get(productKey);
                if (!currentScore || bestDistance < currentScore.distance) {
                    productScores.set(productKey, {
                        product: candidate.product,
                        distance: bestDistance
                    });
                }
            } catch (error) {
                failed += 1;
            }

            completed += 1;
            if (completed % 4 === 0 || completed === candidates.length) {
                onProgress(completed, candidates.length);
            }
        }
    }

    await Promise.all(
        Array.from({ length: Math.min(2, candidates.length) }, checkNextCandidate)
    );

    const rankedProducts = Array.from(productScores.values()).sort(function (left, right) {
        return left.distance - right.distance;
    });

    if (rankedProducts.length === 0) return { kind: "unavailable", failed: failed };

    const bestMatch = rankedProducts[0];
    const secondMatch = rankedProducts[1];
    if (bestMatch.distance > 0.52) return { kind: "not-confident", failed: failed };
    if (
        bestMatch.distance > 0.18 ||
        (secondMatch && secondMatch.distance - bestMatch.distance < 0.035)
    ) {
        return {
            kind: "suggestions",
            products: rankedProducts.slice(0, 3).map(function (entry) {
                return entry.product;
            }),
            failed: failed
        };
    }

    return { kind: "match", product: bestMatch.product, failed: failed };
}

function installProductSliderStyles() {
    if (document.getElementById("sheetalProductSliderStyles")) return;

    const style = document.createElement("style");
    style.id = "sheetalProductSliderStyles";
    style.textContent = `
      .product-image { position:relative; overflow:hidden; }

      .product-image .product-card-photo {
        width:100%;
        height:100%;
        object-fit:contain;
        object-position:center;
        display:block;
      }

      .product-image[data-has-slider="1"],
      .modal-product-image[data-has-slider="1"] {
        touch-action:pan-y;
        user-select:none;
        -webkit-user-select:none;
        cursor:grab;
      }

      .product-image[data-has-slider="1"]:active,
      .modal-product-image[data-has-slider="1"]:active {
        cursor:grabbing;
      }

      .product-photo-count {
        position:absolute;
        right:10px;
        bottom:10px;
        z-index:3;
        padding:3px 9px;
        border-radius:20px;
        color:#fff;
        background:rgba(0,0,0,.62);
        font-size:10px;
        font-weight:700;
      }

      .modal-product-image { position:relative; overflow:hidden; }

      .modal-product-image #modalProductImage {
        width:100%;
        display:block;
        object-fit:contain;
        -webkit-user-drag:none;
      }

      .product-image .product-card-photo {
        -webkit-user-drag:none;
      }

      .modal-photo-thumbnails {
        display:flex;
        gap:7px;
        overflow-x:auto;
        padding:9px 2px;
        justify-content:center;
      }

      .modal-photo-thumb {
        flex:0 0 58px;
        width:58px;
        height:58px;
        padding:2px;
        border:2px solid transparent;
        border-radius:9px;
        background:#fff;
        overflow:hidden;
        cursor:pointer;
        transition:transform 220ms ease, border-color 220ms ease, box-shadow 220ms ease;
      }

      .modal-photo-thumb.active {
        border-color:#8b4a1f;
        box-shadow:0 0 0 2px rgba(139,74,31,.14);
        animation:modalThumbBorderGlow 2.8s ease-in-out infinite;
      }

      .modal-photo-thumb img {
        width:100%;
        height:100%;
        object-fit:cover;
      }

      @keyframes modalThumbBorderGlow {
        0%,100% {
          border-color:#8b4a1f;
          box-shadow:0 0 0 2px rgba(139,74,31,.12);
        }
        50% {
          border-color:#d6a64f;
          box-shadow:0 0 0 3px rgba(214,166,79,.32);
        }
      }

      @media (prefers-reduced-motion: reduce) {
        .modal-photo-thumb { transition:none; animation:none; }
        .modal-photo-thumb.active { animation:none; }
        .modal-photo-thumb:hover { transform:none; }
      }
    `;

    document.head.appendChild(style);
}

function bindHorizontalSwipe(element, onSwipeLeft, onSwipeRight) {
    if (!element || element.dataset.swipeBound === "1") return;
    element.dataset.swipeBound = "1";

    let startX = 0;
    let startY = 0;
    let trackingTouch = false;
    let trackingMouse = false;

    function markSwiped() {
        element.dataset.justSwiped = "1";
        window.setTimeout(() => {
            delete element.dataset.justSwiped;
        }, 320);
    }

    element.addEventListener("dragstart", event => {
        event.preventDefault();
    });

    element.addEventListener("touchstart", event => {
        if (event.touches.length !== 1 || event.target.closest("button")) return;
        startX = event.touches[0].clientX;
        startY = event.touches[0].clientY;
        trackingTouch = true;
    }, { passive: true });

    element.addEventListener("touchend", event => {
        if (!trackingTouch) return;
        trackingTouch = false;
        const touch = event.changedTouches && event.changedTouches[0];
        if (!touch) return;
        const dx = touch.clientX - startX;
        const dy = touch.clientY - startY;
        if (Math.abs(dx) >= 28 && Math.abs(dx) > Math.abs(dy)) {
            markSwiped();
            if (dx < 0) onSwipeLeft();
            else onSwipeRight();
        }
    }, { passive: true });

    element.addEventListener("touchcancel", () => {
        trackingTouch = false;
    }, { passive: true });

    element.addEventListener("mousedown", event => {
        if (event.button !== 0 || event.target.closest("button")) return;
        startX = event.clientX;
        startY = event.clientY;
        trackingMouse = true;
    });

    element.addEventListener("mouseup", event => {
        if (!trackingMouse) return;
        trackingMouse = false;
        const dx = event.clientX - startX;
        const dy = event.clientY - startY;
        if (Math.abs(dx) >= 28 && Math.abs(dx) > Math.abs(dy)) {
            markSwiped();
            if (dx < 0) onSwipeLeft();
            else onSwipeRight();
        }
    });

    element.addEventListener("mouseleave", () => {
        trackingMouse = false;
    });
}

function initProductCardSwipes(container) {
    if (!container) return;
    container.querySelectorAll('.product-image[data-has-slider="1"]').forEach(card => {
        bindHorizontalSwipe(
            card,
            () => changeProductCardImage(card.dataset.productId, 1, card),
            () => changeProductCardImage(card.dataset.productId, -1, card)
        );
    });
}

function changeProductCardImage(productId, change, sourceEl) {
    const card = sourceEl && sourceEl.classList && sourceEl.classList.contains("product-image")
        ? sourceEl
        : sourceEl && sourceEl.closest
            ? sourceEl.closest(".product-image")
            : null;
    if (!card) return;

    const product = products.find(p =>
        String(p.id) === String(productId)
    );

    const images = getProductImages(product);
    if (images.length < 2) return;

    let index = Number(card.dataset.imageIndex || 0);
    index = (index + change + images.length) % images.length;
    card.dataset.imageIndex = String(index);

    const img = card.querySelector(".product-card-photo");
    if (img) img.src = images[index];

    const count = card.querySelector(".product-photo-count");
    if (count) count.textContent = `${index + 1} / ${images.length}`;
}

function showModalProductImage(index) {
    if (!selectedProduct) return;

    const images = getProductImages(selectedProduct);
    if (!images.length) return;

    modalImageIndex = (index + images.length) % images.length;

    const image = document.getElementById("modalProductImage");
    if (image) image.src = images[modalImageIndex];

    document.querySelectorAll(".modal-photo-thumb").forEach((thumb, i) => {
        thumb.classList.toggle("active", i === modalImageIndex);
        thumb.setAttribute("aria-pressed", String(i === modalImageIndex));
    });
}

function renderModalProductImages(product) {
    const holder = document.querySelector(".modal-product-image");
    if (!holder) return;

    const images = getProductImages(product);
    modalImageIndex = 0;
    delete holder.dataset.swipeBound;

    if (!images.length) {
        holder.removeAttribute("data-has-slider");
        holder.innerHTML = '<img id="modalProductImage" alt="Product" style="display:none">';
        return;
    }

    if (images.length > 1) {
        holder.setAttribute("data-has-slider", "1");
    } else {
        holder.removeAttribute("data-has-slider");
    }

    holder.innerHTML = `
      <img id="modalProductImage"
           src="${escapeHtml(images[0])}"
           alt="${escapeHtml(product.name || "Product")}"
           loading="eager"
           decoding="async"
           draggable="false"
           data-fallbacks="${escapeHtml(images.slice(1).join("|"))}"
           onerror="handleSheetalImageError(this)">

      ${images.length > 1 ? `
        <div class="modal-photo-thumbnails">
          ${images.map((url, i) => `
            <button type="button"
              class="modal-photo-thumb${i === 0 ? " active" : ""}"
              aria-label="Show product image ${i + 1}"
              aria-pressed="${i === 0}"
              onclick="showModalProductImage(${i})">
              <img src="${escapeHtml(url)}" alt="">
            </button>
          `).join("")}
        </div>
      ` : ""}
    `;

    if (images.length > 1) {
        bindHorizontalSwipe(
            holder,
            () => showModalProductImage(modalImageIndex + 1),
            () => showModalProductImage(modalImageIndex - 1)
        );
    }
}

let modalQuantity = 1;

let selectedSize = "Medium";

let selectedMultiplier = 1;

let customerData = null;

let lastOrderMessage = "";
let lastOrderDetails = null;

let upiQrTimer = null;

window.setSheetalDeliverySettings = function (settings) {
    if (!settings || typeof settings !== "object") return;
    window.sheetalBakerySettings = settings;

    if (typeof renderBakeryDetailsModal === "function") {
        renderBakeryDetailsModal();
    }

    const rawCharge = settings.deliveryCharge
        ?? settings.delivery_charge
        ?? settings.deliveryFee
        ?? settings.delivery_fee;
    if (rawCharge === undefined || rawCharge === null || rawCharge === "") return;

    const nextCharge = Number(rawCharge);
    if (!Number.isFinite(nextCharge) || nextCharge < 0) {
        console.error("Ignoring invalid Sheetal delivery charge:", rawCharge);
        return;
    }

    deliveryChargeAmount = nextCharge;
    if (typeof updateCartUI === "function") updateCartUI();
};

if (window.SHEETAL_DELIVERY_SETTINGS_PENDING) {
    window.setSheetalDeliverySettings(window.SHEETAL_DELIVERY_SETTINGS_PENDING);
    delete window.SHEETAL_DELIVERY_SETTINGS_PENDING;
}


const UPI_ID = "gpay-12204499978@okbizaxis";
const UPI_MERCHANT_NAME = "SHEETAL BAKERY & LIVE CAKE SHOP";
const UPI_QR_LIFETIME_SECONDS = 180;


function openCustomerProfile() {
    const overlay = document.getElementById("profileOverlay");
    if (!overlay) return;

    loadCustomerProfileForm();
    overlay.classList.add("active");
}

function loadCustomerProfileForm() {
    let profile = null;
    try {
        profile = JSON.parse(localStorage.getItem("sheetalBakeryCustomerProfile") || "null");
    } catch (error) {
        profile = null;
    }

    const fields = ["profileName", "profilePhone", "profileAddress", "profilePincode"];
    const values = profile
        ? [profile.name || "", profile.phone || "", profile.address || "", profile.pincode || ""]
        : ["", "", "", ""];
    fields.forEach(function (id, index) {
        const field = document.getElementById(id);
        if (!field) return;
        field.value = values[index];
        field.readOnly = Boolean(profile);
    });

    const saveButton = document.querySelector("#customerProfileForm .profile-save-button");
    const editButton = document.getElementById("editCustomerProfileBtn");
    const deleteButton = document.getElementById("deleteProfileBtn");
    const error = document.getElementById("profileFormError");
    if (saveButton) {
        saveButton.hidden = Boolean(profile);
        saveButton.textContent = profile ? "Update Profile" : "Save Profile";
    }
    if (editButton) editButton.hidden = !profile;
    if (deleteButton) deleteButton.hidden = !profile;
    if (error) {
        error.hidden = true;
        error.textContent = "";
    }
    document.getElementById("profileTitle").textContent = profile
        ? "Customer Profile"
        : "Create Customer Profile";
    return profile;
}

function closeCustomerProfile() {
    document.getElementById("profileOverlay")?.classList.remove("active");
}

function isValidIndianMobile(phone) {
    const digits = String(phone || "").trim();
    return /^[6-9][0-9]{9}$/.test(digits) && !/^(\d)\1{9}$/.test(digits);
}

function setupCustomerProfile() {
    const form = document.getElementById("customerProfileForm");
    if (!form) return;

    const errEl = document.getElementById("profileFormError");
    const savedProfile = loadCustomerProfileForm();
    if (savedProfile) {
        const checkoutFields = [
            ["customerName", savedProfile.name],
            ["customerPhone", savedProfile.phone],
            ["customerAddress", savedProfile.address],
            ["customerPincode", savedProfile.pincode]
        ];
        checkoutFields.forEach(function (entry) {
            const field = document.getElementById(entry[0]);
            if (field && entry[1]) field.value = entry[1];
        });
    }

    document.getElementById("editCustomerProfileBtn")?.addEventListener("click", function () {
        ["profileName", "profilePhone", "profileAddress", "profilePincode"].forEach(function (id) {
            const field = document.getElementById(id);
            if (field) field.readOnly = false;
        });
        const saveButton = form.querySelector(".profile-save-button");
        if (saveButton) {
            saveButton.hidden = false;
            saveButton.textContent = "Update Profile";
        }
        this.hidden = true;
        document.getElementById("profileTitle").textContent = "Edit Customer Profile";
    });

    form.addEventListener("submit", function (event) {
        event.preventDefault();
        const saveButton = form.querySelector(".profile-save-button");
        if (!saveButton || saveButton.hidden) return;

        const name = document.getElementById("profileName").value.trim().replace(/\s+/g, " ");
        const phone = document.getElementById("profilePhone").value.replace(/\D/g, "");
        const address = document.getElementById("profileAddress").value.trim().replace(/\s+/g, " ");
        const pincode = document.getElementById("profilePincode").value.replace(/\D/g, "");

        if (!name) {
            if (errEl) { errEl.textContent = "Please enter your full name."; errEl.hidden = false; }
            return;
        }
        if (!isValidIndianMobile(phone)) {
            if (errEl) {
                errEl.textContent = "Please enter a valid 10-digit mobile number starting with 6, 7, 8, or 9.";
                errEl.hidden = false;
            }
            document.getElementById("profilePhone")?.focus();
            return;
        }
        if (!address || !/^[0-9]{6}$/.test(pincode)) {
            if (errEl) {
                errEl.textContent = "Please enter a valid delivery address and 6-digit pincode.";
                errEl.hidden = false;
            }
            return;
        }

        if (errEl) { errEl.hidden = true; errEl.textContent = ""; }

        localStorage.setItem("sheetalBakeryCustomerProfile", JSON.stringify({
            name: name,
            phone: phone,
            address: address,
            pincode: pincode
        }));

        const checkoutName = document.getElementById("customerName");
        const checkoutPhone = document.getElementById("customerPhone");
        const checkoutAddress = document.getElementById("customerAddress");
        const checkoutPincode = document.getElementById("customerPincode");
        if (checkoutName) checkoutName.value = name;
        if (checkoutPhone) checkoutPhone.value = phone;
        if (checkoutAddress) checkoutAddress.value = address;
        if (checkoutPincode) checkoutPincode.value = pincode;

        if (typeof updateMenuProfileHeader === "function") updateMenuProfileHeader();
        const delBtn = document.getElementById("deleteProfileBtn");
        if (delBtn) delBtn.hidden = false;
        closeCustomerProfile();
    });
}

function deleteCustomerProfile() {
    try {
        localStorage.removeItem("sheetalBakeryCustomerProfile");
    } catch (e) { /* ignore */ }

    ["profileName", "profilePhone", "profileAddress", "profilePincode",
     "customerName", "customerPhone", "customerAddress", "customerPincode"].forEach(function (id) {
        const el = document.getElementById(id);
        if (el) el.value = "";
    });

    const delBtn = document.getElementById("deleteProfileBtn");
    if (delBtn) delBtn.hidden = true;
    if (typeof updateMenuProfileHeader === "function") updateMenuProfileHeader();
    closeCustomerProfile();
}

function getWishlist() {
    try {
        const saved = JSON.parse(localStorage.getItem("sheetalBakeryWishlist") || "[]");
        if (!Array.isArray(saved)) return [];
        const ids = saved
            .filter(value => typeof value === "string" || typeof value === "number")
            .map(value => String(value).trim())
            .filter(id => id && id !== "undefined" && id !== "null");
        return [...new Set(ids)];
    } catch (error) {
        return [];
    }
}

function updateWishlistCount() {
    const wishlist = getWishlist();
    const count = wishlist.filter(function (id) {
        return products.some(function (product) {
            return String(product.id) === id;
        });
    }).length;
    const navBadge = document.getElementById("bottomWishlistCount");
    const headerBadge = document.getElementById("wishlistHeaderCount");
    if (navBadge) {
        navBadge.textContent = count;
        navBadge.hidden = count === 0;
    }
    if (headerBadge) {
        headerBadge.textContent = count;
    }
}

function toggleWishlist(productId, button) {
    const wishlist = getWishlist();
    const id = String(productId ?? "").trim();
    if (!id || id === "undefined" || id === "null") return;
    const index = wishlist.indexOf(id);
    let added = false;

    if (index >= 0) {
        wishlist.splice(index, 1);
    } else {
        wishlist.push(id);
        added = true;
    }

    localStorage.setItem("sheetalBakeryWishlist", JSON.stringify(wishlist));
    updateWishlistCount();

    if (button) {
        button.classList.toggle("active", wishlist.includes(id));
        button.textContent = wishlist.includes(id) ? "♥" : "♡";
    }

    if (added && typeof animateAddToTarget === "function") {
        const product = products.find(function (p) { return String(p.id) === id; });
        animateAddToTarget(button, product ? product.image : "", '.app-bottom-nav [data-nav="wishlist"]', "♥");
    }
}


/* =====================================================
   DOM READY
===================================================== */

document.addEventListener("DOMContentLoaded", function () {

    loadCart();

    installProductSliderStyles();

    renderProducts();
    updateWishlistCount();

    updateCartUI();

    const url = new URL(window.location.href);
    if (url.searchParams.get("openCart") === "1") {
        url.searchParams.delete("openCart");
        window.history.replaceState({}, "", url);
        openCart();
    }

    setupSearch();

    setupCustomCakeForm();

    setupCheckoutForm();

    setupOfferSlider();
    setupCustomerProfile();

});



/* =====================================================
   LOCAL STORAGE
===================================================== */

function saveCart() {

    localStorage.setItem(
        "sheetalBakeryCart",
        JSON.stringify(cart)
    );

}


function loadCart() {

    const savedCart =
        localStorage.getItem("sheetalBakeryCart");

    if (!savedCart) {

        cart = [];

        return;
    }


    try {

        cart = JSON.parse(savedCart);

        if (!Array.isArray(cart)) {

            cart = [];

        }


        cart = cart
            .filter(function (item) {
                return item && typeof item === "object" && item.name;
            })
            .map(function (item) {

                const product = products.find(function (entry) {

                    return String(entry.id) === String(item.productId);

                });

                const safeQty = Math.max(1, parseInt(item.quantity, 10) || 1);
                const safePrice = Math.max(0, Number(item.unitPrice) || 0);

                return {
                    ...item,
                    quantity: safeQty,
                    unitPrice: safePrice,
                    image: product ? product.image : item.image
                };

            });


    } catch (error) {

        cart = [];

    }

}



/* =====================================================
   RENDER PRODUCTS
===================================================== */

function normalizeCategory(category) {
    const normalized = String(category || "")
        .toLowerCase()
        .replace(/[^a-z0-9]/g, "");
    const aliases = {
        cakes: "cake",
        chocolates: "chocolate",
        milkproduct: "milkproducts",
        snack: "snacks",
        sankes: "snacks",
        dryfruit: "dryfruits",
        colddrinks: "colddrink",
        breads: "bread",
        topping: "toppings",
        bakery: "bakeryproduct",
        bakeryproducts: "bakeryproduct"
    };

    return aliases[normalized] || normalized;
}

const CATEGORY_ACCENTS = {
    all: "190, 132, 58",
    cake: "190, 69, 76",
    chocolate: "111, 68, 46",
    milkproducts: "69, 145, 163",
    namkeen: "212, 129, 48",
    snacks: "224, 167, 47",
    masala: "207, 76, 45",
    dryfruits: "153, 106, 52",
    biscuits: "184, 117, 57",
    nankhatai: "187, 122, 60",
    decoration: "164, 99, 162",
    colddrink: "67, 142, 179",
    ketchup: "208, 68, 57",
    bread: "189, 133, 64",
    toppings: "190, 59, 80",
    coffee: "124, 80, 54",
    bakeryproduct: "200, 137, 71",
    grocery: "99, 154, 96"
};

function updateCategoryImages() {
    document.querySelectorAll(".category").forEach(function (button) {
        const image = button.querySelector(".category-image");
        if (!image) return;

        image.loading = "eager";
        image.decoding = "async";

        const category = button.dataset.category;
        const normalizedCategory = normalizeCategory(category);
        const categoryAccent = CATEGORY_ACCENTS[normalizedCategory] || "139, 75, 32";
        button.style.setProperty("--category-accent-rgb", categoryAccent);

        const product = products.find(function (item) {
            return item.image &&
                !item.hidden &&
                (category === "All" ||
                    normalizeCategory(item.category) === normalizeCategory(category));
        });

        const productImageFallback = "images/home.jpeg";
        const imageSource = product ? product.image : productImageFallback;

        if (image.dataset.categorySource === imageSource) return;

        image.dataset.categorySource = imageSource;
        image.dataset.fallbackAttempted = String(imageSource === productImageFallback);
        image.classList.remove("category-image-hidden");
        image.onerror = function () {
            if (image.dataset.fallbackAttempted !== "true") {
                image.dataset.fallbackAttempted = "true";
                image.src = productImageFallback;
                return;
            }

            image.classList.add("category-image-hidden");
        };

        if (image.getAttribute("src") !== imageSource) {
            image.src = imageSource;
        }
    });
}

function renderProducts(searchTerm = "") {

    const grid =
        document.getElementById("productsGrid");

    const title =
        document.getElementById("categoryTitle");


    if (!grid) {

        return;

    }

    updateCategoryImages();


    let filteredProducts = products.filter(
        function (product) {
            if (product.hidden) return false;

            const categoryMatch =
                selectedCategory === "All" ||
                normalizeCategory(product.category) === normalizeCategory(selectedCategory);


            const searchMatch =
                product.name
                    .toLowerCase()
                    .includes(searchTerm.toLowerCase());

            const photoMatch =
                !photoSearchResultNames ||
                photoSearchResultNames.includes(String(product.name).trim().toLowerCase());

            return categoryMatch && searchMatch && photoMatch;

        }
    );


    if (photoSearchResultNames) {
        title.textContent = "Possible Photo Matches";
    } else if (selectedCategory === "All") {

        title.textContent = "All Products";

    } else {

        title.textContent =
            selectedCategory === "Cakes"
                ? "Featured Products"
                : selectedCategory;

    }


    if (filteredProducts.length === 0) {

        grid.innerHTML = `
            <div class="no-products">
                <h3>No products found</h3>
                <p>Try another search or category.</p>
            </div>
        `;

        return;

    }


    grid.innerHTML =
        filteredProducts
            .map(createProductCard)
            .join("");

    initProductCardSwipes(grid);
}



/* =====================================================
   PRODUCT CARD
===================================================== */

function createProductCard(product) {

    const wishlist = getWishlist();
    const isWished = wishlist.includes(String(product.id));
    const productImages = getProductImages(product);
    const imageMarkup = productImages.length
        ? `
            <img class="product-card-photo"
                 src="${escapeHtml(productImages[0])}"
                 alt="${escapeHtml(product.name)}"
                 loading="eager"
                 decoding="async"
                 draggable="false"
                 data-fallbacks="${escapeHtml(productImages.slice(1).join("|"))}"
                 onerror="handleSheetalImageError(this)">

            ${productImages.length > 1 ? `
                <span class="product-photo-count">
                  1 / ${productImages.length}
                </span>
            ` : ""}
        `
        : "";

    const reviewStats = getItemReviewStats(product);
    const reviewLabel = reviewStats.count > 0
        ? `${reviewStats.avg.toFixed(1)} (${reviewStats.count})`
        : "Review";

    return `

        <article class="product-card${product.available === false ? " is-unavailable" : ""}">

            <div
                class="product-image"
                data-category="${escapeHtml(normalizeCategory(product.category))}"
                data-product-id="${escapeHtml(String(product.id))}"
                data-has-slider="${productImages.length > 1 ? "1" : "0"}"
                data-image-index="0"
                onclick="if(this.dataset.justSwiped==='1'){event.stopPropagation();return;} openProductModal('${escapeHtml(String(product.id))}')">

                ${imageMarkup}
                <button
                    type="button"
                    class="item-review-badge"
                    onclick="event.stopPropagation(); openItemReviewModal('${escapeHtml(String(product.id))}')"
                    aria-label="Reviews for ${escapeHtml(product.name)}">
                    <span class="review-star" aria-hidden="true">★</span>
                    <span>${escapeHtml(reviewLabel)}</span>
                </button>
                <button
                    type="button"
                    class="wishlist-button${isWished ? " active" : ""}"
                    onclick="event.stopPropagation(); toggleWishlist('${escapeHtml(String(product.id))}', this)"
                    aria-label="${isWished ? "Remove from" : "Add to"} wishlist">
                    ${isWished ? "♥" : "♡"}
                </button>
                <span class="availability">${product.available === false ? "Unavailable" : "Available"}</span>

            </div>


            <div class="product-info">

                <div class="product-category">
                    ${escapeHtml(product.category)}
                </div>


                <h3 class="product-name">
                    ${escapeHtml(product.name)}
                </h3>


                <p class="product-description">
                    ${escapeHtml(product.description)}
                </p>


                <div class="product-bottom">

                    <span class="product-price">
                        ₹${product.price}
                    </span>


                    <button
                        class="add-button"
                        ${product.available === false ? "disabled" : ""}
                        onclick="openProductModal('${escapeHtml(String(product.id))}')">

                        <svg class="add-cart-logo" viewBox="0 0 24 24" aria-hidden="true">
                            <path d="M2.5 3.5h2.4l2.2 10.2a1.8 1.8 0 0 0 1.8 1.4h8.6a1.8 1.8 0 0 0 1.7-1.3l1.6-6.3H6.1"/>
                            <circle cx="9.5" cy="19.5" r="1.5"/>
                            <circle cx="17.5" cy="19.5" r="1.5"/>
                        </svg>
                        <span>Add to Cart</span>

                    </button>

                </div>

            </div>

        </article>

    `;

}



/* =====================================================
   CATEGORY FILTER
===================================================== */

function filterProducts(category, button) {

    selectedCategory = category;
    photoSearchResultNames = null;


    document
        .querySelectorAll(".category")
        .forEach(function (item) {

            item.classList.remove("active");

        });


    if (button) {

        button.classList.add("active");

    } else {

        const target =
            document.querySelector(
                `.category[data-category="${category}"]`
            );

        if (target) {

            target.classList.add("active");

        }

    }


    const searchInput =
        document.getElementById("searchInput");

    if (searchInput) {

        searchInput.value = "";

    }


    renderProducts();

}



/* =====================================================
   SEARCH
===================================================== */

let offerSliderTimer = null;
let offerSliderVisibilityBound = false;
let offerSliderSwipeBound = false;
let offerSliderIndex = 0;
let offerSliderShowSlide = null;

function restartOfferSliderTimer() {
    if (offerSliderTimer) {
        clearInterval(offerSliderTimer);
        offerSliderTimer = null;
    }

    if (document.hidden || document.querySelectorAll(".offer-slide").length < 2 || !offerSliderShowSlide) return;

    offerSliderTimer = setInterval(function () {
        offerSliderShowSlide(offerSliderIndex + 1);
    }, 8000);
}

function setupOfferSlider() {
    const slides = Array.from(document.querySelectorAll(".offer-slide"));
    const dots = Array.from(document.querySelectorAll(".offer-dots button"));
    if (offerSliderTimer) {
        clearInterval(offerSliderTimer);
        offerSliderTimer = null;
    }
    if (slides.length === 0) return;

    function showSlide(index) {
        const currentSlides = Array.from(document.querySelectorAll(".offer-slide"));
        const currentDots = Array.from(document.querySelectorAll(".offer-dots button"));
        if (!currentSlides.length) return;
        offerSliderIndex = (index + currentSlides.length) % currentSlides.length;
        currentSlides.forEach(function (slide, slideIndex) {
            slide.classList.toggle("active", slideIndex === offerSliderIndex);
        });
        currentDots.forEach(function (dot, dotIndex) {
            dot.classList.toggle("active", dotIndex === offerSliderIndex);
        });
    }

    offerSliderShowSlide = showSlide;

    dots.forEach(function (dot, index) {
        dot.addEventListener("click", function () {
            showSlide(index);
            restartOfferSliderTimer();
        });
    });

    showSlide(0);
    restartOfferSliderTimer();

    const slider = document.querySelector(".offer-slider");
    if (slider && !offerSliderSwipeBound) {
        offerSliderSwipeBound = true;
        const reducedMotion = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
        const springTransition = reducedMotion
            ? "transform 1ms linear, filter 1ms linear"
            : "transform 520ms cubic-bezier(.34, 1.56, .64, 1), filter 360ms ease";
        const settleDuration = reducedMotion ? 20 : 560;
        let gesture = null;
        let settleTimer = null;
        let suppressClickTarget = null;
        let suppressClickTimer = null;

        function clearSlideGestureStyles(slide) {
            if (!slide) return;
            slide.classList.remove("hero-gesture-preview");
            slide.style.removeProperty("transition");
            slide.style.removeProperty("transform");
            slide.style.removeProperty("filter");
        }

        function setPreview(state, targetIndex, direction, visualX, width, progress) {
            if (state.previewSlide && state.previewIndex !== targetIndex) {
                clearSlideGestureStyles(state.previewSlide);
                state.previewSlide = null;
            }

            if (targetIndex < 0 || targetIndex >= document.querySelectorAll(".offer-slide").length) return;
            const currentSlides = Array.from(document.querySelectorAll(".offer-slide"));
            const preview = currentSlides[targetIndex];
            state.previewSlide = preview;
            state.previewIndex = targetIndex;
            state.previewDirection = direction;
            preview.classList.add("hero-gesture-preview");
            preview.style.transition = "none";
            preview.style.transform = "translate3d(" + (direction * width + visualX) + "px, 0, 0)";
            preview.style.filter = "blur(" + ((1 - progress) * 5).toFixed(2) + "px)";
        }

        function renderGesture(state, deltaX) {
            const width = Math.max(slider.clientWidth, 1);
            const currentSlides = Array.from(document.querySelectorAll(".offer-slide"));
            const currentSlide = currentSlides[offerSliderIndex];
            if (!currentSlide) return;

            const direction = deltaX < 0 ? 1 : -1;
            const targetIndex = offerSliderIndex + direction;
            const atEdge = targetIndex < 0 || targetIndex >= currentSlides.length;
            let visualX = Math.max(-width, Math.min(width, deltaX));

            if (atEdge) {
                const resistance = width * 0.32;
                visualX = Math.sign(deltaX) * resistance * Math.abs(deltaX) / (resistance + Math.abs(deltaX));
            }

            const progress = Math.min(Math.abs(visualX) / width, 1);
            state.activeSlide = currentSlide;
            state.deltaX = deltaX;
            currentSlide.style.transition = "none";
            currentSlide.style.transform = "translate3d(" + visualX + "px, 0, 0)";
            currentSlide.style.filter = "blur(" + (progress * 5).toFixed(2) + "px)";

            if (!atEdge) {
                setPreview(state, targetIndex, direction, visualX, width, progress);
            } else if (state.previewSlide) {
                clearSlideGestureStyles(state.previewSlide);
                state.previewSlide = null;
                state.previewIndex = null;
            }
        }

        function settleGesture(state, targetIndex) {
            if (settleTimer) clearTimeout(settleTimer);
            const currentSlide = state.activeSlide;
            const width = Math.max(slider.clientWidth, 1);
            const hasTarget = targetIndex !== null && state.previewSlide && state.previewIndex === targetIndex;

            if (hasTarget) {
                const direction = targetIndex > offerSliderIndex ? 1 : -1;
                currentSlide.style.transition = springTransition;
                currentSlide.style.transform = "translate3d(" + (-direction * width) + "px, 0, 0)";
                currentSlide.style.filter = "blur(5px)";
                state.previewSlide.style.transition = springTransition;
                state.previewSlide.style.transform = "translate3d(0, 0, 0)";
                state.previewSlide.style.filter = "blur(0px)";
            } else {
                if (currentSlide) {
                    currentSlide.style.transition = springTransition;
                    currentSlide.style.transform = "translate3d(0, 0, 0)";
                    currentSlide.style.filter = "blur(0px)";
                }
                if (state.previewSlide) {
                    state.previewSlide.style.transition = springTransition;
                    state.previewSlide.style.transform = "translate3d(" + (state.previewDirection * width) + "px, 0, 0)";
                    state.previewSlide.style.filter = "blur(5px)";
                }
            }

            settleTimer = window.setTimeout(function () {
                settleTimer = null;
                clearSlideGestureStyles(currentSlide);
                clearSlideGestureStyles(state.previewSlide);
                if (hasTarget && offerSliderShowSlide) {
                    offerSliderShowSlide(targetIndex);
                }
                slider.classList.remove("is-dragging");
                restartOfferSliderTimer();
            }, hasTarget ? Math.min(settleDuration, 540) : settleDuration);
        }

        slider.addEventListener("pointerdown", function (event) {
            if (event.pointerType === "mouse" && event.button !== 0) return;
            if (settleTimer) {
                clearTimeout(settleTimer);
                settleTimer = null;
                slider.querySelectorAll(".offer-slide").forEach(clearSlideGestureStyles);
                slider.classList.remove("is-dragging");
            }
            clearSlideGestureStyles(slider.querySelector(".offer-slide.active"));
            if (offerSliderTimer) {
                clearInterval(offerSliderTimer);
                offerSliderTimer = null;
            }
            gesture = {
                startX: event.clientX,
                startY: event.clientY,
                deltaX: 0,
                horizontal: false,
                samples: [{ x: event.clientX, time: performance.now() }],
                activeSlide: slider.querySelector(".offer-slide.active"),
                previewSlide: null,
                previewIndex: null,
                startTarget: event.target.closest("button, a")
            };
        });

        slider.addEventListener("pointermove", function (event) {
            if (!gesture) return;
            const deltaX = event.clientX - gesture.startX;
            const deltaY = event.clientY - gesture.startY;

            if (!gesture.horizontal) {
                if (Math.abs(deltaX) < 8 && Math.abs(deltaY) < 8) return;
                if (Math.abs(deltaY) > Math.abs(deltaX)) {
                    gesture = null;
                    restartOfferSliderTimer();
                    return;
                }
                gesture.horizontal = true;
                slider.classList.add("is-dragging");
            }

            gesture.samples.push({ x: event.clientX, time: performance.now() });
            while (gesture.samples.length > 2 && gesture.samples[0].time < performance.now() - 140) {
                gesture.samples.shift();
            }
            renderGesture(gesture, deltaX);
            event.preventDefault();
        });

        slider.addEventListener("pointerup", function (event) {
            if (!gesture) return;
            const state = gesture;
            gesture = null;
            const deltaX = event.clientX - state.startX;
            if (!state.horizontal) {
                restartOfferSliderTimer();
                return;
            }

            renderGesture(state, deltaX);
            const width = Math.max(slider.clientWidth, 1);
            const firstSample = state.samples[0];
            const lastSample = state.samples[state.samples.length - 1];
            const elapsed = Math.max(lastSample.time - firstSample.time, 1);
            const velocity = (lastSample.x - firstSample.x) / elapsed;
            const projectedDistance = deltaX + velocity * 190;
            const direction = projectedDistance < 0 ? 1 : -1;
            const targetIndex = offerSliderIndex + direction;
            const projectionPassed = Math.abs(deltaX) >= width * 0.2 || Math.abs(projectedDistance) >= width * 0.28;
            const validTarget = targetIndex >= 0 && targetIndex < document.querySelectorAll(".offer-slide").length;
            const finalTarget = projectionPassed && validTarget ? targetIndex : null;

            if (state.startTarget && Math.abs(deltaX) > 10) {
                suppressClickTarget = state.startTarget;
                if (suppressClickTimer) clearTimeout(suppressClickTimer);
                suppressClickTimer = window.setTimeout(function () {
                    suppressClickTarget = null;
                }, 450);
            }

            if (finalTarget !== null && state.previewIndex !== finalTarget) {
                const previewDirection = finalTarget > offerSliderIndex ? 1 : -1;
                setPreview(state, finalTarget, previewDirection, deltaX, width, Math.min(Math.abs(deltaX) / width, 1));
            }
            settleGesture(state, finalTarget);
        });

        slider.addEventListener("pointercancel", function () {
            if (!gesture) return;
            const state = gesture;
            gesture = null;
            if (state.horizontal) settleGesture(state, null);
            else restartOfferSliderTimer();
        });

        slider.addEventListener("click", function (event) {
            if (!suppressClickTarget || !event.target.closest("button, a")) return;
            if (event.target.closest("button, a") !== suppressClickTarget) return;
            suppressClickTarget = null;
            if (suppressClickTimer) clearTimeout(suppressClickTimer);
            event.preventDefault();
            event.stopPropagation();
        }, true);
    }

    if (!offerSliderVisibilityBound) {
        offerSliderVisibilityBound = true;
        document.addEventListener("visibilitychange", function () {
            if (document.hidden && offerSliderTimer) {
                clearInterval(offerSliderTimer);
                offerSliderTimer = null;
            } else if (!document.hidden) {
                restartOfferSliderTimer();
            }
        });
    }
}

window.handleHeroSlideAction = function (btnLink) {
    const link = String(btnLink || "").trim();
    if (!link) {
        document.getElementById("products")?.scrollIntoView({ behavior: "smooth" });
        return;
    }
    if (link.startsWith("#")) {
        const targetId = link.slice(1);
        const catMatch = document.querySelector(`.category[data-category="${CSS.escape(targetId)}"]`)
            || Array.from(document.querySelectorAll(".category")).find(el => (el.dataset.category || "").toLowerCase() === targetId.toLowerCase());
        if (catMatch && typeof filterProducts === "function") {
            filterProducts(catMatch.dataset.category, catMatch);
            catMatch.scrollIntoView({ behavior: "smooth", block: "nearest" });
            return;
        }
        document.getElementById(targetId)?.scrollIntoView({ behavior: "smooth" });
        return;
    }
    if (/^https?:\/\//i.test(link)) {
        window.open(link, "_blank", "noopener,noreferrer");
    }
};

window.setSheetalHeroSlides = function (slides) {
    if (!Array.isArray(slides)) return;
    const track = document.getElementById("offerTrack");
    const dotsEl = document.getElementById("offerDots");
    if (!track || !dotsEl) return;

    const activeSlides = slides.filter(s => s && s.visible !== false && (s.title || s.image));
    if (!activeSlides.length) return;

    track.innerHTML = activeSlides.map((s, idx) => {
        const align = ["left", "center", "right"].includes(s.align) ? s.align : "left";
        const bgStyle = s.bgColor ? `background:${escapeHtml(String(s.bgColor))};` : "";
        const textStyle = s.textColor ? `color:${escapeHtml(String(s.textColor))};` : "";
        const titleSize = s.fontSize ? `font-size:${escapeHtml(String(s.fontSize))};` : "";
        const titleWeight = s.bold === false ? "font-weight:500;" : "font-weight:800;";
        const btnHtml = s.btnText
            ? `<button type="button" onclick="window.handleHeroSlideAction(${escapeHtml(JSON.stringify(String(s.btnLink || "")))})">${escapeHtml(String(s.btnText))} <span>→</span></button>`
            : "";
        const mediaHtml = s.image
            ? `<div class="offer-image"><img src="${escapeHtml(String(s.image))}" alt="${escapeHtml(String(s.title || "Offer"))}" decoding="async"></div>`
            : (s.emoji ? `<div class="offer-image offer-emoji" aria-hidden="true">${escapeHtml(String(s.emoji))}</div>` : "");
        return `
            <article class="offer-slide ${idx === 0 ? "active" : ""}" style="${bgStyle}${textStyle}">
                <div class="offer-copy" style="text-align:${align};${textStyle}">
                    ${s.badge ? `<small style="${textStyle}">${escapeHtml(String(s.badge))}</small>` : ""}
                    ${s.title ? `<h2 style="${textStyle}${titleSize}${titleWeight}">${escapeHtml(String(s.title))}</h2>` : ""}
                    ${s.subtitle ? `<p style="margin:6px 0 12px;opacity:.92;${textStyle}">${escapeHtml(String(s.subtitle))}</p>` : ""}
                    ${btnHtml}
                </div>
                ${mediaHtml}
            </article>
        `;
    }).join("");

    dotsEl.innerHTML = activeSlides.map((_, idx) =>
        `<button type="button" class="${idx === 0 ? "active" : ""}" aria-label="Slide ${idx + 1}"></button>`
    ).join("");

    setupOfferSlider();
};

if (window.SHEETAL_HERO_SLIDES_PENDING) {
    window.setSheetalHeroSlides(window.SHEETAL_HERO_SLIDES_PENDING);
    delete window.SHEETAL_HERO_SLIDES_PENDING;
}

function setupVoiceSearch(heroInput, input) {
    const voiceButton = document.getElementById("productVoiceSearchButton");
    if (!voiceButton || !heroInput) return;

    const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    const statusBox = document.getElementById("photoSearchStatus");
    let recognition = null;
    let isListening = false;

    function showVoiceStatus(message, type) {
        if (!statusBox) return;
        if (!message) {
            statusBox.hidden = true;
            statusBox.textContent = "";
            delete statusBox.dataset.state;
            return;
        }
        statusBox.hidden = false;
        statusBox.textContent = message;
        if (type) statusBox.dataset.state = type;
    }

    function resetListeningState() {
        isListening = false;
        voiceButton.classList.remove("is-listening");
        voiceButton.setAttribute("aria-pressed", "false");
    }

    function startRecognition(lang) {
        recognition = new SpeechRecognition();
        recognition.lang = lang || "en-IN";
        recognition.interimResults = false;
        recognition.maxAlternatives = 1;

        isListening = true;
        voiceButton.classList.add("is-listening");
        voiceButton.setAttribute("aria-pressed", "true");
        showVoiceStatus("Listening... speak product name", "loading");

        recognition.onresult = function (event) {
            let transcript = "";
            for (let i = 0; i < event.results.length; i += 1) {
                transcript += event.results[i][0].transcript + " ";
            }
            const cleaned = transcript.trim();
            if (!cleaned) {
                showVoiceStatus("Could not hear clearly. Please try again.", "error");
                return;
            }

            selectedCategory = "All";
            photoSearchResultNames = null;
            document.querySelectorAll(".category").forEach(function (btn) {
                btn.classList.toggle("active", btn.dataset.category === "All");
            });

            heroInput.value = cleaned;
            if (input) input.value = cleaned;
            renderProducts(cleaned);
            showVoiceStatus('Showing results for "' + cleaned + '"', "success");
            document.getElementById("products")?.scrollIntoView({ behavior: "smooth", block: "start" });
        };

        recognition.onnomatch = function () {
            showVoiceStatus("Could not match any words. Please try again.", "error");
            resetListeningState();
        };

        recognition.onerror = function (event) {
            if (event && event.error === "language-not-supported" && lang !== "en-US") {
                startRecognition("en-US");
                return;
            }
            const msg = event && event.error === "not-allowed"
                ? "Microphone permission denied. Please allow mic access."
                : "Could not hear clearly. Please try again.";
            showVoiceStatus(msg, "error");
            resetListeningState();
        };

        recognition.onend = function () {
            resetListeningState();
        };

        try {
            recognition.start();
        } catch (error) {
            showVoiceStatus("Could not start voice search. Please try again.", "error");
            resetListeningState();
        }
    }

    voiceButton.addEventListener("click", function (event) {
        event.preventDefault();
        event.stopPropagation();

        if (!SpeechRecognition) {
            const isLocal = location.hostname === "localhost" || location.hostname === "127.0.0.1";
            const msg = (!isLocal && location.protocol !== "https:")
                ? "Voice search requires HTTPS. Please open the secure site or type your search."
                : "Voice search is not supported in this browser. Please type your search.";
            showVoiceStatus(msg, "error");
            heroInput.focus();
            return;
        }

        if (isListening && recognition) {
            try {
                recognition.stop();
            } catch (error) {
                // Ignore
            }
            resetListeningState();
            showVoiceStatus("", "");
            return;
        }

        startRecognition("en-IN");
    });
}

function setupSearch() {

    const input =
        document.getElementById("searchInput");
    const heroInput =
        document.getElementById("heroSearchInput");

    setupVoiceSearch(heroInput, input);

    if (heroInput) {
        const suggestions = ["Cakes", "Chocolate", "Black Forest Cake", "Cold Drinks", "Fresh Bread"];
        const prefersReducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
        let suggestionIndex = 0;
        let visibleCharacters = 0;
        let deletingSuggestion = false;
        let suggestionTimer = null;

        function animateSearchSuggestion() {
            if (heroInput.value || document.activeElement === heroInput) {
                heroInput.placeholder = "";
                return;
            }

            const suggestion = suggestions[suggestionIndex];
            visibleCharacters += deletingSuggestion ? -1 : 1;
            heroInput.placeholder = suggestion.slice(0, visibleCharacters);

            if (!deletingSuggestion && visibleCharacters === suggestion.length) {
                deletingSuggestion = true;
                suggestionTimer = window.setTimeout(animateSearchSuggestion, 1100);
                return;
            }

            if (deletingSuggestion && visibleCharacters === 0) {
                deletingSuggestion = false;
                suggestionIndex = (suggestionIndex + 1) % suggestions.length;
            }

            suggestionTimer = window.setTimeout(
                animateSearchSuggestion,
                deletingSuggestion ? 55 : 90
            );
        }

        if (prefersReducedMotion) {
            heroInput.placeholder = "";
        } else {
            animateSearchSuggestion();
        }

        heroInput.addEventListener("focus", function () {
            window.clearTimeout(suggestionTimer);
            heroInput.placeholder = "";
        });

        heroInput.addEventListener("blur", function () {
            if (!prefersReducedMotion && !heroInput.value) {
                visibleCharacters = 0;
                deletingSuggestion = false;
                animateSearchSuggestion();
            }
        });
    }

    if (input) {
        input.addEventListener(
            "input",
            function () {
                photoSearchResultNames = null;
                renderProducts(input.value);
            }
        );
    }

    if (heroInput) {
        heroInput.addEventListener("input", function () {
            if (input) input.value = heroInput.value;
            photoSearchResultNames = null;
            renderProducts(heroInput.value);
            document
                .getElementById("products")
                ?.scrollIntoView({ behavior: "smooth", block: "start" });
        });

        heroInput.addEventListener("focus", function () {
            document
                .getElementById("products")
                ?.scrollIntoView({ behavior: "smooth", block: "start" });
        });
    }

    const photoButton = document.getElementById("productPhotoSearchButton");
    const photoInput = document.getElementById("productPhotoSearchInput");
    const photoStatus = document.getElementById("photoSearchStatus");
    const cameraDialog = document.getElementById("photoCameraDialog");
    const cameraVideo = document.getElementById("photoCameraVideo");
    const cameraStatus = document.getElementById("photoCameraStatus");
    const cameraCapture = document.getElementById("photoCameraCapture");
    const cameraChoosePhoto = document.getElementById("photoCameraChoosePhoto");
    const cameraClose = document.getElementById("photoCameraClose");

    if (photoButton && photoInput && photoStatus) {
        let cameraStream = null;

        function setPhotoSearchStatus(message, state) {
            photoStatus.textContent = message;
            photoStatus.dataset.state = state;
            photoStatus.hidden = false;
        }

        function stopCamera() {
            if (cameraStream) {
                cameraStream.getTracks().forEach(function (track) {
                    track.stop();
                });
                cameraStream = null;
            }
            if (cameraVideo) cameraVideo.srcObject = null;
            if (cameraCapture) cameraCapture.disabled = true;
        }

        async function searchPhotoFile(file) {
            photoButton.disabled = true;
            photoSearchResultNames = null;
            setPhotoSearchStatus("Searching product photos on this device...", "loading");

            try {
                const result = await findProductByPhoto(file, function (completed, total) {
                    if (completed < 0) {
                        setPhotoSearchStatus("Loading free Lens AI on this device...", "loading");
                    } else {
                        setPhotoSearchStatus(
                            "Lens AI checking store products (" + completed + " of " + total + ")...",
                            "loading"
                        );
                    }
                });
                if (result.kind === "match") {
                    selectedCategory = "All";
                    photoSearchResultNames = null;
                    document.querySelectorAll(".category").forEach(function (categoryButton) {
                        categoryButton.classList.toggle(
                            "active",
                            categoryButton.dataset.category === "All"
                        );
                    });

                    if (heroInput) heroInput.value = result.product.name;
                    if (input) input.value = result.product.name;
                    renderProducts(result.product.name);
                    document
                        .getElementById("products")
                        ?.scrollIntoView({ behavior: "smooth", block: "start" });

                    const unavailableNote = result.failed
                        ? " Some store photos could not be checked."
                        : "";
                    setPhotoSearchStatus(
                        "Found " + result.product.name + ". Showing the matching product." + unavailableNote,
                        "success"
                    );
                } else if (result.kind === "suggestions") {
                    selectedCategory = "All";
                    photoSearchResultNames = result.products.map(function (product) {
                        return String(product.name).trim().toLowerCase();
                    });
                    document.querySelectorAll(".category").forEach(function (categoryButton) {
                        categoryButton.classList.toggle(
                            "active",
                            categoryButton.dataset.category === "All"
                        );
                    });

                    if (heroInput) heroInput.value = "";
                    if (input) input.value = "";
                    renderProducts("");
                    document
                        .getElementById("products")
                        ?.scrollIntoView({ behavior: "smooth", block: "start" });

                    const unavailableNote = result.failed
                        ? " Some store photos could not be checked."
                        : "";
                    setPhotoSearchStatus(
                        "Possible matches found. Choose the correct product below." +
                            unavailableNote,
                        "suggestions"
                    );
                } else if (result.kind === "no-catalog-images") {
                    setPhotoSearchStatus(
                        "Product photos are not available yet. Please try again later.",
                        "error"
                    );
                } else if (result.kind === "unavailable") {
                    setPhotoSearchStatus(
                        "Store photos could not be checked. Check your connection and try again.",
                        "error"
                    );
                } else if (result.kind === "not-confident") {
                    const unavailableNote = result.failed
                        ? " Some store photos could not be checked."
                        : "";
                    setPhotoSearchStatus(
                        "No reliable product match found. Try a closer, clearer photo." +
                            unavailableNote,
                        "error"
                    );
                } else {
                    const unavailableNote = result.failed
                        ? " Some store photos could not be checked."
                        : "";
                    setPhotoSearchStatus(
                        "Product not found. Try a clear photo of the product." + unavailableNote,
                        "error"
                    );
                }
            } catch (error) {
                setPhotoSearchStatus(
                    error instanceof Error ? error.message : "Could not search this photo.",
                    "error"
                );
            } finally {
                photoButton.disabled = false;
                photoInput.value = "";
            }
        }

        photoButton.addEventListener("click", async function () {
            if (
                !cameraDialog ||
                !cameraVideo ||
                !cameraStatus ||
                !cameraCapture ||
                !cameraChoosePhoto ||
                typeof cameraDialog.showModal !== "function" ||
                !navigator.mediaDevices ||
                typeof navigator.mediaDevices.getUserMedia !== "function"
            ) {
                setPhotoSearchStatus(
                    "Live camera is unavailable here. Choose a photo instead.",
                    "error"
                );
                photoInput.click();
                return;
            }

            if (cameraDialog.open) return;

            cameraStatus.textContent = "Starting Lens AI camera...";
            cameraCapture.disabled = true;
            try {
                cameraDialog.showModal();
            } catch {
                setPhotoSearchStatus(
                    "Could not open the camera view. Choose a photo instead.",
                    "error"
                );
                photoInput.click();
                return;
            }

            try {
                const stream = await navigator.mediaDevices.getUserMedia({
                    audio: false,
                    video: { facingMode: { ideal: "environment" } }
                });

                if (!cameraDialog.open) {
                    stream.getTracks().forEach(function (track) {
                        track.stop();
                    });
                    return;
                }

                cameraStream = stream;
                cameraVideo.srcObject = stream;
                await cameraVideo.play();
                cameraCapture.disabled = false;
                cameraStatus.textContent = "Center one product in the frame, then take a photo for Lens AI.";
            } catch (error) {
                stopCamera();
                cameraStatus.textContent =
                    error && (error.name === "NotAllowedError" || error.name === "PermissionDeniedError")
                        ? "Camera permission was denied. Allow access or choose a photo."
                        : "Could not start the camera. Choose a photo instead.";
                cameraChoosePhoto.focus();
            }
        });

        if (cameraDialog) {
            cameraDialog.addEventListener("close", stopCamera);
            cameraDialog.addEventListener("cancel", stopCamera);
            cameraDialog.addEventListener("click", function (event) {
                if (event.target === cameraDialog) cameraDialog.close();
            });
        }

        if (cameraClose && cameraDialog) {
            cameraClose.addEventListener("click", function () {
                cameraDialog.close();
            });
        }

        if (cameraChoosePhoto && cameraDialog) {
            cameraChoosePhoto.addEventListener("click", function () {
                cameraDialog.close();
                photoInput.click();
            });
        }

        if (cameraCapture && cameraDialog && cameraVideo && cameraStatus) {
            cameraCapture.addEventListener("click", function () {
                const width = cameraVideo.videoWidth;
                const height = cameraVideo.videoHeight;
                if (!cameraStream || !width || !height) {
                    cameraStatus.textContent = "The camera is not ready yet. Please wait a moment.";
                    return;
                }

                const canvas = document.createElement("canvas");
                canvas.width = width;
                canvas.height = height;
                const context = canvas.getContext("2d");
                if (!context) {
                    cameraStatus.textContent = "Could not capture this photo. Please try again.";
                    return;
                }

                context.drawImage(cameraVideo, 0, 0, width, height);
                cameraCapture.disabled = true;
                cameraStatus.textContent = "Preparing your photo...";
                canvas.toBlob(function (blob) {
                    if (!blob) {
                        cameraCapture.disabled = false;
                        cameraStatus.textContent = "Could not capture this photo. Please try again.";
                        return;
                    }

                    const file = new File([blob], "product-photo.jpg", {
                        type: "image/jpeg",
                        lastModified: Date.now()
                    });
                    cameraDialog.close();
                    searchPhotoFile(file);
                }, "image/jpeg", 0.92);
            });
        }

        photoInput.addEventListener("change", function () {
            const file = photoInput.files && photoInput.files[0];
            if (file) searchPhotoFile(file);
        });

        window.addEventListener("pagehide", stopCamera);
    }

}


function searchProducts() {

    const input =
        document.getElementById("searchInput");

    renderProducts(
        input ? input.value : ""
    );

}


function focusSearch() {

    const input =
        document.getElementById("searchInput");


    if (!input) {

        return;

    }


    document
        .getElementById("products")
        .scrollIntoView({
            behavior: "smooth"
        });


    setTimeout(function () {

        input.focus();

    }, 500);

}



/* =====================================================
   PRODUCT MODAL
===================================================== */

function openProductModal(productId) {

    const product =
        products.find(function (item) {

            return String(item.id) === String(productId);

        });


    if (!product) {

        return;

    }

    if (product.available === false) {
        alert("This product is currently unavailable.");
        return;
    }


    selectedProduct = product;
    installProductSliderStyles();
    renderModalProductImages(product);

    modalQuantity = 1;

    selectedSize = "Medium";

    selectedMultiplier = 1;


    document.getElementById(
        "modalProductName"
    ).textContent = product.name;


    document.getElementById(
        "modalProductCategory"
    ).textContent = product.category;


    document.getElementById(
        "modalProductDescription"
    ).textContent = product.description;


    updateModalPrice();

    updateModalQuantity();


    document
        .getElementById("addedMessage")
        .classList.remove("show");


    document
        .getElementById("productModal")
        .classList.add("active");

}


function closeProductModal() {

    document
        .getElementById("productModal")
        .classList.remove("active");

}


function updateModalPrice() {

    if (!selectedProduct) {

        return;

    }


    const price =
        Math.round(
            selectedProduct.price *
            selectedMultiplier
        );


    document.getElementById(
        "modalProductPrice"
    ).textContent = `₹${price}`;

}



/* =====================================================
   MODAL QUANTITY
===================================================== */

function changeModalQuantity(change) {

    modalQuantity += change;


    if (modalQuantity < 1) {

        modalQuantity = 1;

    }


    if (modalQuantity > 20) {

        modalQuantity = 20;

    }


    updateModalQuantity();

}


function updateModalQuantity() {

    const element =
        document.getElementById("modalQuantity");


    if (element) {

        element.textContent = modalQuantity;

    }

}



/* =====================================================
   ADD PRODUCT TO CART
===================================================== */

function addModalProductToCart() {

    if (!selectedProduct) {

        return;

    }

    const latestProduct = products.find(function (item) {
        return String(item.id) === String(selectedProduct.id);
    });
    if (!latestProduct || latestProduct.available === false) {
        closeProductModal();
        alert("This product is currently unavailable.");
        return;
    }


    const finalPrice =
        Math.round(
            selectedProduct.price *
            selectedMultiplier
        );


    const cartId =
        `${selectedProduct.id}-${selectedSize}`;


    const existingItem =
        cart.find(function (item) {

            return item.cartId === cartId;

        });


    if (existingItem) {

        existingItem.quantity += modalQuantity;

    } else {

        cart.push({

            cartId: cartId,

            productId: selectedProduct.id,

            name: selectedProduct.name,

            category: selectedProduct.category,

            image: selectedProduct.image,

            size: selectedSize,

            unitPrice: finalPrice,

            quantity: modalQuantity

        });

    }


    saveCart();

    updateCartUI();

    const modalImg = document.getElementById("modalProductImage");
    const addBtn = document.querySelector("#productModal .add-cart-large");
    animateAddToCart(modalImg || addBtn, selectedProduct.image);

    const message =
        document.getElementById("addedMessage");


    message.classList.add("show");


    setTimeout(function () {

        message.classList.remove("show");

        closeProductModal();

    }, 700);

}

function animateAddToTarget(sourceEl, imageSrc, targetSelector, fallbackIcon) {
    const target = document.querySelector(targetSelector) || document.getElementById("bottomCartCount");
    if (!target) return;

    const targetRect = target.getBoundingClientRect();
    if (!targetRect.width && !targetRect.height) return;

    const sourceRect = sourceEl && typeof sourceEl.getBoundingClientRect === "function"
        ? sourceEl.getBoundingClientRect()
        : { left: window.innerWidth / 2 - 20, top: window.innerHeight / 2 - 20, width: 40, height: 40 };

    const orb = document.createElement("div");
    orb.className = "fly-to-cart-orb";

    const startX = sourceRect.left + sourceRect.width / 2 - 22;
    const startY = sourceRect.top + sourceRect.height / 2 - 22;
    const endX = targetRect.left + targetRect.width / 2 - 14;
    const endY = targetRect.top + targetRect.height / 2 - 14;

    orb.style.left = startX + "px";
    orb.style.top = startY + "px";

    if (imageSrc) {
        const img = document.createElement("img");
        img.src = normalizeImageUrl(imageSrc);
        img.alt = "";
        orb.appendChild(img);
    } else {
        orb.textContent = fallbackIcon || "🛒";
    }

    document.body.appendChild(orb);

    requestAnimationFrame(function () {
        requestAnimationFrame(function () {
            orb.style.transform = `translate3d(${endX - startX}px, ${endY - startY}px, 0) scale(0.42)`;
            orb.style.opacity = "0.25";
        });
    });

    window.setTimeout(function () {
        orb.remove();
        target.classList.remove("cart-pop");
        void target.offsetWidth;
        target.classList.add("cart-pop");
    }, 560);
}

function animateAddToCart(sourceEl, imageSrc) {
    animateAddToTarget(sourceEl, imageSrc, '.app-bottom-nav [data-nav="cart"]', "🛒");
}



/* =====================================================
   CART
===================================================== */

function openCart() {

    if (typeof closeAllSpaOverlays === "function") {
        closeAllSpaOverlays("cartOverlay");
    }

    updateCartUI();

    document
        .getElementById("cartOverlay")
        .classList.add("active");

    if (typeof window.setActiveBottomNav === "function") {
        window.setActiveBottomNav("cart");
    }

}


function closeCart() {

    document
        .getElementById("cartOverlay")
        .classList.remove("active");

    if (typeof window.restoreActiveBottomNav === "function") {
        window.restoreActiveBottomNav();
    }

}


function getSelectedCartItems() {
    return cart.filter(function (item) {
        return item && item.selected !== false;
    });
}

function getSubtotal() {
    return getSelectedCartItems().reduce(function (total, item) {
        const price = Number(item.unitPrice) || 0;
        const quantity = Number(item.quantity) || 0;

        return total + (price * quantity);
    }, 0);
}

function getDeliveryCharge() {
    if (!getSelectedCartItems().length) return 0;

    const orderType =
        document.querySelector('input[name="orderType"]:checked')?.value ||
        customerData?.orderType ||
        "Home Delivery";

    if (orderType === "Pick Up") return 0;

    const charge = Number(deliveryChargeAmount);
    return Number.isFinite(charge) && charge >= 0 ? charge : 30;
}

function getTotal() {
    return getSubtotal() + getDeliveryCharge();
}


/* =====================================================
   CART UI
===================================================== */

function updateCartUI() {

    const beforeLen = cart.length;
    cart = cart.filter(function (item) {
        const liveProduct = products.find(function (p) {
            return String(p.id) === String(item.productId);
        });
        return !liveProduct || (liveProduct.available !== false && !liveProduct.hidden);
    });
    if (cart.length !== beforeLen) saveCart();

    const count =
        cart.reduce(
            function (total, item) {

                return total + (Math.max(1, parseInt(item?.quantity, 10) || 1));

            },
            0
        );


    const cartCount =
        document.getElementById("cartCount");


    if (cartCount) {

        cartCount.textContent = count;

    }

    const bottomCartCount =
        document.getElementById("bottomCartCount");

    if (bottomCartCount) {
        bottomCartCount.textContent = count;
        bottomCartCount.hidden = count === 0;
    }


    const itemCount =
        document.getElementById("cartItemCount");


    if (itemCount) {

        itemCount.textContent =
            `${count} ${count === 1 ? "item" : "items"}`;

    }


    renderCartItems();


    const subtotal =
        getSubtotal();


    const delivery =
        getDeliveryCharge();


    document.getElementById(
        "cartSubtotal"
    ).textContent = `₹${subtotal}`;


    document.getElementById(
        "deliveryCharge"
    ).textContent = `₹${delivery}`;


    document.getElementById(
        "cartTotal"
    ).textContent = `₹${subtotal + delivery}`;

    const selectAllCheckbox = document.getElementById("cartSelectAll");
    if (selectAllCheckbox) {
        const selectedCount = getSelectedCartItems().length;
        selectAllCheckbox.checked = cart.length > 0 && selectedCount === cart.length;
        selectAllCheckbox.indeterminate = selectedCount > 0 && selectedCount < cart.length;
    }

    const checkoutButton = document.querySelector("#cartOverlay .checkout-button");
    if (checkoutButton) {
        checkoutButton.disabled = getSelectedCartItems().length === 0;
    }

}



/* =====================================================
   RENDER CART ITEMS
===================================================== */

function renderCartItems() {

    const container =
        document.getElementById("cartItems");


    if (!container) {

        return;

    }


    if (cart.length === 0) {

        container.innerHTML = `

            <div class="empty-cart">

                <div style="font-size:45px;">
                    <img class="empty-cart-logo" src="./images/logo.jpeg" alt="Sheetal Bakery" loading="eager" decoding="async" onerror="this.onerror=null;if(window.SHEETAL_LOGO_DATA_URI)this.src=window.SHEETAL_LOGO_DATA_URI;">
                </div>

                <h3>Your cart is empty</h3>

                <p>
                    Add some delicious items to your cart.
                </p>

            </div>

        `;

        return;

    }


    container.innerHTML =
        cart.map(function (item, index) {

            const isSelected = item.selected !== false;
            const itemImg = normalizeImageUrl(item.image);
            const imageMarkup = itemImg
                ? `<img
                    src="${escapeHtml(itemImg)}"
                    alt="${escapeHtml(item.name)}"
                    loading="eager"
                    decoding="async"
                    onerror="handleSheetalImageError(this)"
                >`
                : "";

            return `

                <div class="cart-item">

                    <label class="cart-item-select" aria-label="Select ${escapeHtml(item.name)}">
                        <input
                            type="checkbox"
                            ${isSelected ? "checked" : ""}
                            onchange="toggleCartItemSelected(${index}, this.checked)">
                        <span class="cart-custom-check"></span>
                    </label>

                    <div class="cart-item-image">

                        ${imageMarkup}

                    </div>


                    <div class="cart-item-info">

                        <h3>
                            ${escapeHtml(item.name)}
                        </h3>

                        <div class="cart-item-row">
                        <div class="cart-item-actions">

                            <button
                                onclick="changeCartQuantity(${index}, -1)">
                                −
                            </button>


                            <span>
                                ${item.quantity}
                            </span>


                            <button
                                onclick="changeCartQuantity(${index}, 1)">
                                +
                            </button>


                            <button
                                class="remove-item"
                                type="button"
                                aria-label="Remove ${escapeHtml(item.name)} from cart"
                                title="Remove from cart"
                                onclick="removeCartItem(${index})">
                                <svg class="remove-cart-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
                                    <path class="trash-lid" d="M4 7h16M9 7V4h6v3"/>
                                    <path class="trash-body" d="m6 7 1 14h10l1-14"/>
                                    <path d="M10 11v6m4-6v6"/>
                                </svg>
                            </button>

                        </div>
                        <div class="cart-item-price">₹${item.unitPrice * item.quantity}</div>
                        </div>

                    </div>


                </div>

            `;

        }).join("");

}



/* =====================================================
   CART QUANTITY
===================================================== */

function changeCartQuantity(index, change) {

    if (!cart[index]) {

        return;

    }


    cart[index].quantity += change;


    if (cart[index].quantity <= 0) {

        cart.splice(index, 1);

    }


    saveCart();

    updateCartUI();

}


function removeCartItem(index) {

    if (!cart[index]) {

        return;

    }


    cart.splice(index, 1);

    saveCart();

    updateCartUI();

}

function toggleCartEdit() {
    const overlay = document.getElementById("cartOverlay");
    const button = document.getElementById("cartEditButton");
    if (!overlay) return;

    const isEditing = overlay.classList.toggle("cart-edit-mode");
    if (button) button.textContent = isEditing ? "Done" : "Edit";
}

function toggleCartItemSelected(index, checked) {
    if (!cart[index]) return;
    cart[index].selected = Boolean(checked);
    saveCart();
    updateCartUI();
}

function toggleAllCartItems(checked) {
    const isChecked = Boolean(checked);
    cart = cart.map(function (item) {
        return { ...item, selected: isChecked };
    });
    saveCart();
    updateCartUI();
}



/* =====================================================
   CHECKOUT
===================================================== */

function openCheckout() {

    if (getSelectedCartItems().length === 0) {

        alert(cart.length === 0
            ? "Your cart is empty. Please add an item first."
            : "Please select at least one item to checkout.");

        return;

    }

    try {
        const savedProfile = JSON.parse(localStorage.getItem("sheetalBakeryCustomerProfile") || "null");
        if (savedProfile) {
            const nameEl = document.getElementById("customerName");
            const phoneEl = document.getElementById("customerPhone");
            const addrEl = document.getElementById("customerAddress");
            const pinEl = document.getElementById("customerPincode");
            if (nameEl && !nameEl.value && savedProfile.name) nameEl.value = savedProfile.name;
            if (phoneEl && !phoneEl.value && savedProfile.phone) phoneEl.value = savedProfile.phone;
            if (addrEl && !addrEl.value && savedProfile.address) addrEl.value = savedProfile.address;
            if (pinEl && !pinEl.value && savedProfile.pincode) pinEl.value = savedProfile.pincode;
        }
    } catch (error) {
        // Ignore profile read errors
    }

    closeCart();
    updateCheckoutSummary();


    document
        .getElementById("checkoutOverlay")
        .classList.add("active");

}

function backToCheckout() {
    closeReview();
    document
        .getElementById("checkoutOverlay")
        ?.classList.add("active");
}


function closeCheckout() {

    document
        .getElementById("checkoutOverlay")
        .classList.remove("active");

}


function setupCheckoutForm() {

    const form =
        document.getElementById("checkoutForm");


    if (!form) {

        return;

    }


    form.addEventListener(
        "submit",
        function (event) {

            event.preventDefault();

            continueToReview();

        }
    );

}

async function placeDirectOrder() {
    const selectedItems = getSelectedCartItems();
    if (selectedItems.length === 0) {
        alert(cart.length === 0 ? "Your cart is empty." : "Please select at least one item.");
        return;
    }
    const name = document.getElementById("customerName")?.value.trim() || "";
    const phone = document.getElementById("customerPhone")?.value.trim() || "";
    const orderType = document.querySelector('input[name="orderType"]:checked')?.value || "Home Delivery";
    const isPickup = orderType === "Pick Up";
    const address = isPickup ? "Self Pick Up from Shop" : (document.getElementById("customerAddress")?.value.trim() || "");
    const pincode = isPickup ? "Pick Up" : (document.getElementById("customerPincode")?.value.trim() || "");
    const paymentMethod = document.querySelector('input[name="paymentMethod"]:checked')?.value || "Cash on Delivery";

    if (!name) {
        alert("Please enter your full name.");
        return;
    }
    if (!/^[0-9]{10}$/.test(phone)) {
        alert("Please enter a valid 10 digit mobile number.");
        return;
    }
    if (!isPickup && !address) {
        alert("Please enter your delivery address.");
        return;
    }
    if (!isPickup && !/^[0-9]{6}$/.test(pincode)) {
        alert("Please enter a valid 6 digit pincode.");
        return;
    }

    customerData = { name, phone, address, pincode, orderType, paymentMethod };
    try {
        localStorage.setItem("sheetalBakeryCustomerProfile", JSON.stringify({ name, phone, address, pincode }));
    } catch (error) {
        // Ignore storage errors
    }

    const submitBtn = document.querySelector('#checkoutForm button[type="submit"]');
    const originalText = submitBtn ? submitBtn.textContent : "Checkout";
    if (submitBtn) {
        submitBtn.disabled = true;
        submitBtn.textContent = "Placing order...";
    }

    const orderId = generateOrderId();
    const subtotal = getSubtotal();
    const deliveryCharge = getDeliveryCharge();
    const total = subtotal + deliveryCharge;

    let message =
        "🎂 *SHEETAL BAKERY & LIVE CAKE SHOP*\n\n" +
        "🛍️ *NEW ORDER*\n\n" +
        "👤 Name: " + name + "\n" +
        "📞 Mobile: " + phone + "\n" +
        "📍 Address: " + address + "\n\n" +
        "🧁 *ORDER ITEMS:*\n";

    selectedItems.forEach(function (item) {
        const qty = Math.max(1, parseInt(item.quantity, 10) || 1);
        const price = Math.max(0, Number(item.unitPrice) || 0);
        message += "• " + item.name + " × " + qty + " = ₹" + (price * qty) + "\n";
    });

    message +=
        "\nSubtotal: ₹" + subtotal +
        "\nDelivery charge: ₹" + deliveryCharge +
        "\n💰 *TOTAL AMOUNT: ₹" + total + "*" +
        "\n💵 Payment: " + paymentMethod +
        "\n\n🙏 Thank you for ordering!" +
        "\n🧾 Order ID: " + orderId +
        "\n*SHEETAL BAKERY & LIVE CAKE SHOP* ❤️";

    lastOrderMessage = message;
    lastOrderDetails = {
        orderId: orderId,
        date: new Date().toLocaleString("en-IN"),
        createdAt: new Date().toISOString(),
        name: name,
        phone: phone,
        address: address,
        pincode: pincode,
        orderType: orderType,
        paymentMethod: paymentMethod,
        status: "New",
        items: selectedItems.map(function (item) {
            return {
                name: item.name,
                quantity: Math.max(1, parseInt(item.quantity, 10) || 1),
                unitPrice: Math.max(0, Number(item.unitPrice) || 0)
            };
        }),
        subtotal: subtotal,
        deliveryCharge: deliveryCharge,
        total: total
    };

    saveOrderLocally(lastOrderDetails);

    try {
        if (window.SheetalFirebase?.saveOrder) {
            await window.SheetalFirebase.saveOrder(lastOrderDetails);
        }
    } catch (error) {
        console.error("Firestore order save failed (saved locally):", error);
    }

    cart = cart.filter(function (item) {
        return item && item.selected === false;
    });
    saveCart();
    updateCartUI();

    if (submitBtn) {
        submitBtn.disabled = false;
        submitBtn.textContent = originalText;
    }

    const orderIdEl = document.getElementById("orderId");
    if (orderIdEl) orderIdEl.textContent = orderId;

    closeCheckout();
    document.getElementById("successOverlay")?.classList.add("active");
}

function generateOrderId() {
    const bytes = new Uint8Array(8);
    window.crypto.getRandomValues(bytes);
    return "SB" + Array.from(bytes, function (byte) {
        return byte.toString(16).padStart(2, "0");
    }).join("").toUpperCase();
}



/* =====================================================
   CHECKOUT → REVIEW
===================================================== */

function continueToReview() {

    const selectedItems = getSelectedCartItems();
    if (selectedItems.length === 0) {

        alert(cart.length === 0 ? "Your cart is empty." : "Please select at least one item.");

        return;

    }

    const unavailableCartItems = selectedItems.filter(function (cartItem) {
        const liveProduct = products.find(function (product) {
            return String(product.id) === String(cartItem.productId);
        });
        return !liveProduct || liveProduct.available === false;
    });
    if (unavailableCartItems.length) {
        alert("Some products in your cart are now unavailable. Please remove them and try again.");
        return;
    }


    const name =
        document
            .getElementById("customerName")
            .value.trim();


    const phone =
        document
            .getElementById("customerPhone")
            .value.trim();


    const address =
        document
            .getElementById("customerAddress")
            .value.trim();


    const pincode =
        document
            .getElementById("customerPincode")
            .value.trim();


    const isPickup = document.querySelector('input[name="orderType"]:checked')?.value === "Pick Up";
    if (!name || !phone || (!isPickup && (!address || !pincode))) {
        alert("Please fill all required fields.");

        return;

    }


    if (!isValidIndianMobile(phone)) {

        alert("Please enter a valid 10-digit mobile number starting with 6, 7, 8, or 9.");

        return;

    }


    if (!isPickup && !/^[0-9]{6}$/.test(pincode)) {

        alert("Please enter a valid 6 digit pincode.");

        return;

    }


    const orderType =
        document.querySelector(
            'input[name="orderType"]:checked'
        )?.value || "Home Delivery";


    const paymentMethod =
        document.querySelector(
            'input[name="paymentMethod"]:checked'
        )?.value || "Cash on Delivery";


    customerData = {

        name: name,

        phone: phone,

        address: address,

        pincode: pincode,

        orderType: orderType,

        paymentMethod: paymentMethod

    };


    renderReview();


    closeCheckout();


    document
        .getElementById("reviewOverlay")
        .classList.add("active");

    if (typeof window.resetConfirmSlider === "function") {
        window.resetConfirmSlider();
    }

}



/* =====================================================
   REVIEW
===================================================== */

function renderReview() {

    const customer = document.getElementById("reviewCustomer");
    const items = document.getElementById("reviewItems");

    if (!customer || !items) return;

    const subtotal = getSubtotal();
    const delivery = getDeliveryCharge();
    const discount = 0;
    const total = subtotal + delivery - discount;

    customer.innerHTML = `
        <strong>${escapeHtml(customerData.name)}</strong>
        <p>📞 ${escapeHtml(customerData.phone)}</p>
        <p>📍 ${escapeHtml(customerData.address)}</p>
        <p>PIN Code: ${escapeHtml(customerData.pincode)}</p>
        <p>Order: ${escapeHtml(customerData.orderType)}</p>
        <p>Payment: ${escapeHtml(customerData.paymentMethod)}</p>
    `;

    items.innerHTML = getSelectedCartItems().map(function(item) {
        const price = Number(item.unitPrice) || 0;
        const quantity = Number(item.quantity) || 0;

        return `
            <div class="review-item">
                <span>
                    ${escapeHtml(item.name)}
                    × ${quantity}
                </span>
                <strong>₹${price * quantity}</strong>
            </div>
        `;
    }).join("");

    document.getElementById("reviewSubtotal").textContent =
        "₹" + subtotal;

    document.getElementById("reviewDelivery").textContent =
        "₹" + delivery;

    const discountRow = document.getElementById("reviewDiscountRow");
    const discountEl = document.getElementById("reviewDiscount");
    if (discountRow) {
        discountRow.hidden = !(discount > 0);
    }
    if (discountEl) {
        discountEl.textContent = discount > 0 ? "-₹" + discount : "";
    }

    document.getElementById("reviewTotal").textContent =
        "₹" + total;

    renderUpiPayment();
}

function renderUpiPayment() {
    const section = document.getElementById("upiPaymentSection");
    const confirmButton = document.getElementById("placeOrderBtn");
    const sliderText = document.getElementById("confirmSliderText");
    const isUpiPayment =
        customerData?.paymentMethod === "UPI / Online Payment";

    if (section) {
        section.hidden = !isUpiPayment;
    }

    if (confirmButton) {
        confirmButton.textContent = "→";
    }
    if (sliderText) {
        sliderText.textContent = isUpiPayment
            ? "Slide after UPI Payment"
            : "Slide to Confirm Order";
    }

    if (upiQrTimer) {
        clearInterval(upiQrTimer);
        upiQrTimer = null;
    }

    if (isUpiPayment) {
        generateUpiPaymentQr(
            getTotal(),
            {
                qr: "upiQrCode",
                amount: "upiPaymentAmount",
                countdown: "upiQrCountdown",
                appLink: "upiAppLink"
            },
            "Sheetal Bakery Order"
        );
    }
}

function generateUpiPaymentQr(amountValue, elements, transactionNote) {
    const qrContainer = document.getElementById(elements.qr);
    const amountElement = document.getElementById(elements.amount);
    const countdownElement = document.getElementById(elements.countdown);
    const appLink = document.getElementById(elements.appLink);

    if (!qrContainer || !amountElement || !countdownElement || !appLink) {
        return;
    }

    if (upiQrTimer) {
        clearInterval(upiQrTimer);
        upiQrTimer = null;
    }

    const amount = Number(amountValue).toFixed(2);
    const paymentReference = `SB${Date.now()}`;
    const paymentUrl = `upi://pay?${new URLSearchParams({
        pa: UPI_ID,
        pn: UPI_MERCHANT_NAME,
        tr: paymentReference,
        am: amount,
        cu: "INR",
        tn: transactionNote
    }).toString()}`;

    amountElement.textContent = `Amount: ₹${amount}`;
    appLink.href = paymentUrl;
    appLink.target = "_blank";
    appLink.rel = "noopener noreferrer";
    qrContainer.replaceChildren();

    if (typeof QRCode === "undefined") {
        console.error("UPI QR code library is unavailable.");
        qrContainer.textContent =
            "QR code could not be loaded. Please use Open UPI app.";
    } else {
        try {
            new QRCode(qrContainer, {
                text: paymentUrl,
                width: 220,
                height: 220,
                correctLevel: QRCode.CorrectLevel.M
            });
        } catch (error) {
            console.error("Unable to generate UPI QR code:", error);
            qrContainer.textContent =
                "QR code could not be generated. Please use Open UPI app.";
        }
    }

    const expiresAt = Date.now() + UPI_QR_LIFETIME_SECONDS * 1000;
    const updateCountdown = function () {
        const remainingSeconds =
            Math.ceil((expiresAt - Date.now()) / 1000);

        if (remainingSeconds <= 0) {
            clearInterval(upiQrTimer);
            upiQrTimer = null;
            generateUpiPaymentQr(amountValue, elements, transactionNote);
            return;
        }

        const minutes = Math.floor(remainingSeconds / 60);
        const seconds = String(remainingSeconds % 60).padStart(2, "0");

        countdownElement.textContent =
            `New QR in ${minutes}:${seconds}`;
    };

    updateCountdown();
    upiQrTimer = setInterval(updateCountdown, 1000);
}


function closeReview() {

    if (upiQrTimer) {
        clearInterval(upiQrTimer);
        upiQrTimer = null;
    }

    document
        .getElementById("reviewOverlay")
        .classList.remove("active");

}

/* =====================================================
   ORDER BILL PDF
===================================================== */

async function loadPdfImageData(url) {
    try {
        const response = await fetch(url);
        if (!response.ok) return null;
        const blob = await response.blob();
        return await new Promise(function (resolve) {
            const reader = new FileReader();
            reader.onload = function () { resolve(reader.result); };
            reader.onerror = function () { resolve(null); };
            reader.readAsDataURL(blob);
        });
    } catch (error) {
        return null;
    }
}

function generatePdfQrData(text) {
    if (typeof QRCode === "undefined") return null;

    try {
        const container = document.createElement("div");
        container.style.position = "fixed";
        container.style.left = "-1000px";
        document.body.appendChild(container);
        new QRCode(container, {
            text: text,
            width: 220,
            height: 220,
            correctLevel: QRCode.CorrectLevel.M
        });

        const canvas = container.querySelector("canvas");
        const dataUrl = canvas ? canvas.toDataURL("image/png") : null;
        container.remove();
        return dataUrl;
    } catch (error) {
        return null;
    }
}

async function generateOrderBillPdf(orderDetails) {
    if (!window.jspdf || !window.jspdf.jsPDF) {
        alert("PDF library could not be loaded. Please check your internet connection.");
        return null;
    }

    const { jsPDF } = window.jspdf;
    const pdf = new jsPDF("p", "mm", "a4");
    const items = orderDetails.items || [];
    const total = Number(orderDetails.total) || 0;
    const subtotal = Number(orderDetails.subtotal) || 0;
    const delivery = Number(orderDetails.deliveryCharge) || 0;
    const billDate = orderDetails.date || new Date().toLocaleString("en-IN");

    const [logoData, cakeData] = await Promise.all([
        loadPdfImageData("./images/logo.jpeg"),
        loadPdfImageData("./images/home.jpeg")
    ]);

    const paymentReference = `SB${Date.now()}`;
    const upiText = `upi://pay?${new URLSearchParams({
        pa: UPI_ID,
        pn: UPI_MERCHANT_NAME,
        tr: paymentReference,
        am: total.toFixed(2),
        cu: "INR",
        tn: `SHEETAL BAKERY Bill ${orderDetails.orderId}`
    }).toString()}`;
    const qrData = generatePdfQrData(upiText);

    pdf.setFillColor(255, 248, 238);
    pdf.rect(0, 0, 210, 78, "F");
    pdf.setFillColor(153, 42, 43);
    pdf.rect(0, 69, 210, 9, "F");

    if (logoData) {
        pdf.addImage(logoData, "JPEG", 12, 7, 42, 42);
    }

    pdf.setFont("helvetica", "bold");
    pdf.setTextColor(153, 42, 43);
    pdf.setFontSize(27);
    pdf.text("SHEETAL", 58, 23);
    pdf.setFontSize(15);
    pdf.setTextColor(55, 39, 28);
    pdf.text("BAKERY & LIVE CAKE SHOP", 58, 32);
    pdf.setFont("helvetica", "normal");
    pdf.setFontSize(11);
    pdf.setTextColor(153, 42, 43);
    pdf.text("Pasodra, Surat, Gujarat", 58, 40);
    pdf.setFont("times", "italic");
    pdf.setFontSize(13);
    pdf.setTextColor(83, 55, 40);
    pdf.text("Freshness & Happiness in Every Bite", 58, 51);

    if (cakeData) {
        pdf.addImage(cakeData, "JPEG", 135, 7, 63, 56);
    }

    pdf.setFillColor(153, 42, 43);
    pdf.roundedRect(12, 81, 186, 10, 3, 3, "F");
    pdf.setFont("helvetica", "bold");
    pdf.setTextColor(255, 255, 255);
    pdf.setFontSize(15);
    pdf.text("TAX INVOICE / CASH MEMO", 105, 88, { align: "center" });

    const isUpi = orderDetails.paymentMethod === "UPI / Online Payment";
    pdf.setFillColor(232, 250, 238);
    pdf.roundedRect(166, 94, 32, 10, 3, 3, "F");
    pdf.setTextColor(40, 145, 67);
    pdf.setFontSize(isUpi ? 9 : 12);
    pdf.text(isUpi ? "VERIFY UPI" : "PENDING", 182, 101, { align: "center" });

    pdf.setTextColor(55, 39, 28);
    pdf.setFont("helvetica", "normal");
    pdf.setFontSize(10);
    pdf.text(`Bill No. : ${orderDetails.orderId}`, 12, 99);
    pdf.text(`Date : ${billDate}`, 12, 106);

    pdf.setFillColor(153, 42, 43);
    pdf.roundedRect(112, 94, 48, 8, 3, 3, "F");
    pdf.setTextColor(255, 255, 255);
    pdf.setFont("helvetica", "bold");
    pdf.text("Customer Details", 136, 99.5, { align: "center" });

    pdf.setTextColor(55, 39, 28);
    pdf.setFont("helvetica", "bold");
    pdf.text("Name", 112, 108);
    pdf.text("Mobile", 112, 114);
    pdf.text("Address", 112, 120);
    pdf.setFont("helvetica", "normal");
    pdf.text(`: ${orderDetails.name}`, 132, 108);
    pdf.text(`: ${orderDetails.phone}`, 132, 114);
    const addressLines = pdf.splitTextToSize(`: ${orderDetails.address}`, 62);
    pdf.text(addressLines, 132, 120);

    const tableTop = 128;
    pdf.setFillColor(153, 42, 43);
    pdf.roundedRect(12, tableTop, 186, 10, 2, 2, "F");
    pdf.setTextColor(255, 255, 255);
    pdf.setFont("helvetica", "bold");
    pdf.setFontSize(11);
    pdf.text("Sr.", 17, tableTop + 6.5);
    pdf.text("Item Name", 31, tableTop + 6.5);
    pdf.text("Qty", 124, tableTop + 6.5);
    pdf.text("Rate", 145, tableTop + 6.5);
    pdf.text("Amount", 194, tableTop + 6.5, { align: "right" });

    let y = tableTop + 10;
    pdf.setTextColor(55, 39, 28);
    pdf.setFont("helvetica", "normal");
    pdf.setFontSize(10);

    items.forEach(function (item, index) {
        const quantity = Number(item.quantity) || 1;
        const price = Number(item.unitPrice) || 0;
        const rowHeight = 12;
        pdf.setFillColor(index % 2 === 0 ? 255 : 252, index % 2 === 0 ? 255 : 248, index % 2 === 0 ? 255 : 243);
        pdf.rect(12, y, 186, rowHeight, "F");
        pdf.setDrawColor(214, 199, 188);
        pdf.rect(12, y, 186, rowHeight);
        pdf.text(String(index + 1), 17, y + 7);
        const nameLines = pdf.splitTextToSize(item.name, 88);
        pdf.text(nameLines[0] || item.name, 31, y + 7);
        pdf.text(String(quantity), 124, y + 7);
        pdf.text(`Rs.${price}`, 145, y + 7);
        pdf.text(`Rs.${price * quantity}`, 194, y + 7, { align: "right" });
        y += rowHeight;
    });

    const qrTop = y + 8;
    pdf.setDrawColor(153, 42, 43);
    pdf.roundedRect(12, qrTop, 82, 61, 4, 4);
    pdf.setFillColor(153, 42, 43);
    pdf.roundedRect(12, qrTop, 82, 10, 3, 3, "F");
    pdf.setTextColor(255, 255, 255);
    pdf.setFont("helvetica", "bold");
    pdf.setFontSize(12);
    pdf.text("Scan & Pay", 53, qrTop + 7, { align: "center" });
    if (qrData) {
        pdf.addImage(qrData, "PNG", 18, qrTop + 13, 34, 34);
    }
    pdf.setFont("helvetica", "bold");
    pdf.setFontSize(9);
    pdf.setTextColor(55, 39, 28);
    pdf.text("GPay  UPI", 64, qrTop + 25);
    pdf.setFont("helvetica", "normal");
    pdf.setFontSize(8);
    pdf.text(UPI_ID, 53, qrTop + 52, { align: "center" });

    const summaryX = 112;
    pdf.setTextColor(55, 39, 28);
    pdf.setFont("helvetica", "bold");
    pdf.setFontSize(11);
    pdf.setFillColor(252, 248, 243);
    pdf.roundedRect(summaryX, qrTop, 86, 61, 4, 4, "F");
    pdf.setDrawColor(214, 199, 188);
    pdf.roundedRect(summaryX, qrTop, 86, 61, 4, 4);
    pdf.text("Subtotal", 118, qrTop + 15);
    pdf.text(`Rs. ${subtotal}`, 192, qrTop + 15, { align: "right" });
    pdf.text("Delivery Charge", 118, qrTop + 27);
    pdf.text(`Rs. ${delivery}`, 192, qrTop + 27, { align: "right" });
    pdf.setFillColor(153, 42, 43);
    pdf.roundedRect(summaryX + 2, qrTop + 36, 82, 18, 3, 3, "F");
    pdf.setTextColor(255, 255, 255);
    pdf.setFontSize(14);
    pdf.text("GRAND TOTAL", 118, qrTop + 47);
    pdf.text(`Rs. ${total}`, 192, qrTop + 47, { align: "right" });

    const footerY = 270;
    pdf.setFillColor(153, 42, 43);
    pdf.roundedRect(12, footerY, 186, 20, 4, 4, "F");
    pdf.setTextColor(255, 255, 255);
    pdf.setFont("helvetica", "bold");
    pdf.setFontSize(10);
    pdf.text("Premium Cakes  |  Always Fresh  |  Perfect for Every Celebration", 105, footerY + 12, { align: "center" });
    pdf.setFont("times", "italic");
    pdf.setFontSize(16);
    pdf.setTextColor(153, 42, 43);
    pdf.text("Thank You For Visiting!", 105, 292, { align: "center" });

    return pdf;
}

function showBillSendNotice() {
    if (document.getElementById("billSendNoticeOverlay")) return;

    const overlay = document.createElement("div");
    overlay.id = "billSendNoticeOverlay";
    overlay.className = "bill-send-notice-overlay";
    overlay.innerHTML = `
        <div class="bill-send-notice-box" role="dialog" aria-modal="true" aria-labelledby="billSendNoticeTitle">
            <button type="button" class="bill-send-notice-close" aria-label="Close notice">×</button>
            <div class="bill-send-notice-icon" aria-hidden="true">!</div>
            <p class="bill-send-notice-label" id="billSendNoticeTitle">IMPORTANT NOTICE</p>
            <p class="bill-send-notice-red">
                <strong>Note:</strong> WhatsApp will open with your bill and order details ready. Press Send to
                <strong>+91 7874131575</strong>
                to confirm your order.
            </p>
            <p class="bill-send-notice-small">
                If you selected a photo, attach that photo in WhatsApp before sending.
            </p>
            <button type="button" class="bill-send-notice-ok">OK</button>
        </div>
    `;

    document.body.appendChild(overlay);

    const closeNotice = function () {
        overlay.remove();
    };

    overlay.querySelector(".bill-send-notice-close").addEventListener("click", closeNotice);
    overlay.querySelector(".bill-send-notice-ok").addEventListener("click", closeNotice);
    overlay.addEventListener("click", function (event) {
        if (event.target === overlay) closeNotice();
    });
}

async function sendOrderBillWhatsApp() {
    if (!lastOrderDetails) {
        alert("Please place an order first.");
        return;
    }

    const button = document.getElementById("sendBillWhatsApp");
    const originalText = button?.textContent;
    if (button) {
        button.disabled = true;
        button.textContent = "Generating bill...";
    }

    const pdf = await generateOrderBillPdf(lastOrderDetails);
    if (!pdf) {
        if (button) {
            button.disabled = false;
            button.textContent = originalText;
        }
        return;
    }

    const filename = `Sheetal-Bill-${lastOrderDetails.orderId}.pdf`;
    const pdfBlob = pdf.output("blob");
    const file = new File([pdfBlob], filename, { type: "application/pdf" });
    const shareText =
        `Bill for order ${lastOrderDetails.orderId}\n` +
        `Customer: ${lastOrderDetails.name}\n` +
        `Total: Rs. ${lastOrderDetails.total}`;
    const bakeryWhatsAppUrl =
        `https://wa.me/${WHATSAPP_NUMBER}?text=${encodeURIComponent(
            `${shareText}\n\nPlease find my order PDF attached.`
        )}`;

    if (navigator.canShare && navigator.canShare({ files: [file] })) {
        try {
            await navigator.share({
                title: `Sheetal Bakery Bill - ${lastOrderDetails.orderId}`,
                text: shareText,
                files: [file]
            });
            if (button) {
                button.disabled = false;
                button.textContent = originalText;
            }
            window.open(bakeryWhatsAppUrl, "_blank");
            showBillSendNotice();
            return;
        } catch (error) {
            if (error.name === "AbortError") {
                if (button) {
                    button.disabled = false;
                    button.textContent = originalText;
                }
                return;
            }
        }
    }

    pdf.save(filename);
    const whatsappURL =
        `https://wa.me/${WHATSAPP_NUMBER}?text=${encodeURIComponent(shareText)}`;
    window.open(whatsappURL, "_blank");
    if (button) {
        button.disabled = false;
        button.textContent = originalText;
    }
    showBillSendNotice();
}



/* =====================================================
   SUCCESS
===================================================== */

function closeSuccess() {

    document
        .getElementById("successOverlay")
        .classList.remove("active");


    window.scrollTo({

        top: 0,

        behavior: "smooth"

    });

}



/* =====================================================
   CUSTOM CAKE FORM
===================================================== */

function fillCustomCakeFromProfile() {
    try {
        const profile = JSON.parse(localStorage.getItem("sheetalBakeryCustomerProfile") || "null");
        if (!profile) return;
        const nameEl = document.getElementById("customName");
        const phoneEl = document.getElementById("customPhone");
        if (nameEl && !nameEl.value && profile.name) nameEl.value = profile.name;
        if (phoneEl && !phoneEl.value && profile.phone) phoneEl.value = profile.phone;
    } catch (e) { /* ignore */ }
}

function setupCustomCakeForm() {

    const form =
        document.getElementById("customCakeForm");


    if (!form) {

        return;

    }

    fillCustomCakeFromProfile();
    window.addEventListener("storage", fillCustomCakeFromProfile);


    form.addEventListener(
        "submit",
        function (event) {

            event.preventDefault();

            sendCustomCakeOrder();

        }
    );

}


function readFileAsDataUrlForPdf(file) {
    return new Promise(function (resolve) {
        if (!file) { resolve(null); return; }
        const reader = new FileReader();
        reader.onload = function () {
            const img = new Image();
            img.onload = function () {
                const canvas = document.createElement("canvas");
                const maxSide = 700;
                const scale = Math.min(1, maxSide / Math.max(img.width || 1, img.height || 1));
                canvas.width = Math.max(1, Math.round(img.width * scale));
                canvas.height = Math.max(1, Math.round(img.height * scale));
                const ctx = canvas.getContext("2d");
                ctx.fillStyle = "#ffffff";
                ctx.fillRect(0, 0, canvas.width, canvas.height);
                ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
                resolve(canvas.toDataURL("image/jpeg", 0.85));
            };
            img.onerror = function () { resolve(null); };
            img.src = reader.result;
        };
        reader.onerror = function () { resolve(null); };
        reader.readAsDataURL(file);
    });
}

async function generateCustomCakeBillPdf(details, customerPhoto, referencePhoto) {
    if (!window.jspdf || !window.jspdf.jsPDF) return null;

    const { jsPDF } = window.jspdf;
    const pdf = new jsPDF("p", "mm", "a4");
    const [logoData, custPhotoData, refPhotoData] = await Promise.all([
        loadPdfImageData("./images/logo.jpeg"),
        readFileAsDataUrlForPdf(customerPhoto),
        readFileAsDataUrlForPdf(referencePhoto)
    ]);

    pdf.setFillColor(255, 248, 238);
    pdf.rect(0, 0, 210, 52, "F");
    pdf.setFillColor(153, 42, 43);
    pdf.rect(0, 48, 210, 6, "F");

    if (logoData) {
        pdf.addImage(logoData, "JPEG", 12, 6, 36, 36);
    }

    pdf.setFont("helvetica", "bold");
    pdf.setTextColor(153, 42, 43);
    pdf.setFontSize(22);
    pdf.text("SHEETAL BAKERY & LIVE CAKE SHOP", 54, 21);
    pdf.setFont("helvetica", "normal");
    pdf.setFontSize(11);
    pdf.setTextColor(83, 55, 40);
    pdf.text("Custom Cake Order / Quote", 54, 30);
    pdf.text(`Date: ${new Date().toLocaleString("en-IN")}`, 54, 38);

    pdf.setFont("helvetica", "bold");
    pdf.setTextColor(55, 39, 28);
    pdf.setFontSize(13);
    pdf.text("Customer & Cake Details", 14, 66);

    pdf.setFont("helvetica", "normal");
    pdf.setFontSize(11);
    const lines = [
        `Customer Name: ${details.name}`,
        `Mobile Number: ${details.phone}`,
        `Cake Flavour: ${details.flavour}`,
        `Cake Size: ${details.size}`,
        `Required Date: ${details.formattedDate}`,
        `Required Time: ${details.formattedTime}`,
        "Price: Final price to be confirmed by the bakery",
        `Message / Design: ${details.message}`
    ];

    let y = 76;
    lines.forEach(function (line) {
        const wrapped = pdf.splitTextToSize(line, 180);
        pdf.text(wrapped, 14, y);
        y += wrapped.length * 7;
    });

    y += 6;
    if (refPhotoData || custPhotoData) {
        pdf.setFont("helvetica", "bold");
        pdf.setFontSize(12);
        pdf.text("Uploaded Cake / Customer Photos", 14, y);
        y += 6;

        let x = 14;
        if (refPhotoData) {
            pdf.setFont("helvetica", "normal");
            pdf.setFontSize(10);
            pdf.text("Reference Cake Photo", x, y + 4);
            pdf.addImage(refPhotoData, "JPEG", x, y + 7, 82, 82);
            x += 94;
        }
        if (custPhotoData) {
            pdf.setFont("helvetica", "normal");
            pdf.setFontSize(10);
            pdf.text("Customer Photo", x, y + 4);
            pdf.addImage(custPhotoData, "JPEG", x, y + 7, 82, 82);
        }
    }

    const fileName = `Sheetal-Custom-Cake-Bill-${Date.now()}.pdf`;
    return { pdf, fileName };
}

async function sendCustomCakeOrder() {

    const name = document.getElementById("customName")?.value.trim() || "";
    const phone = document.getElementById("customPhone")?.value.trim() || "";
    const flavour = document.getElementById("cakeType")?.value.trim() || "";
    const size = document.getElementById("cake-size")?.value.trim() || "";
    const cakeDate = document.getElementById("cakeDate")?.value || "";
    const cakeTime = document.getElementById("cakeTime")?.value || "";
    const message = document.getElementById("customMessage")?.value.trim() || "No special message";
    const photoInput = document.getElementById("cakePhoto");
    const customerPhotoInput = document.getElementById("customerPhoto");

    if (!name || !phone || !flavour || !size || !cakeDate || !cakeTime) {
        alert("Please enter your name, phone number, cake flavour, cake weight, required date, and required time.");
        return;
    }

    if (!isValidIndianMobile(phone)) {
        alert("Please enter a valid 10-digit mobile number starting with 6, 7, 8, or 9.");
        return;
    }

    const customerPhoto =
        flavour === "Custom Photo Cake" && customerPhotoInput?.files.length
            ? customerPhotoInput.files[0]
            : null;
    const referencePhoto = photoInput?.files.length
        ? photoInput.files[0]
        : null;

    if (flavour === "Custom Photo Cake" && !customerPhoto) {
        alert("Please upload your photo for Custom Photo Cake.");
        customerPhotoInput?.focus();
        return;
    }

    const selectedPhotos = [customerPhoto, referencePhoto].filter(Boolean);

    if (selectedPhotos.some(file => !file.type.startsWith("image/"))) {
        alert("Please select valid image files for the cake photos.");
        return;
    }

    if (selectedPhotos.some(file => file.size > 5 * 1024 * 1024)) {
        alert("Each cake photo should be less than 5 MB.");
        return;
    }

    const dateParts = cakeDate.split("-");
    const formattedDate = dateParts.length === 3
        ? `${dateParts[2]}-${dateParts[1]}-${dateParts[0]}`
        : cakeDate;
    const [hours, minutes] = cakeTime.split(":").map(Number);
    const formattedTime = `${hours % 12 || 12}:${String(minutes).padStart(2, "0")} ${hours >= 12 ? "PM" : "AM"}`;

    const customCakeOrderDetails = {
        name,
        phone,
        flavour,
        size,
        formattedDate,
        formattedTime,
        message,
        hasCustomerPhoto: Boolean(customerPhoto),
        hasReferencePhoto: Boolean(referencePhoto),
        customerPhotoName: customerPhoto?.name || "",
        referencePhotoName: referencePhoto?.name || ""
    };

    if (window.SheetalFirebase?.saveCustomCake) {
        window.SheetalFirebase.saveCustomCake(customCakeOrderDetails)
            .catch(error => console.error("Firestore custom cake save failed:", error));
    }

    const whatsappWindow = window.open("about:blank", "_blank");
    try {
        const result = await generateCustomCakeBillPdf(customCakeOrderDetails, customerPhoto, referencePhoto);
        const billGenerated = Boolean(result && result.pdf);
        if (billGenerated) result.pdf.save(result.fileName);

        const whatsappMessage = createCustomCakeWhatsAppMessage(customCakeOrderDetails)
            + (billGenerated
                ? "\n📄 Bill PDF generated for your records. The order and bill details are included above."
                : "\n📄 Bill PDF could not be generated; please confirm the quote from the order details.");
        const whatsappUrl =
            `https://wa.me/917874131575?text=${encodeURIComponent(whatsappMessage)}`;
        if (whatsappWindow) {
            whatsappWindow.location.href = whatsappUrl;
        } else {
            window.location.href = whatsappUrl;
        }
        showBillSendNotice();
    } catch (error) {
        if (whatsappWindow) whatsappWindow.close();
        console.error("Could not generate the custom cake bill:", error);
        alert("Could not generate the cake bill. Please try again.");
    }
}

function createCustomCakeWhatsAppMessage(details) {
    const photoInstructions =
        `${details.hasReferencePhoto ? `\n📸 Reference Photo: Selected (${details.referencePhotoName || "file selected"}). Please attach in WhatsApp.` : "\n📸 Reference Photo: None"}`
        + `${details.hasCustomerPhoto ? `\n👤 Customer Photo: Selected (${details.customerPhotoName || "file selected"}). Please attach in WhatsApp.` : ""}`
        + `${details.hasReferencePhoto || details.hasCustomerPhoto
            ? "\n⚠️ Attach the selected photo(s), then press Send."
            : ""}`;

    return `🎂 *CUSTOM CAKE ORDER*

👤 Customer Name: ${details.name}
📱 Mobile Number: ${details.phone}

🍰 Cake Flavour: ${details.flavour}
⚖️ Cake Size: ${details.size}
📅 Required Date: ${details.formattedDate}
🕒 Required Time: ${details.formattedTime}

💬 Cake Message:
${details.message}
${photoInstructions}

💰 Price: Please confirm the final price and availability.

Thank you,
SHEETAL BAKERY & LIVE CAKE SHOP`;
}



/* =====================================================
   ESCAPE HTML
===================================================== */

function escapeHtml(value) {

    return String(value)

        .replace(/&/g, "&amp;")

        .replace(/</g, "&lt;")

        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")

        .replace(/'/g, "&#039;");

}



/* =====================================================
   CLOSE MODALS WHEN CLICKING OUTSIDE
===================================================== */

document.addEventListener(
    "click",
    function (event) {

        if (
            event.target.classList.contains(
                "modal-overlay"
            )
        ) {

            event.target.classList.remove(
                "active"
            );

        }

    }
);


/* =====================================================
   ESC KEY
===================================================== */

document.addEventListener(
    "keydown",
    function (event) {

        if (event.key !== "Escape") {

            return;

        }


        document
            .querySelectorAll(".modal-overlay")
            .forEach(function (modal) {

                modal.classList.remove("active");

            });

    }
);

// ==========================================
// PHOTO PREVIEW
// ==========================================

function previewCakePhoto(event) {

    const file = event.target.files[0];

    const preview =
        document.getElementById("cakePhotoPreview");

    if (!file) {
        preview.innerHTML = "";
        return;
    }

    // Only images
    if (!file.type.startsWith("image/")) {
        alert("Please select an image file.");
        event.target.value = "";
        preview.innerHTML = "";
        return;
    }

    // Maximum 5 MB
    if (file.size > 5 * 1024 * 1024) {
        alert("Photo size should be less than 5 MB.");
        event.target.value = "";
        preview.innerHTML = "";
        return;
    }

    const imageURL = URL.createObjectURL(file);

    preview.innerHTML = `
        <div class="cake-photo-preview-box">

            <img
                src="${imageURL}"
                alt="Selected Cake Photo"
                class="cake-photo-preview"
            >

            <p>
                📷 ${escapeHtml(file.name)}
            </p>

            <button
                type="button"
                onclick="removeCakePhoto()">
                ❌ Remove Photo
            </button>

        </div>
    `;
}


// ==========================================
// REMOVE PHOTO
// ==========================================

function removeCakePhoto() {

    const photoInput =
        document.getElementById("cakePhoto");

    const preview =
        document.getElementById("cakePhotoPreview");

    photoInput.value = "";

    preview.innerHTML = "";
}
document.addEventListener("DOMContentLoaded", function () {
    const dateInput = document.getElementById("cakeDate");

    if (dateInput) {
        const today = new Date();
        const year = today.getFullYear();
        const month = String(today.getMonth() + 1).padStart(2, "0");
        const day = String(today.getDate()).padStart(2, "0");

        dateInput.min = `${year}-${month}-${day}`;
    }
});

// ==========================================
// CUSTOM PHOTO CAKE LOGIC
// ==========================================

function handleCakeTypeChange() {
    const cakeType = document.getElementById("cakeType");
    const board = document.getElementById("customPhotoCakeBoard");
    const customerPhoto = document.getElementById("customerPhoto");

    if (!cakeType || !board) return;

    if (cakeType.value === "Custom Photo Cake") {

        // Show photo upload board
        board.style.display = "block";

        // Customer photo is compulsory
        if (customerPhoto) {
            customerPhoto.required = true;
        }

    } else {

        // Hide photo upload board
        board.style.display = "none";

        // Customer photo is not required
        if (customerPhoto) {
            customerPhoto.required = false;
            customerPhoto.value = "";
        }
    }
}


// ==========================================
// CUSTOMER PHOTO PREVIEW
// ==========================================

document.addEventListener("DOMContentLoaded", function () {

    const customerPhoto = document.getElementById("customerPhoto");
    const preview = document.getElementById("customerPhotoPreview");

    if (!customerPhoto || !preview) return;

    customerPhoto.addEventListener("change", function () {

        const file = this.files[0];

        if (!file) {
            preview.innerHTML = "";
            return;
        }

        // Check image
        if (!file.type.startsWith("image/")) {
            alert("Please upload an image file.");
            this.value = "";
            preview.innerHTML = "";
            return;
        }

        // Maximum 5 MB
        if (file.size > 5 * 1024 * 1024) {
            alert("Photo size should be less than 5 MB.");
            this.value = "";
            preview.innerHTML = "";
            return;
        }

        const imageURL = URL.createObjectURL(file);

        preview.innerHTML = `
            <div class="cake-photo-preview-box">
                <img
                    src="${imageURL}"
                    alt="Your Photo"
                    class="cake-photo-preview"
                >

                <p>📷 ${escapeHtml(file.name)}</p>

                <button
                    type="button"
                    onclick="removeCustomerPhoto()">
                    ❌ Remove Photo
                </button>
            </div>
        `;
    });
});


// ==========================================
// REMOVE CUSTOMER PHOTO
// ==========================================

function removeCustomerPhoto() {

    const customerPhoto =
        document.getElementById("customerPhoto");

    const preview =
        document.getElementById("customerPhotoPreview");

    if (customerPhoto) {
        customerPhoto.value = "";
    }

    if (preview) {
        preview.innerHTML = "";
    }
}

// ==========================================
// HEADER + FIXED NAVIGATION POSITION
// ==========================================

function updateHeaderHeight() {

    const header = document.querySelector("header");
    const nav = document.querySelector(".main-navigation");

    if (!header || !nav) return;

    const headerHeight = header.getBoundingClientRect().height;

    document.documentElement.style.setProperty(
        "--header-height",
        headerHeight + "px"
    );

    nav.style.top = headerHeight + "px";
}

document.addEventListener("DOMContentLoaded", updateHeaderHeight);
window.addEventListener("load", updateHeaderHeight);
window.addEventListener("resize", updateHeaderHeight);

/* =====================================================
   PLACE ORDER
===================================================== */

function placeOrder(event) {

    if (event) {
        event.preventDefault();
        event.stopPropagation();
    }

    // Cart check
    const orderItems = getSelectedCartItems();
    if (typeof cart === "undefined" || !orderItems.length) {
        alert("🛒 Your cart is empty.");
        return;
    }

    // Name
    const nameInput =
        document.getElementById("customerName") ||
        document.getElementById("name");

    const name = nameInput
        ? nameInput.value.trim()
        : "";

    // Mobile
    const phoneInput = document.getElementById("customerPhone");
    const rawPhone = phoneInput ? phoneInput.value.replace(/\D/g, "") : "";
    const phone = /^[0-9]{10}$/.test(rawPhone) ? rawPhone : "";

    // Address
    const addressInput =
        document.getElementById("customerAddress") ||
        document.getElementById("address") ||
        document.querySelector('textarea[name="address"]');

    const address = addressInput
        ? addressInput.value.trim()
        : "";

    const pincode =
        document.getElementById("customerPincode")?.value.trim() || "";

    const orderType =
        document.querySelector('input[name="orderType"]:checked')?.value ||
        "Home Delivery";

    const paymentMethod =
        document.querySelector('input[name="paymentMethod"]:checked')?.value ||
        "Cash on Delivery";

    // Validation
    if (!name) {
        alert("Please enter your name.");
        return;
    }

    if (!phone) {
        alert("Please enter a valid 10-digit mobile number.");
        return;
    }

    const isPickup = document.querySelector('input[name="orderType"]:checked')?.value === "Pick Up";
    if (!isPickup && !address) {
        alert("Please enter your delivery address.");
        return;
    }

    if (!isPickup && !/^[0-9]{6}$/.test(pincode)) {
        alert("Please enter a valid 6 digit pincode.");
        return;
    }

    const subtotal = getSubtotal();
    const deliveryCharge = getDeliveryCharge();
    const total = subtotal + deliveryCharge;

    const confirmButton = document.getElementById("placeOrderBtn");
    const sliderText = document.getElementById("confirmSliderText");
    if (!confirmButton || confirmButton.disabled) return;

    (async function () {
            if (!pendingOrderId) {
                pendingOrderId = generateOrderId();
            }
            const orderId = pendingOrderId;
            const originalButtonText = confirmButton.textContent.trim();
            confirmButton.disabled = true;
            if (sliderText) {
                sliderText.textContent = "Saving order...";
            } else {
                confirmButton.textContent = "Saving order...";
            }

            // WhatsApp message
            let message =
                "🎂 *SHEETAL BAKERY & LIVE CAKE SHOP*\n\n" +
                "🛍️ *NEW ORDER*\n\n" +
                "👤 Name: " + name + "\n" +
                "📞 Mobile: " + phone + "\n" +
                "📍 Address: " + address + "\n\n";


            message += "🧁 *ORDER ITEMS:*\n";


     orderItems.forEach(function(item) {

    const quantity =
        Number(item.quantity) || 1;

    const price =
        Number(item.unitPrice) || 0;

    message +=
        "• " +
        item.name +
        " × " +
        quantity +
        " = ₹" +
        (price * quantity) +
        "\n";
});
            message +=
                "\nSubtotal: ₹" + subtotal +
                "\nDelivery charge: ₹" + deliveryCharge +
                "\n💰 *TOTAL AMOUNT: ₹" +
                total +
                "*" +
                "\n💵 Payment: " +
                paymentMethod +
                (paymentMethod === "UPI / Online Payment"
                    ? "\n⚠️ Customer reports UPI payment. Please verify the payment in your UPI account before confirming the order."
                    : "") +
                "\n\n🙏 Thank you for ordering!" +
                "\n🧾 Order ID: " + orderId +
                "\n*SHEETAL BAKERY & LIVE CAKE SHOP* ❤️";

            lastOrderMessage = message;
            lastOrderDetails = {
                orderId: orderId,
                date: new Date().toLocaleString("en-IN"),
                createdAt: new Date().toISOString(),
                name: name,
                phone: phone,
                address: address,
                pincode: pincode,
                orderType: orderType,
                paymentMethod: paymentMethod,
                status: "New",
                items: orderItems.map(function (item) {
                    return {
                        name: item.name,
                        quantity: Number(item.quantity) || 1,
                        unitPrice: Number(item.unitPrice) || 0
                    };
                }),
                subtotal: subtotal,
                deliveryCharge: deliveryCharge,
                total: total
            };

            if (typeof saveOrderLocally === "function") {
                saveOrderLocally(lastOrderDetails);
            }

            try {
                if (window.SheetalFirebase?.saveOrder) {
                    await window.SheetalFirebase.saveOrder(lastOrderDetails);
                }
            } catch (error) {
                console.error("Firestore order save failed (saved locally):", error);
            }

            cart = cart.filter(function (item) {
                return item && item.selected === false;
            });
            saveCart();
            updateCartUI();

            pendingOrderId = "";
            confirmButton.disabled = false;
            if (typeof window.resetConfirmSlider === "function") {
                window.resetConfirmSlider();
            } else {
                confirmButton.textContent = originalButtonText;
            }

            const orderIdElement = document.getElementById("orderId");
            if (orderIdElement) {
                orderIdElement.textContent = orderId;
            }

            const trackOrderLink = document.getElementById("trackOrderLink");
            if (trackOrderLink) {
                trackOrderLink.href = "order-status.html?orderId=" + encodeURIComponent(orderId);
            }

            closeReview();

            const successOverlay = document.getElementById("successOverlay");
            if (successOverlay) {
                successOverlay.classList.add("active");
            }

        })();
}


function setupBottomNavigation() {
    const nav = document.querySelector(".app-bottom-nav");
    if (!nav) return;

    const items = Array.from(nav.querySelectorAll(".app-nav-item"));
    let lastPageNav = "home";

    function setActive(name) {
        if (name === "home" || name === "wishlist" || name === "catalog") {
            lastPageNav = name;
        }
        items.forEach(function (item) {
            item.classList.toggle("active", item.dataset.nav === name);
        });
    }

    function restoreActive() {
        setActive(lastPageNav || "home");
    }

    window.setActiveBottomNav = setActive;
    window.restoreActiveBottomNav = restoreActive;

    items.forEach(function (item) {
        item.addEventListener("click", function () {
            if (item.dataset.nav) setActive(item.dataset.nav);
        });
    });

    const home = document.getElementById("home");
    const products = document.getElementById("products");

    if ("IntersectionObserver" in window && home && products) {
        const observer = new IntersectionObserver(function (entries) {
            const visible = entries
                .filter(function (entry) { return entry.isIntersecting; })
                .sort(function (a, b) { return b.intersectionRatio - a.intersectionRatio; });
            if (!visible[0]) return;

            if (visible[0].target.id === "products") setActive("catalog");
            if (visible[0].target.id === "home") setActive("home");
        }, { threshold: [0.15, 0.35, 0.55] });

        observer.observe(home);
        observer.observe(products);
    }
}

document.addEventListener("DOMContentLoaded", setupBottomNavigation);

function ensureMenuBackdrop() {
    let backdrop = document.getElementById("menuDrawerBackdrop");
    if (!backdrop) {
        backdrop = document.createElement("div");
        backdrop.id = "menuDrawerBackdrop";
        backdrop.className = "menu-drawer-backdrop";
        backdrop.addEventListener("click", function () {
            setHeaderMenuOpen(false);
        });
        document.body.appendChild(backdrop);
    }
    return backdrop;
}

function updateMenuProfileHeader() {
    const avatar = document.querySelector("[data-menu-profile-avatar]");
    const nameEl = document.querySelector("[data-menu-profile-name]");
    const hintEl = document.querySelector("[data-menu-profile-hint]");
    if (!nameEl) return;

    let profile = null;
    try {
        profile = JSON.parse(localStorage.getItem("sheetalBakeryCustomerProfile") || "null");
    } catch (error) {
        profile = null;
    }

    const savedName = profile && typeof profile.name === "string" ? profile.name.trim() : "";
    if (savedName) {
        if (avatar) avatar.textContent = savedName.charAt(0).toUpperCase();
        nameEl.textContent = "Welcome to " + savedName;
        if (hintEl) hintEl.textContent = "View & edit your profile";
    } else {
        if (avatar) avatar.textContent = "S";
        nameEl.textContent = "Welcome to Sheetal Bakery";
        if (hintEl) hintEl.textContent = "Tap to set up your profile";
    }
}

function setHeaderMenuOpen(isOpen) {
    const button = document.getElementById("menuBtn");
    const panel = document.getElementById("menuPanel");
    if (!button || !panel) return;

    const backdrop = ensureMenuBackdrop();
    if (isOpen) updateMenuProfileHeader();
    const icon = button.querySelector("span");
    panel.hidden = !isOpen;
    if (!isOpen) {
        const contactPanel = document.getElementById("menuContactPanel");
        const contactBtn = document.querySelector(".menu-social-contact");
        const detailsPanel = document.getElementById("menuDetailsPanel");
        const detailsBtn = document.querySelector(".menu-social-details");
        if (contactPanel) contactPanel.hidden = true;
        if (contactBtn) contactBtn.setAttribute("aria-expanded", "false");
        if (detailsPanel) detailsPanel.hidden = true;
        if (detailsBtn) detailsBtn.setAttribute("aria-expanded", "false");
    }
    backdrop.classList.toggle("active", isOpen);
    document.body.classList.toggle("menu-drawer-open", isOpen);
    button.setAttribute("aria-expanded", isOpen ? "true" : "false");
    button.setAttribute("aria-label", isOpen ? "Close menu" : "Open menu");
    if (icon) icon.textContent = isOpen ? "×" : "☰";
}

function toggleMenuContact() {
    const contactPanel = document.getElementById("menuContactPanel");
    const contactBtn = document.querySelector(".menu-social-contact");
    const detailsPanel = document.getElementById("menuDetailsPanel");
    const detailsBtn = document.querySelector(".menu-social-details");
    if (!contactPanel) return;
    if (detailsPanel) detailsPanel.hidden = true;
    if (detailsBtn) detailsBtn.setAttribute("aria-expanded", "false");
    const nextOpen = contactPanel.hidden;
    contactPanel.hidden = !nextOpen;
    if (contactBtn) contactBtn.setAttribute("aria-expanded", String(nextOpen));
}

function toggleMenuDetails() {
    const detailsPanel = document.getElementById("menuDetailsPanel");
    const detailsBtn = document.querySelector(".menu-social-details");
    const contactPanel = document.getElementById("menuContactPanel");
    const contactBtn = document.querySelector(".menu-social-contact");
    if (!detailsPanel) return;
    if (contactPanel) contactPanel.hidden = true;
    if (contactBtn) contactBtn.setAttribute("aria-expanded", "false");
    const nextOpen = detailsPanel.hidden;
    detailsPanel.hidden = !nextOpen;
    if (detailsBtn) detailsBtn.setAttribute("aria-expanded", String(nextOpen));
}

document.addEventListener("DOMContentLoaded", updateMenuProfileHeader);
window.addEventListener("storage", updateMenuProfileHeader);

const ITEM_REVIEWS_KEY = "sheetalItemReviews";
let remoteItemReviewsByProduct = {};
let activeReviewProductId = null;
let selectedReviewRating = 5;

window.setSheetalLiveReviews = function (byProduct) {
    if (!byProduct || typeof byProduct !== "object") return;
    remoteItemReviewsByProduct = byProduct;
    if (activeReviewProductId) {
        const product = products.find(function (p) { return String(p.id) === activeReviewProductId; });
        if (product) renderItemReviewList(product);
    }
    if (typeof renderProducts === "function") {
        renderProducts(document.getElementById("searchInput")?.value || "");
    }
};

if (window.SHEETAL_LIVE_REVIEWS_PENDING) {
    window.setSheetalLiveReviews(window.SHEETAL_LIVE_REVIEWS_PENDING);
    delete window.SHEETAL_LIVE_REVIEWS_PENDING;
}

function readAllSavedItemReviews() {
    try {
        const parsed = JSON.parse(localStorage.getItem(ITEM_REVIEWS_KEY) || "{}");
        return parsed && typeof parsed === "object" ? parsed : {};
    } catch (error) {
        return {};
    }
}

function getItemReviews(product) {
    const id = String(product?.id ?? product ?? "");
    const localList = Array.isArray(readAllSavedItemReviews()[id]) ? readAllSavedItemReviews()[id] : [];
    const firestoreList = Array.isArray(remoteItemReviewsByProduct[id]) ? remoteItemReviewsByProduct[id] : [];
    const remoteList = Array.isArray(product?.reviews) ? product.reviews : [];

    const merged = [];
    const seen = new Set();
    firestoreList.concat(localList, remoteList).forEach(function (rev) {
        if (!rev || typeof rev !== "object") return;
        const key = rev.phone ? `p:${rev.phone}` : (rev.id ? `id:${rev.id}` : `n:${rev.name}:${rev.rating}`);
        if (seen.has(key)) return;
        seen.add(key);
        merged.push(rev);
    });
    return merged;
}

function getItemReviewStats(product) {
    const reviews = getItemReviews(product);
    if (reviews.length > 0) {
        const sum = reviews.reduce(function (acc, item) {
            const value = Number(item.rating);
            return acc + (Number.isFinite(value) ? Math.max(1, Math.min(5, value)) : 5);
        }, 0);
        return { avg: sum / reviews.length, count: reviews.length };
    }
    const directRating = Number(product?.rating);
    if (Number.isFinite(directRating) && directRating > 0) {
        return { avg: Math.min(5, directRating), count: Number(product?.reviewCount || product?.reviewsCount || 1) };
    }
    return { avg: 0, count: 0 };
}

function renderItemReviewStars(rating) {
    document.querySelectorAll("#itemReviewStars button").forEach(function (btn) {
        btn.classList.toggle("active", Number(btn.dataset.star) <= rating);
    });
}

function getProfileForReview() {
    try {
        const profile = JSON.parse(localStorage.getItem("sheetalBakeryCustomerProfile") || "null");
        const name = profile?.name ? String(profile.name).trim() : "";
        const phone = profile?.phone ? String(profile.phone).replace(/\D/g, "").slice(-10) : "";
        if (name && phone.length === 10) {
            return { name, phone };
        }
    } catch (e) { /* ignore */ }
    return null;
}

function getCurrentReviewerPhone() {
    const profile = getProfileForReview();
    return profile ? profile.phone : "";
}

function deleteItemReview(reviewId) {
    if (!activeReviewProductId || !reviewId) return;
    const currentPhone = getCurrentReviewerPhone();
    const store = readAllSavedItemReviews();
    const localList = Array.isArray(store[activeReviewProductId]) ? store[activeReviewProductId] : [];
    const firestoreList = Array.isArray(remoteItemReviewsByProduct[activeReviewProductId]) ? remoteItemReviewsByProduct[activeReviewProductId] : [];

    const target = firestoreList.concat(localList).find(function (r) { return String(r.id) === String(reviewId); });
    if (!target || !target.phone || target.phone !== currentPhone) return;

    store[activeReviewProductId] = localList.filter(function (r) {
        return String(r.id) !== String(reviewId);
    });
    localStorage.setItem(ITEM_REVIEWS_KEY, JSON.stringify(store));

    if (target.docId && window.SheetalFirebase?.deleteReview) {
        window.SheetalFirebase.deleteReview(target.docId).catch(function (err) {
            console.error("Firestore review delete failed:", err);
        });
    }
    if (Array.isArray(remoteItemReviewsByProduct[activeReviewProductId])) {
        remoteItemReviewsByProduct[activeReviewProductId] = remoteItemReviewsByProduct[activeReviewProductId].filter(function (r) {
            return String(r.id) !== String(reviewId);
        });
    }

    const product = products.find(function (p) { return String(p.id) === activeReviewProductId; });
    if (product) renderItemReviewList(product);
    renderProducts(document.getElementById("searchInput")?.value || "");
}

function renderItemReviewList(product) {
    const listEl = document.getElementById("itemReviewList");
    const summaryEl = document.getElementById("itemReviewSummary");
    if (!listEl || !summaryEl) return;

    const stats = getItemReviewStats(product);
    const reviews = getItemReviews(product);
    const currentPhone = getCurrentReviewerPhone();

    summaryEl.textContent = stats.count > 0
        ? `★ ${stats.avg.toFixed(1)} out of 5 (${stats.count} ${stats.count === 1 ? "review" : "reviews"})`
        : "No reviews yet — be the first to review!";

    if (!reviews.length) {
        listEl.innerHTML = '<p class="item-review-empty">No customer reviews for this item yet.</p>';
        return;
    }

    listEl.innerHTML = reviews.map(function (review) {
        const stars = Math.max(1, Math.min(5, Math.round(Number(review.rating) || 5)));
        const canDelete = Boolean(review.id && review.phone && currentPhone && review.phone === currentPhone);
        return `<article class="item-review-card">
            <div class="item-review-card-top">
                <strong>${escapeHtml(review.name || "Customer")}</strong>
                <div class="item-review-card-right">
                    <span class="item-review-card-stars">${"★".repeat(stars)}${"☆".repeat(5 - stars)}</span>
                    ${canDelete ? `<button type="button" class="item-review-delete" onclick="deleteItemReview('${escapeHtml(String(review.id))}')">Delete</button>` : ""}
                </div>
            </div>
        </article>`;
    }).join("");
}

function openItemReviewModal(productId) {
    const product = products.find(function (p) {
        return String(p.id) === String(productId);
    });
    if (!product) return;

    activeReviewProductId = String(product.id);
    selectedReviewRating = 5;
    renderItemReviewStars(5);

    const modal = document.getElementById("itemReviewModal");
    const titleEl = document.getElementById("itemReviewTitle");
    const imgEl = document.getElementById("itemReviewImage");
    const nameInput = document.getElementById("itemReviewName");
    const phoneInput = document.getElementById("itemReviewPhone");
    const errEl = document.getElementById("itemReviewError");
    const submitBtn = document.querySelector("#itemReviewForm .item-review-submit");

    if (errEl) { errEl.hidden = true; errEl.textContent = ""; }
    if (titleEl) titleEl.textContent = product.name;
    if (imgEl) imgEl.src = product.image || "images/home.jpeg";

    const profile = getProfileForReview();
    if (profile) {
        if (nameInput) {
            nameInput.value = profile.name;
            nameInput.readOnly = true;
        }
        if (phoneInput) {
            phoneInput.value = profile.phone;
            phoneInput.readOnly = true;
        }
    } else {
        if (nameInput) {
            nameInput.readOnly = false;
        }
        if (phoneInput) {
            phoneInput.readOnly = false;
        }
    }
    if (submitBtn) submitBtn.disabled = false;

    renderItemReviewList(product);
    modal?.classList.add("active");
}

function closeItemReviewModal() {
    document.getElementById("itemReviewModal")?.classList.remove("active");
}

function setupItemReviews() {
    document.querySelectorAll("#itemReviewStars button").forEach(function (btn) {
        btn.addEventListener("click", function () {
            selectedReviewRating = Number(btn.dataset.star) || 5;
            renderItemReviewStars(selectedReviewRating);
        });
    });

    const phoneInput = document.getElementById("itemReviewPhone");
    if (phoneInput) {
        phoneInput.addEventListener("input", function () {
            if (!activeReviewProductId) return;
            const product = products.find(function (p) { return String(p.id) === activeReviewProductId; });
            if (product) renderItemReviewList(product);
        });
    }

    const form = document.getElementById("itemReviewForm");
    if (!form) return;
    form.addEventListener("submit", function (event) {
        event.preventDefault();
        if (!activeReviewProductId) return;

        const errEl = document.getElementById("itemReviewError");
        const profile = getProfileForReview();
        const name = profile ? profile.name : (document.getElementById("itemReviewName")?.value.trim() || "");
        const rawPhone = profile ? profile.phone : (document.getElementById("itemReviewPhone")?.value.trim() || "");
        const phone = rawPhone.replace(/\D/g, "").slice(-10);

        if (!name) {
            if (errEl) {
                errEl.textContent = "Please enter your name.";
                errEl.hidden = false;
            }
            return;
        }
        if (!isValidIndianMobile(phone)) {
            if (errEl) {
                errEl.textContent = "Please enter a valid 10-digit mobile number starting with 6, 7, 8, or 9.";
                errEl.hidden = false;
            }
            return;
        }

        if (!profile) {
            try {
                localStorage.setItem("sheetalBakeryCustomerProfile", JSON.stringify({
                    name: name,
                    phone: phone,
                    address: "",
                    pincode: ""
                }));
                if (typeof updateMenuProfileHeader === "function") updateMenuProfileHeader();
                const nameEl = document.getElementById("itemReviewName");
                const phoneEl = document.getElementById("itemReviewPhone");
                if (nameEl) nameEl.readOnly = true;
                if (phoneEl) phoneEl.readOnly = true;
            } catch (e) { /* ignore */ }
        }

        const store = readAllSavedItemReviews();
        const localList = Array.isArray(store[activeReviewProductId]) ? store[activeReviewProductId] : [];
        const firestoreList = Array.isArray(remoteItemReviewsByProduct[activeReviewProductId]) ? remoteItemReviewsByProduct[activeReviewProductId] : [];
        const alreadyReviewed = localList.concat(firestoreList).some(function (r) {
            return r && r.phone === phone;
        });

        if (alreadyReviewed) {
            if (errEl) {
                errEl.textContent = "You have already submitted a review for this item with your profile mobile number.";
                errEl.hidden = false;
            }
            return;
        }

        if (errEl) { errEl.hidden = true; errEl.textContent = ""; }

        const newReview = {
            id: "rev-" + Date.now() + "-" + Math.random().toString(36).slice(2, 6),
            productId: activeReviewProductId,
            name: name,
            phone: phone,
            rating: selectedReviewRating
        };

        localList.unshift(newReview);
        store[activeReviewProductId] = localList.slice(0, 50);
        localStorage.setItem(ITEM_REVIEWS_KEY, JSON.stringify(store));

        if (window.SheetalFirebase?.saveReview) {
            window.SheetalFirebase.saveReview(newReview).catch(function (err) {
                console.error("Firestore review save failed:", err);
            });
        }

        const product = products.find(function (p) {
            return String(p.id) === activeReviewProductId;
        });
        if (product) renderItemReviewList(product);
        renderProducts(document.getElementById("searchInput")?.value || "");
    });
}

document.addEventListener("DOMContentLoaded", setupItemReviews);

function toggleHeaderMenu() {
    const panel = document.getElementById("menuPanel");
    if (panel) setHeaderMenuOpen(panel.hidden);
}

function setupHeaderMenu() {
    const button = document.getElementById("menuBtn");
    const panel = document.getElementById("menuPanel");
    if (!button || !panel) return;

    document.addEventListener("click", function (event) {
        if (!panel.contains(event.target) && !button.contains(event.target)) {
            setHeaderMenuOpen(false);
        }
    });

    document.addEventListener("keydown", function (event) {
        if (event.key === "Escape" && !panel.hidden) {
            setHeaderMenuOpen(false);
            button.focus();
        }
    });
}

document.addEventListener("DOMContentLoaded", setupHeaderMenu);

document.addEventListener("DOMContentLoaded", updateHeaderHeight);

function updateCheckoutSummary() {
    const list = document.getElementById("checkoutOrderItems");
    const total = document.getElementById("checkoutEstimatedTotal");
    const pickup = document.querySelector('input[name="orderType"]:checked')?.value === "Pick Up";

    document.querySelectorAll(".checkout-delivery-only").forEach(function (box) {
        box.hidden = pickup;
        box.querySelectorAll("input, textarea").forEach(function (field) { field.required = !pickup; });
    });

    if (total) total.textContent = "₹" + getTotal();
    const subtotal = document.getElementById("checkoutSubtotal");
    const delivery = document.getElementById("checkoutDeliveryCharge");
    if (subtotal) subtotal.textContent = "₹" + getSubtotal();
    if (delivery) delivery.textContent = "₹" + getDeliveryCharge();
    if (list) {
        list.innerHTML = getSelectedCartItems().map(function (item) {
            const itemImg = normalizeImageUrl(item.image);
            return `<div class="co-item">
                ${itemImg ? `<img src="${escapeHtml(itemImg)}" alt="" loading="eager" decoding="async" onerror="handleSheetalImageError(this)">` : "<span></span>"}
                <div><p>${escapeHtml(item.name)}</p><strong>₹${Number(item.unitPrice) || 0}</strong></div>
                <em>x${Number(item.quantity) || 1}</em>
            </div>`;
        }).join("");
    }
}

document.addEventListener("change", function (event) {
    if (event.target.name === "orderType") updateCheckoutSummary();
});

function setupConfirmOrderSlider() {
    const slider = document.getElementById("confirmOrderSlider");
    const thumb = document.getElementById("placeOrderBtn");
    const fill = document.getElementById("confirmSliderFill");
    const text = document.getElementById("confirmSliderText");
    if (!slider || !thumb || slider.dataset.ready === "1") return;
    slider.dataset.ready = "1";

    let dragging = false;
    let moved = false;
    let confirmed = false;
    let startX = 0;
    let currentX = 0;

    function maxTravel() {
        return Math.max(0, slider.clientWidth - thumb.offsetWidth - 10);
    }

    function applyPosition(px, animate) {
        const limit = maxTravel();
        currentX = Math.max(0, Math.min(limit, px));
        thumb.style.transition = animate ? "transform 0.36s cubic-bezier(0.22, 0.61, 0.36, 1)" : "none";
        thumb.style.transform = `translateX(${currentX}px)`;
        if (fill) {
            fill.style.transition = animate ? "width 0.36s cubic-bezier(0.22, 0.61, 0.36, 1)" : "none";
            fill.style.width = `${currentX + thumb.offsetWidth + 5}px`;
        }
    }

    function resetSlider() {
        dragging = false;
        moved = false;
        confirmed = false;
        slider.classList.remove("is-confirmed", "is-sliding");
        thumb.disabled = false;
        thumb.textContent = "→";
        if (text) text.textContent = "Slide to Confirm Order";
        applyPosition(0, true);
    }

    function triggerConfirm() {
        if (confirmed || thumb.disabled) return;
        confirmed = true;
        dragging = false;
        slider.classList.add("is-sliding", "is-confirmed");
        thumb.textContent = "✓";
        if (text) text.textContent = "Confirming Order...";
        applyPosition(maxTravel(), true);

        window.setTimeout(function () {
            placeOrder(new Event("click", { cancelable: true }));
            window.setTimeout(function () {
                if (confirmed && !thumb.disabled) resetSlider();
            }, 600);
        }, 380);
    }

    window.resetConfirmSlider = resetSlider;

    thumb.addEventListener("pointerdown", function (event) {
        if (confirmed || thumb.disabled) return;
        dragging = true;
        moved = false;
        startX = event.clientX - currentX;
        if (thumb.setPointerCapture) thumb.setPointerCapture(event.pointerId);
        event.preventDefault();
    });

    thumb.addEventListener("pointermove", function (event) {
        if (!dragging || confirmed) return;
        const nextX = event.clientX - startX;
        if (Math.abs(nextX) > 10) moved = true;
        applyPosition(nextX, false);
        if (moved && currentX >= maxTravel() * 0.82) {
            triggerConfirm();
        }
    });

    function finishDrag() {
        if (!dragging || confirmed) return;
        dragging = false;
        if (moved && currentX >= maxTravel() * 0.72) {
            triggerConfirm();
        } else {
            applyPosition(0, true);
        }
    }

    thumb.addEventListener("pointerup", finishDrag);
    thumb.addEventListener("pointercancel", finishDrag);

    thumb.addEventListener("keydown", function (event) {
        if (confirmed || thumb.disabled) return;
        if (event.key === "ArrowRight") {
            event.preventDefault();
            triggerConfirm();
        }
    });

    window.addEventListener("resize", function () {
        if (!dragging && !confirmed) applyPosition(0, false);
    });

    applyPosition(0, false);
}

document.addEventListener("DOMContentLoaded", setupConfirmOrderSlider);

/* =====================================================
   SAVED ORDERS & MERGED SPA MODALS
===================================================== */

const SAVED_ORDERS_KEY = "sheetalSavedOrders";

function getSavedOrders() {
    try {
        const list = JSON.parse(localStorage.getItem(SAVED_ORDERS_KEY) || "[]");
        return Array.isArray(list) ? list : [];
    } catch (error) {
        return [];
    }
}

function saveOrderLocally(order) {
    if (!order || !order.orderId) return;
    const orders = getSavedOrders().filter(function (entry) {
        return entry && entry.orderId !== order.orderId;
    });
    orders.unshift(order);
    try {
        localStorage.setItem(SAVED_ORDERS_KEY, JSON.stringify(orders.slice(0, 30)));
    } catch (error) {
        // Ignore storage errors
    }
}

function openProfileFromMenu(event) {
    if (event) event.preventDefault();
    if (typeof window.toggleHeaderMenu === "function") {
        const panel = document.getElementById("menuPanel");
        if (panel && !panel.hidden) window.toggleHeaderMenu();
    }
    openCustomerProfile();
}

function closeAllSpaOverlays(exceptId) {
    [
        "cartOverlay",
        "checkoutOverlay",
        "reviewOverlay",
        "successOverlay",
        "wishlistOverlay",
        "orderTrackingOverlay",
        "policyOverlay",
        "cakeStudioOverlay",
        "bakeryDetailsOverlay",
        "profileOverlay",
        "productModal",
        "itemReviewModal",
        "sheetalComingSoon"
    ].forEach(function (id) {
        if (id && id !== exceptId) {
            document.getElementById(id)?.classList.remove("active");
        }
    });
}

function goHomeFromNav(event) {
    if (event) event.preventDefault();
    closeAllSpaOverlays();
    if (typeof window.setActiveBottomNav === "function") {
        window.setActiveBottomNav("home");
    }
    const homeEl = document.getElementById("home");
    if (homeEl) {
        homeEl.scrollIntoView({ behavior: "smooth", block: "start" });
    } else {
        window.scrollTo({ top: 0, behavior: "smooth" });
    }
}

function openWishlistModal() {
    closeAllSpaOverlays("wishlistOverlay");
    renderSpaWishlist();
    document.getElementById("wishlistOverlay")?.classList.add("active");
    if (typeof window.setActiveBottomNav === "function") {
        window.setActiveBottomNav("wishlist");
    }
}

function closeWishlistModal() {
    document.getElementById("wishlistOverlay")?.classList.remove("active");
    if (typeof window.restoreActiveBottomNav === "function") {
        window.restoreActiveBottomNav();
    }
}

function renderSpaWishlist() {
    const grid = document.getElementById("spaWishlistGrid");
    const empty = document.getElementById("spaWishlistEmpty");
    if (!grid || !empty) return;

    updateWishlistCount();
    const wishlistIds = typeof getWishlist === "function" ? getWishlist() : [];
    const wishedProducts = products.filter(function (product) {
        return wishlistIds.includes(String(product.id));
    });

    if (wishedProducts.length === 0) {
        grid.innerHTML = "";
        empty.hidden = false;
        return;
    }

    empty.hidden = true;
    grid.innerHTML = wishedProducts.map(function (product) {
        const imgUrl = normalizeImageUrl(product.image);
        const image = imgUrl
            ? `<img src="${escapeHtml(imgUrl)}" alt="${escapeHtml(product.name)}" loading="eager" decoding="async" onerror="handleSheetalImageError(this)">`
            : `<div class="wishlist-placeholder">🎂</div>`;

        return `
            <article class="wishlist-product-card">
                <button type="button" class="wishlist-remove" onclick="toggleWishlist('${escapeHtml(String(product.id))}'); renderSpaWishlist();" aria-label="Remove ${escapeHtml(product.name)}">×</button>
                <div class="wishlist-product-image" onclick="closeWishlistModal(); openProductModal('${escapeHtml(String(product.id))}')">
                    ${image}
                </div>
                <div class="wishlist-product-info">
                    <small>${escapeHtml(product.category)}</small>
                    <h2>${escapeHtml(product.name)}</h2>
                    <div class="wishlist-product-bottom">
                        <strong>₹${Number(product.price) || 0}</strong>
                        <button type="button" class="wishlist-add-cart" onclick="addProductDirectlyToCart('${escapeHtml(String(product.id))}', this)">Add to Cart</button>
                    </div>
                </div>
            </article>
        `;
    }).join("");
}

function addProductDirectlyToCart(productId, triggerBtn) {
    const product = products.find(function (p) { return String(p.id) === String(productId); });
    if (!product) return;
    if (product.available === false) {
        alert("This product is currently unavailable.");
        return;
    }

    const cartId = `${product.id}-Medium`;
    const existing = cart.find(function (item) { return item.cartId === cartId; });
    if (existing) {
        existing.quantity += 1;
    } else {
        cart.push({
            cartId: cartId,
            productId: product.id,
            name: product.name,
            size: "Medium",
            unitPrice: Number(product.price) || 0,
            quantity: 1,
            image: product.image || "",
            selected: true
        });
    }
    saveCart();
    updateCartUI();
    animateAddToCart(triggerBtn, product.image);
    window.setTimeout(function () {
        closeWishlistModal();
        openCart();
    }, 450);
}

function openPolicyModal() {
    document.getElementById("policyOverlay")?.classList.add("active");
}

function closePolicyModal() {
    document.getElementById("policyOverlay")?.classList.remove("active");
}

function openCakeStudioModal() {
    const panel = document.getElementById("menuPanel");
    if (panel && !panel.hidden && typeof window.toggleHeaderMenu === "function") {
        window.toggleHeaderMenu();
    }
    const frame = document.getElementById("cakeStudioFrame");
    if (frame && !frame.getAttribute("src")) {
        frame.setAttribute("src", "custom-cake.html");
    }
    document.getElementById("cakeStudioOverlay")?.classList.add("active");
}

function closeCakeStudioModal() {
    document.getElementById("cakeStudioOverlay")?.classList.remove("active");
}

function openBakeryDetailsModal() {
    const panel = document.getElementById("menuPanel");
    if (panel && !panel.hidden && typeof window.toggleHeaderMenu === "function") {
        window.toggleHeaderMenu();
    }
    closeAllSpaOverlays("bakeryDetailsOverlay");
    renderBakeryDetailsModal();
    document.getElementById("bakeryDetailsOverlay")?.classList.add("active");
}

function closeBakeryDetailsModal() {
    document.getElementById("bakeryDetailsOverlay")?.classList.remove("active");
}

function renderBakeryDetailsModal() {
    const infoEl = document.getElementById("bakeryDetailsInfo");
    const settings = window.sheetalBakerySettings || {};

    if (infoEl) {
        function settingValue(keys, fallback) {
            for (const key of keys) {
                const value = settings[key];
                if (typeof value !== "string" && typeof value !== "number") continue;
                const text = String(value).trim();
                if (text && !/^(null|undefined|nan)$/i.test(text)) return text;
            }
            return fallback;
        }

        const rawHours = settingValue(
            ["hours", "openingTime", "openingHours"],
            "8:00 AM – 10:00 PM (Open Daily)"
        );
        const timeMatches = Array.from(rawHours.matchAll(/(\d{1,2})(?::?(\d{2}))?\s*(AM|PM)/gi));
        let openTime = rawHours;
        if (timeMatches.length >= 2) {
            const formatTime = function (match) {
                return match[1] + ":" + (match[2] || "00") + " " + match[3].toUpperCase();
            };
            const first = timeMatches[0];
            const second = timeMatches[1];
            openTime = rawHours.slice(0, first.index) +
                formatTime(first) + " – " + formatTime(second) +
                rawHours.slice(second.index + second[0].length);
        }
        const fssai = settingValue(["fssai", "fssaiNumber"], "Not provided");
        const trademark = settingValue(["trademark", "trademarkNumber"], "Not provided");
        const showPureVeg = settings.pureVeg !== false;
        const pureVegLabel = settingValue(["pureVegLabel"], "100% Pure Veg");
        const vegIcon = `<svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true"><rect x="1.5" y="1.5" width="17" height="17" rx="3.5" fill="#fff" stroke="#16794b" stroke-width="2"/><circle cx="10" cy="10" r="4.5" fill="#16794b"/></svg>`;
        infoEl.innerHTML = `
            <div class="bakery-info-item">
                <span class="bakery-info-icon" aria-hidden="true">
                    <svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3.5 2"/></svg>
                </span>
                <div>
                    <strong>Opening Time</strong>
                    <span>${escapeHtml(String(openTime))}</span>
                </div>
            </div>
            <div class="bakery-info-item">
                <span class="bakery-info-icon" aria-hidden="true">
                    <svg viewBox="0 0 24 24"><path d="M12 3 4 7v5c0 5 3.4 8.6 8 10 4.6-1.4 8-5 8-10V7l-8-4Z"/><path d="m9 12 2 2 4-4"/></svg>
                </span>
                <div>
                    <strong>FSSAI Number</strong>
                    <span>${escapeHtml(String(fssai))}</span>
                </div>
            </div>
            <div class="bakery-info-item">
                <span class="bakery-info-icon" aria-hidden="true">
                    <svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M9.5 15V9h2.8a2 2 0 0 1 0 4H9.5m2.3 0 2.7 2"/></svg>
                </span>
                <div>
                    <strong>Registered Trademark</strong>
                    <span>${escapeHtml(String(trademark))}</span>
                </div>
            </div>
            ${showPureVeg ? `
            <div class="bakery-info-item">
                <span class="bakery-info-icon bakery-info-veg" aria-hidden="true">${vegIcon}</span>
                <div>
                    <strong>Pure Veg</strong>
                    <span style="color:#16794b;">${escapeHtml(String(pureVegLabel))}</span>
                </div>
            </div>` : ""}
        `;
    }
}

function openOrderTrackingModal(prefillOrderId) {
    const panel = document.getElementById("menuPanel");
    if (panel && !panel.hidden && typeof window.toggleHeaderMenu === "function") {
        window.toggleHeaderMenu();
    }

    renderSavedOrdersList();

    const orderIdInput = document.getElementById("trackOrderId");
    const phoneInput = document.getElementById("trackOrderPhone");
    if (prefillOrderId && orderIdInput) {
        orderIdInput.value = String(prefillOrderId).trim().toUpperCase();
    }
    if (phoneInput && !phoneInput.value) {
        try {
            const profile = JSON.parse(localStorage.getItem("sheetalBakeryCustomerProfile") || "null");
            if (profile && profile.phone) phoneInput.value = profile.phone;
        } catch (error) {
            // Ignore
        }
    }

    document.getElementById("orderTrackingOverlay")?.classList.add("active");

    if (prefillOrderId && orderIdInput && phoneInput && phoneInput.value) {
        document.getElementById("trackOrderForm")?.dispatchEvent(new Event("submit", { cancelable: true, bubbles: true }));
    }
}

function closeOrderTrackingModal() {
    document.getElementById("orderTrackingOverlay")?.classList.remove("active");
}

function renderSavedOrdersList() {
    const listEl = document.getElementById("savedOrdersList");
    if (!listEl) return;

    const orders = getSavedOrders();
    if (!orders.length) {
        listEl.innerHTML = '<p style="font-size:13px;color:#776d66;margin:0;">No saved orders yet.</p>';
        return;
    }

    listEl.innerHTML = orders.map(function (order) {
        const itemCount = Array.isArray(order.items)
            ? order.items.reduce(function (sum, it) { return sum + (Number(it.quantity) || 1); }, 0)
            : 0;
        return `
            <div class="saved-order-card">
                <div>
                    <strong>${escapeHtml(order.orderId)}</strong>
                    <small>${escapeHtml(order.date || "")} · ${itemCount} items · ₹${Number(order.total) || 0}</small>
                </div>
                <button type="button" class="saved-order-track-btn" onclick="trackSavedOrder('${escapeHtml(order.orderId)}', '${escapeHtml(order.phone || "")}')">Track</button>
            </div>
        `;
    }).join("");
}

function trackSavedOrder(orderId, phone) {
    const orderIdInput = document.getElementById("trackOrderId");
    const phoneInput = document.getElementById("trackOrderPhone");
    if (orderIdInput) orderIdInput.value = orderId;
    if (phoneInput && phone) phoneInput.value = phone;
    document.getElementById("trackOrderForm")?.dispatchEvent(new Event("submit", { cancelable: true, bubbles: true }));
}

(function setupSpaOrderTracking() {
    const statusLabels = {
        New: "Order Received",
        Accepted: "Order Confirmed",
        Preparing: "Preparing Your Order",
        Ready: "Order Ready",
        "Out for Delivery": "Out for Delivery",
        Completed: "Order Completed",
        Cancelled: "Order Cancelled"
    };
    const progressStatuses = ["New", "Accepted", "Preparing", "Ready", "Out for Delivery", "Completed"];

    function renderTrackedOrder(order) {
        const result = document.getElementById("orderTrackingResult");
        const timeline = document.getElementById("orderTrackingTimeline");
        const itemsEl = document.getElementById("trackedOrderItems");
        const cancelled = document.getElementById("trackedOrderCancelled");
        const heading = document.getElementById("trackedOrderHeading");
        const dateEl = document.getElementById("trackedOrderDate");
        const statusEl = document.getElementById("trackedOrderStatus");
        if (!result || !timeline || !itemsEl) return;

        const status = statusLabels[order.status] ? order.status : "New";
        if (heading) heading.textContent = "Order " + order.orderId;
        if (dateEl) dateEl.textContent = order.date || (order.updatedAt || order.createdAt ? new Date(order.updatedAt || order.createdAt).toLocaleString("en-IN") : "");
        if (statusEl) statusEl.textContent = statusLabels[status];

        if (cancelled) {
            cancelled.hidden = status !== "Cancelled";
            cancelled.textContent = status === "Cancelled" ? "This order has been cancelled. Please contact the bakery for details." : "";
        }

        timeline.replaceChildren();
        if (status !== "Cancelled") {
            const currentIndex = progressStatuses.indexOf(status);
            progressStatuses.forEach(function (step, index) {
                const li = document.createElement("li");
                li.className = "order-tracking-step";
                if (index < currentIndex) li.classList.add("is-complete");
                if (index === currentIndex) li.classList.add("is-current");

                const marker = document.createElement("span");
                marker.className = "order-tracking-step-marker";
                marker.textContent = index < currentIndex ? "✓" : "";

                const label = document.createElement("span");
                label.textContent = statusLabels[step];
                li.append(marker, label);
                timeline.append(li);
            });
        }

        itemsEl.replaceChildren();
        if (Array.isArray(order.items) && order.items.length) {
            const h = document.createElement("strong");
            h.textContent = "Order Items";
            itemsEl.append(h);
            order.items.forEach(function (it) {
                const row = document.createElement("div");
                row.textContent = String(it.name || "Product") + " × " + String(it.quantity || 1);
                itemsEl.append(row);
            });
        }

        result.hidden = false;
    }

    document.addEventListener("DOMContentLoaded", function () {
        const form = document.getElementById("trackOrderForm");
        const orderIdInput = document.getElementById("trackOrderId");
        const phoneInput = document.getElementById("trackOrderPhone");
        const submitBtn = document.getElementById("trackOrderSubmit");
        const msgEl = document.getElementById("trackOrderMessage");
        const resultEl = document.getElementById("orderTrackingResult");
        if (!form || !orderIdInput || !phoneInput) return;

        form.addEventListener("submit", async function (event) {
            event.preventDefault();
            if (resultEl) resultEl.hidden = true;
            if (msgEl) { msgEl.hidden = true; msgEl.textContent = ""; }

            const orderId = orderIdInput.value.replace(/\s+/g, "").toUpperCase();
            const phone = phoneInput.value.trim();
            const normalizedPhone = phone.replace(/\D/g, "").slice(-10);

            if (!/^[A-Z0-9-]{4,32}$/.test(orderId)) {
                if (msgEl) { msgEl.textContent = "Please enter a valid Order ID (e.g. SB...)."; msgEl.hidden = false; }
                return;
            }
            if (normalizedPhone.length !== 10) {
                if (msgEl) { msgEl.textContent = "Please enter a valid 10-digit mobile number."; msgEl.hidden = false; }
                return;
            }

            const localMatch = getSavedOrders().find(function (entry) {
                const entryPhone = String(entry.phone || "").replace(/\D/g, "").slice(-10);
                return String(entry.orderId || "").replace(/\s+/g, "").toUpperCase() === orderId && entryPhone === normalizedPhone;
            });

            if (localMatch) {
                renderTrackedOrder(localMatch);
            }

            if (submitBtn) { submitBtn.disabled = true; submitBtn.textContent = "Checking..."; }

            try {
                let data = null;
                if (window.SheetalFirebase?.trackOrder) {
                    try {
                        data = await window.SheetalFirebase.trackOrder(orderId, normalizedPhone);
                    } catch (err) {
                        data = null;
                    }
                }

                if (data && data.found === true) {
                    renderTrackedOrder(data);
                    saveOrderLocally({ ...(localMatch || {}), ...data, phone: normalizedPhone });
                    return;
                }

                if (localMatch) {
                    return;
                }

                if (msgEl) {
                    msgEl.textContent = "No order found matching this Order ID and mobile number. Please check your details and try again.";
                    msgEl.hidden = false;
                }
            } finally {
                if (submitBtn) { submitBtn.disabled = false; submitBtn.textContent = "Check Order"; }
            }
        });
    });
})();
