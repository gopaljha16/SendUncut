import type { MetadataRoute } from 'next';
import { siteOrigin } from './public-topics';

export const dynamic = 'force-static';

export default function robots(): MetadataRoute.Robots {
  const origin = siteOrigin();
  return {
    // The transfer page carries a noindex tag. Blocking it here would stop crawlers from ever reading that tag.
    rules: { userAgent: '*', allow: '/' },
    sitemap: origin ? new URL('/sitemap.xml', origin).href : undefined,
  };
}
