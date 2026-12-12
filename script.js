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
window.setSheetalLiveProducts = function (nextProducts) {
    if (!Array.isArray(nextProducts)) return;
    products = nextProducts;
    cart = cart.map(function (item) {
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

function getProductImages(product) {
    if (!product) return [];

    const source = Array.isArray(product.images)
        ? product.images
        : [];

    const images = source
        .concat(product.image ? [product.image] : [])
        .map(url => String(url || "").trim())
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
    if (bestMatch.distance > 0.3) return { kind: "not-confident", failed: failed };
    if (
        bestMatch.distance > 0.12 ||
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
        object-fit:cover;
        display:block;
      }

      .product-photo-nav, .modal-photo-nav {
        position:absolute;
        top:50%;
        transform:translateY(-50%);
        z-index:3;
        width:32px;
        height:32px;
        border:0;
        border-radius:50%;
        background:rgba(255,255,255,.92);
        color:#5b2c18;
        font-size:22px;
        cursor:pointer;
      }

      .product-photo-nav.prev, .modal-photo-nav.prev { left:8px; }
      .product-photo-nav.next, .modal-photo-nav.next { right:8px; }

      .product-photo-count {
        position:absolute;
        left:50%;
        bottom:9px;
        transform:translateX(-50%);
        z-index:3;
        padding:3px 9px;
        border-radius:20px;
        color:#fff;
        background:rgba(0,0,0,.55);
        font-size:11px;
      }

      .modal-product-image { position:relative; overflow:hidden; }

      .modal-product-image #modalProductImage {
        width:100%;
        display:block;
        object-fit:contain;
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

      .modal-photo-dots {
        position:absolute;
        left:50%;
        bottom:84px;
        transform:translateX(-50%);
        z-index:4;
        display:flex;
        align-items:center;
        gap:7px;
        padding:6px 9px;
        border:1px solid rgba(139,74,31,.12);
        border-radius:20px;
        background:rgba(255,255,255,.92);
        box-shadow:0 3px 10px rgba(67,34,20,.14);
      }

      .modal-photo-dot {
        flex:0 0 9px;
        width:9px;
        height:9px;
        padding:0;
        border:0;
        border-radius:10px;
        background:#d8c6b7;
        cursor:pointer;
        transition:flex-basis 220ms ease, background 220ms ease, transform 220ms ease, box-shadow 220ms ease;
      }

      .modal-photo-dot.active {
        flex-basis:20px;
        background:linear-gradient(100deg,#d89b42,#a94f38);
        box-shadow:0 0 0 3px rgba(216,155,66,.16);
      }

      .modal-photo-dot:hover { transform:scale(1.14); }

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
        .modal-photo-thumb, .modal-photo-dot { transition:none; animation:none; }
        .modal-photo-thumb.active { animation:none; }
        .modal-photo-thumb:hover, .modal-photo-dot:hover { transform:none; }
      }
    `;

    document.head.appendChild(style);
}

function changeProductCardImage(productId, change, button) {
    const card = button.closest(".product-image");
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

    document.querySelectorAll(".modal-photo-dot").forEach((dot, i) => {
        dot.classList.toggle("active", i === modalImageIndex);
        dot.setAttribute("aria-pressed", String(i === modalImageIndex));
    });
}

function renderModalProductImages(product) {
    const holder = document.querySelector(".modal-product-image");
    if (!holder) return;

    const images = getProductImages(product);
    modalImageIndex = 0;

    if (!images.length) {
        holder.innerHTML = '<img id="modalProductImage" alt="Product" style="display:none">';
        return;
    }

    holder.innerHTML = `
      <img id="modalProductImage"
           src="${escapeHtml(images[0])}"
           alt="${escapeHtml(product.name || "Product")}">

      ${images.length > 1 ? `
        <button type="button"
          class="modal-photo-nav prev"
          aria-label="Previous product image"
          onclick="showModalProductImage(modalImageIndex - 1)">‹</button>

        <button type="button"
          class="modal-photo-nav next"
          aria-label="Next product image"
          onclick="showModalProductImage(modalImageIndex + 1)">›</button>

        <div class="modal-photo-dots" role="group" aria-label="Product image indicators">
          ${images.map((url, i) => `
            <button type="button"
              class="modal-photo-dot${i === 0 ? " active" : ""}"
              aria-label="Show product image ${i + 1}"
              aria-pressed="${i === 0}"
              onclick="showModalProductImage(${i})"></button>
          `).join("")}
        </div>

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
}

let modalQuantity = 1;

let selectedSize = "Medium";

let selectedMultiplier = 1;

let customerData = null;

let lastOrderMessage = "";
let lastOrderDetails = null;

let upiQrTimer = null;
let customCakePaymentDetails = null;

window.setSheetalDeliverySettings = function (settings) {
    if (!settings || typeof settings !== "object") return;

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

    let profile = null;
    try {
        profile = JSON.parse(localStorage.getItem("sheetalBakeryCustomerProfile") || "null");
    } catch (error) {
        profile = null;
    }

    if (profile) {
        document.getElementById("profileName").value = profile.name || "";
        document.getElementById("profilePhone").value = profile.phone || "";
        document.getElementById("profileAddress").value = profile.address || "";
        document.getElementById("profilePincode").value = profile.pincode || "";
        document.getElementById("profileTitle").textContent = "Edit Customer Profile";
    } else {
        document.getElementById("profileTitle").textContent = "Create Customer Profile";
    }

    overlay.classList.add("active");
}

function closeCustomerProfile() {
    document.getElementById("profileOverlay")?.classList.remove("active");
}

function setupCustomerProfile() {
    const form = document.getElementById("customerProfileForm");
    if (!form) return;

    let profile = null;
    try {
        profile = JSON.parse(localStorage.getItem("sheetalBakeryCustomerProfile") || "null");
    } catch (error) {
        profile = null;
    }

    if (profile) {
        const checkoutName = document.getElementById("customerName");
        const checkoutPhone = document.getElementById("customerPhone");
        const checkoutAddress = document.getElementById("customerAddress");
        const checkoutPincode = document.getElementById("customerPincode");
        if (checkoutName) checkoutName.value = profile.name || "";
        if (checkoutPhone) checkoutPhone.value = profile.phone || "";
        if (checkoutAddress) checkoutAddress.value = profile.address || "";
        if (checkoutPincode) checkoutPincode.value = profile.pincode || "";
    }

    form.addEventListener("submit", function (event) {
        event.preventDefault();

        const name = document.getElementById("profileName").value.trim();
        const phone = document.getElementById("profilePhone").value.trim();
        const address = document.getElementById("profileAddress").value.trim();
        const pincode = document.getElementById("profilePincode").value.trim();

        if (!name || !/^[0-9]{10}$/.test(phone) || !address || !/^[0-9]{6}$/.test(pincode)) {
            alert("Please enter a valid name, 10-digit mobile number, address and 6-digit pincode.");
            return;
        }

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

        closeCustomerProfile();
        window.location.href = "profile.html";
    });
}

function getWishlist() {
    try {
        const saved = JSON.parse(localStorage.getItem("sheetalBakeryWishlist") || "[]");
        return Array.isArray(saved) ? saved.map(String) : [];
    } catch (error) {
        return [];
    }
}

function toggleWishlist(productId, button) {
    const wishlist = getWishlist();
    const id = String(productId);
    const index = wishlist.indexOf(id);

    if (index >= 0) {
        wishlist.splice(index, 1);
    } else {
        wishlist.push(id);
    }

    localStorage.setItem("sheetalBakeryWishlist", JSON.stringify(wishlist));

    if (button) {
        button.classList.toggle("active", wishlist.includes(id));
        button.textContent = wishlist.includes(id) ? "♥" : "♡";
    }
}

function showWishlist() {
    const wishlist = getWishlist();
    if (wishlist.length === 0) {
        alert("Your wishlist is empty.");
        return;
    }

    selectedCategory = "All";
    document.querySelectorAll(".category").forEach(function (button) {
        button.classList.remove("active");
    });

    const filtered = products.filter(function (product) {
        return wishlist.includes(String(product.id));
    });

    const grid = document.getElementById("productsGrid");
    const title = document.getElementById("categoryTitle");
    if (title) title.textContent = "My Wishlist";
    if (grid) {
        grid.innerHTML = filtered.map(createProductCard).join("");
    }
    document.getElementById("products")?.scrollIntoView({ behavior: "smooth" });
}


/* =====================================================
   DOM READY
===================================================== */

document.addEventListener("DOMContentLoaded", function () {

    loadCart();

    installProductSliderStyles();

    renderProducts();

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


        cart = cart.map(function (item) {

            const product = products.find(function (entry) {

                return entry.id === item.productId;

            });

            return product
                ? { ...item, image: product.image }
                : item;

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
                 alt="${escapeHtml(product.name)}">

            ${productImages.length > 1 ? `
                <button type="button"
                  class="product-photo-nav prev"
                  aria-label="Previous product image"
                  onclick="event.stopPropagation(); changeProductCardImage('${escapeHtml(String(product.id))}', -1, this)">‹</button>

                <button type="button"
                  class="product-photo-nav next"
                  aria-label="Next product image"
                  onclick="event.stopPropagation(); changeProductCardImage('${escapeHtml(String(product.id))}', 1, this)">›</button>

                <span class="product-photo-count">
                  1 / ${productImages.length}
                </span>
            ` : ""}
        `
        : "";

    return `

        <article class="product-card">

            <div
                class="product-image"
                data-category="${escapeHtml(normalizeCategory(product.category))}"
                data-image-index="0"
                onclick="openProductModal('${escapeHtml(String(product.id))}')">

                ${imageMarkup}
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
                            <path d="M3 3h2l2.2 10.1a2 2 0 002 1.6h7.8a2 2 0 001.9-1.4l1.4-5.8H6.1"/>
                            <path d="M9 20a1.3 1.3 0 100-2.6A1.3 1.3 0 009 20zm8 0a1.3 1.3 0 100-2.6A1.3 1.3 0 0017 20z"/>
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


function selectCategoryFromNav(category) {

    const button =
        document.querySelector(
            `.category[data-category="${category}"]`
        );


    filterProducts(category, button);

}



/* =====================================================
   SEARCH
===================================================== */

function setupOfferSlider() {
    const slides = Array.from(document.querySelectorAll(".offer-slide"));
    const dots = Array.from(document.querySelectorAll(".offer-dots button"));
    if (slides.length === 0) return;

    let activeIndex = 0;
    let timer = null;

    function showSlide(index) {
        activeIndex = (index + slides.length) % slides.length;
        slides.forEach(function (slide, slideIndex) {
            slide.classList.toggle("active", slideIndex === activeIndex);
        });
        dots.forEach(function (dot, dotIndex) {
            dot.classList.toggle("active", dotIndex === activeIndex);
        });
    }

    dots.forEach(function (dot, index) {
        dot.addEventListener("click", function () {
            showSlide(index);
        });
    });

    showSlide(0);

    timer = setInterval(function () {
        showSlide(activeIndex + 1);
    }, 8000);

    document.addEventListener("visibilitychange", function () {
        if (document.hidden && timer) {
            clearInterval(timer);
            timer = null;
        } else if (!document.hidden && !timer) {
            timer = setInterval(function () {
                showSlide(activeIndex + 1);
            }, 4500);
        }
    });
}

function setupSearch() {

    const input =
        document.getElementById("searchInput");
    const heroInput =
        document.getElementById("heroSearchInput");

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
   SCROLL TO PRODUCTS
===================================================== */

function scrollToProducts() {

    const section =
        document.getElementById("products");


    if (section) {

        section.scrollIntoView({
            behavior: "smooth"
        });

    }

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

    resetSizeButtons();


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



/* =====================================================
   SIZE
===================================================== */

function selectSize(button) {

    document
        .querySelectorAll(".size-buttons button")
        .forEach(function (item) {

            item.classList.remove("selected");

        });


    button.classList.add("selected");


    selectedSize =
        button.dataset.size;


    selectedMultiplier =
        Number(button.dataset.multiplier);


    updateModalPrice();

}


function resetSizeButtons() {

    document
        .querySelectorAll(".size-buttons button")
        .forEach(function (button) {

            button.classList.remove("selected");

            if (button.dataset.size === "Medium") {

                button.classList.add("selected");

            }

        });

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


    const message =
        document.getElementById("addedMessage");


    message.classList.add("show");


    setTimeout(function () {

        message.classList.remove("show");

        closeProductModal();

    }, 700);

}



/* =====================================================
   CART
===================================================== */

function openCart() {

    updateCartUI();

    document
        .getElementById("cartOverlay")
        .classList.add("active");

}


function closeCart() {

    document
        .getElementById("cartOverlay")
        .classList.remove("active");

}


function getSubtotal() {

    return cart.reduce(
        function (total, item) {

            return total +
                (item.unitPrice * item.quantity);

        },
        0
    );

}


function getDeliveryCharge() {

    if (cart.length === 0) {

        return 0;

    }


    return deliveryChargeAmount;

}


function getTotal() {

    return getSubtotal() +
        getDeliveryCharge();

}



/* =====================================================
   CART UI
===================================================== */

function updateCartUI() {

    const count =
        cart.reduce(
            function (total, item) {

                return total + item.quantity;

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
    }

    const premiumCartCount =
        document.getElementById("premiumCartCount");

    if (premiumCartCount) {
        premiumCartCount.textContent = count;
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
                    <img class="empty-cart-logo" src="images/logo.jpeg" alt="Sheetal Bakery" onerror="this.onerror=null;this.src='./icon-192.png'">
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

            const imageMarkup = item.image
                ? `<img
                    src="${item.image}"
                    alt="${escapeHtml(item.name)}"
                >`
                : "";

            return `

                <div class="cart-item">


                    <div class="cart-item-image">

                        ${imageMarkup}

                    </div>


                    <div class="cart-item-info">

                        <h3>
                            ${escapeHtml(item.name)}
                        </h3>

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

                    </div>


                    <div class="cart-item-price">

                        ₹${item.unitPrice * item.quantity}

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



/* =====================================================
   CHECKOUT
===================================================== */

function openCheckout() {

    if (cart.length === 0) {

        alert("Your cart is empty. Please add an item first.");

        return;

    }


    closeCart();


    document
        .getElementById("checkoutOverlay")
        .classList.add("active");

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

    if (cart.length === 0) {

        alert("Your cart is empty.");

        return;

    }

    const unavailableCartItems = cart.filter(function (cartItem) {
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


    if (!name || !phone || !address || !pincode) {
        alert("Please fill all required fields.");

        return;

    }


    if (!/^[0-9]{10}$/.test(phone)) {

        alert("Please enter a valid 10 digit phone number.");

        return;

    }


    if (!/^[0-9]{6}$/.test(pincode)) {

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

}



/* =====================================================
   REVIEW
===================================================== */

function renderReview() {

    const customer =
        document.getElementById("reviewCustomer");


    const items =
        document.getElementById("reviewItems");


    const total =
        document.getElementById("reviewTotal");


    if (!customer || !items || !total) {

        return;

    }


    customer.innerHTML = `
        <strong class="review-customer-name">
            ${escapeHtml(customerData.name)}
        </strong>
        <div class="review-customer-row">
            <span class="review-customer-icon" aria-hidden="true">📞</span>
            <span class="review-customer-label">Phone</span>
            <span class="review-customer-value">${escapeHtml(customerData.phone)}</span>
        </div>
        <div class="review-customer-row">
            <span class="review-customer-icon" aria-hidden="true">📍</span>
            <span class="review-customer-label">Address</span>
            <span class="review-customer-value">${escapeHtml(customerData.address)}</span>
        </div>
        <div class="review-customer-row">
            <span class="review-customer-icon" aria-hidden="true">⌖</span>
            <span class="review-customer-label">Pincode</span>
            <span class="review-customer-value">${escapeHtml(customerData.pincode)}</span>
        </div>
        <div class="review-customer-row">
            <span class="review-customer-icon" aria-hidden="true">🛵</span>
            <span class="review-customer-label">Order</span>
            <span class="review-customer-value">${escapeHtml(customerData.orderType)}</span>
        </div>
        <div class="review-customer-row">
            <span class="review-customer-icon" aria-hidden="true">💳</span>
            <span class="review-customer-label">Payment</span>
            <span class="review-customer-value">${escapeHtml(customerData.paymentMethod)}</span>
        </div>
    `;


    items.innerHTML =
        cart.map(function (item) {

            return `

                <div class="review-item">

                    <span>
                        ${escapeHtml(item.name)}
                        (${escapeHtml(item.size)})
                        × ${item.quantity}
                    </span>

                    <strong>
                        ₹${item.unitPrice * item.quantity}
                    </strong>

                </div>

            `;

        }).join("");


    total.textContent =
        `₹${getTotal()}`;

    renderUpiPayment();

}

function renderUpiPayment() {
    const section = document.getElementById("upiPaymentSection");
    const confirmButton = document.getElementById("placeOrderBtn");
    const isUpiPayment =
        customerData?.paymentMethod === "UPI / Online Payment";

    if (section) {
        section.hidden = !isUpiPayment;
    }

    if (confirmButton) {
        confirmButton.textContent = isUpiPayment
            ? "I have paid — Continue"
            : "🔒 Place Order";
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
   WHATSAPP ORDER MESSAGE
===================================================== */

function sendOrderToWhatsApp() {

    if (cart.length === 0) {
        alert("Your cart is empty.");
        return;
    }

    const name = document.getElementById("customerName").value.trim();
    const phone = document.getElementById("customerPhone").value.trim();
    const address = document.getElementById("customerAddress").value.trim();

    if (!name || !phone || !address) {
        alert("Please fill all required delivery details.");
        return;
    }

    let orderText = "🧁 SHEETAL BAKERY & LIVE CAKE SHOP\n\n";
    orderText += "📦 NEW ORDER\n";
    orderText += "━━━━━━━━━━━━━━━━━━\n\n";

    orderText += `👤 Name: ${name}\n`;
    orderText += `📱 Phone: ${phone}\n`;
    orderText += `📍 Address: ${address}\n\n`;

    orderText += "🛒 ORDER ITEMS\n";
    orderText += "━━━━━━━━━━━━━━━━━━\n";

    cart.forEach((item, index) => {
        orderText += `${index + 1}. ${item.name}\n`;
        orderText += `   Qty: ${item.quantity}\n`;
        orderText += `   Price: ₹${item.unitPrice * item.quantity}\n\n`;
    });

    const subtotal = cart.reduce(
        (total, item) => total + item.unitPrice * item.quantity,
        0
    );

    const deliveryCharge = getDeliveryCharge();
    const total = subtotal + deliveryCharge;

    orderText += "━━━━━━━━━━━━━━━━━━\n";
    orderText += `Subtotal: ₹${subtotal}\n`;
    orderText += `Delivery: ₹${deliveryCharge}\n`;
    orderText += `TOTAL: ₹${total}\n\n`;

    orderText += "Please confirm my order.\n";
    orderText += "Thank you! ❤️";

    const whatsappURL =
        `https://wa.me/${WHATSAPP_NUMBER}?text=${encodeURIComponent(orderText)}`;

    window.open(whatsappURL, "_blank");
}


/* =====================================================
   OPEN ORDER WHATSAPP
===================================================== */

function openOrderWhatsApp() {

    if (!lastOrderMessage) {

        return;

    }


    const url =
        `https://wa.me/${WHATSAPP_NUMBER}?text=${
            encodeURIComponent(lastOrderMessage)
        }`;


    window.open(url, "_blank");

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
    pdf.setFontSize(12);
    pdf.text(isUpi ? "PAID" : "PENDING", 182, 101, { align: "center" });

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
                <strong>નૉટ:</strong> આ બનાવેલ બિલ તમે
                <strong>+91 7874131575</strong>
                WhatsApp નંબર પર મોકલશો તો જ ઑર્ડર confirm થશે.
            </p>
            <p class="bill-send-notice-small">
                Please send the bill to +91 7874131575 on WhatsApp for order confirmation.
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

function setupCustomCakeForm() {

    const form =
        document.getElementById("customCakeForm");


    if (!form) {

        return;

    }


    form.addEventListener(
        "submit",
        function (event) {

            event.preventDefault();

            sendCustomCakeOrder();

        }
    );

    document
        .getElementById("customCakeGenerateQr")
        ?.addEventListener("click", generateCustomCakePaymentQr);

    document
        .getElementById("customCakePaidButton")
        ?.addEventListener("click", sendCustomCakePaidOrder);

}


function sendCustomCakeOrder() {

    const name = document.getElementById("customName")?.value.trim() || "";
    const phone = document.getElementById("customPhone")?.value.trim() || "";
    const flavour = document.getElementById("cakeType")?.value.trim() || "";
    const size = document.getElementById("cake-size")?.value.trim() || "";
    const cakeDate = document.getElementById("cakeDate")?.value || "";
    const cakeTime = document.getElementById("cakeTime")?.value || "";
    const message = document.getElementById("customMessage")?.value.trim() || "No special message";
    const paymentMethod =
        document.querySelector('input[name="customPaymentMethod"]:checked')?.value ||
        "Cash on Delivery";
    const photoInput = document.getElementById("cakePhoto");
    const customerPhotoInput = document.getElementById("customerPhoto");

    if (!name || !phone || !flavour || !size || !cakeDate || !cakeTime) {
        alert("Please enter your name, phone number, cake flavour, cake weight, required date, and required time.");
        return;
    }

    if (!/^[0-9]{10}$/.test(phone)) {
        alert("Please enter a valid 10-digit mobile number.");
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

    customCakePaymentDetails = {
        name,
        phone,
        flavour,
        size,
        formattedDate,
        formattedTime,
        message,
        paymentMethod,
        hasCustomerPhoto: Boolean(customerPhoto),
        hasReferencePhoto: Boolean(referencePhoto),
        customerPhotoName: customerPhoto?.name || "",
        referencePhotoName: referencePhoto?.name || ""
    };

    // Save the custom cake request to Firestore; photos are still attached in WhatsApp.
    if (window.SheetalFirebase?.saveCustomCake) {
        window.SheetalFirebase.saveCustomCake(customCakePaymentDetails)
            .catch(error => console.error("Firestore custom cake save failed:", error));
    }

    const whatsappMessage = createCustomCakeWhatsAppMessage(
        customCakePaymentDetails,
        false
    );

    const whatsappURL =
        `https://wa.me/${WHATSAPP_NUMBER}?text=${encodeURIComponent(whatsappMessage)}`;

    window.open(whatsappURL, "_blank");

    const paymentSection =
        document.getElementById("customCakePaymentSection");

    if (paymentSection) {
        paymentSection.hidden = paymentMethod !== "UPI / Online Payment";

        if (paymentMethod === "UPI / Online Payment") {
            paymentSection.scrollIntoView({ behavior: "smooth", block: "center" });
        }
    }
}

function createCustomCakeWhatsAppMessage(details, paymentReported) {
    const photoInstructions =
        `${details.hasReferencePhoto ? "\n📸 Reference Photo: Selected. Please attach it in WhatsApp." : "\n📸 Reference Photo: None"}`
        + `${details.hasCustomerPhoto ? "\n👤 Customer Photo: Selected. Please attach it in WhatsApp." : ""}`
        + `${details.hasReferencePhoto || details.hasCustomerPhoto
            ? "\n⚠️ Attach the selected photo(s) in WhatsApp, then press Send."
            : ""}`;

    const paymentDetails = paymentReported
        ? `\n💰 Quoted Amount: ₹${paymentReported.amount}\n💵 Payment Method: UPI / Online Payment\n⚠️ Customer reports payment; please verify it in your UPI account before confirming the order.`
        : `\n💳 Payment Method: ${details.paymentMethod}`;
    const nextStep = paymentReported
        ? "Please verify payment and confirm my custom cake order."
        : details.paymentMethod === "UPI / Online Payment"
            ? "Please confirm the final price and availability. I will pay online after you share the quote."
            : "Please confirm the price and availability.";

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
${paymentDetails}

${nextStep}

Thank you,
SHEETAL BAKERY & LIVE CAKE SHOP`;
}

function generateCustomCakePaymentQr() {
    const amountInput =
        document.getElementById("customCakeQuotedAmount");
    const amount = Number(amountInput?.value);

    if (!customCakePaymentDetails ||
        customCakePaymentDetails.paymentMethod !== "UPI / Online Payment") {
        alert("Please submit the custom cake request with UPI selected first.");
        return;
    }

    if (!Number.isFinite(amount) || amount <= 0) {
        alert("Enter the exact price confirmed by the bakery.");
        amountInput?.focus();
        return;
    }

    const paymentSection =
        document.getElementById("customCakeQrPayment");

    if (paymentSection) {
        paymentSection.hidden = false;
    }

    generateUpiPaymentQr(
        amount,
        {
            qr: "customCakeQrCode",
            amount: "customCakePaymentAmount",
            countdown: "customCakeQrCountdown",
            appLink: "customCakeUpiAppLink"
        },
        "Sheetal Custom Cake"
    );
}

function sendCustomCakePaidOrder() {
    const amount = Number(
        document.getElementById("customCakeQuotedAmount")?.value
    );

    if (!customCakePaymentDetails ||
        customCakePaymentDetails.paymentMethod !== "UPI / Online Payment" ||
        !Number.isFinite(amount) ||
        amount <= 0
    ) {
        alert("Generate the UPI QR with the bakery-confirmed amount first.");
        return;
    }

    const whatsappMessage = createCustomCakeWhatsAppMessage(
        customCakePaymentDetails,
        { amount: amount.toFixed(2) }
    );
    const whatsappURL =
        `https://wa.me/${WHATSAPP_NUMBER}?text=${encodeURIComponent(whatsappMessage)}`;

    window.open(whatsappURL, "_blank");
    alert(
        "Your custom cake order request is ready. Please send it on WhatsApp; "
        + "the shop will verify your UPI payment manually."
    );
}


function orderCustomCake() {
    sendCustomCakeOrder();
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
/* =========================
   CAKE PHOTO PREVIEW
========================= */

const cakePhotoInput = document.getElementById("cake-photo");
const cakePhotoPreview = document.getElementById("cake-photo-preview");

if (cakePhotoInput) {

    cakePhotoInput.addEventListener("change", function () {

        const file = this.files[0];

        if (!file) {
            cakePhotoPreview.innerHTML = "";
            return;
        }

        if (!file.type.startsWith("image/")) {
            alert("Please select an image file.");
            this.value = "";
            cakePhotoPreview.innerHTML = "";
            return;
        }

        const reader = new FileReader();

        reader.onload = function (event) {

            cakePhotoPreview.innerHTML = `
                <img
                    src="${event.target.result}"
                    alt="Selected Cake Photo"
                >
            `;
        };

        reader.readAsDataURL(file);
    });
}
async function uploadCakePhoto() {

    const photoInput =
        document.getElementById("cakePhoto");

    if (!photoInput || !photoInput.files[0]) {
        return null;
    }

    const formData = new FormData();

    formData.append(
        "cakePhoto",
        photoInput.files[0]
    );

    try {

        const response = await fetch(
            "http://localhost:5000/upload-cake-photo",
            {
                method: "POST",
                body: formData
            }
        );

        const data = await response.json();

        if (!data.success) {
            alert("Cake photo upload failed.");
            return null;
        }

        return data.photoUrl;

    } catch (error) {

        console.error(
            "Photo Upload Error:",
            error
        );

        alert(
            "Backend is not connected. Please start the payment server."
        );

        return null;
    }
}
// ==========================================
// SHEETAL BAKERY - CUSTOM CAKE ORDER
// ==========================================

let selectedCakePhoto = null;


// ==========================================
// PHOTO PREVIEW
// ==========================================

function previewCakePhoto(event) {

    const file = event.target.files[0];

    const preview =
        document.getElementById("cakePhotoPreview");

    if (!file) {
        selectedCakePhoto = null;
        preview.innerHTML = "";
        return;
    }

    // Only images
    if (!file.type.startsWith("image/")) {
        alert("Please select an image file.");
        event.target.value = "";
        preview.innerHTML = "";
        selectedCakePhoto = null;
        return;
    }

    // Maximum 5 MB
    if (file.size > 5 * 1024 * 1024) {
        alert("Photo size should be less than 5 MB.");
        event.target.value = "";
        preview.innerHTML = "";
        selectedCakePhoto = null;
        return;
    }

    selectedCakePhoto = file;

    const imageURL = URL.createObjectURL(file);

    preview.innerHTML = `
        <div class="cake-photo-preview-box">

            <img
                src="${imageURL}"
                alt="Selected Cake Photo"
                class="cake-photo-preview"
            >

            <p>
                📷 ${file.name}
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

    selectedCakePhoto = null;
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
// CUSTOM CAKE WHATSAPP ORDER
// ==========================================

function sendCustomCake(event) {

    if (event) {
        event.preventDefault();
    }

    // Customer details
    const customerName =
        document.getElementById("customerName")?.value.trim() || "";

    const customerMobile =
        document.getElementById("customerMobile")?.value.trim() || "";

    // Cake details
    const cakeType =
        document.getElementById("cakeType")?.value.trim() || "";

    const cakeWeight =
        document.getElementById("cakeWeight")?.value.trim() || "";

    const cakeDate =
        document.getElementById("cakeDate")?.value || "";

    const cakeDetails =
        document.getElementById("cakeDetails")?.value.trim() || "";

    // ==========================================
    // VALIDATION
    // ==========================================

    if (!customerName) {
        alert("Please enter your name.");
        return;
    }

    if (!customerMobile || !/^[0-9]{10}$/.test(customerMobile)) {
        alert("Please enter a valid 10 digit mobile number.");
        return;
    }

    if (!cakeType) {
        alert("Please select Cake Flavour.");
        return;
    }

    if (!cakeWeight) {
        alert("Please select Cake Weight.");
        return;
    }

    if (!cakeDate) {
        alert("Please select Cake Required Date.");
        return;
    }

    // ==========================================
    // CUSTOM PHOTO CAKE VALIDATION
    // ==========================================

    let customerPhoto = null;

    if (cakeType === "Custom Photo Cake") {

        customerPhoto =
            document.getElementById("customerPhoto");

        if (!customerPhoto || !customerPhoto.files.length) {

            alert(
                "📸 Please upload your photo for Custom Photo Cake."
            );

            customerPhoto?.focus();

            return;
        }
    }

    // ==========================================
    // FORMAT DATE
    // ==========================================

    let formattedDate = cakeDate;

    if (cakeDate) {

        const dateParts = cakeDate.split("-");

        if (dateParts.length === 3) {

            formattedDate =
                `${dateParts[2]}-${dateParts[1]}-${dateParts[0]}`;
        }
    }

    // ==========================================
    // FAVOURITE CAKE PHOTO
    // ==========================================

    const favouritePhoto =
        document.getElementById("cakePhoto");

    const hasFavouritePhoto =
        favouritePhoto &&
        favouritePhoto.files &&
        favouritePhoto.files.length > 0;

// ==========================================
// WHATSAPP MESSAGE
// ==========================================

    let message = "";

    message += `🎂 *CUSTOM CAKE ORDER*`;
    message += `\n\n`;

    message += `👤 *Customer Name:* ${customerName}`;
    message += `\n`;

    message += `📱 *Phone:* ${customerMobile}`;
    message += `\n\n`;

    message += `🍰 *Cake Flavour:* ${cakeType}`;
    message += `\n`;

    message += `⚖️ *Cake Weight:* ${cakeWeight}`;
    message += `\n`;

    message += `📅 *Cake Required Date:* ${formattedDate}`;
    message += `\n`;

    message += `📝 *Design / Message:* ${
        cakeDetails || "Not specified"
    }`;

    message += `\n\n`;

    if (cakeType === "Custom Photo Cake") {
        message += `📸 *Customer Photo:* Uploaded`;
        message += `\n`;
    }

    if (hasFavouritePhoto) {
        message += `⭐ *Favourite Cake Photo:* Uploaded`;
        message += `\n`;
    } else {
        message += `⭐ *Favourite Cake Photo:* Not uploaded`;
        message += `\n`;
    }

    message += `\n`;
    message += `🏪 *SHEETAL BAKERY & LIVE CAKE SHOP*`;

    // ==========================================
    // WHATSAPP
    // ==========================================

    const whatsappURL =
       `https://wa.me/${WHATSAPP_NUMBER}?text=${encodeURIComponent(message)}`;

    window.open(whatsappURL, "_blank");
}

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

                <p>📷 ${file.name}</p>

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


// Page load
document.addEventListener("DOMContentLoaded", function () {
    updateHeaderHeight();
});


// Window resize
window.addEventListener("resize", function () {
    updateHeaderHeight();
});

/* =====================================================
   PLACE ORDER
===================================================== */

function placeOrder(event) {

    if (event) {
        event.preventDefault();
        event.stopPropagation();
    }

    console.log("✅ PLACE ORDER CLICKED");

    // Cart check
    if (typeof cart === "undefined" || !cart || cart.length === 0) {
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
    let phone = "";

    const inputs = document.querySelectorAll("input");

    inputs.forEach(function(input) {

        const value = input.value
            .replace(/\s/g, "")
            .replace(/-/g, "");

        if (/^[6-9][0-9]{9}$/.test(value)) {
            phone = value;
        }
    });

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

    if (!address) {
        alert("Please enter your delivery address.");
        return;
    }

    if (!/^[0-9]{6}$/.test(pincode)) {
        alert("Please enter a valid 6 digit pincode.");
        return;
    }

    const total = getTotal();

    /* =================================================
       CUSTOM CONFIRM ORDER POPUP
    ================================================= */

    const overlay = document.createElement("div");

    overlay.className = "confirm-order-overlay";

    overlay.innerHTML = `
        <div class="confirm-order-box">

            <div class="confirm-order-header">

                <button
                    type="button"
                    class="confirm-order-close"
                    id="confirmOrderClose">
                    ×
                </button>

                <div class="confirm-order-cake-icon">
                    🎂
                </div>

                <h3>Confirm Your Order</h3>

                <p>
                    SHEETAL BAKERY & LIVE CAKE SHOP
                </p>

            </div>


            <div class="confirm-order-body">

                <div class="confirm-order-info">

                    <div class="confirm-order-row">

                        <span class="row-icon">
                            👤
                        </span>

                        <div>
                            <strong>Customer</strong>
                            <br>
                            ${escapeHTML(name)}
                        </div>

                    </div>


                    <div class="confirm-order-row">

                        <span class="row-icon">
                            📞
                        </span>

                        <div>
                            <strong>Mobile</strong>
                            <br>
                            ${escapeHTML(phone)}
                        </div>

                    </div>


                    <div class="confirm-order-row">

                        <span class="row-icon">
                            📍
                        </span>

                        <div>
                            <strong>Delivery Address</strong>
                            <br>
                            ${escapeHTML(address)}
                        </div>

                    </div>

                    <div class="confirm-order-row">

                        <span class="row-icon" aria-hidden="true">
                            📮
                        </span>

                        <div>
                            <strong>Pincode</strong>
                            <br>
                            ${escapeHTML(pincode)}
                        </div>

                    </div>

                    <div class="confirm-order-row">

                        <span class="row-icon">
                            💳
                        </span>

                        <div>
                            <strong>Payment Method</strong>
                            <br>
                            ${escapeHTML(paymentMethod)}
                        </div>

                    </div>

                </div>


                <div class="confirm-order-total">

                    <span>
                        💰 Total Amount
                    </span>

                    <strong>
                        ₹${total}
                    </strong>

                </div>


                <div class="confirm-order-actions">

                    <button
                        type="button"
                        class="confirm-order-cancel"
                        id="confirmOrderCancel">

                        Cancel

                    </button>


                    <button
                        type="button"
                        class="confirm-order-yes"
                        id="confirmOrderYes">

                        ${paymentMethod === "UPI / Online Payment"
                            ? "I've paid — Send order"
                            : "🎉 Confirm Order"}

                    </button>

                </div>

            </div>

        </div>
    `;


    document.body.appendChild(overlay);


    /* =================================================
       CLOSE POPUP
    ================================================= */

    document
        .getElementById("confirmOrderClose")
        .onclick = function () {

            overlay.remove();

        };


    document
        .getElementById("confirmOrderCancel")
        .onclick = function () {

            overlay.remove();

        };


    /* =================================================
       CONFIRM ORDER
    ================================================= */

    const confirmButton = document.getElementById("confirmOrderYes");
    let pendingOrderId = "";

    confirmButton.onclick = async function () {
            if (!pendingOrderId) {
                pendingOrderId = generateOrderId();
            }
            const orderId = pendingOrderId;
            const originalButtonText = confirmButton.textContent.trim();
            confirmButton.disabled = true;
            confirmButton.textContent = "Saving order...";

            // WhatsApp message
            let message =
                "🎂 *SHEETAL BAKERY & LIVE CAKE SHOP*\n\n" +
                "🛍️ *NEW ORDER*\n\n" +
                "👤 Name: " + name + "\n" +
                "📞 Mobile: " + phone + "\n" +
                "📍 Address: " + address + "\n\n";


            message += "🧁 *ORDER ITEMS:*\n";


     cart.forEach(function(item) {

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
                name: name,
                phone: phone,
                address: address,
                pincode: pincode,
                orderType: orderType,
                paymentMethod: paymentMethod,
                items: cart.map(function (item) {
                    return {
                        name: item.name,
                        quantity: Number(item.quantity) || 1,
                        unitPrice: Number(item.unitPrice) || 0
                    };
                }),
                subtotal: getSubtotal(),
                deliveryCharge: getDeliveryCharge(),
                total: total
            };

            try {
                if (!window.SheetalFirebase?.saveOrder) {
                    throw new Error("Order tracking service is unavailable.");
                }
                await window.SheetalFirebase.saveOrder(lastOrderDetails);
            } catch (error) {
                console.error("Firestore order save failed:", error);
                confirmButton.disabled = false;
                confirmButton.textContent = originalButtonText;
                alert("તમારો order tracking માટે save થઈ શક્યો નથી. Internet ચકાસીને ફરી પ્રયાસ કરો. Order હજી confirm થયો નથી.");
                return;
            }

            cart = [];
            saveCart();
            updateCartUI();

            overlay.remove();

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

        };


    /* =================================================
       CLOSE WHEN CLICKING OUTSIDE
    ================================================= */

    overlay.addEventListener(
        "click",
        function (event) {

            if (
                event.target === overlay
            ) {

                overlay.remove();

            }

        }
    );

}


/* =====================================================
   ESCAPE HTML
===================================================== */

function escapeHTML(value) {

    return String(value)
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#039;");

}
cart.forEach(function(item) {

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
        (quantity * price) +
        "\n";

});

function setupBottomNavigation() {
    const nav = document.querySelector(".app-bottom-nav");
    if (!nav) return;

    const items = Array.from(nav.querySelectorAll(".app-nav-item"));

    function setActive(name) {
        items.forEach(function (item) {
            item.classList.toggle("active", item.dataset.nav === name);
        });
    }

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

function setHeaderMenuOpen(isOpen) {
    const button = document.getElementById("menuBtn");
    const panel = document.getElementById("menuPanel");
    if (!button || !panel) return;

    const icon = button.querySelector("span");
    panel.hidden = !isOpen;
    button.setAttribute("aria-expanded", isOpen ? "true" : "false");
    button.setAttribute("aria-label", isOpen ? "Close menu" : "Open menu");
    if (icon) icon.textContent = isOpen ? "×" : "☰";
}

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

function toggleMobilePhoneMenu() {
    const menu = document.getElementById("mobilePhoneMenu");
    const button = document.querySelector(".premium-phone");
    if (!menu) return;

    const isOpen = menu.classList.toggle("show");
    if (button) button.setAttribute("aria-expanded", isOpen ? "true" : "false");
}

function toggleContactNumbers() {
    const contactNumbers = document.getElementById("contactNumbers");
    const contactButton = document.querySelector(".contact-icon-btn");

    if (contactNumbers) {
        contactNumbers.classList.toggle("show");
        if (contactButton) {
            contactButton.setAttribute(
                "aria-expanded",
                contactNumbers.classList.contains("show") ? "true" : "false"
            );
        }
    }
}

// Contact box બહાર click થાય ત્યારે close
document.addEventListener("click", function (event) {
    const contactBox = document.querySelector(".top-contact");
    const contactNumbers = document.getElementById("contactNumbers");

    if (
        contactBox &&
        contactNumbers &&
        !contactBox.contains(event.target)
    ) {
        contactNumbers.classList.remove("show");
        document
            .querySelector(".contact-icon-btn")
            ?.setAttribute("aria-expanded", "false");
    }
});

document.addEventListener("click", function (event) {
    const menu = document.getElementById("mobilePhoneMenu");
    const phoneButton = document.querySelector(".premium-phone");
    if (!menu || !phoneButton) return;

    if (!menu.contains(event.target) && !phoneButton.contains(event.target)) {
        menu.classList.remove("show");
        phoneButton.setAttribute("aria-expanded", "false");
    }
});