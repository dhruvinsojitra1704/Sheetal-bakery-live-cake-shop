// SHEETAL BAKERY - Firebase public website connection

import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.5/firebase-app.js";

import {
  getFirestore,
  collection,
  doc,
  onSnapshot,
  addDoc,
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

function normalizeProduct(id, data) {
  const sizePrices = data.prices || data.sz || {};
  const firstPrice = Object.values(sizePrices)
    .map(Number)
    .find(n => Number.isFinite(n) && n > 0);

  return {
    id: String(data.id || id),
    name: String(data.name || "Product"),
    category: String(data.category || data.cat || "Cakes"),
    description: String(data.description || data.desc || ""),
    images: Array.from(new Set(
      (Array.isArray(data.images) ? data.images : [])
        .concat(data.image || data.img || [])
        .map(value => String(value || "").trim())
        .filter(Boolean)
    )),
    image: String(
      (Array.isArray(data.images) && data.images.find(Boolean)) ||
      data.image || data.img || ""
    ),
    price: Number(data.price || firstPrice || 0),
   hidden: data.hidden === true || data.avail === false || data.active === false,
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
        title: "નવી Order મળી છે!",
        body: "તમારી Bakery Website પર નવી Order આવી છે."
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

window.SheetalFirebase = {
  db,
  saveOrder,
  saveCustomCake
};