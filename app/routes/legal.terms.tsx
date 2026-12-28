import LegalLayout from "../../components/LegalLayout";
import { BUSINESS } from "../lib/business";

export function meta() {
  return [{ title: "Terms of Service — Panda Draft" }];
}

export default function TermsOfService() {
  return (
    <LegalLayout title="Terms of Service" updatedAt="December 27, 2026" policyKey="terms">
      <section>
        <h2 className="heading-tight text-lg font-semibold text-ink">1. Acceptance</h2>
        <p>
          By creating an account or using {BUSINESS.name} (&ldquo;Panda Draft Studio 2.0&rdquo;), you agree to these Terms.
          If you do not agree, do not use the service.
        </p>
      </section>
      <section>
        <h2 className="heading-tight text-lg font-semibold text-ink">2. Acceptable use</h2>
        <p>You agree not to upload unlawful, infringing, or harmful content; not to abuse or overload the service; and to comply with the policies of any social platform you connect.</p>
      </section>
      <section>
        <h2 className="heading-tight text-lg font-semibold text-ink">3. Intellectual property</h2>
        <p>
          You retain ownership of the 2D floor plans and sketches you upload and of the 3D renders and videos generated
          from them. You grant us a limited licence to process your content solely to provide the service. You are
          responsible for ensuring you have the rights to any floor plan you upload.
        </p>
      </section>
      <section>
        <h2 className="heading-tight text-lg font-semibold text-ink">4. Service availability</h2>
        <p>
          We work to keep the service available but do not guarantee uninterrupted access. Features may change,
          and AI-generated results may vary.
        </p>
      </section>
      <section>
        <h2 className="heading-tight text-lg font-semibold text-ink">5. Suspension &amp; termination</h2>
        <p>We may suspend or terminate accounts that violate these Terms. You may delete your account at any time.</p>
      </section>
      <section>
        <h2 className="heading-tight text-lg font-semibold text-ink">6. Limitation of liability</h2>
        <p>
          To the extent permitted by law, {BUSINESS.name} is not liable for indirect or consequential damages arising
          from use of the service.
        </p>
      </section>
      <section>
        <h2 className="heading-tight text-lg font-semibold text-ink">7. Contact</h2>
        <p>Questions about these Terms: <a href={`mailto:${BUSINESS.supportEmail}`} className="text-brand hover:underline">{BUSINESS.supportEmail}</a>.</p>
      </section>
    </LegalLayout>
  );
}
