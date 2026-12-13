import type { Metadata } from 'next';
import Link from 'next/link';
import { ArrowRight } from 'lucide-react';
import { PageShell } from '@/components/page-shell';
import { buttonVariants } from '@/components/ui/button';
import { Card, CardContent, CardHeader } from '@/components/ui/card';
import { shareImages, siteOrigin } from '../../public-topics';
import Calculator from './calculator';

const tools = {
  'transfer-time-calculator': {
    title: 'Transfer time calculator',
    description: 'Estimate how long a large file or video takes to send from its size and your connection speed.',
  },
  'video-file-size-calculator': {
    title: 'Video file size calculator',
    description: 'Estimate the size of a video recording from its bitrate and duration before you send it.',
  },
} as const;
const toolFor = (slug: string) =>
  Object.hasOwn(tools, slug) ? tools[slug as keyof typeof tools] : tools['transfer-time-calculator'];
type Props = { params: Promise<{ calculator: string }> };

export function generateStaticParams() {
  return Object.keys(tools).map((calculator) => ({ calculator }));
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { calculator } = await params;
  const origin = siteOrigin();
  const { title, description } = toolFor(calculator);
  const url = origin ? new URL('/tools/' + calculator + '/', origin) : undefined;
  return {
    title,
    description,
    alternates: url && { canonical: url },
    openGraph: { title, description, url, images: shareImages() },
  };
}

export default async function CalculatorPage({ params }: Props) {
  const { calculator } = await params;
  return (
    <PageShell>
      <Card className="shadow-xl shadow-black/20">
        <CardHeader>
          <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">{toolFor(calculator).title}</h1>
          <p className="text-sm text-muted-foreground">{toolFor(calculator).description}</p>
        </CardHeader>
        <CardContent className="space-y-6">
          <Calculator bitrate={calculator === 'video-file-size-calculator'} />
          <div className="flex flex-wrap gap-3">
            <Link href="/transfer/" className={buttonVariants()}>
              Start a transfer
              <ArrowRight />
            </Link>
            <Link
              href={calculator === 'video-file-size-calculator' ? '/tools/transfer-time-calculator/' : '/tools/video-file-size-calculator/'}
              className={buttonVariants({ variant: 'secondary' })}
            >
              {calculator === 'video-file-size-calculator' ? 'Transfer time calculator' : 'Video size calculator'}
            </Link>
          </div>
        </CardContent>
      </Card>
    </PageShell>
  );
}
