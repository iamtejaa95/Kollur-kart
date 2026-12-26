export interface LegalDoc {
  id: 'terms' | 'privacy' | 'refunds' | 'delivery' | 'grievance';
  title: string;
  updatedAt: string;
  sections: { heading: string; body: string }[];
}

/**
 * Customer-facing legal documents displayed exclusively as quiet dimmed links
 * at the bottom of the Orders tab, opening cleanly inside a readable card modal.
 */
export const LEGAL_DOCS: readonly LegalDoc[] = [
  {
    id: 'terms',
    title: 'Terms & Conditions',
    updatedAt: 'December 2026',
    sections: [
      {
        heading: '1. Service Scope',
        body: 'Kollur Kart connects residents of Kollur Double Bedroom (2BHK) Township, Hyderabad (Complex 1, Complex 2, and Complex 3) with participating local shops for doorstep grocery and daily-essential delivery.',
      },
      {
        heading: '2. Placing Orders & Confirmation',
        body: 'Every order is sent to the selected local shop for confirmation within 3 minutes. Orders are accepted subject to current shop availability. If a shop cannot confirm within 3 minutes, the order cancels automatically with no charge.',
      },
      {
        heading: '3. Pricing & Payments',
        body: 'Item prices match the listed rates at the time of checkout. You may pay via UPI directly to the shop or choose Cash / Pay on Delivery. Standard delivery fees and free-delivery thresholds (₹299+) are clearly displayed before placing your order.',
      },
      {
        heading: '4. Handover Verification',
        body: 'For your safety, share the 4-digit handover PIN shown in your Orders screen only when your sealed order reaches your flat door.',
      },
      {
        heading: '5. User Conduct',
        body: 'Please provide an accurate Block, Flat number, and reachable phone number. Repeated fake orders or abusive behavior toward shopkeepers or delivery riders may result in temporary suspension.',
      },
    ],
  },
  {
    id: 'privacy',
    title: 'Privacy Policy',
    updatedAt: 'December 2026',
    sections: [
      {
        heading: '1. Information We Collect',
        body: 'We collect only the details needed to deliver your groceries: your name, mobile number (for verification and delivery calls), Complex, Block, and Flat number, and your order history.',
      },
      {
        heading: '2. How Your Details Are Used',
        body: 'Your address and phone number are shared strictly with the shop preparing your basket and the delivery rider assigned to drop it off at your door. We do not sell or rent personal data to third parties.',
      },
      {
        heading: '3. Payment Information',
        body: 'Kollur Kart does not store your UPI PIN, bank account credentials, or debit/credit card numbers. UPI payments happen directly inside your chosen payment app (GPay, PhonePe, Paytm, etc.).',
      },
      {
        heading: '4. Device Preferences',
        body: 'Language, light/dark theme, and your last selected block/flat are saved locally on your device for faster reordering.',
      },
      {
        heading: '5. Deletion Requests',
        body: 'You may request correction or deletion of your account details at any time by contacting our Grievance Officer listed under Contact & Grievance.',
      },
    ],
  },
  {
    id: 'refunds',
    title: 'Refund & Cancellation',
    updatedAt: 'December 2026',
    sections: [
      {
        heading: '1. Order Cancellation',
        body: 'You can cancel an order directly from the Orders screen before it is marked delivered. If a shop misses the 3-minute confirmation window, the order auto-cancels immediately.',
      },
      {
        heading: '2. Refund Timelines',
        body: 'If you paid online via UPI for an order that gets cancelled or rejected, the refund is processed back to your payment source within 24 hours. For Cash on Delivery orders, nothing is charged.',
      },
      {
        heading: '3. Missing, Damaged, or Spoiled Items',
        body: 'Inspect fresh produce, dairy, and sealed items at handover. If an item is missing or damaged, please contact the shop immediately using the Call Shop button inside your order details for a replacement or refund.',
      },
      {
        heading: '4. Milk Subscriptions',
        body: 'Daily morning or evening milk plans can be paused or resumed anytime from your Orders screen. Unfulfilled days during a pause are adjusted accordingly.',
      },
    ],
  },
  {
    id: 'delivery',
    title: 'Shipping & Delivery',
    updatedAt: 'December 2026',
    sections: [
      {
        heading: '1. Delivery Area',
        body: 'Deliveries are fulfilled exclusively within Kollur Double Bedroom (2BHK) Township across Complex 1, Complex 2, and Complex 3.',
      },
      {
        heading: '2. Estimated Arrival Time',
        body: 'Arrival times shown on your order card and progress bar are real-time estimates based on preparation time and local rider distance. Weather, lift waits, or busy hours may cause slight variations.',
      },
      {
        heading: '3. Delivery Fees',
        body: 'Standard local delivery fees are ₹30 (1–3 items), ₹40 (4–6 items), and ₹50 (7+ items) for orders under ₹299. Orders of ₹299 or above qualify for free doorstep delivery with zero cross-complex surcharge.',
      },
      {
        heading: '4. Failed Delivery Attempts',
        body: 'If no one answers the door or phone after arrival, the rider will hold the order briefly and coordinate via the shop before returning perishable goods.',
      },
    ],
  },
  {
    id: 'grievance',
    title: 'Contact & Grievance',
    updatedAt: 'December 2026',
    sections: [
      {
        heading: '1. Order Help',
        body: 'For urgent help with an active basket, tap Call Shop inside your order details to speak directly with the fulfilling local shop.',
      },
      {
        heading: '2. Grievance Redressal',
        body: 'In accordance with applicable Indian e-commerce consumer rules, any unresolved complaint, refund concern, or privacy request can be raised through the Kollur Kart support desk at the township market office.',
      },
      {
        heading: '3. Response Window',
        body: 'We acknowledge support requests within 24 hours and aim to resolve billing or delivery grievances within 3–5 business days.',
      },
      {
        heading: '4. Service Location',
        body: 'Kollur Kart · Kollur Double Bedroom (2BHK) Township, Hyderabad, Telangana 502300, India.',
      },
    ],
  },
];
