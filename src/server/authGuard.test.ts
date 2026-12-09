import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildConsoleBootstrapPayload,
  evaluateMerchantAuthorization,
  isSameOriginBrowserRequest,
} from './authGuard';

test('console bootstrap payload never exposes tokens, API keys, or secret strings', () => {
  const payload = buildConsoleBootstrapPayload({
    envApiKey: 'dummy-merchant-bearer-value-2026',
    envBridgeSecret: 'dummy-bridge-header-value-2026',
    envWebhookSecret: 'dummy-hmac-signing-value-16chars',
    gatewayOrigin: 'https://pay.example.com',
  });

  const serialized = JSON.stringify(payload);
  assert.equal(payload.apiKeyConfigured, true);
  assert.equal(payload.bridgeSecretConfigured, true);
  assert.equal(payload.webhookSecretConfigured, true);
  assert.equal(payload.zeroKeyCheckoutEnabled, true);
  assert.equal('consoleToken' in (payload as unknown as Record<string, unknown>), false);
  assert.equal(serialized.includes('dummy-merchant-bearer'), false);
  assert.equal(serialized.includes('dummy-bridge-header'), false);
  assert.equal(serialized.includes('dummy-hmac-signing'), false);
});

test('when GATEWAY_API_KEY is configured, same-origin headers alone cannot bypass auth', () => {
  const cfg = {
    envApiKey: 'prod_secret_api_key_xyz',
    envBridgeSecret: 'prod_bridge_secret_xyz',
    allowBridgeSecret: false,
  };

  // Same-origin header without Bearer token must be rejected in production
  assert.equal(
    evaluateMerchantAuthorization(
      {
        host: 'pay.example.com',
        origin: 'https://pay.example.com',
        'x-requested-with': 'AegisPayConsole',
        'sec-fetch-site': 'same-origin',
      },
      cfg
    ),
    false
  );

  // Wrong Bearer token must be rejected
  assert.equal(
    evaluateMerchantAuthorization(
      {
        host: 'pay.example.com',
        authorization: 'Bearer wrong_key',
      },
      cfg
    ),
    false
  );

  // Exact Bearer token succeeds
  assert.equal(
    evaluateMerchantAuthorization(
      {
        host: 'pay.example.com',
        authorization: 'Bearer prod_secret_api_key_xyz',
      },
      cfg
    ),
    true
  );

  // Bridge secret only works when allowBridgeSecret is true
  assert.equal(
    evaluateMerchantAuthorization(
      {
        host: 'pay.example.com',
        'x-aegispay-bridge-secret': 'prod_bridge_secret_xyz',
      },
      cfg
    ),
    false
  );
  assert.equal(
    evaluateMerchantAuthorization(
      {
        host: 'pay.example.com',
        'x-aegispay-bridge-secret': 'prod_bridge_secret_xyz',
      },
      { ...cfg, allowBridgeSecret: true }
    ),
    true
  );
});

test('in local preview (no GATEWAY_API_KEY), blocks cross-origin and missing-header calls while allowing same-origin console', () => {
  const cfg = { envApiKey: '', envBridgeSecret: '' };

  assert.equal(
    evaluateMerchantAuthorization(
      {
        host: 'localhost:3000',
        origin: 'https://evil.example.com',
        'x-requested-with': 'AegisPayConsole',
      },
      cfg
    ),
    false
  );

  assert.equal(
    evaluateMerchantAuthorization(
      {
        host: 'localhost:3000',
        origin: 'http://localhost:3000',
      },
      cfg
    ),
    false
  );

  assert.equal(
    evaluateMerchantAuthorization(
      {
        host: 'localhost:3000',
        origin: 'http://localhost:3000',
        'sec-fetch-site': 'cross-site',
        'x-requested-with': 'AegisPayConsole',
      },
      cfg
    ),
    false
  );

  assert.equal(
    evaluateMerchantAuthorization(
      {
        host: 'localhost:3000',
        origin: 'http://localhost:3000',
        'sec-fetch-site': 'same-origin',
        'x-requested-with': 'AegisPayConsole',
      },
      cfg
    ),
    true
  );
});

test('isSameOriginBrowserRequest rejects javascript/invalid origins and mismatched hosts', () => {
  assert.equal(
    isSameOriginBrowserRequest({
      host: 'localhost:3000',
      origin: 'javascript:alert(1)',
    }),
    false
  );
  assert.equal(
    isSameOriginBrowserRequest({
      host: 'localhost:3000',
      referer: 'http://localhost:3000/developers',
      'sec-fetch-site': 'same-origin',
    }),
    true
  );
});
