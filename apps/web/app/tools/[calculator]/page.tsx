import type { Metadata } from 'next';
import Link from 'next/link';
import { ArrowRight } from 'lucide-react';
import { BrandMark } from '@/components/brand-mark';
import { buttonVariants } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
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
    <main className="mx-auto min-h-dvh w-full max-w-3xl px-4 py-6 sm:px-6 sm:py-10">
      <div className="mb-6 flex items-center justify-between gap-4">
        <BrandMark />
        <ThemeSwitch />
      </div>
      <Card className="shadow-xl shadow-black/20">
        <CardHeader>
          <CardTitle className="text-2xl font-bold sm:text-3xl">{toolTitle(calculator)}</CardTitle>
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
    </main>
  );
}
