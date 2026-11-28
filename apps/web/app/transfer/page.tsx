import type { Metadata } from 'next';
import Link from 'next/link';
import Workspace from './workspace';

export const metadata: Metadata = {
  title: 'Private transfer',
  robots: { index: false, follow: false },
  referrer: 'no-referrer',
};

export default function TransferPage() {
  return <main className="transfer-shell">
    <Link className="wordmark" href="/"><span className="logo-mark" aria-hidden />SendUncut</Link>
    <section className="transfer-card">
      <Workspace />
    </section>
  </main>;
}
