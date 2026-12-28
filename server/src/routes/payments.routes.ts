import { Router, type Request } from "express";
import { z } from "zod";

import { optionalAuth, requireAuth } from "../auth.js";
import { config } from "../config.js";
import { prisma } from "../db.js";
import { cacheGet, cacheSet } from "../redis.js";
import { cleanText, cleanUrl } from "../sanitize.js";
import {
  capturePaypalOrder,
  confirmPayment,
  createPaypalOrder,
  failPayment,
  initializePaystack,
  mpesaStkPush,
  normalizeKenyanPhone,
  readSecret,
  verifyHmacSha256,
  verifyPaypalWebhook,
  verifyPaystackSignature,
  verifyPaystackTransaction,
  webhookUrlFor,
  type CheckoutResult,
  type GatewayProvider,
} from "../services/payments.js";
import { scanBodyForInjection, logSecurityEvent } from "../services/security.js";

declare module "express" {
  interface Request {
    /** Raw JSON bytes captured for webhook HMAC signature verification. */
    rawBody?: Buffer;
  }
}

export const paymentsRouter = Router();

/* -------------------------------------------------------------------------- */
/*  Helpers                                                                   */
/* -------------------------------------------------------------------------- */

function newReference(): string {
  const rand = Math.random().toString(36).slice(2, 8).toUpperCase();
  return `RM-${Date.now().toString(36).toUpperCase()}-${rand}`;
}

/** Public (client-safe) gateway view — secrets are reduced to has* booleans. */
function publicGateway(gateway: {
  id: string;
  name: string;
  provider: string;
  slug: string;
  description: string;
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
}) {
  return {
    id: gateway.id,
    name: gateway.name,
    provider: gateway.provider,
    slug: gateway.slug,
    description: gateway.description,
    currency: gateway.currency,
    mode: gateway.mode,
    publicKey: gateway.publicKey,
    mpesaShortcode: gateway.mpesaShortcode,
    mpesaAccountType: gateway.mpesaAccountType,
    paypalClientId: gateway.paypalClientId,
    paymentLink: gateway.paymentLink,
    hasSecretKey: Boolean(gateway.secretKey),
    hasWebhookSecret: Boolean(gateway.webhookSecret),
    hasMpesaConsumerSecret: Boolean(gateway.mpesaConsumerSecret),
    hasMpesaPasskey: Boolean(gateway.mpesaPasskey),
    hasPaypalSecret: Boolean(gateway.paypalSecret),
    webhookUrl: webhookUrlFor(gateway.slug),
  };
}

async function activeGateways() {
  const cached = await cacheGet<ReturnType<typeof publicGateway>[]>("roomify:cache:payment-gateways:public");
  if (cached) return cached;
  const rows = await prisma.paymentGateway.findMany({ where: { isActive: true }, orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }] });
  const view = rows.map(publicGateway);
  await cacheSet("roomify:cache:payment-gateways:public", view, 30);
  return view;
}

async function activePlans() {
  return prisma.subscriptionPlan.findMany({ where: { isActive: true }, orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }] });
}

/* -------------------------------------------------------------------------- */
/*  Public catalogue: plans + active gateways (never exposes secrets)         */
/* -------------------------------------------------------------------------- */

/** Last-resort catalogue shown if the database is briefly unreachable. */
const FALLBACK_PLANS = [
  {
    id: "fallback-free",
    name: "Free Starter",
    description: "Get started free — 3 renders/month and a basic 3D preview.",
    priceKes: 0,
    priceUsd: 0,
    interval: "monthly",
    renderCreditsLimit: 3,
    featureMechanicLab: false,
    featureHouseDirector: false,
    featureSocialPosting: false,
    feature4kExport: false,
    isActive: true,
    sortOrder: 0,
    isDefault: true,
  },
];

const FALLBACK_GATEWAYS = [
  { id: "fallback-paystack", name: "Paystack (Card + M-Pesa)", provider: "PAYSTACK", slug: "PAYSTACK", description: "Cards, bank transfers and M-Pesa via Paystack.", currency: "KES", mode: "sandbox", webhookUrl: webhookUrlFor("PAYSTACK") },
  { id: "fallback-mpesa", name: "M-Pesa Daraja STK Push", provider: "MPESA", slug: "MPESA", description: "Safaricom Daraja STK Push to your phone.", currency: "KES", mode: "sandbox", webhookUrl: webhookUrlFor("MPESA") },
  { id: "fallback-paypal", name: "PayPal", provider: "PAYPAL", slug: "PAYPAL", description: "Global card and PayPal balance checkout.", currency: "USD", mode: "sandbox", webhookUrl: webhookUrlFor("PAYPAL") },
];

paymentsRouter.get("/plans", async (_req, res) => {
  try {
    // Lazy idempotent seed so a fresh deploy always exposes the Free Starter plan.
    if ((await prisma.subscriptionPlan.count()) === 0) {
      const { ensureFreeStarterPlan } = await import("../seed-bootstrap.js");
      await ensureFreeStarterPlan();
    }
    const plans = await activePlans();
    if (plans.length === 0) {
      res.json({ plans: FALLBACK_PLANS });
      return;
    }
    res.json({ plans });
  } catch {
    res.json({ plans: FALLBACK_PLANS });
  }
});

paymentsRouter.get("/gateways", async (_req, res) => {
  try {
    if ((await prisma.paymentGateway.count()) === 0) {
      const { ensurePaymentGateways } = await import("../seed-bootstrap.js");
      await ensurePaymentGateways();
    }
    const gateways = await activeGateways();
    res.json({ gateways: gateways.length > 0 ? gateways : FALLBACK_GATEWAYS });
  } catch {
    res.json({ gateways: FALLBACK_GATEWAYS });
  }
});

paymentsRouter.get("/my-plan", requireAuth, async (req, res) => {
  const user = await prisma.user.findUnique({
    where: { id: req.user!.id },
    select: {
      planId: true,
      planStatus: true,
      planInterval: true,
      planStartedAt: true,
      planExpiresAt: true,
      renderCreditsUsed: true,
      purchaseCurrency: true,
      plan: true,
    },
  });
  const payments = await prisma.paymentTransaction.findMany({
    where: { userId: req.user!.id },
    orderBy: { createdAt: "desc" },
    take: 10,
    select: { id: true, reference: true, amount: true, currency: true, status: true, createdAt: true, paidAt: true },
  });
  res.json({ subscription: user, payments });
});

/* -------------------------------------------------------------------------- */
/*  Checkout — start a payment via any active gateway                         */
/* -------------------------------------------------------------------------- */

const checkoutSchema = z.object({
  planId: z.string().min(1),
  gatewayId: z.string().min(1),
  currency: z.enum(["KES", "USD"]).optional(),
  phone: z.string().max(30).optional(),
  callbackUrl: z.string().max(500).optional(),
});

paymentsRouter.post("/checkout", optionalAuth, async (req, res) => {
  if (scanBodyForInjection(req, "payments/checkout")) {
    res.status(400).json({ error: "Request rejected: unsafe input detected" });
    return;
  }
  const parsed = checkoutSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid input", details: parsed.error.flatten() });
    return;
  }
  const plan = await prisma.subscriptionPlan.findUnique({ where: { id: parsed.data.planId } });
  if (!plan || !plan.isActive) {
    res.status(404).json({ error: "Subscription plan not found" });
    return;
  }
  if (plan.priceKes <= 0 && plan.priceUsd <= 0) {
    res.status(400).json({ error: "The Free Starter plan does not require checkout" });
    return;
  }
  const gateway = await prisma.paymentGateway.findUnique({ where: { id: parsed.data.gatewayId } });
  if (!gateway || !gateway.isActive) {
    res.status(404).json({ error: "Payment gateway is not available" });
    return;
  }

  const email = req.user?.email ?? "";
  if (!email) {
    res.status(401).json({ error: "Please sign in before checking out so your plan can be activated automatically." });
    return;
  }

  const provider = gateway.provider as GatewayProvider;
  // Currency resolution: explicit request → gateway currency if priced → fallback.
  let currency: "KES" | "USD" = parsed.data.currency ?? (gateway.currency === "USD" ? "USD" : "KES");
  let amount = currency === "USD" ? plan.priceUsd : plan.priceKes;
  if (amount <= 0) {
    currency = currency === "USD" ? "KES" : "USD";
    amount = currency === "USD" ? plan.priceUsd : plan.priceKes;
  }
  if (amount <= 0) {
    res.status(400).json({ error: "This plan has no price configured in the selected currency" });
    return;
  }

  const reference = newReference();
  const callbackBase = cleanUrl(parsed.data.callbackUrl) ?? `${config.frontendUrl}/pricing`;
  const webhookUrl = webhookUrlFor(gateway.slug);

  const tx = await prisma.paymentTransaction.create({
    data: {
      reference,
      gatewayId: gateway.id,
      userId: req.user?.id ?? null,
      planId: plan.id,
      amount,
      currency,
      status: "PENDING",
      customerEmail: email,
      customerPhone: parsed.data.phone ? cleanText(parsed.data.phone, 30) : null,
      metadata: { planName: plan.name, interval: plan.interval, gateway: gateway.provider, userId: req.user?.id ?? null },
    },
  });

  const fail = async (status: number, message: string) => {
    await prisma.paymentTransaction.update({ where: { id: tx.id }, data: { status: "FAILED" } }).catch(() => undefined);
    res.status(status).json({ error: message, reference });
  };

  try {
    if (provider === "PAYSTACK") {
      const secret = readSecret(gateway.secretKey);
      if (!secret) return fail(503, "Paystack secret key is not configured by the administrator");
      const init = await initializePaystack({
        secret,
        email,
        amountMajor: amount,
        currency,
        reference,
        callbackUrl: callbackBase,
        planName: plan.name,
      });
      await prisma.paymentTransaction.update({ where: { id: tx.id }, data: { providerRef: init.reference, status: "PROCESSING" } });
      const result: CheckoutResult = {
        mode: gateway.publicKey ? "paystack_popup" : "paystack_redirect",
        redirectUrl: init.authorizationUrl,
        paystack: {
          publicKey: gateway.publicKey ?? "",
          email,
          amountMinor: Math.round(amount * 100),
          currency,
          reference,
          planName: plan.name,
        },
      };
      res.json({ reference, checkout: result, gateway: publicGateway(gateway), plan: { id: plan.id, name: plan.name } });
      return;
    }

    if (provider === "MPESA") {
      const phone = normalizeKenyanPhone(parsed.data.phone ?? "");
      if (!phone) return fail(400, "Enter a valid M-Pesa phone number (e.g. 2547XXXXXXXX or 07XXXXXXXX)");
      if (currency !== "KES") return fail(400, "M-Pesa only supports KES billing — select the KES price");
      const consumerKey = gateway.mpesaConsumerKey;
      const consumerSecret = readSecret(gateway.mpesaConsumerSecret);
      const passkey = readSecret(gateway.mpesaPasskey);
      const shortcode = gateway.mpesaShortcode;
      if (!consumerKey || !consumerSecret || !passkey || !shortcode) {
        return fail(503, "M-Pesa Daraja credentials are not fully configured (Consumer Key/Secret, Passkey, Shortcode)");
      }
      const stk = await mpesaStkPush({
        consumerKey,
        consumerSecret,
        passkey,
        shortcode,
        mode: gateway.mode,
        phone,
        amount,
        reference,
        description: `${plan.name} — Roomify Studio`,
        callbackUrl: webhookUrl,
      });
      await prisma.paymentTransaction.update({
        where: { id: tx.id },
        data: {
          status: "PROCESSING",
          providerRef: stk.checkoutRequestId,
          customerPhone: phone,
          metadata: { planName: plan.name, interval: plan.interval, checkoutRequestId: stk.checkoutRequestId, merchantRequestId: stk.merchantRequestId },
        },
      });
      const result: CheckoutResult = {
        mode: "mpesa_stk",
        mpesa: { ...stk, simulated: gateway.mode !== "live" },
        message: stk.customerMessage,
      };
      res.json({ reference, checkout: result, gateway: publicGateway(gateway), plan: { id: plan.id, name: plan.name } });
      return;
    }

    if (provider === "PAYPAL") {
      const clientId = gateway.paypalClientId;
      const clientSecret = readSecret(gateway.paypalSecret);
      if (!clientId || !clientSecret) return fail(503, "PayPal Client ID/Secret are not configured by the administrator");
      const paypalCurrency = currency === "USD" ? "USD" : "USD"; // PayPal orders billed in USD
      const paypalAmount = plan.priceUsd > 0 ? plan.priceUsd : amount;
      if (paypalAmount <= 0) return fail(400, "This plan has no USD price for PayPal checkout");
      const order = await createPaypalOrder({
        clientId,
        clientSecret,
        mode: gateway.mode,
        email,
        amountMajor: paypalAmount,
        currency: paypalCurrency,
        reference,
        description: `${plan.name} (${plan.interval}) — Roomify Studio`,
        returnUrl: `${callbackBase}${callbackBase.includes("?") ? "&" : "?"}paypal=return&reference=${reference}`,
        cancelUrl: `${callbackBase}${callbackBase.includes("?") ? "&" : "?"}paypal=cancel&reference=${reference}`,
      });
      await prisma.paymentTransaction.update({ where: { id: tx.id }, data: { providerRef: order.orderId, status: "PROCESSING", currency: paypalCurrency, amount: paypalAmount } });
      const result: CheckoutResult = {
        mode: "paypal_redirect",
        redirectUrl: order.approvalUrl,
        paypal: { clientId, orderId: order.orderId, approvalUrl: order.approvalUrl, currency: paypalCurrency },
      };
      res.json({ reference, checkout: result, gateway: publicGateway(gateway), plan: { id: plan.id, name: plan.name } });
      return;
    }

    // CUSTOM gateway — static payment link or manual confirmation flow.
    const link = cleanUrl(gateway.paymentLink);
    const result: CheckoutResult = link
      ? { mode: "custom_link", link, redirectUrl: link, message: "Complete the payment on the provider page, then your plan activates automatically." }
      : { mode: "manual", message: "Payment instructions have been recorded. An administrator will confirm your payment." };
    await prisma.paymentTransaction.update({ where: { id: tx.id }, data: { status: "PROCESSING" } });

    // If the custom gateway has a webhook secret AND a link, we let the provider
    // send a signed callback. Otherwise we still return the checkout to the user.
    res.json({ reference, checkout: result, gateway: publicGateway(gateway), plan: { id: plan.id, name: plan.name } });
  } catch (error) {
    return fail(502, error instanceof Error ? error.message : "Payment provider error");
  }
});

/* -------------------------------------------------------------------------- */
/*  Client-side verification after redirect (Paystack callback / PayPal return) */
/* -------------------------------------------------------------------------- */

paymentsRouter.get("/verify/:reference", async (req, res) => {
  const reference = req.params.reference;
  const tx = await prisma.paymentTransaction.findUnique({ where: { reference }, include: { gateway: true } });
  if (!tx) {
    res.status(404).json({ error: "Transaction not found" });
    return;
  }
  if (tx.status === "PAID") {
    res.json({ status: "PAID", reference, planId: tx.planId });
    return;
  }

  try {
    if (tx.gateway.provider === "PAYSTACK" && tx.gateway.secretKey) {
      const secret = readSecret(tx.gateway.secretKey);
      if (secret) {
        const verified = await verifyPaystackTransaction(secret, reference);
        if (verified.status === "success") {
          const outcome = await confirmPayment(tx.gatewayId, {
            reference,
            providerRef: verified.reference,
            amount: verified.amountMinor / 100,
            currency: verified.currency,
            customerEmail: tx.customerEmail ?? undefined,
          });
          res.json({ status: "PAID", reference, upgraded: outcome.upgraded, planId: outcome.planId ?? tx.planId });
          return;
        }
        if (verified.status === "failed" || verified.status === "abandoned") {
          await failPayment(tx.gatewayId, reference, verified.status);
          res.json({ status: "FAILED", reference });
          return;
        }
      }
    } else if (tx.gateway.provider === "PAYPAL" && tx.providerRef && tx.gateway.paypalClientId && tx.gateway.paypalSecret) {
      const clientSecret = readSecret(tx.gateway.paypalSecret);
      if (clientSecret) {
        const captured = await capturePaypalOrder({
          clientId: tx.gateway.paypalClientId,
          clientSecret,
          mode: tx.gateway.mode,
          orderId: tx.providerRef,
        });
        if (captured.status === "COMPLETED") {
          const outcome = await confirmPayment(tx.gatewayId, {
            reference,
            providerRef: captured.orderId,
            customerEmail: tx.customerEmail ?? undefined,
          });
          res.json({ status: "PAID", reference, upgraded: outcome.upgraded, planId: outcome.planId ?? tx.planId });
          return;
        }
      }
    }
  } catch (error) {
    res.json({ status: tx.status, reference, pending: true, message: error instanceof Error ? error.message : undefined });
    return;
  }

  res.json({ status: tx.status, reference });
});

/* -------------------------------------------------------------------------- */
/*  Webhooks — /api/payments/webhook/:provider (signature-verified)           */
/* -------------------------------------------------------------------------- */

async function findGateway(slugOrProvider: string) {
  const upper = slugOrProvider.toUpperCase();
  return prisma.paymentGateway.findFirst({
    where: { OR: [{ slug: slugOrProvider }, { slug: upper }, { provider: upper }] },
  });
}

function stringField(value: unknown): string {
  return typeof value === "string" ? value : typeof value === "number" ? String(value) : "";
}

paymentsRouter.post("/webhook/:provider", async (req: Request, res) => {
  const slug = req.params.provider ?? "";
  const gateway = await findGateway(slug);
  if (!gateway) {
    res.status(404).json({ error: "Unknown payment gateway" });
    return;
  }
  const rawBody = req.rawBody ?? Buffer.from(JSON.stringify(req.body ?? {}), "utf8");
  const body = (req.body ?? {}) as Record<string, unknown>;
  const provider = gateway.provider;

  try {
    if (provider === "PAYSTACK") {
      const secret = readSecret(gateway.secretKey);
      if (!secret) {
        res.status(503).json({ error: "Paystack secret key not configured" });
        return;
      }
      const signature = typeof req.headers["x-paystack-signature"] === "string" ? req.headers["x-paystack-signature"] : undefined;
      if (!verifyPaystackSignature(secret, rawBody, signature)) {
        await logSecurityEvent({
          eventType: "XSS_INJECTION",
          severity: "high",
          req,
          details: "Paystack webhook signature verification failed",
        });
        res.status(401).json({ error: "Invalid signature" });
        return;
      }
      const event = stringField(body.event);
      const data = (body.data ?? {}) as Record<string, unknown>;
      const reference = stringField(data.reference);
      if (!reference) {
        res.status(400).json({ error: "Missing reference" });
        return;
      }
      if (event === "charge.success" && stringField(data.status) === "success") {
        // Re-verify server-side against Paystack before upgrading.
        const verified = await verifyPaystackTransaction(secret, reference);
        if (verified.status === "success") {
          const outcome = await confirmPayment(gateway.id, {
            reference,
            providerRef: verified.reference,
            amount: verified.amountMinor / 100,
            currency: verified.currency,
            customerEmail: stringField(data.customer && (data.customer as Record<string, unknown>).email) || undefined,
          });
          res.json({ received: true, upgraded: outcome.upgraded });
          return;
        }
      }
      await failPayment(gateway.id, reference, event);
      res.json({ received: true, ignored: true });
      return;
    }

    if (provider === "MPESA") {
      // Daraja STK callback: Body.stkCallback { MerchantRequestID, CheckoutRequestID, ResultCode, CallbackMetadata }
      const stk = (((body.Body ?? body.body) as Record<string, unknown> | undefined)?.stkCallback ?? {}) as Record<string, unknown>;
      const checkoutRequestId = stringField(stk.CheckoutRequestID);
      const resultCode = Number(stk.ResultCode ?? -1);
      const tx = await prisma.paymentTransaction.findFirst({
        where: {
          gatewayId: gateway.id,
          OR: [
            ...(checkoutRequestId ? [{ providerRef: checkoutRequestId }] : []),
            ...(checkoutRequestId ? [{ reference: checkoutRequestId }] : []),
          ],
        },
      });
      let reference = tx?.reference ?? "";
      if (!reference) {
        res.json({ ResultCode: 0, ResultDesc: "Accepted" });
        return;
      }
      if (resultCode === 0) {
        const items = ((stk.CallbackMetadata as Record<string, unknown> | undefined)?.Item as Array<Record<string, unknown>> | undefined) ?? [];
        const receipt = items.find((item) => item.Name === "MpesaReceiptNumber");
        const amount = items.find((item) => item.Name === "Amount");
        const phone = items.find((item) => item.Name === "PhoneNumber");
        await confirmPayment(gateway.id, {
          reference,
          providerRef: receipt ? stringField(receipt.Value) : checkoutRequestId,
          amount: amount ? Number(amount.Value) : undefined,
          currency: "KES",
          customerPhone: phone ? stringField(phone.Value) : undefined,
        });
      } else {
        const desc = stringField(stk.ResultDesc) || `M-Pesa ResultCode ${resultCode}`;
        await failPayment(gateway.id, reference, desc);
      }
      // Daraja expects a 200 with ResultCode 0 acknowledgement.
      res.json({ ResultCode: 0, ResultDesc: "Accepted" });
      return;
    }

    if (provider === "PAYPAL") {
      const clientId = gateway.paypalClientId;
      const clientSecret = readSecret(gateway.paypalSecret);
      const webhookId = gateway.paypalWebhookId;
      if (!clientId || !clientSecret || !webhookId) {
        res.status(503).json({ error: "PayPal webhook is not configured" });
        return;
      }
      const verified = await verifyPaypalWebhook({
        clientId,
        clientSecret,
        mode: gateway.mode,
        webhookId,
        headers: req.headers,
        rawBody: rawBody.toString("utf8"),
      });
      if (!verified) {
        await logSecurityEvent({ eventType: "XSS_INJECTION", severity: "high", req, details: "PayPal webhook signature verification failed" });
        res.status(401).json({ error: "Invalid signature" });
        return;
      }
      const eventType = stringField(body.event_type);
      const resource = (body.resource ?? {}) as Record<string, unknown>;
      // Match by custom_id/reference or by PayPal order id.
      const customId = stringField(resource.custom_id) || stringField(((resource.purchase_units as Array<Record<string, unknown>> | undefined)?.[0]?.payments as Record<string, unknown> | undefined)?.custom_id);
      const invoiceId = stringField(resource.invoice_id) || stringField(resource.supplementary_data);
      const orderId = stringField(resource.id);
      const tx = await prisma.paymentTransaction.findFirst({
        where: {
          gatewayId: gateway.id,
          OR: [
            ...(customId ? [{ reference: customId }] : []),
            ...(invoiceId ? [{ reference: invoiceId }] : []),
            ...(orderId ? [{ providerRef: orderId }] : []),
          ],
        },
      });
      if (!tx) {
        res.json({ received: true, ignored: true });
        return;
      }
      if (eventType === "PAYMENT.CAPTURE.COMPLETED" || eventType === "CHECKOUT.ORDER.APPROVED" || eventType === "PAYMENT.CAPTURE.DENIED") {
        if (eventType === "PAYMENT.CAPTURE.COMPLETED") {
          await confirmPayment(gateway.id, {
            reference: tx.reference,
            providerRef: orderId || tx.providerRef || undefined,
            customerEmail: tx.customerEmail ?? undefined,
          });
        } else if (eventType === "PAYMENT.CAPTURE.DENIED") {
          await failPayment(gateway.id, tx.reference, "PayPal capture denied");
        }
      }
      res.json({ received: true });
      return;
    }

    // CUSTOM gateway: verify HMAC-SHA256 signature with the configured webhook secret.
    const secret = readSecret(gateway.webhookSecret) ?? readSecret(gateway.secretKey);
    if (!secret) {
      res.status(503).json({ error: "Webhook secret not configured for this gateway" });
      return;
    }
    const signature =
      (typeof req.headers["x-webhook-signature"] === "string" && req.headers["x-webhook-signature"]) ||
      (typeof req.headers["x-signature"] === "string" && req.headers["x-signature"]) ||
      (typeof req.headers["x-engivision-signature"] === "string" && req.headers["x-engivision-signature"]) ||
      undefined;
    if (!verifyHmacSha256(secret, rawBody, signature)) {
      await logSecurityEvent({ eventType: "XSS_INJECTION", severity: "high", req, details: `Webhook signature failed for ${gateway.slug}` });
      res.status(401).json({ error: "Invalid signature" });
      return;
    }
    const reference = stringField(body.reference) || stringField(body.tx_ref) || stringField(body.id);
    if (!reference) {
      res.status(400).json({ error: "Missing reference" });
      return;
    }
    const status = (stringField(body.status) || stringField(body.event)).toLowerCase();
    if (["paid", "success", "successful", "completed", "confirmed", "charge.success", "payment.success"].includes(status)) {
      const outcome = await confirmPayment(gateway.id, {
        reference,
        providerRef: stringField(body.providerRef) || stringField(body.transaction_id) || undefined,
        amount: typeof body.amount === "number" ? body.amount : undefined,
        currency: stringField(body.currency) || undefined,
        customerEmail: stringField(body.email) || undefined,
      });
      res.json({ received: true, upgraded: outcome.upgraded });
      return;
    }
    if (["failed", "cancelled", "canceled", "error"].includes(status)) {
      await failPayment(gateway.id, reference, status);
    }
    res.json({ received: true, ignored: true });
  } catch (error) {
    // Always 200 for webhooks that can't be processed to avoid infinite retries
    // except for genuine signature failures handled above.
    console.warn("[payments] webhook error", error);
    res.status(200).json({ received: true, error: "Webhook processing error" });
  }
});


