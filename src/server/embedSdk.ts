/**
 * Generates the drop-in open-source browser SDK served at GET /sdk/aegispay.js.
 * Uses only safe DOM primitives (createElement/textContent) and enforces strict
 * postMessage origin verification against the serving gateway origin.
 */
export function buildEmbedSdkScript(gatewayOrigin: string): string {
  const safeOriginJson = JSON.stringify(gatewayOrigin.replace(/\/+$/, ''));

  return `/* AegisPay Open-Source Checkout SDK v1.0 (MIT License) */
(function (global) {
  'use strict';

  var FALLBACK_ORIGIN = ${safeOriginJson};
  var GATEWAY_ORIGIN = (function () {
    try {
      var scriptEl = document.currentScript;
      if (scriptEl && scriptEl.src) {
        return new URL(scriptEl.src, global.location.href).origin;
      }
    } catch (_) {
      // Fall back to server-provided origin
    }
    return FALLBACK_ORIGIN;
  })();
  var activeOverlay = null;
  var activeListener = null;

  function isValidSessionId(id) {
    return typeof id === 'string' && /^cs_[a-zA-Z0-9_-]{8,48}$/.test(id);
  }

  function closeModal() {
    if (activeListener) {
      global.removeEventListener('message', activeListener);
      activeListener = null;
    }
    if (activeOverlay && activeOverlay.parentNode) {
      activeOverlay.parentNode.removeChild(activeOverlay);
    }
    activeOverlay = null;
  }

  function openCheckout(options) {
    var opts = options || {};
    var sessionId = opts.sessionId;
    if (!isValidSessionId(sessionId)) {
      throw new Error('AegisPay.openCheckout requires a valid sessionId (cs_...).');
    }

    closeModal();

    var overlay = document.createElement('div');
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-modal', 'true');
    overlay.setAttribute('aria-label', 'AegisPay Secure Checkout');
    overlay.style.position = 'fixed';
    overlay.style.inset = '0';
    overlay.style.zIndex = '2147483646';
    overlay.style.backgroundColor = 'rgba(15, 23, 42, 0.55)';
    overlay.style.display = 'flex';
    overlay.style.alignItems = 'center';
    overlay.style.justifyContent = 'center';
    overlay.style.padding = '16px';

    var container = document.createElement('div');
    container.style.position = 'relative';
    container.style.display = 'flex';
    container.style.flexDirection = 'column';
    container.style.width = '100%';
    container.style.maxWidth = '540px';
    container.style.height = 'min(740px, 92vh)';
    container.style.backgroundColor = '#ffffff';
    container.style.borderRadius = '14px';
    container.style.overflow = 'hidden';
    container.style.boxShadow = '0 24px 64px rgba(15, 23, 42, 0.28)';

    var topBar = document.createElement('div');
    topBar.style.display = 'flex';
    topBar.style.alignItems = 'center';
    topBar.style.justifyContent = 'space-between';
    topBar.style.padding = '10px 14px';
    topBar.style.backgroundColor = '#f8fafc';
    topBar.style.borderBottom = '1px solid #e2e8f0';
    topBar.style.flexShrink = '0';

    var brandLabel = document.createElement('span');
    brandLabel.textContent = 'AegisPay Secure Checkout';
    brandLabel.style.fontSize = '12px';
    brandLabel.style.fontWeight = '600';
    brandLabel.style.color = '#334155';
    brandLabel.style.fontFamily = 'system-ui, -apple-system, sans-serif';

    var closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.setAttribute('aria-label', 'Close checkout window');
    closeBtn.textContent = 'Close';
    closeBtn.style.padding = '4px 10px';
    closeBtn.style.fontSize = '12px';
    closeBtn.style.fontWeight = '600';
    closeBtn.style.color = '#0f172a';
    closeBtn.style.backgroundColor = '#ffffff';
    closeBtn.style.border = '1px solid #cbd5e1';
    closeBtn.style.borderRadius = '6px';
    closeBtn.style.cursor = 'pointer';
    closeBtn.addEventListener('click', function () {
      closeModal();
      if (typeof opts.onClose === 'function') opts.onClose();
    });

    topBar.appendChild(brandLabel);
    topBar.appendChild(closeBtn);

    var iframe = document.createElement('iframe');
    iframe.title = 'AegisPay Checkout';
    iframe.src = GATEWAY_ORIGIN + '/?session=' + encodeURIComponent(sessionId) + '&embed=1';
    iframe.style.width = '100%';
    iframe.style.flex = '1';
    iframe.style.border = '0';
    iframe.setAttribute('allow', 'clipboard-write');

    container.appendChild(topBar);
    container.appendChild(iframe);
    overlay.appendChild(container);
    document.body.appendChild(overlay);
    activeOverlay = overlay;

    activeListener = function (event) {
      if (event.origin !== GATEWAY_ORIGIN) return;
      var msg = event.data;
      if (!msg || typeof msg !== 'object') return;
      if (msg.sessionId !== sessionId) return;

      if (msg.type === 'aegispay:confirmed') {
        if (typeof opts.onSuccess === 'function') opts.onSuccess(msg.receipt || msg);
      } else if (msg.type === 'aegispay:rejected') {
        if (typeof opts.onRejected === 'function') opts.onRejected(msg.receipt || msg);
      } else if (msg.type === 'aegispay:closed') {
        closeModal();
        if (typeof opts.onClose === 'function') opts.onClose();
      }
    };
    global.addEventListener('message', activeListener);

    return { close: closeModal };
  }

  function getSessionStatus(sessionId) {
    if (!isValidSessionId(sessionId)) {
      return Promise.reject(new Error('Invalid sessionId'));
    }
    return fetch(GATEWAY_ORIGIN + '/api/v1/sessions/' + encodeURIComponent(sessionId))
      .then(function (res) {
        if (!res.ok) throw new Error('Unable to fetch session status');
        return res.json();
      });
  }

  function renderPayButton(target, options) {
    var el = typeof target === 'string' ? document.querySelector(target) : target;
    if (!el) throw new Error('AegisPay.renderPayButton target element not found.');
    var opts = options || {};

    var btn = document.createElement('button');
    btn.type = 'button';
    btn.textContent = opts.label || 'Pay with AegisPay';
    btn.style.display = 'inline-flex';
    btn.style.alignItems = 'center';
    btn.style.justifyContent = 'center';
    btn.style.padding = '10px 18px';
    btn.style.fontSize = '14px';
    btn.style.fontWeight = '600';
    btn.style.color = '#ffffff';
    btn.style.backgroundColor = opts.accentColor || '#1D4ED8';
    btn.style.border = 'none';
    btn.style.borderRadius = '8px';
    btn.style.cursor = 'pointer';

    btn.addEventListener('click', function () {
      if (typeof opts.getSessionId === 'function') {
        btn.disabled = true;
        Promise.resolve(opts.getSessionId())
          .then(function (sid) {
            openCheckout({
              sessionId: sid,
              onSuccess: opts.onSuccess,
              onRejected: opts.onRejected,
              onClose: opts.onClose,
            });
          })
          .finally(function () {
            btn.disabled = false;
          });
      } else if (opts.sessionId) {
        openCheckout(opts);
      }
    });

    el.appendChild(btn);
    return btn;
  }

  global.AegisPay = {
    version: '1.0.0',
    origin: GATEWAY_ORIGIN,
    openCheckout: openCheckout,
    closeCheckout: closeModal,
    getSessionStatus: getSessionStatus,
    renderPayButton: renderPayButton,
  };
})(window);
`;
}
