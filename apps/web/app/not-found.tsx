import type { Metadata } from 'next';
import Link from 'next/link';
import { ArrowRight, Home } from 'lucide-react';
import { PageShell } from '@/components/page-shell';
import { buttonVariants } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';

export const metadata: Metadata = {
  title: 'Page not found',
  robots: { index: false, follow: true },
};

export default function NotFound() {
  return (
    <PageShell>
      <Card className="shadow-xl shadow-black/20">
        <CardContent className="space-y-4 p-6 sm:p-8">
          <p className="font-mono text-sm text-muted-foreground">404</p>
          <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">This page could not be found</h1>
          <p className="leading-relaxed text-muted-foreground">
            The link may be mistyped or out of date. Transfer invitations always open on the transfer page.
          </p>
          <div className="flex flex-wrap gap-3 pt-2">
            <Link href="/" className={buttonVariants()}>
              <Home />
              Go home
            </Link>
            <Link href="/transfer/" className={buttonVariants({ variant: 'secondary' })}>
              Start a transfer
              <ArrowRight />
            </Link>
          </div>
        </CardContent>
      </Card>
    </PageShell>
  );
}
