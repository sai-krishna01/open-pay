import { useState } from 'react';
import { Check, CheckCircle2, Copy, KeyRound, Play, RefreshCw, Send, ShieldCheck, XCircle } from 'lucide-react';
import { merchantApiFetch, type LiveServerSessionSummary } from '../lib/consoleApi';
import { validateWebhookUrlSafe } from '../lib/securityEngine';
import type { Currency, MerchantConfig, PaymentMethod, WebhookDelivery } from '../types/gateway';
import { formatShortDate, methodLabel } from './StatusText';

interface DevelopersBrandingViewProps {
  config: MerchantConfig;
  webhooks: WebhookDelivery[];
  onSaveConfig: (next: MerchantConfig) => Promise<void>;
  onRecordWebhook: (delivery: WebhookDelivery) => Promise<void>;
}

const ALL_METHODS: PaymentMethod[] = ['CARD', 'UPI', 'NETBANKING', 'WALLET', 'COD'];
const ACCENT_PRESETS = ['#1D4ED8', '#0F172A', '#047857', '#B45309', '#4338CA'];

export function DevelopersBrandingView({
  config,
  webhooks,
  onSaveConfig,
  onRecordWebhook,
}: DevelopersBrandingViewProps) {
  const [brandName, setBrandName] = useState(config.brandName);
  const [supportEmail, setSupportEmail] = useState(config.supportEmail);
  const [accentColor, setAccentColor] = useState(config.accentColor);
  const [currency, setCurrency] = useState<Currency>(config.currency);
  const [upiVpa, setUpiVpa] = useState(config.upiVpa);
  const [webhookUrl, setWebhookUrl] = useState(config.webhookUrl);
  const [enabledMethods, setEnabledMethods] = useState<PaymentMethod[]>(config.enabledMethods);

  const [saveMessage, setSaveMessage] = useState('');
  const [saveError, setSaveError] = useState('');
  const [saving, setSaving] = useState(false);

  // API key rotation
  const [rotatedSecret, setRotatedSecret] = useState('');
  const [copiedKey, setCopiedKey] = useState('');

  // Webhook testing & HMAC verification
  const [testingWebhook, setTestingWebhook] = useState(false);
  const [verifyPayload, setVerifyPayload] = useState('');
  const [verifyTimestamp, setVerifyTimestamp] = useState('');
  const [verifySignature, setVerifySignature] = useState('');
  const [verifyResult, setVerifyResult] = useState<'IDLE' | 'VALID' | 'INVALID'>('IDLE');

  // Integration snippet tab & live embedded SDK test
  const [snippetTab, setSnippetTab] = useState<'embed' | 'api' | 'webhook' | 'bridge'>('embed');
  const [launchingEmbed, setLaunchingEmbed] = useState(false);
  const [embedStatus, setEmbedStatus] = useState('');

  function toggleMethod(method: PaymentMethod) {
    setEnabledMethods((prev) => {
      if (prev.includes(method)) {
        if (prev.length === 1) return prev; // Keep at least 1 active rail
        return prev.filter((m) => m !== method);
      }
      return [...prev, method];
    });
  }

  async function handleSaveSettings(e: React.FormEvent) {
    e.preventDefault();
    setSaveError('');
    setSaveMessage('');

    const urlCheck = validateWebhookUrlSafe(webhookUrl);
    if (!urlCheck.valid) {
      setSaveError(urlCheck.reason || 'Invalid webhook URL.');
      return;
    }

    if (!/^#[0-9a-fA-F]{6}$/.test(accentColor)) {
      setSaveError('Accent color must be a valid 6-digit hex code (e.g. #1D4ED8).');
      return;
    }

    setSaving(true);
    try {
      await onSaveConfig({
        ...config,
        brandName: brandName.trim() || 'AegisPay Commerce',
        supportEmail: supportEmail.trim() || 'payments@aegispay.example',
        accentColor,
        currency,
        upiVpa: upiVpa.trim() || 'merchant@upi',
        webhookUrl: webhookUrl.trim(),
        enabledMethods,
        updatedAt: new Date().toISOString(),
      });
      setSaveMessage('White-label branding, rails, and webhook endpoint saved.');
    } finally {
      setSaving(false);
    }
  }

  async function handleRotateKeys() {
    const res = await fetch('/api/gateway/keys/rotate', { method: 'POST' });
    if (!res.ok) return;
    const data = (await res.json()) as {
      publishableKey: string;
      secretKey: string;
      secretKeyHint: string;
    };
    setRotatedSecret(data.secretKey);
    await onSaveConfig({
      ...config,
      publishableKey: data.publishableKey,
      secretKeyHint: data.secretKeyHint,
      updatedAt: new Date().toISOString(),
    });
  }

  async function handleSendTestWebhook() {
    setSaveError('');
    const check = validateWebhookUrlSafe(webhookUrl);
    if (!check.valid) {
      setSaveError(check.reason || 'Webhook endpoint blocked by SSRF policy.');
      return;
    }

    setTestingWebhook(true);
    try {
      const res = await fetch('/api/gateway/webhooks/sign', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          endpoint: webhookUrl || 'https://webhooks.aegispay.example/v1/events',
          event: 'payment.captured',
          payload: {
            orderId: 'ORD_TEST_HOOK',
            amount: 4999,
            currency,
            method: 'CARD',
            brand: brandName,
          },
        }),
      });
      const json = (await res.json()) as {
        error?: string;
        deliveryId?: string;
        timestamp?: number;
        signature?: string;
        payload?: string;
        httpCode?: number;
      };
      if (!res.ok || !json.signature || !json.payload || !json.deliveryId) {
        setSaveError(json.error || 'Could not sign webhook.');
        return;
      }

      setVerifyPayload(json.payload);
      setVerifyTimestamp(String(json.timestamp));
      setVerifySignature(json.signature);
      setVerifyResult('IDLE');

      await onRecordWebhook({
        id: json.deliveryId,
        ownerId: config.ownerId,
        transactionId: 'tx_test_webhook',
        event: 'payment.captured',
        endpoint: webhookUrl || 'https://webhooks.aegispay.example/v1/events',
        signature: json.signature,
        status: 'SIMULATED',
        httpCode: json.httpCode || 200,
        payloadSummary: json.payload.slice(0, 950),
        createdAt: new Date().toISOString(),
      });
    } finally {
      setTestingWebhook(false);
    }
  }

  async function handleVerifySignature(e: React.FormEvent) {
    e.preventDefault();
    const res = await fetch('/api/gateway/webhooks/verify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        payload: verifyPayload,
        timestamp: Number(verifyTimestamp),
        signature: verifySignature,
      }),
    });
    const json = (await res.json()) as { valid?: boolean };
    setVerifyResult(json.valid ? 'VALID' : 'INVALID');
  }

  function copyText(text: string, id: string) {
    void navigator.clipboard.writeText(text);
    setCopiedKey(id);
    window.setTimeout(() => setCopiedKey(''), 1800);
  }

  const liveOrigin =
    typeof window !== 'undefined' && window.location.origin
      ? window.location.origin
      : 'https://your-gateway-host';

  async function handleTestEmbeddedWidget() {
    setLaunchingEmbed(true);
    setEmbedStatus('');
    try {
      // 1. Create a real server checkout session via Open-Source API v1
      const res = await merchantApiFetch('/api/v1/sessions', {
        method: 'POST',
        body: JSON.stringify({
          amount: 499,
          currency,
          description: `${brandName} SDK Widget Test`,
          merchantName: brandName,
          merchantSupportEmail: supportEmail,
          accentColor,
          merchantVpa: upiVpa || config.upiVpa,
          payoutAccountName: config.payoutAccountName,
          payoutBankName: config.payoutBankName,
          payoutAccountNumber: config.payoutAccountNumber,
          payoutIfscOrSwift: config.payoutIfscOrSwift,
          webhookUrl,
        }),
      });
      const session = (await res.json()) as LiveServerSessionSummary & { error?: string };
      if (!res.ok || !session.id) {
        setEmbedStatus(session.error || 'Could not initialize SDK test session.');
        return;
      }

      // 2. Dynamically load the real /sdk/aegispay.js script if not loaded yet
      await new Promise<void>((resolve, reject) => {
        const win = window as unknown as {
          AegisPay?: {
            openCheckout: (opts: {
              sessionId: string;
              onSuccess?: (receipt: { orderId?: string; utr?: string }) => void;
              onClose?: () => void;
            }) => void;
          };
        };
        if (win.AegisPay) {
          resolve();
          return;
        }
        const script = document.createElement('script');
        script.src = '/sdk/aegispay.js';
        script.async = true;
        script.onload = () => resolve();
        script.onerror = () => reject(new Error('Failed to load /sdk/aegispay.js'));
        document.head.appendChild(script);
      });

      const win = window as unknown as {
        AegisPay?: {
          openCheckout: (opts: {
            sessionId: string;
            onSuccess?: (receipt: { orderId?: string; utr?: string }) => void;
            onClose?: () => void;
          }) => void;
        };
      };
      win.AegisPay?.openCheckout({
        sessionId: session.id,
        onSuccess: (receipt) => {
          setEmbedStatus(
            `SDK onSuccess callback fired! Order ${receipt.orderId || session.orderId} confirmed (UTR: ${receipt.utr || 'verified'}).`
          );
        },
        onClose: () => {
          setEmbedStatus((prev) => prev || `Embedded checkout closed for session ${session.id}.`);
        },
      });
    } catch {
      setEmbedStatus('Could not load embedded checkout script.');
    } finally {
      setLaunchingEmbed(false);
    }
  }

  const codeSnippets: Record<'embed' | 'api' | 'webhook' | 'bridge', string> = {
    embed: `<!-- Drop into any website, React/Next.js app, WordPress, or mobile WebView (MIT Open Source) -->
<div id="pay-button"></div>
<script src="${liveOrigin}/sdk/aegispay.js"></script>
<script>
  AegisPay.renderPayButton('#pay-button', {
    label: 'Pay ₹1,499 with ${brandName}',
    accentColor: '${accentColor}',
    // Call your backend endpoint which calls POST ${liveOrigin}/api/v1/sessions
    getSessionId: async () => {
      const res = await fetch('/api/create-order', { method: 'POST' });
      const data = await res.json();
      return data.sessionId;
    },
    onSuccess: (receipt) => {
      console.log('Real payment verified!', receipt.orderId, receipt.utr);
    }
  });
</script>`,
    api: `# Create a tamper-proof server checkout session from ANY backend (Node, Python, PHP, Go)
curl -X POST ${liveOrigin}/api/v1/sessions \\
  -H "Authorization: Bearer YOUR_GATEWAY_API_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{
    "orderId": "ORD_1001",
    "amount": 1499,
    "currency": "${currency}",
    "description": "Pro Subscription",
    "merchantName": "${brandName}",
    "merchantVpa": "${upiVpa || config.upiVpa}",
    "webhookUrl": "${webhookUrl || 'https://api.yourwebsite.com/webhooks/aegispay'}",
    "returnUrl": "https://yourwebsite.com/thank-you"
  }'

# Poll live verification status from any app or server:
curl ${liveOrigin}/api/v1/sessions/cs_YOUR_SESSION_ID`,
    webhook: `import crypto from 'node:crypto';

// Verify real outbound HMAC-SHA256 payment.confirmed webhooks on your backend
export function verifyAegisWebhook(rawBody, timestamp, headerSig, secret) {
  const expected = 'sha256=' + crypto
    .createHmac('sha256', secret)
    .update(\`\${timestamp}.\${rawBody}\`)
    .digest('hex');
  return crypto.timingSafeEqual(Buffer.from(headerSig), Buffer.from(expected));
}`,
    bridge: `# Forward real Bank Credit SMS / Email alerts (Android SMS Forwarder / Tasker / MacroDroid)
curl -X POST ${liveOrigin}/api/v1/bank-alerts/ingest \\
  -H "X-AegisPay-Bridge-Secret: YOUR_BANK_BRIDGE_SECRET" \\
  -H "Content-Type: application/json" \\
  -d '{
    "rawText": "Rs. 1,499.00 credited to a/c XX2041 via UPI Ref No 434298765432"
  }'`,
  };

  return (
    <div className="space-y-8">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-slate-900 text-balance">
          Developers & Branding
        </h1>
        <p className="mt-1 text-sm text-slate-600">
          Customize white-label checkout branding, toggle payment rails, rotate API credentials, and verify HMAC-SHA256 webhooks.
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* White-Label Branding & Payment Rails */}
        <form
          onSubmit={handleSaveSettings}
          className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-6 space-y-5"
        >
          <div className="pb-3 border-b border-slate-100">
            <h2 className="text-base font-semibold text-slate-900">
              White-Label Branding & Payment Rails
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Immediately updates your Hosted Checkout Portal appearance and active payment options.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="brand-name-input" className="block text-xs font-medium text-slate-700 mb-1.5">
                Merchant Brand Name
              </label>
              <input
                id="brand-name-input"
                type="text"
                maxLength={80}
                value={brandName}
                onChange={(e) => setBrandName(e.target.value)}
                className="w-full h-9 px-3 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>

            <div>
              <label htmlFor="support-email-input" className="block text-xs font-medium text-slate-700 mb-1.5">
                Support Email
              </label>
              <input
                id="support-email-input"
                type="email"
                value={supportEmail}
                onChange={(e) => setSupportEmail(e.target.value)}
                className="w-full h-9 px-3 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>

            <div>
              <label htmlFor="upi-vpa-input" className="block text-xs font-medium text-slate-700 mb-1.5">
                Merchant UPI VPA Handle
              </label>
              <input
                id="upi-vpa-input"
                type="text"
                value={upiVpa}
                onChange={(e) => setUpiVpa(e.target.value)}
                className="w-full h-9 px-3 text-xs font-mono border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>

            <div>
              <label htmlFor="default-currency-select" className="block text-xs font-medium text-slate-700 mb-1.5">
                Default Settlement Currency
              </label>
              <select
                id="default-currency-select"
                value={currency}
                onChange={(e) => setCurrency(e.target.value as Currency)}
                className="w-full h-9 px-3 text-xs bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
              >
                <option value="INR">INR (Indian Rupee)</option>
                <option value="USD">USD (US Dollar)</option>
                <option value="EUR">EUR (Euro)</option>
              </select>
            </div>
          </div>

          {/* Accent Color */}
          <div className="space-y-2">
            <label htmlFor="accent-hex-input" className="block text-xs font-medium text-slate-700">
              Checkout Accent Color
            </label>
            <div className="flex flex-wrap items-center gap-3">
              <input
                id="accent-hex-input"
                type="text"
                maxLength={7}
                value={accentColor}
                onChange={(e) => setAccentColor(e.target.value)}
                className="w-28 h-9 px-3 text-xs font-mono border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
              <div className="flex items-center gap-2">
                {ACCENT_PRESETS.map((hex) => (
                  <button
                    key={hex}
                    type="button"
                    aria-label={`Select accent color ${hex}`}
                    onClick={() => setAccentColor(hex)}
                    className={`w-7 h-7 rounded-md border ${
                      accentColor.toLowerCase() === hex.toLowerCase()
                        ? 'ring-2 ring-offset-1 ring-slate-900 border-white'
                        : 'border-slate-200'
                    }`}
                    style={{ backgroundColor: hex }}
                  />
                ))}
              </div>
            </div>
          </div>

          {/* Enabled Payment Rails */}
          <fieldset className="space-y-2">
            <legend className="text-xs font-medium text-slate-700">Enabled Payment Methods</legend>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 pt-1">
              {ALL_METHODS.map((method) => {
                const active = enabledMethods.includes(method);
                return (
                  <label
                    key={method}
                    className={`flex items-center gap-2 px-3 py-2 border rounded-lg cursor-pointer text-xs font-medium transition-colors ${
                      active
                        ? 'border-blue-600 bg-blue-50/40 text-slate-900'
                        : 'border-slate-200 text-slate-500 hover:bg-slate-50'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={active}
                      onChange={() => toggleMethod(method)}
                      className="accent-blue-700"
                    />
                    <span>{methodLabel(method)}</span>
                  </label>
                );
              })}
            </div>
          </fieldset>

          {/* Webhook Endpoint */}
          <div>
            <label htmlFor="webhook-url-input" className="block text-xs font-medium text-slate-700 mb-1.5">
              Webhook Callback URL (HTTPS public endpoint, SSRF protected)
            </label>
            <input
              id="webhook-url-input"
              type="url"
              value={webhookUrl}
              onChange={(e) => setWebhookUrl(e.target.value)}
              placeholder="https://api.yourstore.com/webhooks/aegispay"
              className="w-full h-9 px-3 text-xs font-mono border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
          </div>

          {saveError && (
            <p role="alert" className="text-xs font-medium text-red-700">
              {saveError}
            </p>
          )}

          <div className="pt-3 border-t border-slate-100 flex items-center justify-between gap-4">
            <span className="text-xs font-medium text-emerald-700">{saveMessage}</span>
            <button
              type="submit"
              disabled={saving}
              className="px-4 py-2 text-xs font-medium text-white bg-blue-700 rounded-lg hover:bg-blue-800 disabled:opacity-50 whitespace-nowrap"
            >
              {saving ? 'Saving...' : 'Save Configuration'}
            </button>
          </div>
        </form>

        {/* Right Column: API Keys & HMAC Signature Verifier */}
        <div className="lg:col-span-5 space-y-6">
          {/* API Keys */}
          <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <div className="flex items-center gap-2">
                <KeyRound className="w-4 h-4 text-slate-700" aria-hidden="true" />
                <h2 className="text-base font-semibold text-slate-900">API Credentials</h2>
              </div>
              <button
                type="button"
                onClick={() => void handleRotateKeys()}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-blue-700 hover:text-blue-800 whitespace-nowrap"
              >
                <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                Rotate Keys
              </button>
            </div>

            <div className="space-y-3">
              <div>
                <p className="text-xs font-medium text-slate-500">Publishable Key</p>
                <div className="mt-1 flex items-center gap-2">
                  <code className="flex-1 text-xs font-mono text-slate-900 bg-slate-50 border border-slate-200 rounded-md px-2.5 py-1.5 truncate">
                    {config.publishableKey}
                  </code>
                  <button
                    type="button"
                    onClick={() => copyText(config.publishableKey, 'pub')}
                    aria-label="Copy publishable key"
                    className="p-2 border border-slate-200 rounded-md hover:bg-slate-50"
                  >
                    {copiedKey === 'pub' ? (
                      <Check className="w-3.5 h-3.5 text-emerald-600" />
                    ) : (
                      <Copy className="w-3.5 h-3.5 text-slate-600" />
                    )}
                  </button>
                </div>
              </div>

              <div>
                <p className="text-xs font-medium text-slate-500">Secret Key (Stored Hashed)</p>
                <div className="mt-1 flex items-center gap-2">
                  <code className="flex-1 text-xs font-mono text-slate-900 bg-slate-50 border border-slate-200 rounded-md px-2.5 py-1.5 truncate">
                    {rotatedSecret || config.secretKeyHint}
                  </code>
                  {rotatedSecret && (
                    <button
                      type="button"
                      onClick={() => copyText(rotatedSecret, 'sec')}
                      aria-label="Copy newly rotated secret key"
                      className="p-2 border border-slate-200 rounded-md hover:bg-slate-50"
                    >
                      {copiedKey === 'sec' ? (
                        <Check className="w-3.5 h-3.5 text-emerald-600" />
                      ) : (
                        <Copy className="w-3.5 h-3.5 text-slate-600" />
                      )}
                    </button>
                  )}
                </div>
                {rotatedSecret && (
                  <p className="mt-1.5 text-xs text-amber-700">
                    Copy this secret now. Only the masked hint is stored after refresh.
                  </p>
                )}
              </div>
            </div>
          </section>

          {/* HMAC-SHA256 Webhook Tester & Verifier */}
          <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
            <div className="flex items-center justify-between gap-2 pb-3 border-b border-slate-100">
              <div className="flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-slate-700" aria-hidden="true" />
                <h2 className="text-base font-semibold text-slate-900">HMAC-SHA256 Verifier</h2>
              </div>
              <button
                type="button"
                disabled={testingWebhook}
                onClick={() => void handleSendTestWebhook()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap"
              >
                <Send className="w-3 h-3" aria-hidden="true" />
                {testingWebhook ? 'Signing...' : 'Sign Test Event'}
              </button>
            </div>

            <form onSubmit={handleVerifySignature} className="space-y-3">
              <div>
                <label htmlFor="verify-ts" className="block text-xs font-medium text-slate-700 mb-1">
                  X-AegisPay-Timestamp
                </label>
                <input
                  id="verify-ts"
                  type="text"
                  value={verifyTimestamp}
                  onChange={(e) => setVerifyTimestamp(e.target.value)}
                  placeholder="Click 'Sign Test Event' to populate"
                  className="w-full h-9 px-3 text-xs font-mono border border-slate-200 rounded-lg"
                />
              </div>

              <div>
                <label htmlFor="verify-sig" className="block text-xs font-medium text-slate-700 mb-1">
                  X-AegisPay-Signature
                </label>
                <input
                  id="verify-sig"
                  type="text"
                  value={verifySignature}
                  onChange={(e) => setVerifySignature(e.target.value)}
                  placeholder="sha256=..."
                  className="w-full h-9 px-3 text-xs font-mono border border-slate-200 rounded-lg"
                />
              </div>

              <div>
                <label htmlFor="verify-payload" className="block text-xs font-medium text-slate-700 mb-1">
                  Raw JSON Payload
                </label>
                <textarea
                  id="verify-payload"
                  rows={3}
                  value={verifyPayload}
                  onChange={(e) => setVerifyPayload(e.target.value)}
                  placeholder='{"event":"payment.captured",...}'
                  className="w-full p-2.5 text-xs font-mono border border-slate-200 rounded-lg"
                />
              </div>

              <div className="flex items-center justify-between gap-3">
                <div className="text-xs font-medium">
                  {verifyResult === 'VALID' && (
                    <span className="inline-flex items-center gap-1.5 text-emerald-700">
                      <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                      Timing-safe HMAC signature verified
                    </span>
                  )}
                  {verifyResult === 'INVALID' && (
                    <span className="inline-flex items-center gap-1.5 text-red-700">
                      <XCircle className="w-3.5 h-3.5" aria-hidden="true" />
                      Signature mismatch or tampered payload
                    </span>
                  )}
                </div>

                <button
                  type="submit"
                  disabled={!verifyPayload || !verifySignature}
                  className="px-3.5 py-2 text-xs font-medium text-slate-800 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap"
                >
                  Verify Signature
                </button>
              </div>
            </form>
          </section>
        </div>
      </div>

      {/* Open-Source SDK & Universal Website Integration */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Open-Source Website SDK &amp; REST API (MIT License)
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Drop <code className="font-mono text-slate-700">/sdk/aegispay.js</code> into any website or app, or self-host this gateway on your own server.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={launchingEmbed}
              onClick={() => void handleTestEmbeddedWidget()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-blue-700 rounded-lg hover:bg-blue-800 disabled:opacity-50 whitespace-nowrap"
            >
              <Play className="w-3 h-3" aria-hidden="true" />
              {launchingEmbed ? 'Opening Widget...' : 'Test Embedded Checkout Modal'}
            </button>
            <div className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
              {(
                [
                  { id: 'embed', label: 'Website SDK' },
                  { id: 'api', label: 'REST API v1' },
                  { id: 'webhook', label: 'HMAC Webhook' },
                  { id: 'bridge', label: 'Bank SMS Bridge' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setSnippetTab(tab.id)}
                  className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                    snippetTab === tab.id ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={() => copyText(codeSnippets[snippetTab], 'snippet')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50"
            >
              {copiedKey === 'snippet' ? (
                <Check className="w-3.5 h-3.5 text-emerald-600" />
              ) : (
                <Copy className="w-3.5 h-3.5" />
              )}
              Copy
            </button>
          </div>
        </div>
        {embedStatus && (
          <div className="px-6 py-2.5 bg-emerald-50 border-b border-emerald-200 text-xs font-medium text-emerald-800">
            {embedStatus}
          </div>
        )}
        <pre className="p-5 bg-slate-950 text-slate-100 text-xs font-mono overflow-x-auto leading-relaxed">
          <code>{codeSnippets[snippetTab]}</code>
        </pre>
      </section>

      {/* Signed Webhook Outbox Log */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200">
          <h2 className="text-base font-semibold text-slate-900">Signed Webhook Delivery Outbox</h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Immutable audit log of HMAC-SHA256 signed gateway event deliveries.
          </p>
        </div>

        {webhooks.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-500">
            No webhook deliveries logged yet. Complete a checkout or sign a test event above.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-medium text-slate-500">
                  <th className="py-3 pl-6 pr-4">Delivery & Event</th>
                  <th className="py-3 px-4">Endpoint</th>
                  <th className="py-3 px-4">HMAC Signature</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 pl-4 pr-6 text-right">Time</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {webhooks.map((wh) => (
                  <tr key={wh.id} className="hover:bg-slate-50/80">
                    <td className="py-3 pl-6 pr-4 font-mono">
                      <div className="font-medium text-slate-900">{wh.event}</div>
                      <div className="text-slate-500">{wh.id}</div>
                    </td>
                    <td className="py-3 px-4 font-mono text-slate-600 truncate max-w-[220px]">
                      {wh.endpoint || 'No endpoint'}
                    </td>
                    <td className="py-3 px-4 font-mono text-slate-600">
                      {wh.signature.slice(0, 26)}...
                    </td>
                    <td className="py-3 px-4 font-mono text-emerald-700">
                      {wh.status} · HTTP {wh.httpCode}
                    </td>
                    <td className="py-3 pl-4 pr-6 text-right text-slate-500 tabular-nums whitespace-nowrap">
                      {formatShortDate(wh.createdAt)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
