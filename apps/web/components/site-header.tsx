import Link from 'next/link';
import { BrandMark } from '@/components/brand-mark';
import { buttonVariants } from '@/components/ui/button';
import ThemeSwitch from '@/app/theme-switch';

const sections = [
  { href: '/#how', label: 'How it works' },
  { href: '/#why', label: 'Why direct' },
  { href: '/#faq', label: 'FAQ' },
  { href: '/supported-browsers/', label: 'Browsers' },
];

/** Shared top bar for every page. The transfer page hides its own call to action. */
export function SiteHeader({ showTransferLink = true }: { showTransferLink?: boolean }) {
  return (
    <header className="sticky top-0 z-30 border-b border-border/80 bg-background/80 backdrop-blur-md">
      <div className="mx-auto flex w-full max-w-6xl items-center justify-between gap-2.5 px-4 py-3 sm:px-5 sm:py-3.5">
        <BrandMark />
        <nav aria-label="Main navigation" className="hidden items-center gap-6 text-sm font-medium text-muted-foreground md:flex">
          {sections.map((section) => (
            <Link key={section.href} href={section.href} className="transition-colors hover:text-foreground">
              {section.label}
            </Link>
          ))}
        </nav>
        <div className="flex items-center gap-2">
          <ThemeSwitch />
          {showTransferLink && (
            <Link href="/transfer/" className={buttonVariants({ size: 'sm', variant: 'secondary' })}>
              Open transfer
            </Link>
          )}
        </div>
      </div>
      <nav
        aria-label="Section navigation"
        className="mx-auto flex w-full max-w-6xl gap-5 overflow-x-auto px-4 pb-2.5 text-sm font-medium whitespace-nowrap text-muted-foreground [scrollbar-width:none] md:hidden"
      >
        {sections.map((section) => (
          <Link key={section.href} href={section.href} className="transition-colors hover:text-foreground">
            {section.label}
          </Link>
        ))}
      </nav>
    </header>
  );
}
