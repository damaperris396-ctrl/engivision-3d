import LegalLayout from "../../components/LegalLayout";
import { BUSINESS } from "../lib/business";

export function meta() {
  return [{ title: "Privacy Policy — Panda Draft" }];
}

export default function PrivacyPolicy() {
  return (
    <LegalLayout title="Privacy Policy" updatedAt="December 27, 2026" policyKey="privacy">
      <section>
        <h2 className="heading-tight text-lg font-semibold text-ink">1. Overview</h2>
        <p>
          {BUSINESS.name} (&ldquo;we&rdquo;, &ldquo;us&rdquo;) operates Panda Draft Studio 2.0. This policy explains what
          personal data we collect, why, how long we keep it, and the rights you have. We follow data-minimisation
          principles and collect only what is necessary to run the service.
        </p>
      </section>
      <section>
        <h2 className="heading-tight text-lg font-semibold text-ink">2. Data we collect</h2>
        <ul className="list-disc space-y-1.5 pl-5">
          <li><strong className="text-ink">Account data:</strong> email address, username, display name, hashed password, and an age-confirmation flag.</li>
          <li><strong className="text-ink">Content:</strong> floor plans you upload, generated 3D renders, and social videos you create.</li>
          <li><strong className="text-ink">Social connections:</strong> platform account identifiers and access/refresh tokens, encrypted at rest with AES-256-GCM.</li>
          <li><strong className="text-ink">Usage &amp; security:</strong> IP address, request timestamps, and rate-limit counters, processed to keep the service secure.</li>
        </ul>
      </section>
      <section>
        <h2 className="heading-tight text-lg font-semibold text-ink">3. Lawful basis</h2>
        <p>
          We process account and content data to perform our contract with you (providing the service), based on your
          consent (optional cookies, connecting social accounts), and our legitimate interest in securing and improving
          the service.
        </p>
      </section>
      <section>
        <h2 className="heading-tight text-lg font-semibold text-ink">4. Third-party processors</h2>
        <p>
          We share data only with processors that help us operate Panda Draft: cloud hosting and object storage, database
          and Redis infrastructure, AI model providers for render generation, and the social platforms you choose to
          connect. A current list is available on request.
        </p>
      </section>
      <section>
        <h2 className="heading-tight text-lg font-semibold text-ink">5. Retention</h2>
        <p>
          Account data is retained while your account is active. Deleting a project removes its database record and its
          stored 2D/3D media. Deleting your account erases your profile, projects, social tokens, and media files.
        </p>
      </section>
      <section>
        <h2 className="heading-tight text-lg font-semibold text-ink">6. Your rights</h2>
        <p>
          You may access, correct, export, or delete your data. You can delete your account at any time from User
          Settings (&ldquo;Delete My Account &amp; All Data&rdquo;). You may also contact{" "}
          <a href={`mailto:${BUSINESS.supportEmail}`} className="text-brand hover:underline">{BUSINESS.supportEmail}</a>.
        </p>
      </section>
      <section>
        <h2 className="heading-tight text-lg font-semibold text-ink">7. Children&rsquo;s privacy</h2>
        <p>
          Panda Draft is not directed to children under 13 (16 in the EU/UK). Accounts require age confirmation, and users
          under the applicable age require verifiable parental consent.
        </p>
      </section>
    </LegalLayout>
  );
}
