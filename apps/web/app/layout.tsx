import type { Metadata } from 'next';
import './styles.css';
import { siteOrigin } from './public-topics';
import Installable from './installable';

const origin = siteOrigin();
export const metadata: Metadata = {
  title: { default: 'Send Large Videos Without Compression | SendUncut', template: '%s | SendUncut' },
  description: 'Send original files directly from your browser. Keep the quality, metadata and every original byte.',
  metadataBase: origin,
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="en"><body>{children}<Installable /></body></html>;
}
