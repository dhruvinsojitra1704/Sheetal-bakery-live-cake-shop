import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.5/firebase-app.js";
import { getFunctions, httpsCallable } from "https://www.gstatic.com/firebasejs/10.12.5/firebase-functions.js";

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
const trackOrder = httpsCallable(getFunctions(app), "trackOrder");
const form = document.getElementById("trackOrderForm");
const orderIdInput = document.getElementById("trackOrderId");
const phoneInput = document.getElementById("trackOrderPhone");
const submitButton = document.getElementById("trackOrderSubmit");
const message = document.getElementById("trackOrderMessage");
const result = document.getElementById("orderTrackingResult");

const statusLabels = {
    New: "ઓર્ડર મળ્યો",
    Accepted: "ઓર્ડર કન્ફર્મ થયો",
    Preparing: "ઓર્ડર તૈયાર થઈ રહ્યો છે",
    Ready: "ઓર્ડર તૈયાર છે",
    "Out for Delivery": "ઓર્ડર ડિલિવરી માટે નીકળ્યો છે",
    Completed: "ઓર્ડર પૂર્ણ થયો",
    Cancelled: "ઓર્ડર રદ થયો"
};

const progressStatuses = ["New", "Accepted", "Preparing", "Ready", "Out for Delivery", "Completed"];

function showMessage(text) {
    message.textContent = text;
    message.hidden = !text;
}

function formatDate(value) {
    if (!value) return "";
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return "";
    return "છેલ્લું અપડેટ: " + new Intl.DateTimeFormat("gu-IN", {
        dateStyle: "medium",
        timeStyle: "short"
    }).format(date);
}

function renderTimeline(status) {
    const timeline = document.getElementById("orderTrackingTimeline");
    timeline.replaceChildren();

    const currentIndex = progressStatuses.indexOf(status);
    progressStatuses.forEach(function (step, index) {
        const item = document.createElement("li");
        item.className = "order-tracking-step";
        if (index < currentIndex) item.classList.add("is-complete");
        if (index === currentIndex) item.classList.add("is-current");

        const marker = document.createElement("span");
        marker.className = "order-tracking-step-marker";
        marker.setAttribute("aria-hidden", "true");
        marker.textContent = index < currentIndex ? "✓" : "";

        const label = document.createElement("span");
        label.textContent = statusLabels[step];
        item.append(marker, label);
        timeline.append(item);
    });
}

function renderOrder(order) {
    const status = statusLabels[order.status] ? order.status : "New";
    document.getElementById("trackedOrderHeading").textContent = "Order " + order.orderId;
    document.getElementById("trackedOrderDate").textContent = formatDate(order.updatedAt || order.createdAt);
    document.getElementById("trackedOrderStatus").textContent = statusLabels[status];

    const cancelled = document.getElementById("trackedOrderCancelled");
    cancelled.hidden = status !== "Cancelled";
    cancelled.textContent = status === "Cancelled"
        ? "આ order રદ થયો છે. વધુ માહિતી માટે bakeryનો સંપર્ક કરો."
        : "";

    if (status !== "Cancelled") {
        renderTimeline(status);
    } else {
        document.getElementById("orderTrackingTimeline").replaceChildren();
    }

    const items = document.getElementById("trackedOrderItems");
    items.replaceChildren();
    if (Array.isArray(order.items) && order.items.length) {
        const heading = document.createElement("strong");
        heading.textContent = "ઓર્ડરની વસ્તુઓ";
        items.append(heading);
        order.items.forEach(function (product) {
            const line = document.createElement("div");
            line.textContent = String(product.name || "Product") + " × " + String(product.quantity || 1);
            items.append(line);
        });
    }

    result.hidden = false;
}

const orderIdFromUrl = new URLSearchParams(window.location.search).get("orderId");
if (orderIdFromUrl) orderIdInput.value = orderIdFromUrl;

form.addEventListener("submit", async function (event) {
    event.preventDefault();
    result.hidden = true;
    showMessage("");

    const orderId = orderIdInput.value.trim().toUpperCase();
    const phone = phoneInput.value.trim();
    const normalizedPhone = phone.replace(/\D/g, "").slice(-10);

    if (!/^SB[A-Z0-9]{6,20}$/.test(orderId)) {
        showMessage("કૃપા કરીને સાચો Order ID દાખલ કરો (ઉદાહરણ: SB...).");
        orderIdInput.focus();
        return;
    }
    if (normalizedPhone.length !== 10) {
        showMessage("કૃપા કરીને 10 અંકનો સાચો mobile number દાખલ કરો.");
        phoneInput.focus();
        return;
    }

    submitButton.disabled = true;
    submitButton.textContent = "તપાસી રહ્યા છીએ...";
    try {
        const response = await trackOrder({ orderId: orderId, phone: phone });
        if (!response.data || response.data.found !== true) {
            showMessage("આ Order ID અને phone number મળતા નથી. વિગતો ચકાસીને ફરી પ્રયાસ કરો.");
            return;
        }
        renderOrder(response.data);
    } catch (error) {
        console.error("Order status lookup failed:", error);
        showMessage("હાલ order status મેળવી શકાતી નથી. થોડા સમય પછી ફરી પ્રયાસ કરો અથવા WhatsApp પર સંપર્ક કરો.");
    } finally {
        submitButton.disabled = false;
        submitButton.textContent = "Check Order";
    }
});
