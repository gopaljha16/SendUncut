import type { Metadata } from 'next';
import { Geist, Geist_Mono } from 'next/font/google';
import './styles.css';
import { siteOrigin } from './public-topics';
import Installable from './installable';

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
export const metadata: Metadata = {
  title: { default: 'Send Large Videos Without Compression | SendUncut', template: '%s | SendUncut' },
  description: 'Send original files directly from your browser. Keep the quality, metadata and every original byte.',
  metadataBase: origin,
  icons: {
    icon: '/icons/192.png',
    apple: '/icons/192.png',
  },
  openGraph: {
    type: 'website',
    siteName: 'SendUncut',
    title: 'Send Large Videos Without Compression | SendUncut',
    description: 'Send original files directly from your browser. Keep the quality, metadata and every original byte.',
  },
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" className={`${geistSans.variable} ${geistMono.variable}`}>
      <body>{children}<Installable /></body>
    </html>
  );
}
