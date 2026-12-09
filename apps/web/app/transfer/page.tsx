import type { Metadata } from 'next';
import { PageShell } from '@/components/page-shell';
import { Card, CardContent } from '@/components/ui/card';
import Workspace from './workspace';

export const metadata: Metadata = {
  title: 'Private transfer',
  robots: { index: false, follow: false },
  referrer: 'no-referrer',
};

export default function TransferPage() {
  return (
    <PageShell showTransferLink={false}>
      <Card className="shadow-xl shadow-black/20">
        <CardContent className="p-5 sm:p-8">
          <Workspace />
        </CardContent>
      </Card>
    </PageShell>
  );
}
