import { useEffect, useMemo, useState } from 'react';
import { onAuthStateChanged, signInWithPopup, signOut, type User } from 'firebase/auth';
import {
  Code2,
  CreditCard,
  Landmark,
  LayoutDashboard,
  ListChecks,
  LogIn,
  LogOut,
  Menu,
  Plus,
  Shield,
  X,
} from 'lucide-react';
import { DevelopersBrandingView } from './components/DevelopersBrandingView';
import { ErrorBoundary } from './components/ErrorBoundary';
import { HostedCheckoutView } from './components/HostedCheckoutView';
import { LiveSessionCheckoutView } from './components/LiveSessionCheckoutView';
import { OverviewView } from './components/OverviewView';
import { ReceiveMoneyView } from './components/ReceiveMoneyView';
import { SecurityShieldView } from './components/SecurityShieldView';
import { TransactionsView } from './components/TransactionsView';
import { auth, googleProvider } from './lib/firebase';
import {
  createBannedDeviceCloud,
  createTransactionCloud,
  createWebhookDeliveryCloud,
  deleteBannedDeviceCloud,
  loadMerchantCloudState,
  saveMerchantConfigCloud,
  toggleBannedDeviceCloud,
  updateTransactionCloud,
} from './lib/gatewayStore';
import {
  buildPaymentLinkUrl,
  parsePaymentLinkParams,
  type PaymentLinkPayload,
} from './lib/paymentEngine';
import { computeClientFingerprint } from './lib/securityEngine';
import {
  createDefaultMerchantConfig,
  createSeedBannedDevices,
  createSeedTransactions,
  createSeedWebhookDeliveries,
} from './lib/seedData';
import type {
  BannedDevice,
  MerchantConfig,
  TransactionRecord,
  WebhookDelivery,
} from './types/gateway';

type ActiveTab = 'overview' | 'receive' | 'transactions' | 'checkout' | 'security' | 'developers';

const NAV_ITEMS: { id: ActiveTab; label: string; icon: typeof LayoutDashboard }[] = [
  { id: 'overview', label: 'Overview', icon: LayoutDashboard },
  { id: 'receive', label: 'Receive Money', icon: Landmark },
  { id: 'transactions', label: 'Transactions', icon: ListChecks },
  { id: 'checkout', label: 'Hosted Checkout', icon: CreditCard },
  { id: 'security', label: 'Security & Fraud', icon: Shield },
  { id: 'developers', label: 'Developers', icon: Code2 },
];

function readLiveSessionFromUrl(): { sessionId: string; embedded: boolean } | null {
  if (typeof window === 'undefined') return null;
  const params = new URLSearchParams(window.location.search);
  const sid = (params.get('session') || '').trim();
  if (!/^cs_[a-zA-Z0-9_-]{8,48}$/.test(sid)) return null;
  return { sessionId: sid, embedded: params.get('embed') === '1' };
}

function GatewayConsole() {
  const [activeTab, setActiveTab] = useState<ActiveTab>('overview');
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [liveSessionRoute, setLiveSessionRoute] = useState<{
    sessionId: string;
    embedded: boolean;
  } | null>(() => readLiveSessionFromUrl());
  const [standaloneSession, setStandaloneSession] = useState<PaymentLinkPayload | null>(() => {
    if (typeof window === 'undefined') return null;
    return parsePaymentLinkParams(window.location.search);
  });

  // Auth & Cloud sync state
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [syncLoading, setSyncLoading] = useState(false);
  const [authNotice, setAuthNotice] = useState('');

  // Core gateway state (starts hydrated with deterministic sandbox data, switches to Firestore when signed in)
  const [config, setConfig] = useState<MerchantConfig>(() => createDefaultMerchantConfig());
  const [transactions, setTransactions] = useState<TransactionRecord[]>(() =>
    createSeedTransactions()
  );
  const [bannedDevices, setBannedDevices] = useState<BannedDevice[]>(() =>
    createSeedBannedDevices()
  );
  const [webhooks, setWebhooks] = useState<WebhookDelivery[]>(() =>
    createSeedWebhookDeliveries()
  );
  const [selectedTx, setSelectedTx] = useState<TransactionRecord | null>(null);
  const [attemptTimestamps, setAttemptTimestamps] = useState<number[]>([]);

  const currentFingerprint = useMemo(() => {
    if (typeof window === 'undefined') return 'fp_server0000000000';
    return computeClientFingerprint({
      userAgent: navigator.userAgent,
      platform: navigator.platform || 'web',
      language: navigator.language || 'en-US',
      timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC',
      screen: `${window.screen.width}x${window.screen.height}`,
      cores: navigator.hardwareConcurrency || 4,
    });
  }, []);

  // Subscribe to Firebase Auth state
  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (firebaseUser) => {
      setUser(firebaseUser);
      setAuthReady(true);
    });
    return unsubscribe;
  }, []);

  // Keep standalone & live server checkout synced with browser back/forward navigation
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const handlePopState = () => {
      setLiveSessionRoute(readLiveSessionFromUrl());
      setStandaloneSession(parsePaymentLinkParams(window.location.search));
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  // Load Firestore data when authenticated
  useEffect(() => {
    if (!authReady) return;
    if (!user) {
      setConfig(createDefaultMerchantConfig('sandbox_merchant'));
      setTransactions(createSeedTransactions('sandbox_merchant'));
      setBannedDevices(createSeedBannedDevices('sandbox_merchant'));
      setWebhooks(createSeedWebhookDeliveries('sandbox_merchant'));
      return;
    }

    let cancelled = false;
    async function syncFromCloud() {
      if (!user) return;
      setSyncLoading(true);
      try {
        const cloud = await loadMerchantCloudState(user.uid, user.email);
        if (!cancelled) {
          setConfig(cloud.config);
          setTransactions(cloud.transactions);
          setBannedDevices(cloud.bannedDevices);
          setWebhooks(cloud.webhooks);
        }
      } finally {
        if (!cancelled) setSyncLoading(false);
      }
    }

    void syncFromCloud();
    return () => {
      cancelled = true;
    };
  }, [authReady, user]);

  async function handleGoogleSignIn() {
    setAuthNotice('');
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Sign-in cancelled.';
      setAuthNotice(msg);
    }
  }

  async function handleSignOut() {
    await signOut(auth);
  }

  async function signAndLogWebhook(tx: TransactionRecord, eventName: string) {
    try {
      const res = await fetch('/api/gateway/webhooks/sign', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          endpoint: config.webhookUrl,
          event: eventName,
          payload: {
            transactionId: tx.id,
            orderId: tx.orderId,
            amount: tx.amount,
            currency: tx.currency,
            method: tx.method,
            status: tx.status,
            utr: tx.utr,
            riskScore: tx.riskScore,
          },
        }),
      });
      if (!res.ok) return;
      const data = (await res.json()) as {
        deliveryId: string;
        signature: string;
        payload: string;
        httpCode: number;
      };
      const delivery: WebhookDelivery = {
        id: data.deliveryId,
        ownerId: user?.uid || config.ownerId,
        transactionId: tx.id,
        event: eventName,
        endpoint: config.webhookUrl || 'No webhook configured',
        signature: data.signature,
        status: 'SIMULATED',
        httpCode: data.httpCode || 200,
        payloadSummary: data.payload.slice(0, 950),
        createdAt: new Date().toISOString(),
      };
      setWebhooks((prev) => [delivery, ...prev]);
      if (user) {
        await createWebhookDeliveryCloud(user.uid, delivery);
      }
    } catch {
      // Non-fatal webhook dispatch failure
    }
  }

  async function handleSaveConfig(next: MerchantConfig) {
    setConfig(next);
    if (user) {
      await saveMerchantConfigCloud(user.uid, next);
    }
  }

  async function handleRecordTransaction(tx: TransactionRecord) {
    const nowMs = Date.now();
    setAttemptTimestamps((prev) => [...prev.filter((t) => nowMs - t < 60_000), nowMs]);
    const ownerTx: TransactionRecord = {
      ...tx,
      ownerId: user?.uid || config.ownerId,
    };
    setTransactions((prev) => [ownerTx, ...prev]);
    if (user) {
      await createTransactionCloud(user.uid, ownerTx);
    }
    if (ownerTx.status === 'CAPTURED' || ownerTx.status === 'BLOCKED') {
      const eventName =
        ownerTx.status === 'CAPTURED' ? 'payment.captured' : 'payment.blocked';
      await signAndLogWebhook(ownerTx, eventName);
    }
  }

  async function handleComplete3dsTransaction(
    txId: string,
    authCode: string,
    success: boolean
  ) {
    const patch: Partial<TransactionRecord> = {
      status: success ? 'CAPTURED' : 'FAILED',
      threeDsStatus: success ? 'AUTHENTICATED' : 'FAILED',
      utr: authCode,
      webhookStatus: 'DELIVERED',
      updatedAt: new Date().toISOString(),
    };

    let updatedRecord: TransactionRecord | null = null;
    setTransactions((prev) =>
      prev.map((tx) => {
        if (tx.id !== txId) return tx;
        updatedRecord = { ...tx, ...patch };
        return updatedRecord;
      })
    );

    if (user) {
      await updateTransactionCloud(txId, {
        status: patch.status,
        threeDsStatus: patch.threeDsStatus,
        utr: patch.utr,
        webhookStatus: patch.webhookStatus,
      });
    }

    if (updatedRecord) {
      await signAndLogWebhook(
        updatedRecord,
        success ? 'payment.captured' : 'payment.failed'
      );
    }
  }

  async function handleRefundTransaction(tx: TransactionRecord) {
    const updated: TransactionRecord = {
      ...tx,
      status: 'REFUNDED',
      webhookStatus: 'DELIVERED',
      updatedAt: new Date().toISOString(),
    };
    setTransactions((prev) => prev.map((item) => (item.id === tx.id ? updated : item)));
    if (selectedTx?.id === tx.id) setSelectedTx(updated);
    if (user) {
      await updateTransactionCloud(tx.id, {
        status: 'REFUNDED',
        webhookStatus: 'DELIVERED',
      });
    }
    await signAndLogWebhook(updated, 'payment.refunded');
  }

  async function handleCaptureUtr(tx: TransactionRecord, utr: string) {
    const updated: TransactionRecord = {
      ...tx,
      status: 'CAPTURED',
      utr,
      webhookStatus: 'DELIVERED',
      updatedAt: new Date().toISOString(),
    };
    setTransactions((prev) => prev.map((item) => (item.id === tx.id ? updated : item)));
    if (selectedTx?.id === tx.id) setSelectedTx(updated);
    if (user) {
      await updateTransactionCloud(tx.id, {
        status: 'CAPTURED',
        utr,
        webhookStatus: 'DELIVERED',
      });
    }
    await signAndLogWebhook(updated, 'payment.captured');
  }

  async function handleRejectTransaction(tx: TransactionRecord) {
    const updated: TransactionRecord = {
      ...tx,
      status: 'FAILED',
      webhookStatus: 'DELIVERED',
      updatedAt: new Date().toISOString(),
    };
    setTransactions((prev) => prev.map((item) => (item.id === tx.id ? updated : item)));
    if (selectedTx?.id === tx.id) setSelectedTx(updated);
    if (user) {
      await updateTransactionCloud(tx.id, {
        status: 'FAILED',
        webhookStatus: 'DELIVERED',
      });
    }
    await signAndLogWebhook(updated, 'payment.failed');
  }

  function handleOpenLiveSession(sessionId: string) {
    setLiveSessionRoute({ sessionId, embedded: false });
    if (typeof window !== 'undefined') {
      window.history.pushState({}, '', `/?session=${encodeURIComponent(sessionId)}`);
    }
  }

  function handleExitLiveSession() {
    setLiveSessionRoute(null);
    if (typeof window !== 'undefined') {
      window.history.pushState({}, '', '/');
    }
  }

  function handleOpenCustomerCheckout(payload: PaymentLinkPayload) {
    setStandaloneSession(payload);
    if (typeof window !== 'undefined') {
      const url = buildPaymentLinkUrl(window.location.origin, payload);
      const parsed = new URL(url);
      window.history.pushState({}, '', `${parsed.pathname}${parsed.search}`);
    }
  }

  function handleExitStandaloneCheckout() {
    setStandaloneSession(null);
    if (typeof window !== 'undefined') {
      window.history.pushState({}, '', '/');
    }
  }

  async function handleAddBannedDevice(fingerprint: string, reason: string) {
    const existing = bannedDevices.find((d) => d.fingerprint === fingerprint);
    if (existing) {
      if (!existing.active) {
        await handleToggleBannedDevice(existing);
      }
      return;
    }
    const now = new Date().toISOString();
    const entry: BannedDevice = {
      id: `ban_${Date.now().toString(36)}`,
      ownerId: user?.uid || config.ownerId,
      fingerprint,
      reason,
      active: true,
      createdAt: now,
      updatedAt: now,
    };
    setBannedDevices((prev) => [entry, ...prev]);
    if (user) {
      await createBannedDeviceCloud(user.uid, entry);
    }
  }

  async function handleToggleBannedDevice(device: BannedDevice) {
    const nextActive = !device.active;
    setBannedDevices((prev) =>
      prev.map((d) =>
        d.id === device.id
          ? { ...d, active: nextActive, updatedAt: new Date().toISOString() }
          : d
      )
    );
    if (user) {
      await toggleBannedDeviceCloud(device.id, nextActive);
    }
  }

  async function handleDeleteBannedDevice(deviceId: string) {
    setBannedDevices((prev) => prev.filter((d) => d.id !== deviceId));
    if (user) {
      await deleteBannedDeviceCloud(deviceId);
    }
  }

  async function handleRecordWebhook(delivery: WebhookDelivery) {
    const entry = { ...delivery, ownerId: user?.uid || config.ownerId };
    setWebhooks((prev) => [entry, ...prev]);
    if (user) {
      await createWebhookDeliveryCloud(user.uid, entry);
    }
  }

  const activeBannedFingerprints = useMemo(
    () => bannedDevices.filter((d) => d.active).map((d) => d.fingerprint),
    [bannedDevices]
  );

  const recentAttemptsCount = useMemo(() => {
    const cutoff = Date.now() - 60_000;
    return attemptTimestamps.filter((ts) => ts >= cutoff).length;
  }, [attemptTimestamps]);

  const pendingBankReviewCount = useMemo(
    () => transactions.filter((t) => t.status === 'INITIATED').length,
    [transactions]
  );

  const currentNavLabel = NAV_ITEMS.find((i) => i.id === activeTab)?.label || 'Overview';

  // Render tamper-proof Server Session Checkout when opened via /?session=cs_... or /sdk/aegispay.js iframe
  if (liveSessionRoute) {
    return (
      <LiveSessionCheckoutView
        sessionId={liveSessionRoute.sessionId}
        embedded={liveSessionRoute.embedded}
        onExitToConsole={liveSessionRoute.embedded ? undefined : handleExitLiveSession}
      />
    );
  }

  // Render distraction-free Standalone Customer Payment Page when opened via a shared payment link
  if (standaloneSession) {
    return (
      <HostedCheckoutView
        config={config}
        currentFingerprint={currentFingerprint}
        bannedFingerprints={activeBannedFingerprints}
        recentAttemptsFromDevice={recentAttemptsCount}
        onRecordTransaction={handleRecordTransaction}
        onComplete3dsTransaction={handleComplete3dsTransaction}
        onInspectTransaction={(tx) => {
          setSelectedTx(tx);
          handleExitStandaloneCheckout();
          setActiveTab('transactions');
        }}
        standaloneMode
        initialSession={standaloneSession}
        onExitStandalone={handleExitStandaloneCheckout}
      />
    );
  }

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex">
      {/* Desktop Left Sidebar */}
      <aside className="hidden lg:flex lg:flex-col lg:w-64 lg:fixed lg:inset-y-0 bg-slate-950 text-slate-200 border-r border-slate-800">
        <div className="h-16 px-6 flex items-center border-b border-slate-800/80">
          <span className="font-display text-lg font-bold tracking-tight text-white whitespace-nowrap">
            AegisPay
          </span>
        </div>

        <nav aria-label="Gateway navigation" className="flex-1 px-3 py-5 space-y-1">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                aria-current={isActive ? 'page' : undefined}
                className={`w-full flex items-center gap-3 px-3 py-2.5 text-sm font-medium rounded-lg transition-colors whitespace-nowrap ${
                  isActive
                    ? 'bg-slate-800 text-white'
                    : 'text-slate-400 hover:text-white hover:bg-slate-900'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>

        {/* Cloud Persistence / Account Footer */}
        <div className="p-4 border-t border-slate-800/80 space-y-2.5">
          {user ? (
            <>
              <div className="text-xs">
                <p className="font-medium text-white truncate">{user.displayName || 'Merchant Admin'}</p>
                <p className="text-slate-400 truncate">{user.email}</p>
              </div>
              <button
                type="button"
                onClick={() => void handleSignOut()}
                className="w-full inline-flex items-center justify-center gap-2 px-3 py-2 text-xs font-medium text-slate-200 bg-slate-900 border border-slate-700 rounded-lg hover:bg-slate-800 transition-colors"
              >
                <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
                Sign Out
              </button>
            </>
          ) : (
            <>
              <p className="text-xs text-slate-400 leading-relaxed">
                Local sandbox active. Sign in to sync your gateway rules and ledger to Firestore.
              </p>
              <button
                type="button"
                onClick={() => void handleGoogleSignIn()}
                className="w-full inline-flex items-center justify-center gap-2 px-3 py-2 text-xs font-medium text-white bg-blue-700 rounded-lg hover:bg-blue-600 transition-colors"
              >
                <LogIn className="w-3.5 h-3.5" aria-hidden="true" />
                Sign In with Google
              </button>
              {authNotice && <p className="text-[11px] text-amber-400 break-words">{authNotice}</p>}
            </>
          )}
        </div>
      </aside>

      {/* Mobile Navigation Drawer */}
      {mobileNavOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div className="w-64 bg-slate-950 text-slate-200 flex flex-col h-full">
            <div className="h-14 px-5 flex items-center justify-between border-b border-slate-800">
              <span className="font-display text-base font-bold text-white">AegisPay</span>
              <button
                type="button"
                onClick={() => setMobileNavOpen(false)}
                aria-label="Close navigation menu"
                className="p-2 text-slate-400 hover:text-white"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <nav aria-label="Mobile navigation" className="flex-1 p-3 space-y-1">
              {NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                const isActive = activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setActiveTab(item.id);
                      setMobileNavOpen(false);
                    }}
                    className={`w-full flex items-center gap-3 px-3 py-2.5 text-sm font-medium rounded-lg ${
                      isActive ? 'bg-slate-800 text-white' : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </nav>
            <div className="p-4 border-t border-slate-800">
              {user ? (
                <button
                  type="button"
                  onClick={() => void handleSignOut()}
                  className="w-full py-2 text-xs font-medium text-white bg-slate-800 rounded-lg"
                >
                  Sign Out ({user.email})
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => void handleGoogleSignIn()}
                  className="w-full py-2 text-xs font-medium text-white bg-blue-700 rounded-lg"
                >
                  Sign In with Google
                </button>
              )}
            </div>
          </div>
          <button
            type="button"
            aria-label="Close navigation backdrop"
            className="flex-1 bg-slate-950/50"
            onClick={() => setMobileNavOpen(false)}
          />
        </div>
      )}

      {/* Main Workspace Area */}
      <div className="flex-1 lg:pl-64 flex flex-col min-w-0">
        {/* Top Bar Contract (Breadcrumb left, 1 primary CTA right) */}
        <header className="sticky top-0 z-30 h-14 lg:h-16 bg-white border-b border-slate-200 px-4 sm:px-6 lg:px-8 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileNavOpen(true)}
              aria-label="Open navigation menu"
              className="lg:hidden p-2 -ml-2 text-slate-600 hover:text-slate-900 rounded-lg"
            >
              <Menu className="w-5 h-5" />
            </button>
            <nav aria-label="Breadcrumb" className="flex items-center gap-2 text-sm truncate">
              <span className="font-medium text-slate-500 hidden sm:inline">AegisPay</span>
              <span className="text-slate-300 hidden sm:inline" aria-hidden="true">/</span>
              <span className="font-semibold text-slate-900 truncate">{currentNavLabel}</span>
            </nav>
          </div>

          <button
            type="button"
            onClick={() => setActiveTab('receive')}
            className="inline-flex items-center gap-1.5 px-3 sm:px-4 py-1.5 sm:py-2 text-xs font-medium text-white bg-blue-700 rounded-lg hover:bg-blue-800 transition-colors whitespace-nowrap shrink-0"
          >
            <Plus className="w-3.5 h-3.5" aria-hidden="true" />
            Create Payment Link
          </button>
        </header>

        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-[1280px] w-full mx-auto">
          {syncLoading ? (
            <div className="space-y-4 animate-pulse" aria-label="Loading cloud workspace">
              <div className="h-8 w-56 bg-slate-200 rounded-lg" />
              <div className="h-28 w-full bg-slate-200 rounded-xl" />
              <div className="h-64 w-full bg-slate-200 rounded-xl" />
            </div>
          ) : (
            <>
              {activeTab === 'overview' && (
                <OverviewView
                  config={config}
                  transactions={transactions}
                  bannedCount={activeBannedFingerprints.length}
                  webhookCount={webhooks.length}
                  onNavigate={(tab) => setActiveTab(tab)}
                  onInspectTransaction={(tx) => {
                    setSelectedTx(tx);
                    setActiveTab('transactions');
                  }}
                />
              )}

              {activeTab === 'receive' && (
                <ReceiveMoneyView
                  config={config}
                  pendingBankReviewCount={pendingBankReviewCount}
                  onSaveConfig={handleSaveConfig}
                  onOpenCustomerCheckout={handleOpenCustomerCheckout}
                  onOpenLiveSession={handleOpenLiveSession}
                  onGoToPendingLedger={() => setActiveTab('transactions')}
                />
              )}

              {activeTab === 'transactions' && (
                <TransactionsView
                  transactions={transactions}
                  selectedTx={selectedTx}
                  onSelectTx={setSelectedTx}
                  onRefundTx={handleRefundTransaction}
                  onCaptureUtr={handleCaptureUtr}
                  onRejectTx={handleRejectTransaction}
                  onBanDevice={handleAddBannedDevice}
                  bannedFingerprints={activeBannedFingerprints}
                  onGoToCheckout={() => setActiveTab('checkout')}
                />
              )}

              {activeTab === 'checkout' && (
                <HostedCheckoutView
                  config={config}
                  currentFingerprint={currentFingerprint}
                  bannedFingerprints={activeBannedFingerprints}
                  recentAttemptsFromDevice={recentAttemptsCount}
                  onRecordTransaction={handleRecordTransaction}
                  onComplete3dsTransaction={handleComplete3dsTransaction}
                  onInspectTransaction={(tx) => {
                    setSelectedTx(tx);
                    setActiveTab('transactions');
                  }}
                />
              )}

              {activeTab === 'security' && (
                <SecurityShieldView
                  config={config}
                  currentFingerprint={currentFingerprint}
                  bannedDevices={bannedDevices}
                  onSaveConfig={handleSaveConfig}
                  onAddBannedDevice={handleAddBannedDevice}
                  onToggleBannedDevice={handleToggleBannedDevice}
                  onDeleteBannedDevice={handleDeleteBannedDevice}
                />
              )}

              {activeTab === 'developers' && (
                <DevelopersBrandingView
                  config={config}
                  webhooks={webhooks}
                  onSaveConfig={handleSaveConfig}
                  onRecordWebhook={handleRecordWebhook}
                />
              )}
            </>
          )}
        </main>
      </div>
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <GatewayConsole />
    </ErrorBoundary>
  );
}
