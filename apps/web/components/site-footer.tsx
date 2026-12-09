import Link from 'next/link';
import { BrandMark } from '@/components/brand-mark';

const groups = [
  {
    title: 'Guides',
    links: [
      { href: '/send-video-without-compression/', label: 'Video without compression' },
      { href: '/send-large-files/', label: 'Large files' },
      { href: '/share-4k-video/', label: '4K video' },
      { href: '/send-raw-photos/', label: 'RAW photos' },
    ],
  },
  {
    title: 'Tools',
    links: [
      { href: '/tools/transfer-time-calculator/', label: 'Transfer time calculator' },
      { href: '/tools/video-file-size-calculator/', label: 'Video size calculator' },
      { href: '/supported-browsers/', label: 'Browser compatibility' },
    ],
  },
  {
    title: 'Support',
    links: [
      { href: '/help/', label: 'Help' },
      { href: '/privacy/', label: 'Privacy' },
      { href: '/terms/', label: 'Acceptable use' },
    ],
  },
];

export function SiteFooter() {
  return (
    <footer className="mt-16 border-t border-border/80">
      <div className="mx-auto grid w-full max-w-6xl gap-8 px-5 py-10 sm:grid-cols-2 lg:grid-cols-[1.4fr_1fr_1fr_1fr]">
        <div className="space-y-3">
          <BrandMark />
          <p className="max-w-xs text-sm leading-relaxed text-muted-foreground">
            Direct browser-to-browser transfers. No uploads, no re-encoding, every byte verified.
          </p>
        </div>
        {groups.map((group) => (
          <nav key={group.title} aria-label={group.title} className="space-y-3">
            <h2 className="text-xs font-semibold tracking-wider text-foreground uppercase">{group.title}</h2>
            <ul className="space-y-2 text-sm text-muted-foreground">
              {group.links.map((link) => (
                <li key={link.href}>
                  <Link href={link.href} className="transition-colors hover:text-foreground">
                    {link.label}
                  </Link>
                </li>
              ))}
            </ul>
          </nav>
        ))}
      </div>
    </footer>
  );
}
