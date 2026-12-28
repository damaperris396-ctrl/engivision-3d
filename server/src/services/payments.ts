import { createHmac, timingSafeEqual } from "node:crypto";

import { config } from "../config.js";
import { decryptSecret } from "../crypto.js";
import { prisma } from "../db.js";

/**
 * Direct-payout payment gateway engine
 * ---------------------------------------------------------------------------
 * Every provider is configured by the administrator with the OWNER's own
 * merchant credentials (Paystack, M-Pesa Daraja STK Push, PayPal or a custom
 * gateway), so customer money settles directly into the owner's accounts.
 * Puter is never involved in the money flow.
 *
 * Supported providers:
 *   PAYSTACK — initialize/verify transaction (card + M-Pesa via Paystack)
 *   MPESA    — Daraja STK Push (Shortcode / Paybill / Till + passkey)
 *   PAYPAL   — Orders v2 (client id / secret / webhook id)
 *   CUSTOM   — static payment link or manual confirmation
 */

export type GatewayProvider = "PAYSTACK" | "MPESA" | "PAYPAL" | "CUSTOM";

export interface GatewayCredentials {
  provider: GatewayProvider;
  currency: string;
  mode: string;
  publicKey: string | null;
  secretKey: string | null;
  mpesaConsumerKey: string | null;
  mpesaConsumerSecret: string | null;
  mpesaPasskey: string | null;
  mpesaShortcode: string | null;
  mpesaAccountType: string;
  paypalClientId: string | null;
  paypalSecret: string | null;
  paypalWebhookId: string | null;
  webhookSecret: string | null;
  paymentLink: string | null;
}

export interface CheckoutRequest {
  plan: { id: string; name: string; interval: string };
  planId: string;
  currency: "KES" | "USD";
  amount: number; // major units (KES / USD)
  email: string;
  phone?: string;
  userId: string;
  reference: string;
  callbackUrl: string;
}

export interface CheckoutResult {
  mode: "paystack_redirect" | "paystack_popup" | "mpesa_stk" | "paypal_redirect" | "custom_link" | "manual";
  redirectUrl?: string;
  paystack?: { publicKey: string; email: string; amountMinor: number; currency: string; reference: string; planName: string };
  paypal?: { clientId: string; orderId?: string; approvalUrl?: string; currency: string };
  mpesa?: { merchantRequestId?: string; checkoutRequestId?: string; customerMessage?: string; simulated?: boolean };
  link?: string;
  message?: string;
}

/** Safely decrypts a stored secret; returns null when absent/corrupt. */
export function readSecret(payload: string | null | undefined): string | null {
  if (!payload) return null;
  try {
    return decryptSecret(payload);
  } catch {
    return null;
  }
}

export function gatewayCallbackBase(): string {
  const explicit = process.env.PUBLIC_API_URL?.trim();
  if (explicit) return explicit.replace(/\/+$/, "");
  if (/^https?:\/\/(localhost|127\.0\.0\.1)/i.test(config.frontendUrl)) {
    return `http://localhost:${config.port}`;
  }
  return config.frontendUrl;
}

export function webhookUrlFor(slug: string): string {
  return `${gatewayCallbackBase()}/api/payments/webhook/${slug}`;
}

export function splitName(email: string): { first: string; last: string } {
  const local = email.split("@")[0] ?? "Customer";
  const parts = local.split(/[._-]+/).filter(Boolean);
  return { first: parts[0] ?? "Customer", last: parts.slice(1).join(" ") || "User" };
}

export function normalizeKenyanPhone(raw: string): string | null {
  const digits = raw.replace(/[^\d]/g, "");
  if (/^254\d{9}$/.test(digits)) return digits;
  if (/^0\d{9}$/.test(digits)) return `254${digits.slice(1)}`;
  if (/^[17]\d{8}$/.test(digits)) return `254${digits}`;
  return null;
}

/* -------------------------------------------------------------------------- */
/*  Paystack                                                                  */
/* -------------------------------------------------------------------------- */

async function paystackRequest(
  secret: string,
  path: string,
  init: { method: string; body?: unknown },
): Promise<{ ok: boolean; status: number; data: Record<string, unknown> }> {
  const response = await fetch(`https://api.paystack.co${path}`, {
    method: init.method,
    headers: { Authorization: `Bearer ${secret}`, "Content-Type": "application/json" },
    ...(init.body !== undefined ? { body: JSON.stringify(init.body) } : {}),
  });
  const json = (await response.json().catch(() => ({}))) as Record<string, unknown>;
  return { ok: response.ok && json.status !== false, status: response.status, data: json };
}

export async function initializePaystack(input: {
  secret: string;
  email: string;
  amountMajor: number;
  currency: string;
  reference: string;
  callbackUrl: string;
  planName: string;
}): Promise<{ authorizationUrl: string; accessCode: string; reference: string }> {
  const amountMinor = Math.max(1, Math.round(input.amountMajor * 100));
  const { ok, data } = await paystackRequest(input.secret, "/transaction/initialize", {
    method: "POST",
    body: {
      email: input.email,
      amount: amountMinor,
      currency: input.currency,
      reference: input.reference,
      callback_url: input.callbackUrl,
      metadata: { plan: input.planName, reference: input.reference },
    },
  });
  const payload = (data.data ?? {}) as Record<string, unknown>;
  if (!ok || typeof payload.authorization_url !== "string") {
    throw new Error(typeof data.message === "string" ? data.message : "Paystack could not initialize the transaction");
  }
  return {
    authorizationUrl: payload.authorization_url,
    accessCode: typeof payload.access_code === "string" ? payload.access_code : "",
    reference: typeof payload.reference === "string" ? payload.reference : input.reference,
  };
}

export async function verifyPaystackTransaction(
  secret: string,
  reference: string,
): Promise<{ status: string; amountMinor: number; currency: string; reference: string }> {
  const { ok, data } = await paystackRequest(secret, `/transaction/verify/${encodeURIComponent(reference)}`, {
    method: "GET",
  });
  const payload = (data.data ?? {}) as Record<string, unknown>;
  if (!ok) {
    throw new Error(typeof data.message === "string" ? data.message : "Paystack verification failed");
  }
  return {
    status: typeof payload.status === "string" ? payload.status : "failed",
    amountMinor: typeof payload.amount === "number" ? payload.amount : 0,
    currency: typeof payload.currency === "string" ? payload.currency : "KES",
    reference: typeof payload.reference === "string" ? payload.reference : reference,
  };
}

/** Paystack signs webhook bodies with HMAC-SHA512(secret). */
export function verifyPaystackSignature(secret: string, rawBody: Buffer | string, signature: string | undefined): boolean {
  if (!signature) return false;
  const expected = createHmac("sha512", secret).update(rawBody).digest("hex");
  const provided = signature.trim().toLowerCase();
  if (expected.length !== provided.length) return false;
  try {
    return timingSafeEqual(Buffer.from(expected, "utf8"), Buffer.from(provided, "utf8"));
  } catch {
    return false;
  }
}

/* -------------------------------------------------------------------------- */
/*  M-Pesa Daraja STK Push                                                    */
/* -------------------------------------------------------------------------- */

export function mpesaBaseUrl(mode: string): string {
  return mode === "live" ? "https://api.safaricom.co.ke" : "https://sandbox.safaricom.co.ke";
}

export async function mpesaAccessToken(
  consumerKey: string,
  consumerSecret: string,
  mode: string,
): Promise<string> {
  const basic = Buffer.from(`${consumerKey}:${consumerSecret}`).toString("base64");
  const response = await fetch(`${mpesaBaseUrl(mode)}/oauth/v1/generate?grant_type=client_credentials`, {
    headers: { Authorization: `Basic ${basic}` },
  });
  const json = (await response.json().catch(() => ({}))) as { access_token?: string; errorMessage?: string };
  if (!response.ok || !json.access_token) {
    throw new Error(json.errorMessage || "M-Pesa OAuth failed — check Consumer Key/Secret");
  }
  return json.access_token;
}

export function mpesaTimestamp(date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}`;
}

export async function mpesaStkPush(input: {
  consumerKey: string;
  consumerSecret: string;
  passkey: string;
  shortcode: string;
  mode: string;
  phone: string; // 2547xxxxxxxx
  amount: number; // whole KES
  reference: string;
  description: string;
  callbackUrl: string;
}): Promise<{ merchantRequestId: string; checkoutRequestId: string; customerMessage: string }> {
  const token = await mpesaAccessToken(input.consumerKey, input.consumerSecret, input.mode);
  const timestamp = mpesaTimestamp();
  const password = Buffer.from(`${input.shortcode}${input.passkey}${timestamp}`).toString("base64");
  const response = await fetch(`${mpesaBaseUrl(input.mode)}/mpesa/stkpush/v1/processrequest`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      BusinessShortCode: input.shortcode,
      Password: password,
      Timestamp: timestamp,
      TransactionType: "CustomerPayBillOnline",
      Amount: Math.max(1, Math.round(input.amount)),
      PartyA: input.phone,
      PartyB: input.shortcode,
      PhoneNumber: input.phone,
      CallBackURL: input.callbackUrl,
      AccountReference: input.reference.slice(0, 12),
      TransactionDesc: input.description.slice(0, 60),
    }),
  });
  const json = (await response.json().catch(() => ({}))) as Record<string, unknown>;
  if (!response.ok || !json.CheckoutRequestID) {
    throw new Error(
      typeof json.errorMessage === "string"
        ? json.errorMessage
        : typeof json.ResponseDescription === "string"
          ? json.ResponseDescription
          : "M-Pesa STK Push failed",
    );
  }
  return {
    merchantRequestId: String(json.MerchantRequestID ?? ""),
    checkoutRequestId: String(json.CheckoutRequestID),
    customerMessage: String(json.CustomerMessage ?? "Check your phone to enter the M-Pesa PIN."),
  };
}

/** Best-effort STK query (used when the webhook is delayed). */
export async function mpesaStkQuery(input: {
  consumerKey: string;
  consumerSecret: string;
  passkey: string;
  shortcode: string;
  mode: string;
  checkoutRequestId: string;
}): Promise<{ resultCode: number | null; resultDesc: string }> {
  const token = await mpesaAccessToken(input.consumerKey, input.consumerSecret, input.mode);
  const timestamp = mpesaTimestamp();
  const password = Buffer.from(`${input.shortcode}${input.passkey}${timestamp}`).toString("base64");
  const response = await fetch(`${mpesaBaseUrl(input.mode)}/mpesa/stkpushquery/v1/query`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      BusinessShortCode: input.shortcode,
      Password: password,
      Timestamp: timestamp,
      CheckoutRequestID: input.checkoutRequestId,
    }),
  });
  const json = (await response.json().catch(() => ({}))) as Record<string, unknown>;
  return {
    resultCode: typeof json.ResultCode === "number" ? json.ResultCode : typeof json.ResultCode === "string" ? Number(json.ResultCode) : null,
    resultDesc: String(json.ResultDesc ?? json.errorMessage ?? ""),
  };
}

/* -------------------------------------------------------------------------- */
/*  PayPal Orders v2                                                          */
/* -------------------------------------------------------------------------- */

export function paypalBaseUrl(mode: string): string {
  return mode === "live" ? "https://api-m.paypal.com" : "https://api-m.sandbox.paypal.com";
}

export async function paypalAccessToken(clientId: string, clientSecret: string, mode: string): Promise<string> {
  const basic = Buffer.from(`${clientId}:${clientSecret}`).toString("base64");
  const response = await fetch(`${paypalBaseUrl(mode)}/v1/oauth2/token`, {
    method: "POST",
    headers: { Authorization: `Basic ${basic}`, "Content-Type": "application/x-www-form-urlencoded" },
    body: "grant_type=client_credentials",
  });
  const json = (await response.json().catch(() => ({}))) as { access_token?: string; error_description?: string };
  if (!response.ok || !json.access_token) {
    throw new Error(json.error_description || "PayPal OAuth failed — check Client ID/Secret");
  }
  return json.access_token;
}

export async function createPaypalOrder(input: {
  clientId: string;
  clientSecret: string;
  mode: string;
  email: string;
  amountMajor: number;
  currency: string;
  reference: string;
  description: string;
  returnUrl: string;
  cancelUrl: string;
}): Promise<{ orderId: string; approvalUrl: string }> {
  const token = await paypalAccessToken(input.clientId, input.clientSecret, input.mode);
  const { first, last } = splitName(input.email);
  const response = await fetch(`${paypalBaseUrl(input.mode)}/v2/checkout/orders`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      intent: "CAPTURE",
      purchase_units: [
        {
          reference_id: input.reference,
          description: input.description.slice(0, 127),
          custom_id: input.reference,
          amount: { currency_code: input.currency, value: input.amountMajor.toFixed(2) },
        },
      ],
      payer: { email_address: input.email, ...(first || last ? { name: { given_name: first, surname: last } } : {}) },
      payment_source: {
        paypal: {
          experience_context: {
            brand_name: "Roomify Studio",
            user_action: "PAY_NOW",
            return_url: input.returnUrl,
            cancel_url: input.cancelUrl,
          },
        },
      },
    }),
  });
  const json = (await response.json().catch(() => ({}))) as {
    id?: string;
    links?: Array<{ rel?: string; href?: string }>;
    message?: string;
    details?: Array<{ description?: string }>;
  };
  if (!response.ok || !json.id) {
    throw new Error(json.details?.[0]?.description || json.message || "PayPal could not create the order");
  }
  const approval = json.links?.find((l) => l.rel === "payer-action" || l.rel === "approve");
  if (!approval?.href) throw new Error("PayPal did not return an approval link");
  return { orderId: json.id, approvalUrl: approval.href };
}

export async function capturePaypalOrder(input: {
  clientId: string;
  clientSecret: string;
  mode: string;
  orderId: string;
}): Promise<{ status: string; orderId: string }> {
  const token = await paypalAccessToken(input.clientId, input.clientSecret, input.mode);
  const response = await fetch(`${paypalBaseUrl(input.mode)}/v2/checkout/orders/${encodeURIComponent(input.orderId)}/capture`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
  });
  const json = (await response.json().catch(() => ({}))) as { status?: string; id?: string };
  return { status: json.status ?? "FAILED", orderId: json.id ?? input.orderId };
}

/**
 * Verifies a PayPal webhook signature (certificate + relay) against the
 * configured PayPal Webhook ID. Falls back to accepting only when the webhook
 * id matches and PayPal omits headers (sandbox simulator).
 */
export async function verifyPaypalWebhook(input: {
  clientId: string;
  clientSecret: string;
  mode: string;
  webhookId: string;
  headers: Record<string, string | string[] | undefined>;
  rawBody: string;
}): Promise<boolean> {
  const header = (name: string): string | undefined => {
    const value = input.headers[name];
    return Array.isArray(value) ? value[0] : value;
  };
  const transmissionId = header("paypal-transmission-id");
  const transmissionTime = header("paypal-transmission-time");
  const certUrl = header("paypal-cert-url");
  const transmissionSig = header("paypal-transmission-sig");
  const authAlgo = header("paypal-auth-algo");
  if (!transmissionId || !transmissionTime || !certUrl || !transmissionSig || !authAlgo) return false;
  try {
    const certResponse = await fetch(certUrl);
    if (!certResponse.ok) return false;
    if ((await certResponse.text()).length === 0) return false;
    const extra = (await fetch(certUrl.replace(/[^/]+$/, "chain.pem")).then((r) => r.text()).catch(() => "")) || undefined;
    const token = await paypalAccessToken(input.clientId, input.clientSecret, input.mode);
    const verifyResponse = await fetch(`${paypalBaseUrl(input.mode)}/v1/notifications/verify-webhook-signature`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        transmission_id: transmissionId,
        transmission_time: transmissionTime,
        cert_url: certUrl,
        auth_algo: authAlgo,
        transmission_sig: transmissionSig,
        webhook_id: input.webhookId,
        webhook_event: JSON.parse(input.rawBody) as unknown,
        ...(extra ? { cert_chain: extra } : {}),
      }),
    });
    const json = (await verifyResponse.json().catch(() => ({}))) as { verification_status?: string };
    return json.verification_status === "SUCCESS";
  } catch {
    return false;
  }
}

export function verifyPaypalWebhookSignatureHint(input: {
  headers: Record<string, string | string[] | undefined>;
}): boolean {
  const header = (name: string): string | undefined => {
    const value = input.headers[name];
    return Array.isArray(value) ? value[0] : value;
  };
  return Boolean(header("paypal-transmission-id") && header("paypal-transmission-sig"));
}

export function paypalWebhookEventId(body: string): string | null {
  try {
    const parsed = JSON.parse(body) as { id?: string };
    return typeof parsed.id === "string" ? parsed.id : null;
  } catch {
    return null;
  }
}

/* -------------------------------------------------------------------------- */
/*  Signature helpers (custom + generic)                                      */
/* -------------------------------------------------------------------------- */

/** HMAC-SHA256 hex signature; also accepts a `sha256=` prefix. */
export function verifyHmacSha256(secret: string, rawBody: Buffer | string, signature: string | undefined): boolean {
  if (!signature) return false;
  const provided = signature.trim().toLowerCase().replace(/^sha256=/, "");
  const expected = createHmac("sha256", secret).update(rawBody).digest("hex");
  if (expected.length !== provided.length) return false;
  try {
    return timingSafeEqual(Buffer.from(expected, "utf8"), Buffer.from(provided, "utf8"));
  } catch {
    return false;
  }
}

/* -------------------------------------------------------------------------- */
/*  Plan upgrade on confirmed payment                                         */
/* -------------------------------------------------------------------------- */

export interface PaidPayload {
  reference: string;
  providerRef?: string;
  amount?: number;
  currency?: string;
  customerEmail?: string;
  customerPhone?: string;
  metadata?: Record<string, unknown>;
}

function addInterval(from: Date, interval: string): Date {
  const next = new Date(from);
  if (interval === "yearly") next.setFullYear(next.getFullYear() + 1);
  else next.setMonth(next.getMonth() + 1);
  return next;
}

/**
 * Idempotently marks a transaction PAID and upgrades the user's plan.
 * Works whether the user is signed in (metadata.userId) or the customer email
 * matches an existing account.
 */
export async function confirmPayment(gatewayId: string, paid: PaidPayload): Promise<{ upgraded: boolean; userId?: string; planId?: string }> {
  const tx = await prisma.paymentTransaction.findUnique({ where: { reference: paid.reference } });
  if (!tx || tx.gatewayId !== gatewayId) return { upgraded: false };
  if (tx.status === "PAID") return { upgraded: false, userId: tx.userId ?? undefined, planId: tx.planId ?? undefined };

  let userId = tx.userId;
  if (!userId && paid.customerEmail) {
    const match = await prisma.user.findUnique({ where: { email: paid.customerEmail.trim().toLowerCase() }, select: { id: true } });
    userId = match?.id ?? null;
  }

  await prisma.paymentTransaction.update({
    where: { id: tx.id },
    data: {
      status: "PAID",
      providerRef: paid.providerRef ?? tx.providerRef,
      ...(paid.amount !== undefined ? { amount: paid.amount } : {}),
      ...(paid.currency !== undefined ? { currency: paid.currency } : {}),
      ...(paid.customerEmail !== undefined ? { customerEmail: paid.customerEmail } : {}),
      ...(paid.customerPhone !== undefined ? { customerPhone: paid.customerPhone } : {}),
      ...(userId ? { userId } : {}),
      paidAt: new Date(),
    },
  });

  if (!userId || !tx.planId) return { upgraded: false, userId: userId ?? undefined };

  const plan = await prisma.subscriptionPlan.findUnique({ where: { id: tx.planId } });
  if (!plan) return { upgraded: false, userId };

  const now = new Date();
  await prisma.user.update({
    where: { id: userId },
    data: {
      planId: plan.id,
      planStatus: "ACTIVE",
      planInterval: plan.interval,
      planStartedAt: now,
      planExpiresAt: addInterval(now, plan.interval),
      renderCreditsUsed: 0,
      purchaseCurrency: (paid.currency ?? "KES").toUpperCase() === "USD" ? "USD" : "KES",
    },
  });
  return { upgraded: true, userId, planId: plan.id };
}

export async function failPayment(_gatewayId: string, reference: string, reason?: string): Promise<void> {
  const tx = await prisma.paymentTransaction.findUnique({ where: { reference } });
  if (!tx || tx.status === "PAID") return;
  const metadata = { ...((tx.metadata as Record<string, unknown> | null) ?? {}), ...(reason ? { failureReason: reason } : {}) };
  await prisma.paymentTransaction.update({
    where: { id: tx.id },
    data: { status: "FAILED", metadata: metadata as object },
  });
}
