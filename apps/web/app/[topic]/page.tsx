import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ArrowRight, Calculator } from 'lucide-react';
import { PageShell } from '@/components/page-shell';
import { buttonVariants } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { shareImages, siteOrigin, topics, type Topic } from '../public-topics';

type Props = { params: Promise<{ topic: string }> };

function contentFor(key: string): Topic | undefined {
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
    openGraph: { title: content.title, description: content.intro, url, images: shareImages() },
  };
}

export default async function TopicPage({ params }: Props) {
  const content = contentFor((await params).topic);
  if (!content) notFound();
  return (
    <PageShell>
      <Card className="shadow-xl shadow-black/20">
        <CardContent className="p-6 sm:p-8">
          <article className="space-y-4">
            <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">{content.title}</h1>
            <p className="text-base text-muted-foreground leading-relaxed">{content.intro}</p>
            <div className="space-y-3 pt-1">
              {content.details.map((detail) => (
                <p key={detail} className="text-sm text-foreground/90 leading-relaxed">
                  {detail}
                </p>
              ))}
            </div>
            {content.sections?.map((section) => (
              <section key={section.heading} className="space-y-2 pt-3">
                <h2 className="text-lg font-semibold tracking-tight">{section.heading}</h2>
                <ul className="list-disc space-y-1.5 pl-5 text-sm leading-relaxed text-foreground/90">
                  {section.points.map((point) => <li key={point}>{point}</li>)}
                </ul>
              </section>
            ))}
            <div className="flex flex-wrap gap-3 pt-4">
              <Link href="/transfer/" className={buttonVariants()}>
                Start a transfer
                <ArrowRight />
              </Link>
              <Link href="/tools/transfer-time-calculator/" className={buttonVariants({ variant: 'secondary' })}>
                <Calculator />
                Estimate transfer time
              </Link>
            </div>
          </article>
        </CardContent>
      </Card>
    </PageShell>
  );
}
