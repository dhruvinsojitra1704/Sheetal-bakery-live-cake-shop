// SHEETAL BAKERY - Firebase public website connection

import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.5/firebase-app.js";
import { getFunctions, httpsCallable } from "https://www.gstatic.com/firebasejs/10.12.5/firebase-functions.js";

import {
  getFirestore,
  collection,
  doc,
  onSnapshot,
  addDoc,
  deleteDoc,
  serverTimestamp
} from "https://www.gstatic.com/firebasejs/10.12.5/firebase-firestore.js";

const firebaseConfig = {
  apiKey: "AIzaSyDJUx_eRBYQCUJBJgaw8USe0ZUonFFxdM4",
  authDomain: "sheetal-bakery-live-cake-f483b.firebaseapp.com",
  projectId: "sheetal-bakery-live-cake-f483b",
  storageBucket: "sheetal-bakery-live-cake-f483b.firebasestorage.app",
  messagingSenderId: "700574373965",
  appId: "1:700574373965:web:194f739fa0616a9bcda404",
  measurementId: "G-0CHH8MXSF9"
};

const app = initializeApp(firebaseConfig);
const db = getFirestore(app);
const trackOrderCallable = httpsCallable(getFunctions(app, "us-central1"), "trackOrder");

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

  if (typeof window !== "undefined" && window.location && window.location.protocol === "https:" && /^http:\/\//i.test(url)) {
    url = url.replace(/^http:\/\//i, "https://");
  }

  return url;
}

function normalizeProduct(id, data) {
  const sizePrices = data.prices || data.sz || {};
  const firstPrice = Object.values(sizePrices)
    .map(Number)
    .find(n => Number.isFinite(n) && n > 0);

  const normalizedImages = Array.from(new Set(
    (Array.isArray(data.images) ? data.images : [])
      .concat(data.image || data.img || [])
      .map(normalizeImageUrl)
      .filter(Boolean)
  ));

  return {
    id: String(data.id || id),
    name: String(data.name || "Product"),
    category: String(data.category || data.cat || "Cakes"),
    description: String(data.description || data.desc || ""),
    images: normalizedImages,
    image: normalizedImages[0] || "",
    price: Number(data.price || firstPrice || 0),
    hidden: data.hidden === true || data.active === false,
    // Unavailable products stay visible, with Add to Cart disabled.
    available: ![data.available, data.avail, data.isAvailable, data.inStock, data.availability]
      .some(v => ["false", "0", "no", "unavailable", "not available", "out of stock"]
        .includes(String(v).trim().toLowerCase())),
    prices: sizePrices
  };
}

onSnapshot(collection(db, "products"), snapshot => {
  if (snapshot.empty) return;

  const liveProducts = snapshot.docs.map(d =>
    normalizeProduct(d.id, d.data())
  );

  if (typeof window.setSheetalWishlistProducts === "function") {
    window.setSheetalWishlistProducts(liveProducts);
  }

  if (typeof window.setSheetalLiveProducts === "function") {
    window.setSheetalLiveProducts(liveProducts);
  } else {
    window.SHEETAL_LIVE_PRODUCTS_PENDING = liveProducts;
  }
}, error => console.error("Sheetal products sync error:", error));

onSnapshot(doc(db, "settings", "general"), snapshot => {
  if (!snapshot.exists()) return;

  if (typeof window.setSheetalDeliverySettings === "function") {
    window.setSheetalDeliverySettings(snapshot.data());
  } else {
    window.SHEETAL_DELIVERY_SETTINGS_PENDING = snapshot.data();
  }
}, error => console.error("Sheetal delivery settings sync error:", error));

onSnapshot(doc(db, "settings", "hero"), snapshot => {
  if (!snapshot.exists()) return;
  const slides = Array.isArray(snapshot.data()?.slides) ? snapshot.data().slides : [];

  if (typeof window.setSheetalHeroSlides === "function") {
    window.setSheetalHeroSlides(slides);
  } else {
    window.SHEETAL_HERO_SLIDES_PENDING = slides;
  }
}, error => console.error("Sheetal hero slides sync error:", error));


// Cloudflare Worker URL
const ORDER_NOTIFY_WORKER_URL =
  "https://sheetal-order-notify.dhruvinsojitra1704.workers.dev";


async function saveOrder(order) {

  // Save order in Firestore
  const orderRef = await addDoc(collection(db, "orders"), {
    ...order,
    status: "New",
    createdAt: serverTimestamp()
  });

  // Send notification request to Cloudflare Worker
  try {
    const notifyResponse = await fetch(ORDER_NOTIFY_WORKER_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        orderId: orderRef.id,
        title: "New Order Received!",
        body: "A new order has been placed on your bakery website."
      })
    });

    if (!notifyResponse.ok) {
      const errorText = await notifyResponse.text();
      console.error("Sheetal order notification error:", errorText);
    }

  } catch (error) {
    console.error("Sheetal order notification request failed:", error);
  }

  return orderRef;
}


async function saveCustomCake(details) {
  return addDoc(collection(db, "customCakes"), {
    ...details,
    status: "New",
    createdAt: serverTimestamp()
  });
}

onSnapshot(collection(db, "reviews"), snapshot => {
  const byProduct = {};
  snapshot.docs.forEach(d => {
    const data = d.data() || {};
    const pid = String(data.productId || "").trim();
    if (!pid) return;
    if (!byProduct[pid]) byProduct[pid] = [];
    byProduct[pid].push({
      docId: d.id,
      id: String(data.id || d.id),
      productId: pid,
      name: String(data.name || "Customer"),
      phone: String(data.phone || ""),
      rating: Number(data.rating) || 5,
      createdAtMs: data.createdAt && typeof data.createdAt.toMillis === "function" ? data.createdAt.toMillis() : 0
    });
  });

  Object.keys(byProduct).forEach(pid => {
    byProduct[pid].sort((a, b) => (b.createdAtMs || 0) - (a.createdAtMs || 0));
  });

  if (typeof window.setSheetalLiveReviews === "function") {
    window.setSheetalLiveReviews(byProduct);
  } else {
    window.SHEETAL_LIVE_REVIEWS_PENDING = byProduct;
  }
}, error => console.error("Sheetal reviews sync error:", error));

async function saveReview(review) {
  return addDoc(collection(db, "reviews"), {
    productId: String(review.productId || ""),
    id: String(review.id || ""),
    name: String(review.name || "Customer"),
    phone: String(review.phone || ""),
    rating: Number(review.rating) || 5,
    createdAt: serverTimestamp()
  });
}

async function deleteReview(docId) {
  if (!docId) return;
  return deleteDoc(doc(db, "reviews", String(docId)));
}

async function trackOrder(orderId, phone) {
  const response = await trackOrderCallable({ orderId: orderId, phone: phone });
  return response && response.data ? response.data : { found: false };
}

window.SheetalFirebase = {
  db,
  saveOrder,
  saveCustomCake,
  saveReview,
  deleteReview,
  trackOrder
};
