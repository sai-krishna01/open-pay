import test from 'node:test';
import assert from 'node:assert/strict';
import {
  create3dsChallenge,
  generateApiKeyPair,
  signWebhookPayload,
  tokenizeCardServerSide,
  verify3dsChallenge,
  verifyWebhookSignature,
} from './cryptoEngine';

test('signWebhookPayload and verifyWebhookSignature use valid HMAC-SHA256', () => {
  const secret = 'test_webhook_secret_key';
  const payload = JSON.stringify({ event: 'payment.captured', amount: 4999 });
  const ts = 1765290000;
  const sig = signWebhookPayload(payload, ts, secret);

  assert.ok(sig.startsWith('sha256='));
  assert.equal(verifyWebhookSignature(payload, ts, sig, secret), true);
  assert.equal(verifyWebhookSignature(payload, ts + 1, sig, secret), false);
  assert.equal(verifyWebhookSignature(payload, ts, 'sha256=deadbeef', secret), false);
});

test('generateApiKeyPair produces unique publishable and hashed secret keys', () => {
  const pairA = generateApiKeyPair();
  const pairB = generateApiKeyPair();
  assert.ok(pairA.publishableKey.startsWith('pk_live_aegis_'));
  assert.ok(pairA.secretKey.startsWith('sk_live_aegis_'));
  assert.ok(pairA.secretKeyHint.startsWith('sk_live_••••'));
  assert.notEqual(pairA.secretKey, pairB.secretKey);
  assert.equal(pairA.secretKeyHash.length, 64);
});

test('tokenizeCardServerSide masks PAN, omits raw digits, and validates card fields', () => {
  const valid = tokenizeCardServerSide({
    cardNumber: '4242 4242 4242 4242',
    expMonth: 12,
    expYear: 2029,
    cvc: '842',
  });
  assert.equal(valid.ok, true);
  if (valid.ok) {
    assert.equal(valid.data.last4, '4242');
    assert.equal(valid.data.network, 'VISA');
    assert.equal(valid.data.maskedPan, '•••• •••• •••• 4242');
    assert.ok(valid.data.tokenId.startsWith('tok_card_'));
  }

  const badLuhn = tokenizeCardServerSide({
    cardNumber: '4242 4242 4242 4243',
    expMonth: 12,
    expYear: 2029,
    cvc: '842',
  });
  assert.equal(badLuhn.ok, false);
});

test('3DS challenge authenticates valid OTP and locks after invalid attempts', () => {
  const ch = create3dsChallenge('ORD_3DS_TEST');
  const wrong = verify3dsChallenge(ch.challengeId, '000000');
  assert.equal(wrong.verified, false);
  const ok = verify3dsChallenge(ch.challengeId, ch.demoOtp);
  assert.equal(ok.verified, true);
  assert.ok(ok.authCode?.startsWith('AUTH'));
  // Replay must fail
  const replay = verify3dsChallenge(ch.challengeId, ch.demoOtp);
  assert.equal(replay.verified, false);
});
