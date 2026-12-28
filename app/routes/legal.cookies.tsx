import LegalLayout from "../../components/LegalLayout";
import { BUSINESS } from "../lib/business";

export function meta() {
  return [{ title: "Cookie Policy — Panda Draft" }];
}

export default function CookiePolicy() {
  return (
    <LegalLayout title="Cookie Policy" updatedAt="December 27, 2026" policyKey="cookies">
      <section>
        <h2 className="heading-tight text-lg font-semibold text-ink">1. What cookies are</h2>
        <p>
          Cookies are small text files stored on your device. {BUSINESS.name} uses a small number of cookies and similar
          technologies to operate Panda Draft Studio 2.0.
        </p>
      </section>
      <section>
        <h2 className="heading-tight text-lg font-semibold text-ink">2. Cookie categories</h2>
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-line text-ink">
                <th className="py-2 pr-4 font-semibold">Category</th>
                <th className="py-2 pr-4 font-semibold">Purpose</th>
                <th className="py-2 font-semibold">Consent</th>
              </tr>
            </thead>
            <tbody>
              <tr className="border-b border-line">
                <td className="py-2 pr-4 font-medium text-ink">Strictly necessary</td>
                <td className="py-2 pr-4">Keeps you signed in (<code className="rounded bg-workspace px-1 text-xs">panda_draft_session</code>) and protects forms from abuse.</td>
                <td className="py-2">Always on</td>
              </tr>
              <tr className="border-b border-line">
                <td className="py-2 pr-4 font-medium text-ink">Functional</td>
                <td className="py-2 pr-4">Remembers UI preferences such as your selected interior style.</td>
                <td className="py-2">Opt-in via banner</td>
              </tr>
              <tr>
                <td className="py-2 pr-4 font-medium text-ink">Analytics</td>
                <td className="py-2 pr-4">Helps us understand aggregate product usage.</td>
                <td className="py-2">Opt-in via banner</td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>
      <section>
        <h2 className="heading-tight text-lg font-semibold text-ink">3. Managing your preferences</h2>
        <p>
          You can change your cookie choices at any time using the cookie consent banner. Non-essential cookies are
          blocked until you explicitly grant consent. You can also clear cookies in your browser settings.
        </p>
      </section>
      <section>
        <h2 className="heading-tight text-lg font-semibold text-ink">4. Contact</h2>
        <p>Questions about this policy: <a href={`mailto:${BUSINESS.supportEmail}`} className="text-brand hover:underline">{BUSINESS.supportEmail}</a>.</p>
      </section>
    </LegalLayout>
  );
}
