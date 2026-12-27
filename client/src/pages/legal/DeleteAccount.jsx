import { Link } from 'react-router-dom';
import { APP_NAME, SUPPORT_EMAIL } from '../../utils/constants.js';
import { LegalPage } from './PrivacyPolicy.jsx';

/** Public page for Google Play's "account deletion URL": how to delete an account and what is kept. */
export default function DeleteAccount() {
  const subject = encodeURIComponent(`Delete my ${APP_NAME} account`);
  return (
    <LegalPage title={`Delete your ${APP_NAME} account`}>
      <p>You can delete your {APP_NAME} account yourself, from the app or the website, or ask us by email.</p>
      <section>
        <h2>In the app or on the website</h2>
        <ul>
          <li><b>Students:</b> open the menu, go to <b>Profile</b>, then <b>Delete account</b>.</li>
          <li><b>Librarians:</b> go to <b>Settings &rsaquo; My account</b>, then <b>Delete account</b>.</li>
          <li>Enter your password, type DELETE, and confirm.</li>
        </ul>
      </section>
      <section>
        <h2>By email</h2>
        <p>
          If you cannot sign in, email{' '}
          <a className="text-primary hover:underline" href={`mailto:${SUPPORT_EMAIL}?subject=${subject}`}>{SUPPORT_EMAIL}</a> from the email address on your account,
          with your name, mobile number and library name. We will confirm and delete the account within 30 days.
        </p>
      </section>
      <section>
        <h2>What is deleted</h2>
        <ul>
          <li>Your name, email address, mobile number, password, profile photo, ID type and number, and college.</li>
          <li>Your QR code, ID card, fingerprint device link, referral code, notifications and push tokens.</li>
          <li>Your open memberships, seat, locker and pending requests are ended or removed.</li>
        </ul>
      </section>
      <section>
        <h2>What is kept, and for how long</h2>
        <p>
          Payment receipts, paid membership records and attendance times stay with the library as its business and tax records, linked only to &quot;Deleted user&quot;,
          for up to 8 years or as the law requires. A library owner&apos;s request also closes the library, so we contact the owner first.
        </p>
      </section>
      <p className="text-sm text-slate-500">
        See also our <Link className="text-primary hover:underline" to="/privacy">Privacy Policy</Link>.
      </p>
    </LegalPage>
  );
}
