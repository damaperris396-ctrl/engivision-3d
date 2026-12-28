import LegalLayout from "../../components/LegalLayout";
import { BUSINESS } from "../lib/business";

export function meta() {
  return [{ title: "Refund & Cancellation Policy — Panda Draft" }];
}

export default function RefundPolicy() {
  return (
    <LegalLayout title="Refund & Cancellation Policy" updatedAt="December 27, 2026" policyKey="refund">
      <section>
        <h2 className="heading-tight text-lg font-semibold text-ink">1. Billing</h2>
        <p>
          Paid plans for {BUSINESS.name} are billed in advance on a recurring subscription basis unless stated
          otherwise at checkout. Prices, billing intervals, and taxes are shown before you confirm a purchase.
        </p>
      </section>
      <section>
        <h2 className="heading-tight text-lg font-semibold text-ink">2. Cancellation</h2>
        <p>
          You may cancel your subscription at any time from your account settings. Cancellation stops future renewals;
          you keep access to paid features until the end of the current billing period.
        </p>
      </section>
      <section>
        <h2 className="heading-tight text-lg font-semibold text-ink">3. Refund eligibility</h2>
        <ul className="list-disc space-y-1.5 pl-5">
          <li>If you were charged in error or did not receive access to a paid feature, contact us within 14 days of the charge.</li>
          <li>Subscription periods already used are generally non-refundable, except where required by applicable law.</li>
          <li>Refunds are issued to the original payment method.</li>
        </ul>
      </section>
      <section>
        <h2 className="heading-tight text-lg font-semibold text-ink">4. How to request a refund</h2>
        <p>
          Email <a href={`mailto:${BUSINESS.supportEmail}`} className="text-brand hover:underline">{BUSINESS.supportEmail}</a>{" "}
          with your account email and the charge details. We aim to respond within a reasonable time.
        </p>
      </section>
    </LegalLayout>
  );
}
