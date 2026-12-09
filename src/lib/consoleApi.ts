import type { Currency } from '../types/gateway';

export interface ConsoleBootstrapInfo {
  consoleToken: string;
  apiKeyConfigured: boolean;
  bridgeSecretConfigured: boolean;
  gatewayOrigin: string;
}

export interface LiveServerSessionSummary {
  id: string;
  orderId: string;
  amount: number;
  currency: Currency;
  description: string;
  merchantName: string;
  merchantSupportEmail: string;
  accentColor: string;
  merchantVpa: string;
  payoutAccountName: string;
  payoutBankName: string;
  payoutAccountNumber: string;
  payoutIfscOrSwift: string;
  customerName: string;
  customerEmail: string;
  returnUrl: string;
  status: 'OPEN' | 'PENDING_VERIFICATION' | 'CONFIRMED' | 'REJECTED' | 'EXPIRED';
  submittedUtr: string;
  submittedRail: 'UPI' | 'BANK_TRANSFER' | 'CARD' | '';
  verifiedBy: 'NONE' | 'BANK_ALERT_MATCH' | 'MERCHANT_MANUAL';
  verifiedAt: string;
  webhookDeliveryStatus?: 'NONE' | 'DELIVERED' | 'FAILED' | 'SKIPPED';
  webhookHttpCode?: number;
  createdAt: string;
  expiresAt: string;
  checkoutUrl?: string;
  upiUri?: string;
  upiQrDataUrl?: string;
}

export interface LiveBankAlertSummary {
  id: string;
  amount: number;
  currency: Currency;
  utr: string;
  senderHint: string;
  rawSummary: string;
  matchedSessionId: string;
  receivedAt: string;
}

let cachedBootstrap: ConsoleBootstrapInfo | null = null;

export async function getConsoleBootstrap(): Promise<ConsoleBootstrapInfo> {
  if (cachedBootstrap) return cachedBootstrap;
  const res = await fetch('/api/gateway/console-bootstrap');
  if (!res.ok) {
    return {
      consoleToken: '',
      apiKeyConfigured: false,
      bridgeSecretConfigured: false,
      gatewayOrigin: typeof window !== 'undefined' ? window.location.origin : '',
    };
  }
  const data = (await res.json()) as ConsoleBootstrapInfo;
  cachedBootstrap = data;
  return data;
}

export async function merchantApiFetch(path: string, init?: RequestInit): Promise<Response> {
  const boot = await getConsoleBootstrap();
  const headers = new Headers(init?.headers || {});
  if (!headers.has('Content-Type') && init?.body) {
    headers.set('Content-Type', 'application/json');
  }
  if (boot.consoleToken) {
    headers.set('X-AegisPay-Console-Token', boot.consoleToken);
  }
  headers.set('X-Requested-With', 'AegisPayConsole');
  return fetch(path, { ...init, headers });
}
