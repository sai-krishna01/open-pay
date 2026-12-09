# AegisPay — Open-Source Multi-Rail Payment Gateway (MIT)

Self-hostable, zero-fee payment gateway for **Direct UPI QR**, **Direct Bank Transfer (IMPS/NEFT/Wire)**, **Real Bank Credit SMS/Email Auto-Verification**, **HMAC-SHA256 Webhooks**, **Fraud & Risk Shield**, and an embeddable **Drop-In Website Checkout SDK** (`/sdk/aegispay.js`).

## Why AegisPay?
- **0% Gateway Fees on Direct UPI & Bank Transfers**: Payments settle directly into your own bank account.
- **Real Payment Verification & Automatic Confirmation**:
  - **Tamper-proof server sessions** lock the exact amount, currency, and destination VPA on the server.
  - **Anti-replay UTR locking** prevents any customer from reusing a past 12-digit UTR on a new order.
  - **2-Way Bank Alert Auto-Matching**: Forward real bank credit SMS/email alerts (via Android SMS Forwarder, Tasker, MacroDroid, or Gmail Apps Script) to `POST /api/v1/bank-alerts/ingest`. When both the **12-digit UTR** and **exact amount** match a checkout session, the order is automatically marked `CONFIRMED` and your backend receives a signed `payment.confirmed` webhook.
  - **1-Click Manual Confirmation**: Prefer manual review? Confirm or reject pending payments from the Merchant Console and the customer's checkout page updates automatically in real time.
- **Drop-In Website & App Integration**: Embed a secure checkout modal in any HTML site, React/Next.js app, WordPress store, or mobile WebView using `/sdk/aegispay.js` or the public REST API v1.
- **Built-In Security Controls**: Luhn + BIN fraud rules, device fingerprinting & blocklists, 3-D Secure OTP challenge flow, PCI-safe server-side card tokenization, SSRF-protected outbound webhooks, and timing-safe HMAC-SHA256 signatures.

---

## Quickstart (Self-Host Anywhere)

```bash
npm install
cp .env.example .env
# Set GATEWAY_API_KEY, GATEWAY_WEBHOOK_SECRET, and BANK_BRIDGE_SECRET in .env
npm run build
npm start
```

The server listens on `http://localhost:3000`.

---

## Integrate Into Any Website or App

### 1. Create a Verified Payment Session from Your Backend
```bash
curl -X POST https://your-gateway-host/api/v1/sessions \
  -H "Authorization: Bearer $GATEWAY_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{
    "orderId": "ORD_1001",
    "amount": 1499,
    "currency": "INR",
    "description": "Pro Plan Subscription",
    "merchantName": "Your Store",
    "merchantVpa": "yourname@okhdfcbank",
    "payoutAccountName": "Your Business Pvt Ltd",
    "payoutBankName": "HDFC Bank",
    "payoutAccountNumber": "50200048192041",
    "payoutIfscOrSwift": "HDFC0000240",
    "webhookUrl": "https://api.yourstore.com/webhooks/aegispay",
    "returnUrl": "https://yourstore.com/thank-you"
  }'
```

Response includes `id` (`cs_...`), `checkoutUrl`, `upiUri`, and `upiQrDataUrl`.

### 2. Embed the Checkout Modal on Your Website
```html
<div id="aegis-pay-btn"></div>
<script src="https://your-gateway-host/sdk/aegispay.js"></script>
<script>
  AegisPay.renderPayButton('#aegis-pay-btn', {
    label: 'Pay ₹1,499',
    getSessionId: async () => {
      const res = await fetch('/api/create-order', { method: 'POST' });
      const { sessionId } = await res.json();
      return sessionId;
    },
    onSuccess: (receipt) => {
      console.log('Payment confirmed!', receipt.orderId, receipt.utr);
    }
  });
</script>
```

### 3. Automate Real Bank Verification (Bank SMS / Email Bridge)
Configure any Android SMS Forwarder / Tasker / MacroDroid rule or Gmail Apps Script to forward incoming bank credit alerts to:

```bash
curl -X POST https://your-gateway-host/api/v1/bank-alerts/ingest \
  -H "X-AegisPay-Bridge-Secret: $BANK_BRIDGE_SECRET" \
  -H "Content-Type: application/json" \
  -d '{
    "rawText": "Rs. 1,499.00 credited to a/c XX2041 via UPI Ref No 434298765432"
  }'
```

### 4. Verify Signed Outbound Webhooks (`payment.confirmed`)
Every confirmation sends `X-AegisPay-Signature: sha256=<hex>` and `X-AegisPay-Timestamp: <unix_sec>`:

```js
import crypto from 'node:crypto';

export function verifyAegisWebhook(rawBody, timestamp, headerSig, secret) {
  const expected =
    'sha256=' +
    crypto.createHmac('sha256', secret).update(`${timestamp}.${rawBody}`).digest('hex');
  return crypto.timingSafeEqual(Buffer.from(headerSig), Buffer.from(expected));
}
```

## License
Released under the [MIT License](./LICENSE).
