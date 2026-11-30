import type { Metadata } from 'next';
import { BrandMark } from '@/components/brand-mark';
import { Card, CardContent } from '@/components/ui/card';
import Workspace from './workspace';
import ThemeSwitch from '../theme-switch';

export const metadata: Metadata = {
  title: 'Private transfer',
  robots: { index: false, follow: false },
  referrer: 'no-referrer',
};

export default function TransferPage() {
  return (
    <main className="mx-auto min-h-dvh w-full max-w-3xl px-4 py-6 sm:px-6 sm:py-10">
      <div className="mb-6 flex items-center justify-between gap-4">
        <BrandMark />
        <ThemeSwitch />
      </div>
      <Card className="shadow-xl shadow-black/20">
        <CardContent className="p-5 sm:p-8">
          <Workspace />
        </CardContent>
      </Card>
    </main>
  );
}
