import type { Metadata, Viewport } from 'next';
import { Geist, Geist_Mono } from 'next/font/google';
import './styles.css';
import { shareImages, siteOrigin } from './public-topics';
import Installable from './installable';
import { themeInitScript } from './theme';

const geistSans = Geist({
  subsets: ['latin'],
  display: 'swap',
  variable: '--font-sans',
});

const geistMono = Geist_Mono({
  subsets: ['latin'],
  display: 'swap',
  variable: '--font-mono',
});

const origin = siteOrigin();
const description = 'Send original files directly from your browser. Keep the quality, metadata and every original byte.';

export const metadata: Metadata = {
  title: { default: 'Send Large Videos Without Compression | SendUncut', template: '%s | SendUncut' },
  description,
  applicationName: 'SendUncut',
  metadataBase: origin,
  icons: {
    icon: '/icons/192.png',
    apple: '/icons/192.png',
  },
  openGraph: {
    type: 'website',
    siteName: 'SendUncut',
    title: 'Send Large Videos Without Compression | SendUncut',
    description,
    images: shareImages(),
  },
  twitter: {
    card: 'summary_large_image',
    images: shareImages(),
    title: 'Send Large Videos Without Compression | SendUncut',
    description,
  },
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  colorScheme: 'dark light',
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    // The theme script sets data-theme before hydration, so React must not flag the difference.
    <html lang="en" className={`${geistSans.variable} ${geistMono.variable}`} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeInitScript }} />
      </head>
      <body>{children}<Installable /></body>
    </html>
  );
}
