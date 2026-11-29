import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { siteOrigin, topics } from '../public-topics';
import ThemeSwitch from '../theme-switch';

type Props = { params: Promise<{ topic: string }> };

function contentFor(key: string) {
  return Object.hasOwn(topics, key) ? topics[key as keyof typeof topics] : undefined;
}

export function generateStaticParams() {
  return Object.keys(topics).map((topic) => ({ topic }));
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { topic } = await params;
  const content = contentFor(topic);
  const origin = siteOrigin();
  if (!content) return {};
  const url = origin ? new URL('/' + topic + '/', origin) : undefined;
  return {
    title: content.title,
    description: content.intro,
    alternates: url && { canonical: url },
    openGraph: { title: content.title, description: content.intro, url },
  };
}

export default async function TopicPage({ params }: Props) {
  const content = contentFor((await params).topic);
  if (!content) notFound();
  return (
    <main className="transfer-shell">
      <div className="transfer-topbar">
        <Link className="wordmark" href="/">
          <span className="logo-mark" aria-hidden="true" />
          SendUncut
        </Link>
        <ThemeSwitch />
      </div>
      <article className="transfer-card workspace">
        <h1>{content.title}</h1>
        <p className="hero-lead">{content.intro}</p>
        {content.details.map((detail) => (
          <p key={detail}>{detail}</p>
        ))}
        <div className="workspace-actions">
          <Link className="button" href="/transfer/">Start a transfer</Link>
          <Link className="button secondary" href="/tools/transfer-time-calculator/">Estimate transfer time</Link>
        </div>
      </article>
    </main>
  );
}
