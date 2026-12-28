import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Link, useOutletContext } from "react-router";
import {
  BadgeCheck,
  Check,
  CreditCard,
  Loader2,
  Lock,
  Phone,
  ShieldCheck,
  Sparkles,
  X,
} from "lucide-react";

import type { AuthContext } from "../../type";
import {
  api,
  type AdminSubscriptionPlan,
  type CheckoutResult,
  type PublicPaymentGateway,
} from "../lib/api";
import Navbar from "../../components/Navbar";
import Button from "../../components/ui/Button";

export function meta() {
  return [
    { title: "Pricing & Plans — Panda Draft Studio 2.0" },
    {
      name: "description",
      content:
        "Choose a Panda Draft Studio 2.0 plan. Pay directly via Paystack, M-Pesa STK Push, PayPal or a custom gateway — your subscription upgrades automatically.",
    },
  ];
}

type PendingCheckout = {
  plan: AdminSubscriptionPlan;
  gateway: PublicPaymentGateway;
  reference: string;
  result: CheckoutResult;
};

const FEATURE_LABELS: Array<{ key: keyof Pick<AdminSubscriptionPlan, "featureMechanicLab" | "featureHouseDirector" | "featureSocialPosting" | "feature4kExport">; label: string }> = [
  { key: "featureMechanicLab", label: "Mechanic Lab" },
  { key: "featureHouseDirector", label: "House Video Director" },
  { key: "featureSocialPosting", label: "Autonomous Social Posting" },
  { key: "feature4kExport", label: "4K Export" },
];

function planPrice(plan: AdminSubscriptionPlan, currency: "KES" | "USD"): number {
  if (currency === "USD") return plan.priceUsd > 0 ? plan.priceUsd : plan.priceKes;
  return plan.priceKes > 0 ? plan.priceKes : plan.priceUsd;
}

function formatMoney(amount: number, currency: "KES" | "USD"): string {
  if (amount <= 0) return "Free";
  return currency === "USD" ? `$${amount.toFixed(2)}` : `KES ${amount.toLocaleString()}`;
}

export default function PricingRoute() {
  const { isSignedIn, username, userId } = useOutletContext<AuthContext>();
  const [plans, setPlans] = useState<AdminSubscriptionPlan[]>([]);
  const [gateways, setGateways] = useState<PublicPaymentGateway[]>([]);
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState<string | null>(null);

  const [activePlan, setActivePlan] = useState<AdminSubscriptionPlan | null>(null);
  const [selectedGatewayId, setSelectedGatewayId] = useState<string>("");
  const [currency, setCurrency] = useState<"KES" | "USD">("KES");
  const [phone, setPhone] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState<PendingCheckout | null>(null);
  const [verifying, setVerifying] = useState(false);

  const load = useCallback(async () => {
    try {
      const [plansRes, gatewaysRes] = await Promise.all([api.payments.plans(), api.payments.gateways()]);
      setPlans(plansRes.plans);
      setGateways(gatewaysRes.gateways);
    } catch {
      setPlans([]);
      setGateways([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  // Handle Paystack callback (?reference=…) / PayPal return (?paypal=return&reference=…).
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const reference = params.get("reference") || params.get("trxref");
    const paypalState = params.get("paypal");
    if (!reference) return;
    if (paypalState === "cancel") {
      setNotice("PayPal checkout was cancelled. You can try again whenever you are ready.");
      return;
    }
    let cancelled = false;
    setVerifying(true);
    void (async () => {
      try {
        const res = await api.payments.verify(reference);
        if (cancelled) return;
        if (res.status === "PAID") {
          setNotice(`Payment confirmed — your plan is now active. Reference ${reference}.`);
        } else if (res.status === "FAILED") {
          setNotice(`Payment for ${reference} did not complete. No charge was applied.`);
        } else if (res.pending) {
          setNotice(res.message || "Payment is still processing. Check your M-Pesa phone to complete the prompt.");
        }
      } catch {
        if (!cancelled) setNotice("We could not verify that payment yet. Please check your plan status in a moment.");
      } finally {
        if (!cancelled) setVerifying(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const openCheckout = (plan: AdminSubscriptionPlan) => {
    if (!isSignedIn) {
      setNotice("Please sign in (top-right Log In) before checking out so your plan can be activated automatically.");
      return;
    }
    if (plan.priceKes <= 0 && plan.priceUsd <= 0) {
      setNotice(`You are on ${plan.name}. Pick a paid plan to upgrade.`);
      return;
    }
    const activeGateways = gateways.filter((g) => g.id);
    if (activeGateways.length === 0) {
      setNotice("No payment gateways are active yet. Please contact support.");
      return;
    }
    setError(null);
    setPending(null);
    setPhone("");
    setActivePlan(plan);
    const first = activeGateways[0]!;
    setSelectedGatewayId(first.id);
    const preferred = first.currency === "USD" ? "USD" : "KES";
    setCurrency(planPrice(plan, preferred) > 0 ? preferred : preferred === "USD" ? "KES" : "USD");
  };

  const selectedGateway = gateways.find((g) => g.id === selectedGatewayId) ?? null;

  /** Loads the Paystack inline script and pops up the checkout widget. */
  const openPaystackPopup = async (checkout: NonNullable<CheckoutResult["paystack"]>) => {
    const existing = (window as unknown as { PaystackPop?: { setup: (opts: Record<string, unknown>) => { openIframe: () => void } } }).PaystackPop;
    if (!existing) {
      await new Promise<void>((resolve, reject) => {
        const script = document.createElement("script");
        script.src = "https://js.paystack.co/v1/inline.js";
        script.async = true;
        script.onload = () => resolve();
        script.onerror = () => reject(new Error("Unable to load the Paystack checkout script"));
        document.body.appendChild(script);
      });
    }
    const pop = (window as unknown as { PaystackPop?: { setup: (opts: Record<string, unknown>) => { openIframe: () => void } } }).PaystackPop;
    if (!pop) throw new Error("Paystack checkout is unavailable");
    const handler = pop.setup({
      key: checkout.publicKey,
      email: checkout.email,
      amount: checkout.amountMinor,
      currency: checkout.currency,
      ref: checkout.reference,
      metadata: { plan: checkout.planName },
      callback: () => {
        window.location.assign(`/pricing?reference=${encodeURIComponent(checkout.reference)}`);
      },
      onClose: () => {
        setError("Payment window was closed before completing the payment.");
      },
    });
    handler.openIframe();
  };

  const startCheckout = async (event: FormEvent) => {
    event.preventDefault();
    if (!activePlan || !selectedGateway) return;
    setSubmitting(true);
    setError(null);
    try {
      const res = await api.payments.checkout({
        planId: activePlan.id,
        gatewayId: selectedGateway.id,
        currency,
        phone: phone.trim() || undefined,
        callbackUrl: `${window.location.origin}/pricing`,
      });
      const { checkout, reference } = res;

      if (checkout.mode === "paystack_popup" && checkout.paystack?.publicKey) {
        await openPaystackPopup(checkout.paystack);
        setPending({ plan: activePlan, gateway: selectedGateway, reference, result: checkout });
        return;
      }
      if ((checkout.mode === "paystack_redirect" || checkout.mode === "paypal_redirect" || checkout.mode === "custom_link") && checkout.redirectUrl) {
        const target = checkout.mode === "custom_link" ? checkout.redirectUrl : `${checkout.redirectUrl}`;
        if (checkout.mode === "custom_link") {
          window.open(target, "_blank", "noopener,noreferrer");
          setPending({ plan: activePlan, gateway: selectedGateway, reference, result: checkout });
          return;
        }
        window.location.assign(target);
        return;
      }
      // M-Pesa STK Push or manual confirmation → show waiting state in the modal.
      setPending({ plan: activePlan, gateway: selectedGateway, reference, result: checkout });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to start checkout");
    } finally {
      setSubmitting(false);
    }
  };

  const pollPayment = async (reference: string) => {
    setVerifying(true);
    setError(null);
    try {
      for (let attempt = 0; attempt < 6; attempt += 1) {
        const res = await api.payments.verify(reference);
        if (res.status === "PAID") {
          setNotice(`Payment confirmed — welcome to ${activePlan?.name ?? "your new plan"}! Reference ${reference}.`);
          setPending(null);
          setActivePlan(null);
          return;
        }
        if (res.status === "FAILED") {
          setError("The payment was not completed. Check your M-Pesa phone and try again.");
          return;
        }
        await new Promise((resolve) => window.setTimeout(resolve, 2000));
      }
      setError("Still waiting for payment confirmation. Complete the prompt on your phone, then click Check status again.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to verify payment");
    } finally {
      setVerifying(false);
    }
  };

  const closeModal = () => {
    setActivePlan(null);
    setPending(null);
    setError(null);
  };

  const currentPrice = activePlan ? planPrice(activePlan, currency) : 0;

  return (
    <div className="graph-paper min-h-dvh">
      <Navbar />
      <main className="mx-auto max-w-7xl px-4 py-10 sm:px-6 lg:px-8">
        <div className="text-center">
          <p className="micro-label text-brand">Pricing &amp; Plans</p>
          <h1 className="heading-tight mx-auto mt-2 max-w-3xl text-3xl font-semibold text-ink sm:text-4xl">
            Choose the plan that fits your studio
          </h1>
          <p className="mx-auto mt-3 max-w-2xl text-sm leading-6 text-ink-muted">
            Start free, upgrade when you need more renders or advanced tools. Payments are processed directly by our configured
            gateways — Paystack, M-Pesa, PayPal — and your plan activates automatically on confirmation.
          </p>
          {isSignedIn ? (
            <p className="mt-3 text-xs text-ink-faint">Signed in as {username ?? "designer"} — ready to checkout.</p>
          ) : (
            <p className="mt-3 text-xs text-ink-faint">
              <Link to="/" className="font-semibold text-brand hover:underline">Sign in</Link> before checking out so your plan can be activated automatically.
            </p>
          )}
        </div>

        {verifying ? (
          <p className="mx-auto mt-6 inline-flex w-full items-center justify-center gap-2 text-sm text-ink-muted" role="status">
            <Loader2 className="size-4 animate-spin" aria-hidden="true" /> Verifying your payment…
          </p>
        ) : null}
        {notice ? (
          <div className="mx-auto mt-6 flex max-w-2xl items-start gap-2 rounded-xl border border-success/30 bg-success/10 px-4 py-3 text-sm text-success" role="status">
            <BadgeCheck className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
            <span>{notice}</span>
          </div>
        ) : null}

        {loading ? (
          <div className="mt-10 flex items-center justify-center gap-2 text-sm text-ink-muted">
            <Loader2 className="size-4 animate-spin" aria-hidden="true" /> Loading plans…
          </div>
        ) : plans.length === 0 ? (
          <p className="mt-10 text-center text-sm text-ink-muted">No plans are available right now. Please check back soon.</p>
        ) : (
          <div className="mt-10 grid gap-5 md:grid-cols-2 lg:grid-cols-3">
            {plans.map((plan) => {
              const isFree = plan.priceKes <= 0 && plan.priceUsd <= 0;
              return (
                <section
                  key={plan.id}
                  className={[
                    "studio-card flex flex-col p-6",
                    plan.isDefault ? "border-brand/40 ring-1 ring-brand/20" : "",
                  ].join(" ")}
                >
                  <div className="flex items-center justify-between gap-2">
                    <h2 className="heading-tight text-lg font-semibold text-ink">{plan.name}</h2>
                    {plan.isDefault ? (
                      <span className="status-pill border-brand/30 bg-brand-soft text-brand">Starter</span>
                    ) : null}
                  </div>
                  <p className="mt-1 min-h-[40px] text-xs leading-5 text-ink-muted">{plan.description || "Panda Draft Studio subscription."}</p>

                  <div className="mt-4">
                    <p className="heading-tight text-3xl font-semibold tabular-nums text-ink">
                      {isFree ? "Free" : formatMoney(plan.priceKes > 0 ? plan.priceKes : plan.priceUsd, plan.priceKes > 0 ? "KES" : "USD")}
                    </p>
                    {!isFree && plan.priceKes > 0 && plan.priceUsd > 0 ? (
                      <p className="mt-0.5 text-xs text-ink-muted">or ${plan.priceUsd.toFixed(2)} USD</p>
                    ) : null}
                    <p className="mt-0.5 text-xs text-ink-faint">
                      {isFree ? "forever" : `per ${plan.interval === "yearly" ? "year" : "month"}`}
                    </p>
                  </div>

                  <ul className="mt-5 flex-1 space-y-2 text-sm text-ink">
                    <li className="flex items-start gap-2">
                      <Check className="mt-0.5 size-4 shrink-0 text-brand" aria-hidden="true" />
                      {plan.renderCreditsLimit === 0 ? "Unlimited 3D renders" : `${plan.renderCreditsLimit} 3D render${plan.renderCreditsLimit === 1 ? "" : "s"} / month`}
                    </li>
                    <li className="flex items-start gap-2">
                      <Check className="mt-0.5 size-4 shrink-0 text-brand" aria-hidden="true" />
                      Basic 2D→3D preview
                    </li>
                    {FEATURE_LABELS.map((feature) =>
                      plan[feature.key] ? (
                        <li key={feature.key} className="flex items-start gap-2">
                          <Check className="mt-0.5 size-4 shrink-0 text-brand" aria-hidden="true" />
                          {feature.label}
                        </li>
                      ) : (
                        <li key={feature.key} className="flex items-start gap-2 text-ink-faint">
                          <X className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
                          {feature.label}
                        </li>
                      ),
                    )}
                  </ul>

                  <div className="mt-6">
                    {isFree ? (
                      <Button variant="outline" size="md" className="w-full" disabled>
                        Included free
                      </Button>
                    ) : (
                      <Button variant="primary" size="md" className="w-full" onClick={() => openCheckout(plan)} leftIcon={<Sparkles className="size-4" aria-hidden="true" />}>
                        Choose {plan.name}
                      </Button>
                    )}
                  </div>
                </section>
              );
            })}
          </div>
        )}

        <div className="mx-auto mt-10 flex max-w-2xl flex-wrap items-center justify-center gap-4 text-xs text-ink-muted">
          <span className="inline-flex items-center gap-1.5"><ShieldCheck className="size-4 text-brand" aria-hidden="true" /> Webhook-verified payments</span>
          <span className="inline-flex items-center gap-1.5"><Lock className="size-4 text-brand" aria-hidden="true" /> Secrets encrypted (AES-256-GCM)</span>
          <span className="inline-flex items-center gap-1.5"><CreditCard className="size-4 text-brand" aria-hidden="true" /> Direct payout to the owner</span>
        </div>
      </main>

      {/* Checkout modal */}
      {activePlan ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-ink/50 p-4 backdrop-blur-sm" role="dialog" aria-modal="true" aria-label={`Checkout — ${activePlan.name}`}>
          <div className="max-h-[90dvh] w-full max-w-lg overflow-y-auto rounded-2xl border border-line bg-white p-6 shadow-2xl">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="micro-label text-brand">Checkout</p>
                <h2 className="heading-tight text-xl font-semibold text-ink">{activePlan.name}</h2>
                <p className="mt-1 text-xs text-ink-muted">
                  {activePlan.interval === "yearly" ? "Yearly" : "Monthly"} billing · {activePlan.renderCreditsLimit === 0 ? "Unlimited renders" : `${activePlan.renderCreditsLimit} renders/mo`}
                </p>
              </div>
              <button type="button" onClick={closeModal} className="rounded-lg p-1.5 text-ink-muted hover:bg-workspace hover:text-ink" aria-label="Close checkout">
                <X className="size-5" aria-hidden="true" />
              </button>
            </div>

            {pending ? (
              <div className="mt-5 space-y-4">
                <div className="rounded-xl border border-line bg-workspace p-4 text-sm text-ink">
                  {pending.result.mode === "mpesa_stk" ? (
                    <>
                      <p className="font-semibold text-ink">M-Pesa STK Push sent</p>
                      <p className="mt-1 text-xs leading-5 text-ink-muted">
                        {pending.result.message || "Check your phone and enter your M-Pesa PIN to complete the payment."}
                      </p>
                      {pending.result.mpesa?.simulated ? (
                        <p className="mt-2 rounded-lg bg-amber-50 px-2 py-1 text-[11px] text-amber-700">
                          Sandbox mode is active — switch the gateway to Live in Admin → Payments for real STK prompts.
                        </p>
                      ) : null}
                    </>
                  ) : pending.result.mode === "paystack_popup" ? (
                    <>
                      <p className="font-semibold text-ink">Complete the Paystack checkout window</p>
                      <p className="mt-1 text-xs leading-5 text-ink-muted">Finish the payment in the secured Paystack popup. Your plan activates automatically.</p>
                    </>
                  ) : pending.result.mode === "custom_link" ? (
                    <>
                      <p className="font-semibold text-ink">Complete your payment</p>
                      <p className="mt-1 text-xs leading-5 text-ink-muted">{pending.result.message}</p>
                      {pending.result.link ? (
                        <a href={pending.result.link} target="_blank" rel="noopener noreferrer" className="mt-2 inline-flex text-xs font-semibold text-brand hover:underline">
                          Re-open payment page
                        </a>
                      ) : null}
                    </>
                  ) : (
                    <>
                      <p className="font-semibold text-ink">Waiting for payment confirmation</p>
                      <p className="mt-1 text-xs leading-5 text-ink-muted">{pending.result.message || "Your payment is processing."}</p>
                    </>
                  )}
                  <p className="mt-3 font-mono text-[11px] text-ink-muted">Reference: {pending.reference}</p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <Button variant="primary" size="md" disabled={verifying} onClick={() => void pollPayment(pending.reference)} leftIcon={verifying ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : <BadgeCheck className="size-4" aria-hidden="true" />}>
                    {verifying ? "Checking…" : "Check payment status"}
                  </Button>
                  <Button variant="outline" size="md" onClick={closeModal}>Close</Button>
                </div>
              </div>
            ) : (
              <form onSubmit={startCheckout} className="mt-5 space-y-4">
                {/* Currency switch */}
                <div>
                  <p className="micro-label">Currency</p>
                  <div className="mt-1.5 inline-flex rounded-lg border border-line bg-workspace p-1">
                    {(["KES", "USD"] as const).map((code) => (
                      <button
                        key={code}
                        type="button"
                        onClick={() => setCurrency(code)}
                        className={[
                          "rounded-md px-3 py-1.5 text-xs font-semibold studio-transition",
                          currency === code ? "bg-brand text-white shadow-sm" : "text-ink-muted hover:text-ink",
                        ].join(" ")}
                      >
                        {code}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Gateway selection */}
                <div>
                  <p className="micro-label">Pay with</p>
                  <div className="mt-1.5 space-y-2">
                    {gateways.map((gateway) => (
                      <label
                        key={gateway.id}
                        className={[
                          "flex cursor-pointer items-start gap-3 rounded-xl border p-3 studio-transition",
                          selectedGatewayId === gateway.id ? "border-brand bg-brand-soft" : "border-line bg-white hover:border-brand/40",
                        ].join(" ")}
                      >
                        <input
                          type="radio"
                          name="gateway"
                          value={gateway.id}
                          checked={selectedGatewayId === gateway.id}
                          onChange={() => setSelectedGatewayId(gateway.id)}
                          className="mt-1 size-4 accent-brand"
                        />
                        <span className="min-w-0">
                          <span className="block text-sm font-semibold text-ink">{gateway.name}</span>
                          <span className="block text-xs leading-5 text-ink-muted">
                            {gateway.provider === "MPESA"
                              ? "M-Pesa STK Push to your phone"
                              : gateway.provider === "PAYSTACK"
                                ? "Card, bank & M-Pesa via Paystack"
                                : gateway.provider === "PAYPAL"
                                  ? "PayPal / card (USD)"
                                  : gateway.description || "Custom payment provider"}
                          </span>
                        </span>
                      </label>
                    ))}
                  </div>
                </div>

                {/* M-Pesa phone prompt */}
                {selectedGateway?.provider === "MPESA" ? (
                  <div>
                    <label htmlFor="mpesa-phone" className="micro-label block">
                      <span className="inline-flex items-center gap-1.5"><Phone className="size-3.5" aria-hidden="true" /> M-Pesa phone number</span>
                    </label>
                    <input
                      id="mpesa-phone"
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      className="studio-input mt-1.5"
                      placeholder="254712345678 or 0712345678"
                      required
                    />
                    <p className="mt-1 text-[11px] text-ink-muted">You will receive an STK push prompt on this phone to enter your M-Pesa PIN.</p>
                  </div>
                ) : null}

                {selectedGateway?.provider === "PAYPAL" && currency !== "USD" ? (
                  <p className="rounded-lg border border-line bg-workspace px-3 py-2 text-[11px] text-ink-muted">
                    PayPal orders are billed in USD ({formatMoney(activePlan.priceUsd, "USD")}). Switch currency to USD for the exact PayPal amount.
                  </p>
                ) : null}

                <div className="rounded-xl border border-line bg-workspace p-4">
                  <div className="flex items-center justify-between text-sm">
                    <span className="text-ink-muted">Total due today</span>
                    <span className="heading-tight text-lg font-semibold tabular-nums text-ink">{formatMoney(currentPrice, currency)}</span>
                  </div>
                  <p className="mt-1 text-[11px] text-ink-muted">
                    Plan: {activePlan.name} · billed {activePlan.interval === "yearly" ? "yearly" : "monthly"}
                  </p>
                </div>

                {error ? <p role="alert" className="text-sm text-danger">{error}</p> : null}

                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    type="submit"
                    variant="primary"
                    size="md"
                    disabled={submitting || !selectedGateway || currentPrice <= 0}
                    leftIcon={submitting ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : <Lock className="size-4" aria-hidden="true" />}
                  >
                    {submitting ? "Starting checkout…" : `Pay ${formatMoney(currentPrice, currency)}`}
                  </Button>
                  <Button type="button" variant="outline" size="md" onClick={closeModal}>Cancel</Button>
                </div>
                {userId ? <p className="text-[11px] text-ink-faint">Account: {username ?? userId}</p> : null}
              </form>
            )}
          </div>
        </div>
      ) : null}
    </div>
  );
}
