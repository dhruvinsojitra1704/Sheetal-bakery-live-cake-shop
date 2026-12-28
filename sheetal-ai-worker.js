const FIREBASE_PROJECT_ID = "sheetal-bakery-live-cake-f483b";

const ALLOWED_ORIGINS = [
  "https://sheetal-bakery-live-cake-shop.pages.dev",
  "https://dhruvinsojitra1704.github.io"
];

const GEMINI_MODEL = "gemini-3.8-flash";

function cors(origin) {
  return {
    "Access-Control-Allow-Origin": ALLOWED_ORIGINS.includes(origin)
      ? origin
      : "null",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
    "Vary": "Origin"
  };
}

function respond(data, status, origin) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      ...cors(origin),
      "Content-Type": "application/json; charset=utf-8"
    }
  });
}

// Convert Firestore REST values into normal JavaScript values.
function decodeValue(value) {
  if (!value || typeof value !== "object") return null;

  if ("stringValue" in value) return value.stringValue;
  if ("integerValue" in value) return Number(value.integerValue);
  if ("doubleValue" in value) return Number(value.doubleValue);
  if ("booleanValue" in value) return value.booleanValue;
  if ("nullValue" in value) return null;

  if ("arrayValue" in value) {
    return (value.arrayValue.values || []).map(decodeValue);
  }

  if ("mapValue" in value) {
    return decodeFields(value.mapValue.fields || {});
  }

  return null;
}

function decodeFields(fields) {
  const result = {};
  for (const [key, value] of Object.entries(fields || {})) {
    result[key] = decodeValue(value);
  }
  return result;
}

async function getLiveProducts() {
  const base =
    `https://firestore.googleapis.com/v1/projects/${FIREBASE_PROJECT_ID}` +
    `/databases/(default)/documents/products`;

  let url = `${base}?pageSize=100`;
  const products = [];

  // Read up to 3 pages (maximum 300 products).
  for (let page = 0; page < 3 && url; page++) {
    const response = await fetch(url);

    if (!response.ok) {
      throw new Error(`Firestore products read failed: ${response.status}`);
    }

    const data = await response.json();

    for (const document of data.documents || []) {
      const p = decodeFields(document.fields || {});
      const id = document.name.split("/").pop();

      // Exclude hidden or unavailable products.
      if (
        p.hidden === true ||
        p.visible === false ||
        p.avail === false ||
        p.active === false
      ) {
        continue;
      }

      products.push({
        id,
        name: String(p.name || "Product"),
        category: String(p.category || p.cat || "Bakery"),
        description: String(p.description || p.desc || ""),
        price: p.price ?? null,
        prices: p.prices || p.sz || {}
      });
    }

    url = data.nextPageToken
      ? `${base}?pageSize=100&pageToken=${encodeURIComponent(data.nextPageToken)}`
      : null;
  }

  return products;
}

function makeProductContext(products) {
  if (!products.length) {
    return "The live product list is currently empty. Do not invent products or prices.";
  }

  return products.map((p, index) => {
    const priceDetails = p.prices && Object.keys(p.prices).length
      ? JSON.stringify(p.prices)
      : String(p.price ?? "Price not listed");

    return [
      `${index + 1}. ${p.name}`,
      `Category: ${p.category}`,
      `Price: ${priceDetails}`,
      `Description: ${p.description || "Not provided"}`
    ].join(" | ");
  }).join("\n").slice(0, 14000);
}

const SYSTEM_INSTRUCTION = `
You are the official AI shopping assistant for
SHEETAL BAKERY & LIVE CAKE SHOP, Pasodra, Surat, Gujarat, India.

LANGUAGES:
- Reply in the language the customer uses: Gujarati, Hindi or English.
- Use simple, friendly and clear language.
- If the customer mixes languages, you may do the same.

LIVE PRODUCT RULES:
- Use ONLY the live product catalogue supplied in this request.
- Never invent product names, availability, sizes or prices.
- If a price is missing, say that the price needs confirmation from the shop.
- If a product is not in the catalogue, say you cannot confirm it.
- Do not claim a product is available unless it appears in the supplied catalogue.