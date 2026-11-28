import type { MetadataRoute } from 'next';
import { siteOrigin } from './public-topics';

export const dynamic = 'force-static';

export default function robots(): MetadataRoute.Robots {
  const origin = siteOrigin();
  return {
    rules: { userAgent: '*', allow: '/', disallow: '/transfer/' },
    sitemap: origin ? new URL('/sitemap.xml', origin).href : undefined,
  };
}
