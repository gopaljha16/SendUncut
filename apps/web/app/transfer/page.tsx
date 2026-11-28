import type { Metadata } from 'next';
import Link from 'next/link';

export const metadata: Metadata = {
  title: 'Private transfer',
  robots: { index: false, follow: false },
  referrer: 'no-referrer',
};

export default function TransferPage() {
  return <main className="transfer-shell">
    <Link className="wordmark" href="/"><span className="logo-mark" aria-hidden />SendUncut</Link>
    <section className="transfer-card">
      <h1>Private transfer</h1>
      <p>The transfer workspace is being prepared. The direct-transfer spike is available separately for local testing.</p>
    </section>
  </main>;
}
