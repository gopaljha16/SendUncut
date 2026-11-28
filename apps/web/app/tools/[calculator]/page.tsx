import type { Metadata } from 'next';
import Link from 'next/link';
import { siteOrigin } from '../../public-topics';
import Calculator from './calculator';

const tools = ['transfer-time-calculator', 'video-file-size-calculator'];
const toolTitle = (slug: string) => slug === 'video-file-size-calculator' ? 'Video file size calculator' : 'Transfer time calculator';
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
  return <main className="transfer-shell">
    <Link className="wordmark" href="/"><span className="logo-mark" aria-hidden />SendUncut</Link>
    <section className="transfer-card">
      <h1>{toolTitle(calculator)}</h1>
      <Calculator bitrate={calculator === 'video-file-size-calculator'} />
      <Link className="button" href="/transfer/">Start a transfer</Link>
    </section>
  </main>;
}
