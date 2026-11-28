import type { MetadataRoute } from 'next';
import { siteOrigin, topics } from './public-topics';

export const dynamic = 'force-static';

export default function sitemap(): MetadataRoute.Sitemap {
  const origin = siteOrigin();
  if (!origin) return [];
  const paths = ['/', ...Object.keys(topics).map((topic) => '/' + topic + '/'),
    '/tools/transfer-time-calculator/', '/tools/video-file-size-calculator/'];
  return paths.map((path) => ({ url: new URL(path, origin).href }));
}
