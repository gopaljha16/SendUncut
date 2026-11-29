import type { Metadata } from 'next';
import Link from 'next/link';
import { siteOrigin } from '../../public-topics';
import ThemeSwitch from '../../theme-switch';
import Calculator from './calculator';

const tools = ['transfer-time-calculator', 'video-file-size-calculator'];
const toolTitle = (slug: string) => (slug === 'video-file-size-calculator' ? 'Video file size calculator' : 'Transfer time calculator');
type Props = { params: Promise<{ calculator: string }> };

export function generateStaticParams() {
  return tools.map((calculator) => ({ calculator }));
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { calculator } = await params;
  const origin = siteOrigin();
  return {
    title: toolTitle(calculator),
    alternates: origin && { canonical: new URL('/tools/' + calculator + '/', origin) },
  };
}

export default async function CalculatorPage({ params }: Props) {
  const { calculator } = await params;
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
        <h1>{toolTitle(calculator)}</h1>
        <Calculator bitrate={calculator === 'video-file-size-calculator'} />
        <div className="workspace-actions">
          <Link className="button" href="/transfer/">Start a transfer</Link>
          <Link
            className="button secondary"
            href={calculator === 'video-file-size-calculator' ? '/tools/transfer-time-calculator/' : '/tools/video-file-size-calculator/'}
          >
            {calculator === 'video-file-size-calculator' ? 'Transfer time calculator' : 'Video size calculator'}
          </Link>
        </div>
      </section>
    </main>
  );
}
