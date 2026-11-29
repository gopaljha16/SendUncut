import type { Metadata } from 'next';
import Link from 'next/link';
import Workspace from './workspace';
import ThemeSwitch from '../theme-switch';

export const metadata: Metadata = {
  title: 'Private transfer',
  robots: { index: false, follow: false },
  referrer: 'no-referrer',
};

export default function TransferPage() {
  return (
    <main className="transfer-shell">
      <div className="transfer-topbar">
        <Link className="wordmark" href="/">
          <span className="logo-mark" aria-hidden="true" />
          SendUncut
        </Link>
        <ThemeSwitch />
      </div>
      <section className="transfer-card">
        <Workspace />
      </section>
    </main>
  );
}
