import type { Language, LocalizedText, OrderStatus, ProductCategory } from '../types/schema';

export interface LanguageOption {
  code: Language;
  badge: string;
  nativeName: string;
  speechLocale: string;
  dir: 'ltr' | 'rtl';
}

export const LANGUAGE_OPTIONS: LanguageOption[] = [
  { code: 'en', badge: 'EN', nativeName: 'English', speechLocale: 'en-IN', dir: 'ltr' },
  { code: 'te', badge: 'తె', nativeName: 'తెలుగు', speechLocale: 'te-IN', dir: 'ltr' },
  { code: 'hi', badge: 'हि', nativeName: 'हिंदी', speechLocale: 'hi-IN', dir: 'ltr' },
  { code: 'ur', badge: 'اردو', nativeName: 'اردو', speechLocale: 'ur-IN', dir: 'rtl' },
];

export function isRtlLanguage(lang: Language): boolean {
  return lang === 'ur';
}

export function pickText(text: LocalizedText, lang: Language): string {
  return text[lang] || text.en;
}

export function formatINR(amount: number): string {
  const safe = Math.round(Number.isFinite(amount) ? amount : 0);
  return `₹${safe.toLocaleString('en-IN')}`;
}

export interface Dictionary {
  brand: string;
  navShop: string;
  navMap: string;
  navOrders: string;
  navPortals: string;
  signIn: string;
  heroEyebrow: string;
  heroTitle: string;
  heroSubtitle: string;
  heroCta: string;
  heroMapCta: string;
  deliveryComplexLabel: string;
  flatLabel: string;
  searchPlaceholder: string;
  voiceSearch: string;
  voiceListening: string;
  voiceUnsupported: string;
  restrictedWarning: string;
  fuzzyFallbackNote: string;
  categories: Record<ProductCategory, string>;
  combosTitle: string;
  catalogTitle: string;
  addBtn: string;
  outOfStock: string;
  freeDeliveryAt: string;
  freeDeliveryUnlocked: string;
  addMoreForFree: string;
  cartLabel: string;
  itemsWord: string;
  yourBillTitle: string;
  emptyCartTitle: string;
  emptyCartBody: string;
  subtotal: string;
  deliveryFee: string;
  freeLabel: string;
  complexSurcharge: string;
  sameComplexNote: string;
  adjacentComplexNote: string;
  farComplexNote: string;
  totalPayable: string;
  doorPayTitle: string;
  payCash: string;
  payRiderQr: string;
  cashNotePrompt: string;
  qrPrompt: string;
  placeOrder: string;
  placingOrder: string;
  singleShopNotice: string;
  clearAndAdd: string;
  cancel: string;
  orderTrackerTitle: string;
  waitingForShop: string;
  autoRejectedNote: string;
  reorderOtherShop: string;
  statusLabels: Record<OrderStatus, string>;
  mapTitle: string;
  mapSubtitle: string;
  filterByShop: string;
  allShops: string;
  shopClosed: string;
  close: string;
  coachNext: string;
  coachSkip: string;
  coachDone: string;
  coachOk: string;
  coachSteps: { title: string; body: string }[];
  contextTips: {
    map: { title: string; body: string };
    product: { title: string; body: string };
    cart: { title: string; body: string };
    orders: { title: string; body: string };
  };
  portalCustomer: string;
  portalShop: string;
  portalRider: string;
  portalAdmin: string;
  footerLine: string;
  save: string;
  acceptOrder: string;
  rejectOrder: string;
  markPacking: string;
  markReady: string;
  markOutForDelivery: string;
  markDelivered: string;
  replayTutorial: string;
  clearSearch: string;
}

export const DICTIONARY: Record<Language, Dictionary> = {
  en: {
    brand: 'Kollur Kart',
    navShop: 'Catalog',
    navMap: 'Map',
    navOrders: 'Orders',
    navPortals: 'Portals',
    signIn: 'Sign In',
    heroEyebrow: 'Kollur Double Bedroom · Complex 1, 2 & 3',
    heroTitle: 'Daily essentials from your own neighborhood shops.',
    heroSubtitle:
      'Delivery exclusively inside Kollur Double Bedroom (17,000 flats across Complex 1–3) with zero ads, transparent rupee bills, and 3-minute shop confirmation.',
    heroCta: 'Browse Essentials',
    heroMapCta: 'View Complex Map',
    deliveryComplexLabel: 'Delivering to',
    flatLabel: 'Block & Flat',
    searchPlaceholder: 'Search rice, milk, vegetables, dal...',
    voiceSearch: 'Voice search',
    voiceListening: 'Listening...',
    voiceUnsupported: 'Voice search is not supported in this browser. Please type your item.',
    restrictedWarning:
      'Kollur Kart carries only non-medical groceries and daily household essentials. Medicines, tobacco, and alcohol are blocked.',
    fuzzyFallbackNote: 'Showing the 3 closest matches for your search:',
    categories: {
      all: 'All Items',
      vegetables: 'Vegetables',
      dairy: 'Dairy',
      staples: 'Staples',
      spices: 'Spices',
      breakfast: 'Breakfast',
      combos: 'Combos',
    },
    combosTitle: 'Neighborhood Combo Bundles',
    catalogTitle: 'Neighborhood Essentials',
    addBtn: 'Add',
    outOfStock: 'Out of Stock',
    freeDeliveryAt: 'Free delivery at',
    freeDeliveryUnlocked: 'Free delivery unlocked',
    addMoreForFree: 'more for free delivery',
    cartLabel: 'Checkout',
    itemsWord: 'items',
    yourBillTitle: 'Cart & Bill Breakdown',
    emptyCartTitle: 'Your basket is empty',
    emptyCartBody: 'Add daily essentials or a combo bundle from Complex 1–3 shops to begin.',
    subtotal: 'Items subtotal',
    deliveryFee: 'Delivery fee',
    freeLabel: 'Free',
    complexSurcharge: 'Complex distance surcharge',
    sameComplexNote: 'Same complex',
    adjacentComplexNote: 'Adjacent complex',
    farComplexNote: 'Cross-campus complex',
    totalPayable: 'Total payable',
    doorPayTitle: 'Payment Method',
    payCash: 'Cash / Pay on Delivery',
    payRiderQr: 'Pay via UPI (Online)',
    cashNotePrompt: 'Tap the amount you will hand over so your rider brings change:',
    qrPrompt: 'Pick GPay, PhonePe, Paytm, FamPay or any UPI app to pay directly to the shop’s UPI ID.',
    placeOrder: 'Place Order',
    placingOrder: 'Sending to shop...',
    singleShopNotice: 'Orders ship from one shop at a time for fast 3-minute confirmation.',
    clearAndAdd: 'Start New Basket',
    cancel: 'Cancel',
    orderTrackerTitle: 'Live Order Tracker',
    waitingForShop: 'Waiting for Shop',
    autoRejectedNote: 'Shop did not respond within 3 minutes. Order was auto-rejected with no charge.',
    reorderOtherShop: 'Reorder from Another Open Shop',
    statusLabels: {
      placed: 'Waiting for Shop',
      accepted: 'Accepted',
      packing: 'Packing',
      ready_for_pickup: 'Ready for Pickup',
      out_for_delivery: 'Out for Delivery',
      delivered: 'Delivered',
      auto_rejected: 'Auto-Rejected',
      rejected: 'Rejected by Shop',
      cancelled: 'Cancelled',
    },
    mapTitle: 'Complex 1–3 Shop Directory',
    mapSubtitle: 'Pick a shop across Complex 1 (Blocks 1–40), Complex 2 (41–80), and Complex 3 (81–118). Zero complex charges.',
    filterByShop: 'Shop filter',
    allShops: 'All Shops',
    shopClosed: 'Closed',
    close: 'Close',
    coachNext: 'Next',
    coachSkip: 'Skip guide',
    coachDone: 'Got it',
    coachOk: 'OK',
    coachSteps: [
      {
        title: 'Switch Language Anytime',
        body: 'Tap the circular language badge at the top to smoothly morph into English, తెలుగు, हिंदी, or اردو with full RTL layout mirroring.',
      },
      {
        title: 'Your Kollur Complex, Block & Door',
        body: 'Pick Complex 1, 2, or 3, Block 1 to 118, Floor, and Door number. Once saved, it stays saved automatically—tap Edit anytime to change it.',
      },
      {
        title: 'Voice or Smart Search',
        body: 'Speak or type in any of the four languages. When you search, matching items from ALL stores appear automatically (even if a store is selected).',
      },
      {
        title: 'Categories & One-Store Focus',
        body: 'Browse ad-free categories right here. Once you pick a shop or add an item to your cart, only that shop displays so orders stay fast and clean.',
      },
      {
        title: 'Add Items & Quantity Stepper',
        body: 'Tap any product card to see full details, or tap Add to smoothly morph the button into a minus/plus quantity stepper.',
      },
      {
        title: 'Complex 1–3 Shop Directory',
        body: 'Open the Map anytime to see every shop across Blocks 1–40, 41–80, and 81–118. There are zero complex charges!',
      },
      {
        title: 'Your Cart Card & Free Delivery Bar',
        body: 'Once you add at least one item, your Cart card floats up at the bottom with the live ₹299 free-delivery progress bar attached right on its bottom edge.',
      },
      {
        title: 'Transparent Bill & Instant UPI / Cash',
        body: 'Inside Checkout, see every rupee line clearly—item total, delivery fee (Free at ₹299+), and ₹0 complex charges. Pick Pay via UPI (GPay, PhonePe, Paytm, FamPay) or Cash / Pay on Delivery.',
      },
      {
        title: 'Live 3-Minute Order Tracker',
        body: 'After placing an order, watch the 3:00 shop confirmation timer and live packing/delivery steps here. If a shop misses 3 minutes, reorder in one tap.',
      },
    ],
    contextTips: {
      map: {
        title: 'Complex 1–3 Shop Directory',
        body: 'Tap any shop to browse only its items (no complex charges). Search anytime to view items across other stores.',
      },
      product: {
        title: 'Item Details & Quick Add',
        body: 'Check bundle contents, savings, and shop details here. Tap Add to morph the button into a quantity stepper.',
      },
      cart: {
        title: 'Cart Bill & Free-Delivery Bar',
        body: 'Review every rupee line item, watch your ₹299 free-delivery bar, then tap Continue to Checkout to pick your slot, coupon, and payment method.',
      },
      orders: {
        title: 'Your Private Live Orders',
        body: 'Only your own orders appear here. Shops confirm within 3 minutes or auto-reject with one-tap reorder from another open shop.',
      },
    },
    portalCustomer: 'Customer',
    portalShop: 'Shopkeeper',
    portalRider: 'Delivery Rider',
    portalAdmin: 'Admin',
    footerLine: 'Kollur Kart · Exclusively for Kollur Double Bedroom (Complex 1, 2 & 3)',
    save: 'Save',
    acceptOrder: 'Accept Order',
    rejectOrder: 'Reject',
    markPacking: 'Start Packing',
    markReady: 'Ready for Pickup',
    markOutForDelivery: 'Out for Delivery',
    markDelivered: 'Mark Delivered',
    replayTutorial: 'Guide',
    clearSearch: 'Clear',
  },
  te: {
    brand: 'కొల్లూర్ కార్ట్',
    navShop: 'సరుకులు',
    navMap: 'మ్యాప్',
    navOrders: 'ఆర్డర్లు',
    navPortals: 'పోర్టల్స్',
    signIn: 'లాగిన్',
    heroEyebrow: 'కొల్లూర్ డబుల్ బెడ్‌రూమ్ · కాంప్లెక్స్ 1, 2 & 3',
    heroTitle: 'మీ స్థానిక దుకాణాల నుండే రోజువారీ నిత్యావసరాలు.',
    heroSubtitle:
      'కొల్లూర్ డబుల్ బెడ్‌రూమ్ (కాంప్లెక్స్ 1–3) లో మాత్రమే డెలివరీ — ప్రకటనలు లేని సేవ మరియు 3 నిమిషాల షాప్ అంగీకార హామీ.',
    heroCta: 'సరుకులు చూడండి',
    heroMapCta: 'కాంప్లెక్స్ మ్యాప్',
    deliveryComplexLabel: 'డెలివరీ కాంప్లెక్స్',
    flatLabel: 'బ్లాక్ & ఫ్లాట్',
    searchPlaceholder: 'బియ్యం, పాలు, కూరగాయలు, పప్పు వెతకండి...',
    voiceSearch: 'వాయిస్ శోధన',
    voiceListening: 'వింటున్నాం...',
    voiceUnsupported: 'ఈ బ్రౌజర్‌లో వాయిస్ శోధన అందుబాటులో లేదు. దయచేసి టైప్ చేయండి.',
    restrictedWarning:
      'కొల్లూర్ కార్ట్‌లో కేవలం కిరాణా మరియు రోజువారీ అవసర వస్తువులు మాత్రమే లభిస్తాయి. మందులు, పొగాకు నిషేధం.',
    fuzzyFallbackNote: 'మీ శోధనకు దగ్గరగా ఉన్న 3 వస్తువులు:',
    categories: {
      all: 'అన్నీ',
      vegetables: 'కూరగాయలు',
      dairy: 'పాల ఉత్పత్తులు',
      staples: 'కిరాణా',
      spices: 'మసాలాలు',
      breakfast: 'టిఫిన్',
      combos: 'కాంబోలు',
    },
    combosTitle: 'షాప్ కాంబో ప్యాక్‌లు',
    catalogTitle: 'రోజువారీ నిత్యావసరాలు',
    addBtn: 'జోడించు',
    outOfStock: 'స్టాక్ లేదు',
    freeDeliveryAt: 'ఉచిత డెలివరీ పరిమితి',
    freeDeliveryUnlocked: 'ఉచిత డెలివరీ లభించింది',
    addMoreForFree: 'ఇంకా ఉచిత డెలివరీ కోసం',
    cartLabel: 'చెక్అవుట్',
    itemsWord: 'వస్తువులు',
    yourBillTitle: 'కార్ట్ & బిల్ వివరాలు',
    emptyCartTitle: 'మీ బుట్ట ఖాళీగా ఉంది',
    emptyCartBody: 'కాంప్లెక్స్ 1–3 షాపుల నుండి వస్తువులు జోడించండి.',
    subtotal: 'వస్తువుల మొత్తం',
    deliveryFee: 'డెలివరీ ఛార్జీ',
    freeLabel: 'ఉచితం',
    complexSurcharge: 'కాంప్లెక్స్ దూర ఛార్జీ',
    sameComplexNote: 'అదే కాంప్లెక్స్',
    adjacentComplexNote: 'పక్క కాంప్లెక్స్',
    farComplexNote: 'దూర కాంప్లెక్స్',
    totalPayable: 'చెల్లించాల్సిన మొత్తం',
    doorPayTitle: 'చెల్లింపు విధానం',
    payCash: 'క్యాష్ / డెలివరీ వద్ద చెల్లింపు',
    payRiderQr: 'UPI ద్వారా చెల్లించండి (ఆన్‌లైన్)',
    cashNotePrompt: 'చిల్లర కోసం మీరు ఇచ్చే నోటును ఎంచుకోండి:',
    qrPrompt: 'GPay, PhonePe, Paytm, FamPay ద్వారా షాప్ UPI ID కు నేరుగా చెల్లించండి.',
    placeOrder: 'ఆర్డర్ చేయండి',
    placingOrder: 'షాప్‌కు పంపుతున్నాం...',
    singleShopNotice: 'వేగవంతమైన డెలివరీ కోసం ఒకే షాప్ నుండి ఆర్డర్ చేయాలి.',
    clearAndAdd: 'కొత్త బుట్ట ప్రారంభించు',
    cancel: 'రద్దు',
    orderTrackerTitle: 'లైవ్ ఆర్డర్ ట్రాకర్',
    waitingForShop: 'షాప్ కోసం వేచి ఉంది',
    autoRejectedNote: '3 నిమిషాలలో షాప్ స్పందించలేదు. ఆర్డర్ ఆటో-రిజెక్ట్ అయింది.',
    reorderOtherShop: 'మరో ఓపెన్ షాప్ నుండి ఆర్డర్ చేయండి',
    statusLabels: {
      placed: 'షాప్ కోసం వేచి ఉంది',
      accepted: 'అంగీకరించబడింది',
      packing: 'ప్యాకింగ్ జరుగుతోంది',
      ready_for_pickup: 'పికప్‌కు సిద్ధం',
      out_for_delivery: 'డెలివరీలో ఉంది',
      delivered: 'డెలివరీ అయింది',
      auto_rejected: 'ఆటో-రిజెక్ట్',
      rejected: 'తిరస్కరించబడింది',
      cancelled: 'రద్దు చేయబడింది',
    },
    mapTitle: 'కాంప్లెక్స్ 1–3 మ్యాప్',
    mapSubtitle: 'తెరిచి ఉన్న షాపులు మరియు దూర ఛార్జీలను చూడండి.',
    filterByShop: 'షాప్ ఫిల్టర్',
    allShops: 'అన్ని షాపులు',
    shopClosed: 'మూసి ఉంది',
    close: 'మూసివేయి',
    coachNext: 'తరువాత',
    coachSkip: 'దాటవేయి',
    coachDone: 'అర్థమైంది',
    coachOk: 'సరే',
    coachSteps: [
      { title: 'భాష మార్చండి', body: 'ఇంగ్లీష్, తెలుగు, హిందీ లేదా ఉర్దూ మధ్య వెంటనే మార్చుకోండి.' },
      { title: 'కాంప్లెక్స్, బ్లాక్ & డోర్', body: 'కాంప్లెక్స్ 1–3, బ్లాక్ 1–118, ఫ్లోర్ మరియు డోర్ నంబర్ ఎంచుకోండి. సేవ్ చేసిన తర్వాత మళ్లీ అడగదు.' },
      { title: 'వాయిస్ / టెక్స్ట్ శోధన', body: 'ఏ భాషలోనైనా వెతకండి. సెర్చ్ చేసినప్పుడు అన్ని షాపుల వస్తువులు కనిపిస్తాయి.' },
      { title: 'కేటగిరీలు & ఒక షాప్ నియమం', body: 'ఒక షాప్ ఎంచుకున్న తర్వాత ఆ షాప్ వస్తువులే కనిపిస్తాయి.' },
      { title: 'వస్తువుల వివరాలు & జోడించు', body: 'జోడించు నొక్కిన వెంటనే + / - బటన్‌గా మారుతుంది.' },
      { title: 'కాంప్లెక్స్ 1–3 షాప్ మ్యాప్', body: 'అన్ని షాపుల ఓపెన్/క్లోజ్ స్థితి చూడండి. కాంప్లెక్స్ ఛార్జీలు లేవు.' },
      { title: 'కార్ట్ కార్డ్ & ₹299 ఉచిత డెలివరీ బార్', body: 'వస్తువు జోడించిన వెంటనే క్రింద కార్ట్ కార్డ్ మరియు ఉచిత డెలివరీ బార్ కనిపిస్తుంది.' },
      { title: 'క్లియర్ బిల్లు & తక్షణ UPI / క్యాష్', body: 'ప్రతి రూపాయి లెక్క చూసి, UPI యాప్ (GPay/PhonePe/Paytm/FamPay) లేదా క్యాష్ ఎంచుకోండి.' },
      { title: '3 నిమిషాల SLA ట్రాకర్', body: 'ఆర్డర్ చేసిన తర్వాత షాప్ అంగీకార సమయం మరియు డెలివరీ వివరాలు ఇక్కడ చూడండి.' },
    ],
    contextTips: {
      map: {
        title: 'కాంప్లెక్స్ షాప్ వివరాలు',
        body: 'ఏ షాప్ నైనా ఎంచుకొని ఆ షాప్ సరుకులు మాత్రమే చూడండి. కాంప్లెక్స్ ఛార్జీలు లేవు.',
      },
      product: {
        title: 'వస్తువు వివరాలు',
        body: 'ధర, ఆదా మరియు కాంబో వివరాలు ఇక్కడ చూడవచ్చు. జోడించు నొక్కి పరిమాణం మార్చుకోండి.',
      },
      cart: {
        title: 'కార్ట్ & ఉచిత డెలివరీ బార్',
        body: 'మొత్తం బిల్లు చూసి, క్రింద ఉన్న ₹299 ఉచిత డెలివరీ బార్ గమనించి UPI లేదా క్యాష్ ఎంచుకోండి.',
      },
      orders: {
        title: 'మీ ఆర్డర్ ట్రాకర్',
        body: 'ఇక్కడ మీ స్వంత ఆర్డర్లు మాత్రమే కనిపిస్తాయి. 3 నిమిషాలలో షాప్ స్పందిస్తుంది.',
      },
    },
    portalCustomer: 'కస్టమర్',
    portalShop: 'షాప్ కీపర్',
    portalRider: 'డెలివరీ రైడర్',
    portalAdmin: 'అడ్మిన్',
    footerLine: 'కొల్లూర్ కార్ట్ · కొల్లూర్ డబుల్ బెడ్‌రూమ్ (కాంప్లెక్స్ 1, 2 & 3) కోసం మాత్రమే',
    save: 'సేవ్',
    acceptOrder: 'అంగీకరించు',
    rejectOrder: 'తిరస్కరించు',
    markPacking: 'ప్యాకింగ్ ప్రారంభించు',
    markReady: 'పికప్‌కు సిద్ధం',
    markOutForDelivery: 'డెలివరీకి బయలుదేరు',
    markDelivered: 'డెలివరీ పూర్తయింది',
    replayTutorial: 'సూచనలు',
    clearSearch: 'క్లియర్',
  },
  hi: {
    brand: 'कोल्लूर कार्ट',
    navShop: 'सामान',
    navMap: 'नक्शा',
    navOrders: 'ऑर्डर',
    navPortals: 'पोर्टल',
    signIn: 'साइन इन',
    heroEyebrow: 'कोल्लूर डबल बेडरूम · कॉम्प्लेक्स 1, 2 और 3',
    heroTitle: 'आपके अपने पड़ोस की दुकानों से रोज़मर्रा का सामान।',
    heroSubtitle:
      'केवल कोल्लूर डबल बेडरूम (कॉम्प्लेक्स 1–3) के अंदर सीधी डिलीवरी — बिना विज्ञापन, साफ बिल और 3 मिनट में दुकान पुष्टि।',
    heroCta: 'सामान देखें',
    heroMapCta: 'कॉम्प्लेक्स नक्शा',
    deliveryComplexLabel: 'डिलीवरी कॉम्प्लेक्स',
    flatLabel: 'ब्लॉक और फ्लैट',
    searchPlaceholder: 'चावल, दूध, सब्ज़ी, दाल खोजें...',
    voiceSearch: 'वॉइस खोज',
    voiceListening: 'सुन रहे हैं...',
    voiceUnsupported: 'इस ब्राउज़र में वॉइस खोज उपलब्ध नहीं है। कृपया टाइप करें।',
    restrictedWarning:
      'कोल्लूर कार्ट पर केवल गैर-मेडिकल किराना और घरेलू सामान मिलता है। दवाइयाँ, तंबाकू और शराब प्रतिबंधित हैं।',
    fuzzyFallbackNote: 'आपकी खोज से मिलते-जुलते 3 सामान:',
    categories: {
      all: 'सभी',
      vegetables: 'सब्ज़ियाँ',
      dairy: 'डेयरी',
      staples: 'किराना',
      spices: 'मसाले',
      breakfast: 'नाश्ता',
      combos: 'कॉम्बो',
    },
    combosTitle: 'पड़ोस कॉम्बो बंडल',
    catalogTitle: 'रोज़मर्रा के ज़रूरी सामान',
    addBtn: 'जोड़ें',
    outOfStock: 'स्टॉक समाप्त',
    freeDeliveryAt: 'मुफ़्त डिलीवरी शुरू',
    freeDeliveryUnlocked: 'मुफ़्त डिलीवरी मिल गई',
    addMoreForFree: 'और मुफ़्त डिलीवरी के लिए',
    cartLabel: 'चेकआउट',
    itemsWord: 'सामान',
    yourBillTitle: 'कार्ट और बिल विवरण',
    emptyCartTitle: 'आपकी टोकरी खाली है',
    emptyCartBody: 'शुरू करने के लिए कॉम्प्लेक्स 1–3 की दुकानों से सामान जोड़ें।',
    subtotal: 'सामान का कुल',
    deliveryFee: 'डिलीवरी शुल्क',
    freeLabel: 'मुफ़्त',
    complexSurcharge: 'कॉम्प्लेक्स दूरी शुल्क',
    sameComplexNote: 'वही कॉम्प्लेक्स',
    adjacentComplexNote: 'पास का कॉम्प्लेक्स',
    farComplexNote: 'दूर का कॉम्प्लेक्स',
    totalPayable: 'कुल देय राशि',
    doorPayTitle: 'भुगतान का तरीका',
    payCash: 'कैश / डिलीवरी पर भुगतान',
    payRiderQr: 'UPI से भुगतान करें (ऑनलाइन)',
    cashNotePrompt: 'खुल्ले पैसे के लिए वह नोट चुनें जो आप देंगे:',
    qrPrompt: 'GPay, PhonePe, Paytm, FamPay या किसी भी UPI ऐप से सीधे दुकान को भुगतान करें।',
    placeOrder: 'ऑर्डर करें',
    placingOrder: 'दुकान को भेज रहे हैं...',
    singleShopNotice: 'तेज़ पुष्टि के लिए एक बार में एक ही दुकान से ऑर्डर होता है।',
    clearAndAdd: 'नई टोकरी शुरू करें',
    cancel: 'रद्द करें',
    orderTrackerTitle: 'लाइव ऑर्डर ट्रैकर',
    waitingForShop: 'दुकान की प्रतीक्षा',
    autoRejectedNote: 'दुकान ने 3 मिनट में जवाब नहीं दिया। ऑर्डर बिना शुल्क अपने आप रद्द हो गया।',
    reorderOtherShop: 'दूसरी खुली दुकान से ऑर्डर करें',
    statusLabels: {
      placed: 'दुकान की प्रतीक्षा',
      accepted: 'स्वीकार किया गया',
      packing: 'पैकिंग हो रही है',
      ready_for_pickup: 'पिकअप के लिए तैयार',
      out_for_delivery: 'डिलीवरी के लिए निकला',
      delivered: 'डिलीवर हो गया',
      auto_rejected: 'ऑटो-रिजेक्टेड',
      rejected: 'दुकान द्वारा अस्वीकृत',
      cancelled: 'रद्द किया गया',
    },
    mapTitle: 'कॉम्प्लेक्स 1–3 नक्शा',
    mapSubtitle: 'खुली दुकानें और अपने कॉम्प्लेक्स से दूरी शुल्क देखें।',
    filterByShop: 'दुकान फ़िल्टर',
    allShops: 'सभी दुकानें',
    shopClosed: 'बंद',
    close: 'बंद करें',
    coachNext: 'आगे',
    coachSkip: 'छोड़ें',
    coachDone: 'समझ गया',
    coachOk: 'ठीक है',
    coachSteps: [
      { title: 'भाषा बदलें', body: 'English, తెలుగు, हिंदी, या اردو के बीच तुरंत बदलें।' },
      { title: 'कॉम्प्लेक्स, ब्लॉक और डोर', body: 'कॉम्प्लेक्स 1–3, ब्लॉक 1–118, फ़्लोर और डोर नंबर चुनें। एक बार सेव होने पर बार-बार नहीं पूछेगा।' },
      { title: 'वॉइस या टेक्स्ट खोज', body: 'बोलकर या लिखकर खोजें; खोजने पर सभी दुकानों के सामान दिखते हैं।' },
      { title: 'कैटेगरी और एक दुकान फ़ोकस', body: 'एक दुकान चुनने पर केवल उसी के सामान दिखते हैं।' },
      { title: 'सामान जोड़ें (+ / - स्टेपर)', body: 'जोड़ें टैप करते ही बटन मात्रा बदलने वाले स्टेपर में बदल जाता है।' },
      { title: 'कॉम्प्लेक्स 1–3 दुकान सूची', body: 'खुली दुकानें देखें। कोई भी कॉम्प्लेक्स शुल्क नहीं लगता।' },
      { title: 'कार्ट कार्ड और ₹299 मुफ़्त डिलीवरी बार', body: 'सामान जोड़ने के बाद ही कार्ट कार्ड और नीचे मुफ़्त डिलीवरी बार दिखेगा।' },
      { title: 'साफ़ बिल और तुरंत UPI / कैश', body: 'पूरा बिल देखकर GPay, PhonePe, Paytm, FamPay या कैश चुनें।' },
      { title: '3 मिनट लाइव ट्रैकर', body: 'ऑर्डर देने के बाद दुकान पुष्टि और डिलीवरी की स्थिति यहाँ देखें।' },
    ],
    contextTips: {
      map: {
        title: 'कॉम्प्लेक्स दुकान सूची',
        body: 'किसी भी दुकान को चुनकर केवल उसी के सामान देखें। कोई कॉम्प्लेक्स शुल्क नहीं है।',
      },
      product: {
        title: 'सामान का विवरण',
        body: 'कीमत, बचत और कॉम्बो आइटम देखें। जोड़ें टैप कर मात्रा बदलें।',
      },
      cart: {
        title: 'कार्ट बिल और मुफ़्त डिलीवरी बार',
        body: 'साफ बिल देखें, कार्ड के नीचे ₹299 मुफ़्त डिलीवरी बार देखें और UPI या कैश चुनें।',
      },
      orders: {
        title: 'आपके लाइव ऑर्डर',
        body: 'यहाँ केवल आपके ऑर्डर दिखते हैं। दुकान 3 मिनट में पुष्टि करती है।',
      },
    },
    portalCustomer: 'ग्राहक',
    portalShop: 'दुकानदार',
    portalRider: 'राइडर',
    portalAdmin: 'एडमिन',
    footerLine: 'कोल्लूर कार्ट · केवल कोल्लूर डबल बेडरूम (कॉम्प्लेक्स 1, 2 और 3) के लिए',
    save: 'सेव',
    acceptOrder: 'स्वीकार करें',
    rejectOrder: 'अस्वीकार',
    markPacking: 'पैकिंग शुरू',
    markReady: 'पिकअप तैयार',
    markOutForDelivery: 'डिलीवरी पर',
    markDelivered: 'डिलीवर हुआ',
    replayTutorial: 'गाइड',
    clearSearch: 'साफ़',
  },
  ur: {
    brand: 'کولور کارٹ',
    navShop: 'سامان',
    navMap: 'نقشہ',
    navOrders: 'آرڈر',
    navPortals: 'پورٹل',
    signIn: 'سائن ان',
    heroEyebrow: 'کولور ڈبل بیڈروم · کمپلیکس 1، 2 اور 3',
    heroTitle: 'آپ کی اپنی پڑوس کی دکانوں سے روزمرہ کی ضروریات۔',
    heroSubtitle:
      'صرف کولور ڈبل بیڈروم (کمپلیکس 1–3) کے اندر براہ راست ڈیلیوری — اشتہارات سے پاک اور 3 منٹ میں تصدیق کی ضمانت۔',
    heroCta: 'سامان دیکھیں',
    heroMapCta: 'کمپلیکس نقشہ',
    deliveryComplexLabel: 'ڈیلیوری کمپلیکس',
    flatLabel: 'بلاک اور فلیٹ',
    searchPlaceholder: 'چاول، دودھ، سبزیاں، دال تلاش کریں...',
    voiceSearch: 'آواز سے تلاش',
    voiceListening: 'سن رہے ہیں...',
    voiceUnsupported: 'اس براؤزر میں آواز کی تلاش دستیاب نہیں ہے۔ براہ کرم ٹائپ کریں۔',
    restrictedWarning:
      'کولور کارٹ صرف غیر طبی راشن اور روزمرہ کی اشیاء فراہم کرتا ہے۔ ادویات اور تمباکو بند ہیں۔',
    fuzzyFallbackNote: 'آپ کی تلاش کے قریب ترین 3 اشیاء:',
    categories: {
      all: 'تمام',
      vegetables: 'سبزیاں',
      dairy: 'دودھ و ڈیری',
      staples: 'راشن',
      spices: 'مصالحے',
      breakfast: 'ناشتہ',
      combos: 'کومبو',
    },
    combosTitle: 'پڑوس کومبو بنڈل',
    catalogTitle: 'روزمرہ ضروری اشیاء',
    addBtn: 'شامل کریں',
    outOfStock: 'ختم',
    freeDeliveryAt: 'مفت ڈیلیوری',
    freeDeliveryUnlocked: 'مفت ڈیلیوری حاصل ہوگئی',
    addMoreForFree: 'مزید مفت ڈیلیوری کے لیے',
    cartLabel: 'چیک آؤٹ',
    itemsWord: 'اشیاء',
    yourBillTitle: 'ٹوکری اور بل کی تفصیل',
    emptyCartTitle: 'آپ کی ٹوکری خالی ہے',
    emptyCartBody: 'شروع کرنے کے لیے کمپلیکس 1–3 کی دکانوں سے سامان شامل کریں۔',
    subtotal: 'اشیاء کا کل',
    deliveryFee: 'ڈیلیوری فیس',
    freeLabel: 'مفت',
    complexSurcharge: 'کمپلیکس فاصلہ فیس',
    sameComplexNote: 'وہی کمپلیکس',
    adjacentComplexNote: 'قریبی کمپلیکس',
    farComplexNote: 'دور کمپلیکس',
    totalPayable: 'کل قابل ادا رقم',
    doorPayTitle: 'ادائیگی کا طریقہ',
    payCash: 'کیش / ڈیلیوری پر ادائیگی',
    payRiderQr: 'UPI کے ذریعے ادائیگی (آن لائن)',
    cashNotePrompt: 'بقایا کے لیے وہ نوٹ منتخب کریں جو آپ دیں گے:',
    qrPrompt: 'GPay، PhonePe، Paytm یا FamPay کے ذریعے براہ راست دکان کے UPI ID پر ادائیگی کریں۔',
    placeOrder: 'آرڈر دیں',
    placingOrder: 'دکان کو بھیجا جا رہا ہے...',
    singleShopNotice: 'تیز تصدیق کے لیے ایک وقت میں ایک ہی دکان سے آرڈر ہوتا ہے۔',
    clearAndAdd: 'نئی ٹوکری شروع کریں',
    cancel: 'منسوخ',
    orderTrackerTitle: 'لائیو آرڈر ٹریکر',
    waitingForShop: 'دکان کا انتظار',
    autoRejectedNote: 'دکان نے 3 منٹ میں جواب نہیں دیا۔ آرڈر بغیر کسی فیس کے خودکار رد ہو گیا۔',
    reorderOtherShop: 'دوسری کھلی دکان سے دوبارہ آرڈر کریں',
    statusLabels: {
      placed: 'دکان کا انتظار',
      accepted: 'منظور شدہ',
      packing: 'پیکنگ جاری',
      ready_for_pickup: 'پک اپ کے لیے تیار',
      out_for_delivery: 'راستے میں ہے',
      delivered: 'پہنچ گیا',
      auto_rejected: 'خودکار مسترد',
      rejected: 'دکان سے مسترد',
      cancelled: 'منسوخ',
    },
    mapTitle: 'کمپلیکس 1–3 نقشہ',
    mapSubtitle: 'کھلی ہوئی دکانیں اور فاصلے کے چارجز دیکھیں۔',
    filterByShop: 'دکان فلٹر',
    allShops: 'تمام دکانیں',
    shopClosed: 'بند',
    close: 'بند کریں',
    coachNext: 'اگلا',
    coachSkip: 'چھوڑیں',
    coachDone: 'سمجھ گیا',
    coachOk: 'ٹھیک ہے',
    coachSteps: [
      { title: 'زبان تبدیل کریں', body: 'انگریزی، تیلگو، ہندی یا اردو منتخب کریں اور RTL لے آؤٹ حاصل کریں۔' },
      { title: 'کمپلیکس، بلاک اور ڈور', body: 'کمپلیکس 1–3، بلاک 1–118، فلور اور ڈور نمبر منتخب کریں۔ محفوظ ہونے پر دوبارہ نہیں پوچھے گا۔' },
      { title: 'آواز یا تحریری تلاش', body: 'تلاش کرنے پر تمام دکانوں کی ملتی جلتی اشیاء نظر آتی ہیں۔' },
      { title: 'زمرے اور ایک دکان', body: 'ایک دکان منتخب کرنے پر صرف اسی کا سامان نظر آتا ہے۔' },
      { title: 'اشیاء شامل کریں', body: 'شامل کریں دبانے پر بٹن مقدار (+ / -) میں بدل جاتا ہے۔' },
      { title: 'کمپلیکس 1–3 دکانیں', body: 'تمام کھلی دکانیں دیکھیں۔ کوئی کمپلیکس چارج نہیں ہے۔' },
      { title: 'کارٹ کارڈ اور ₹299 مفت ڈیلیوری بار', body: 'سامان شامل کرنے پر ہی کارٹ کارڈ اور نیچے مفت ڈیلیوری بار ظاہر ہوگا۔' },
      { title: 'صاف بل اور فوری UPI / کیش', body: 'پورا بل دیکھ کر GPay، PhonePe، Paytm، FamPay یا کیش منتخب کریں۔' },
      { title: '3 منٹ لائیو ٹریکر', body: 'آرڈر کے بعد دکان کی تصدیق اور ڈیلیوری کی حالت یہاں دیکھیں۔' },
    ],
    contextTips: {
      map: {
        title: 'کمپلیکس دکانیں',
        body: 'کسی بھی دکان کو منتخب کریں اور صرف اس کا سامان دیکھیں۔ کمپلیکس چارج نہیں ہے۔',
      },
      product: {
        title: 'آئٹم کی تفصیلات',
        body: 'قیمت، بچت اور کومبو اشیاء دیکھیں۔ شامل کریں دبا کر مقدار تبدیل کریں۔',
      },
      cart: {
        title: 'کارٹ بل اور مفت ڈیلیوری بار',
        body: 'مکمل بل اور کارڈ کے نیچے ₹299 مفت ڈیلیوری بار دیکھیں، پھر UPI یا کیش منتخب کریں۔',
      },
      orders: {
        title: 'آپ کے لائیو آرڈر',
        body: 'یہاں صرف آپ کے اپنے آرڈر نظر آتے ہیں۔ دکان 3 منٹ میں تصدیق کرتی ہے۔',
      },
    },
    portalCustomer: 'صارف',
    portalShop: 'دکاندار',
    portalRider: 'رائیڈر',
    portalAdmin: 'ایڈمن',
    footerLine: 'کولور کارٹ · صرف کولور ڈبل بیڈروم (کمپلیکس 1، 2 اور 3) کے لیے',
    save: 'محفوظ کریں',
    acceptOrder: 'قبول کریں',
    rejectOrder: 'رد کریں',
    markPacking: 'پیکنگ شروع',
    markReady: 'تیار ہے',
    markOutForDelivery: 'ڈیلیوری پر',
    markDelivered: 'پہنچا دیا',
    replayTutorial: 'رہنما',
    clearSearch: 'صاف',
  },
};
