import { Link } from 'react-router-dom';
import { APP_NAME, SUPPORT_EMAIL } from '../../utils/constants.js';

const UPDATED = '26 December 2026';

export function LegalPage({ title, children }) {
  return (
    <div className="mx-auto max-w-3xl px-4 py-10">
      <h1 className="text-2xl font-bold text-slate-900 sm:text-3xl">{title}</h1>
      <p className="mt-1 text-sm text-slate-500">Last updated: {UPDATED}</p>
      <div className="mt-6 space-y-6 text-[15px] leading-relaxed text-slate-700 [&_h2]:mb-2 [&_h2]:text-lg [&_h2]:font-semibold [&_h2]:text-slate-900 [&_li]:ml-5 [&_li]:list-disc [&_ul]:space-y-1">{children}</div>
    </div>
  );
}

/** Public privacy policy (linked from Google Play and the site footer). */
export default function PrivacyPolicy() {
  return (
    <LegalPage title="Privacy Policy">
      <p>
        {APP_NAME} (&quot;the app&quot;, &quot;we&quot;) is used by self-study libraries and their students to manage seats, shifts, memberships, fees and
        attendance, on the web and in the Android app. This policy explains what data we collect and how we use it.
      </p>
      <section>
        <h2>Data we collect</h2>
        <ul>
          <li><b>Account details:</b> name, email address, mobile number and password (stored only as a secure hash).</li>
          <li><b>Profile details:</b> profile photo, college, and an ID type and number (such as Aadhaar or PAN), if you add them; the date you joined the library; the library&apos;s name, address, logo and UPI ID for library accounts.</li>
          <li><b>Membership and payment records:</b> plans, seats, shifts, lockers, due dates, amounts, the UPI transaction reference (UTR) and any payment screenshot you upload.</li>
          <li><b>Attendance:</b> check-in and check-out times, recorded by QR code or by the library&apos;s fingerprint device. We store only the user number of the fingerprint device. Your fingerprint stays inside the library&apos;s device and is never sent to us.</li>
          <li><b>Device data:</b> a push notification token, and the advertising ID and basic device and usage data that Google AdMob collects to show ads.</li>
        </ul>
      </section>
      <section>
        <h2>How we use it</h2>
        <p>To run your library membership: show your seat and dues, record payments and attendance, create ID cards and receipts, send announcements and reminders, keep the service secure, and show ads that keep the app free.</p>
      </section>
      <section>
        <h2>Who can see it</h2>
        <p>
          The owner and librarians of your library can see the data of their own library&apos;s students. Other libraries cannot. Students of your library can see
          your name, profile photo, study hours and study streak on its monthly Top 10 list; you can turn this off on the Top 10 page. We do not sell personal data. We share it
          only with service providers that run the service for us: cloud hosting and database (Render, Vercel, MongoDB Atlas), file storage (Supabase), email and SMS
          delivery, and Google AdMob for ads (see{' '}
          <a className="text-primary hover:underline" href="https://policies.google.com/technologies/partner-sites" target="_blank" rel="noreferrer">
            how Google uses data
          </a>
          ). Payments go directly from you to the library&apos;s own UPI ID; we do not process or hold your money.
        </p>
      </section>
      <section>
        <h2>Security</h2>
        <p>All data is sent over HTTPS. Passwords are hashed. Access is limited by role and by library.</p>
      </section>
      <section>
        <h2>Keeping and deleting your data</h2>
        <p>
          We keep your data while your account is active. You can delete your account at any time from your profile in the app or on the website, or by email. See{' '}
          <Link className="text-primary hover:underline" to="/delete-account">Delete your account</Link> for the steps and what is kept.
        </p>
      </section>
      <section>
        <h2>Children</h2>
        <p>The service is not meant for children under 13.</p>
      </section>
      <section>
        <h2>Changes</h2>
        <p>We may update this policy and will change the date at the top when we do.</p>
      </section>
      <section>
        <h2>Contact</h2>
        <p>
          Questions or requests: <a className="text-primary hover:underline" href={`mailto:${SUPPORT_EMAIL}`}>{SUPPORT_EMAIL}</a>
        </p>
      </section>
    </LegalPage>
  );
}
