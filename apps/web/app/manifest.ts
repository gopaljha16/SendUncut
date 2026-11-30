import type { MetadataRoute } from 'next';

export const dynamic = 'force-static';

export default function manifest(): MetadataRoute.Manifest {
  return {
    id: '/',
    name: 'SendUncut',
    short_name: 'SendUncut',
    description: 'Send original files directly between browsers.',
    start_url: '/',
    scope: '/',
    display: 'standalone',
    background_color: '#090e19',
    theme_color: '#090e19',
    icons: [
      { src: '/icons/192.png', type: 'image/png', sizes: '192x192', purpose: 'any' },
      { src: '/icons/512.png', type: 'image/png', sizes: '512x512', purpose: 'any' },
      { src: '/icons/512.png', type: 'image/png', sizes: '512x512', purpose: 'maskable' },
    ],
  };
}
