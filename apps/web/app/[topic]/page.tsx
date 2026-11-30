import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ArrowRight, Calculator } from 'lucide-react';
import { BrandMark } from '@/components/brand-mark';
import { buttonVariants } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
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
    <main className="mx-auto min-h-dvh w-full max-w-3xl px-4 py-6 sm:px-6 sm:py-10">
      <div className="mb-6 flex items-center justify-between gap-4">
        <BrandMark />
        <ThemeSwitch />
      </div>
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
    </main>
  );
}
