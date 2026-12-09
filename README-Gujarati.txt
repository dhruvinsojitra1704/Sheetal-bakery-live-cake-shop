SHEETAL BAKERY — Firebase Integration Phase 1

Included:
- script.js: original site JavaScript with Firestore save hooks for orders and custom cake requests.
- firebase-client.js: Firestore live-product listener and order/custom request writes.
- index-firebase.html: uploaded index.html with Firebase module included.
- firestore.rules: starter Firestore rules.

SETUP:
1. Rename index-firebase.html to index.html in your project.
2. Replace the current project script.js with this package's script.js.
3. Add firebase-client.js beside index.html and script.js.
4. Firebase Console > Firestore Database > Rules: paste firestore.rules and Publish.
5. Firebase Console > Authentication > Sign-in method: enable Email/Password.
6. Create your owner user in Authentication > Users > Add user.
7. Copy that user's UID. In Firestore Data, create collection admins, document ID exactly equal to the UID, and add role (string) = owner.
8. Do not create public admin registration.

PRODUCT DOCUMENT FIELDS:
name (string), category (string, e.g. Cakes), description (string), image (string URL),
price (number), hidden (boolean). Compatible legacy fields cat/img/sz/avail are also mapped.

IMPORTANT:
- The uploaded admin(3).html is still localStorage-only. It must be replaced with a Firebase Auth + Firestore admin before Admin product edits sync. Do not deploy the old Admin expecting cloud sync.
- Public product sync takes over when the products collection has at least one document. Until then, products-defaults.js remains fallback.
- Custom cake request stores photo filenames only in this phase; customer still attaches selected photos in WhatsApp.
- Verify UPI payment in the merchant UPI account; a customer message is not proof of payment.

ADMIN PANEL (NEW — FIREBASE CONNECTED):
9. આ package માં admin.html છે. તમારા project ના જૂના admin.html ને આ નવા admin.html થી replace કરો.
10. Cloudflare Pages deploy પછી /admin.html ખોલો (જો તમારી જૂની route /admin છે, તો Cloudflare Pages routing પ્રમાણે /admin અથવા /admin.html ખોલી શકાય).
11. Owner email/password થી login કરો. Login પછી products, orders, custom cake requests અને status manage કરી શકશો.
12. Cloudinary preset 'sheetal_products' unsigned હોવો જોઈએ. Upload image size limit 5 MB છે.
13. Firestore rules હવે admins/{UID} માં role='owner' પણ ચકાસે છે. Admin document Firebase Console માંથી જ બનાવવો.

IMPORTANT LIMITATIONS:
- Admin settings `settings/general` માં સાચવે છે. Website એ documentમાંથી `deliveryCharge` (અથવા legacy `delivery_charge`) live વાંચે છે; document/field ન હોય તો default ₹30 લાગુ પડે છે. Delivery charge બદલવા માટે website files deploy કરો.
- Custom cake form હાલ photo filename જ Firestore માં સાચવે છે; photo WhatsApp માં customer દ્વારા attach કરવી પડશે.
- Admin file માં કોઈ public registration નથી. Owner UID ને public રીતે share ન કરવો.

ORDER STATUS TRACKING:
- Homepage ના ☰ menu માંથી View Order ખોલો. Order ID અને order વખતે આપેલો 10 digit phone number દાખલ કરવો.
- Order status private રીતે તપાસવા માટે Firebase callable Cloud Function `trackOrder` વપરાય છે; Firestore ના orders collection ને public read આપવાની જરૂર નથી.
- Firebase CLI install/login કર્યા પછી project root માંથી `firebase deploy --only functions:trackOrder` ચલાવો.
- Cloud Functions deploy કરવા Firebase project માં billing-enabled plan અને Cloud Functions API જરૂરી હોઈ શકે છે. Website files પણ તમારા hosting પર deploy કરો.
- Owner Admin માં order status `New`, `Accepted`, `Preparing`, `Ready`, `Out for Delivery`, `Completed` અથવા `Cancelled` તરીકે update કરી શકાય છે.
