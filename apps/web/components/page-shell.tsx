import { SiteFooter } from '@/components/site-footer';
import { SiteHeader } from '@/components/site-header';

/** Header, skip link, centered content column and footer shared by the secondary pages. */
export function PageShell({ children, showTransferLink = true }: { children: React.ReactNode; showTransferLink?: boolean }) {
  return (
    <>
      <a className="skip-link" href="#main">Skip to content</a>
      <SiteHeader showTransferLink={showTransferLink} />
      <main id="main" className="mx-auto min-h-[60dvh] w-full max-w-3xl px-4 py-8 sm:px-6 sm:py-12">
        {children}
      </main>
      <SiteFooter />
    </>
  );
}
