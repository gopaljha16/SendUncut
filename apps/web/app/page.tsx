import Link from 'next/link';
import {
  ArrowRight,
  Calculator,
  CheckCircle2,
  FileCheck2,
  FolderUp,
  HardDrive,
  HardDriveDownload,
  Lock,
  PauseCircle,
  ShieldCheck,
} from 'lucide-react';
import { BrandMark } from '@/components/brand-mark';
import { Badge } from '@/components/ui/badge';
import { buttonVariants } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Separator } from '@/components/ui/separator';
import ThemeSwitch from './theme-switch';

export default function Home() {
  const structuredData = {
    '@context': 'https://schema.org',
    '@type': 'WebApplication',
    name: 'SendUncut',
    applicationCategory: 'UtilitiesApplication',
    operatingSystem: 'Any',
    description: 'Direct browser-to-browser file transfer preserving original bytes and SHA-256 verification.',
    offers: { '@type': 'Offer', price: '0', priceCurrency: 'USD' },
  };
  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(structuredData) }} />
      <a className="skip-link" href="#main">Skip to content</a>

      <header className="sticky top-0 z-30 border-b border-border/80 bg-background/80 backdrop-blur-md">
        <div className="mx-auto flex w-full max-w-6xl flex-wrap items-center justify-between gap-2.5 px-4 py-3.5 sm:px-5">
          <BrandMark />
          <nav aria-label="Main navigation" className="hidden items-center gap-6 text-sm font-medium text-muted-foreground md:flex">
            <a href="#how" className="hover:text-foreground transition-colors">How it works</a>
            <a href="#why" className="hover:text-foreground transition-colors">Why direct</a>
            <a href="#faq" className="hover:text-foreground transition-colors">FAQ</a>
          </nav>
          <div className="flex items-center gap-2">
            <ThemeSwitch />
            <Link href="/transfer/" className={buttonVariants({ size: 'sm', variant: 'secondary' })}>
              Open transfer
            </Link>
          </div>
        </div>
      </header>

      <main id="main" className="mx-auto w-full max-w-6xl px-4 sm:px-5">
        <section className="grid items-center gap-10 py-14 md:grid-cols-[1.08fr_0.92fr] md:gap-12 md:py-24">
          <div className="min-w-0 space-y-6">
            <Badge className="gap-2 px-3 py-1 text-xs">
              <span className="size-1.5 rounded-full bg-indigo-400" aria-hidden="true" />
              Browser-to-browser file sharing
            </Badge>
            <h1 className="text-4xl font-bold tracking-tight text-foreground sm:text-5xl lg:text-6xl leading-[1.05]">
              Send original files.<br />
              <span className="bg-linear-to-r from-indigo-600 to-indigo-500 dark:from-indigo-400 dark:to-indigo-200 bg-clip-text text-transparent">
                Lose nothing.
              </span>
            </h1>
            <p className="max-w-xl text-base text-muted-foreground sm:text-lg leading-relaxed">
              Share 4K/8K footage, RAW photos, and large archives directly between browsers with zero re-encoding and SHA-256 byte verification.
            </p>
            <div className="flex flex-wrap items-center gap-3">
              <Link href="/transfer/" className={buttonVariants({ size: 'lg' })}>
                Start a transfer
                <ArrowRight />
              </Link>
              <Link href="/tools/transfer-time-calculator/" className={buttonVariants({ size: 'lg', variant: 'outline' })}>
                <Calculator />
                Estimate time
              </Link>
            </div>
            <p className="text-sm text-muted-foreground">
              Both people stay online during the transfer. No server storage.
            </p>
            <div className="flex flex-wrap gap-2" aria-label="Highlights">
              <Badge variant="secondary">No compression</Badge>
              <Badge variant="secondary">Direct WebRTC stream</Badge>
              <Badge variant="secondary">SHA-256 verified</Badge>
            </div>
          </div>

          <Card className="relative min-w-0 overflow-hidden border-border/90 bg-card/90 shadow-2xl shadow-black/25">
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 opacity-35 bg-[radial-gradient(rgba(148,163,184,0.22)_1px,transparent_1px)] [background-size:20px_20px]"
            />
            <CardHeader className="relative pb-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <Badge variant="success">
                  <CheckCircle2 className="size-3" />
                  Direct P2P
                </Badge>
                <span className="font-mono text-xs text-muted-foreground">RTCDataChannel · Ordered</span>
              </div>
              <CardTitle className="pt-2 text-base">Zero-relay byte stream</CardTitle>
              <CardDescription>Files flow directly from sender disk to recipient disk.</CardDescription>
            </CardHeader>
            <CardContent className="relative space-y-5">
              <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2 rounded-lg border border-border bg-background/70 p-3.5 sm:gap-3 sm:p-4">
                <div className="flex min-w-0 flex-col items-center gap-1.5 text-center">
                  <span className="flex size-10 items-center justify-center rounded-lg border border-border bg-secondary text-accent-foreground">
                    <FolderUp className="size-5" />
                  </span>
                  <span className="text-xs font-medium">Sender</span>
                </div>
                <div className="flex w-16 flex-col items-center gap-1.5 sm:w-28">
                  <span className="font-mono text-[10px] text-muted-foreground sm:text-[11px]">Original bytes</span>
                  <div className="relative h-1.5 w-full overflow-hidden rounded-full bg-secondary" aria-hidden="true">
                    <div className="stream-pulse h-full w-1/3 rounded-full bg-linear-to-r from-indigo-500 to-emerald-500" />
                  </div>
                </div>
                <div className="flex min-w-0 flex-col items-center gap-1.5 text-center">
                  <span className="flex size-10 items-center justify-center rounded-lg border border-border bg-secondary text-emerald-400">
                    <HardDriveDownload className="size-5" />
                  </span>
                  <span className="text-xs font-medium">Recipient</span>
                </div>
              </div>
              <div className="flex items-center justify-between rounded-lg border border-border/70 bg-secondary/40 px-3.5 py-2.5 text-xs text-muted-foreground">
                <span>DTLS-encrypted transport</span>
                <span className="font-mono text-foreground">SHA-256 matched</span>
              </div>
            </CardContent>
          </Card>
        </section>

        <Separator />

        <section className="py-16" id="how">
          <div className="mb-8 space-y-2">
            <h2 className="text-2xl font-bold tracking-tight sm:text-3xl">How it works</h2>
            <p className="text-muted-foreground">Three clear steps from file selection to verified disk write.</p>
          </div>
          <div className="grid gap-5 md:grid-cols-3">
            <Card>
              <CardHeader>
                <div className="mb-2 flex items-center justify-between">
                  <Badge variant="outline" className="font-mono">01</Badge>
                  <FolderUp className="size-4 text-accent-foreground" />
                </div>
                <CardTitle>Choose your files</CardTitle>
                <CardDescription>
                  Keep your footage, RAW images, folders and archives on your device until your recipient connects.
                </CardDescription>
              </CardHeader>
            </Card>
            <Card>
              <CardHeader>
                <div className="mb-2 flex items-center justify-between">
                  <Badge variant="outline" className="font-mono">02</Badge>
                  <ShieldCheck className="size-4 text-accent-foreground" />
                </div>
                <CardTitle>Verify &amp; connect</CardTitle>
                <CardDescription>
                  Share the single-use invitation link or QR code, approve the recipient, and match the verification code.
                </CardDescription>
              </CardHeader>
            </Card>
            <Card>
              <CardHeader>
                <div className="mb-2 flex items-center justify-between">
                  <Badge variant="outline" className="font-mono">03</Badge>
                  <HardDriveDownload className="size-4 text-accent-foreground" />
                </div>
                <CardTitle>Save the originals</CardTitle>
                <CardDescription>
                  Your recipient writes straight to disk and verifies that every file matches its original SHA-256 digest.
                </CardDescription>
              </CardHeader>
            </Card>
          </div>
        </section>

        <section className="py-8" id="why">
          <div className="mb-8 space-y-2">
            <h2 className="text-2xl font-bold tracking-tight sm:text-3xl">Built for original media</h2>
            <p className="text-muted-foreground">No cloud uploads, no transcoding, and no silent metadata stripping.</p>
          </div>
          <div className="grid gap-5 md:grid-cols-2">
            <Card>
              <CardHeader>
                <div className="mb-1 flex items-center gap-2 text-accent-foreground">
                  <FileCheck2 className="size-4" />
                  <span className="text-xs font-medium uppercase tracking-wider">Bit-exact</span>
                </div>
                <CardTitle>Exact byte-for-byte delivery</CardTitle>
                <CardDescription>
                  Codecs, frame rates, color profiles, and EXIF/sidecar metadata arrive untouched, confirmed by streaming SHA-256 digests.
                </CardDescription>
              </CardHeader>
            </Card>
            <Card>
              <CardHeader>
                <div className="mb-1 flex items-center gap-2 text-accent-foreground">
                  <HardDrive className="size-4" />
                  <span className="text-xs font-medium uppercase tracking-wider">Bounded RAM</span>
                </div>
                <CardTitle>Desktop disk streaming</CardTitle>
                <CardDescription>
                  On desktop Chrome and Edge, files stream sequentially to the recipient’s chosen file or folder with bounded memory.
                </CardDescription>
              </CardHeader>
            </Card>
            <Card>
              <CardHeader>
                <div className="mb-1 flex items-center gap-2 text-accent-foreground">
                  <PauseCircle className="size-4" />
                  <span className="text-xs font-medium uppercase tracking-wider">Resilient</span>
                </div>
                <CardTitle>Pause, reconnect &amp; checkpoints</CardTitle>
                <CardDescription>
                  Pause and resume live transfers, survive temporary signaling drops, or opt into single-file disk checkpoints.
                </CardDescription>
              </CardHeader>
            </Card>
            <Card>
              <CardHeader>
                <div className="mb-1 flex items-center gap-2 text-accent-foreground">
                  <Lock className="size-4" />
                  <span className="text-xs font-medium uppercase tracking-wider">Zero storage</span>
                </div>
                <CardTitle>Private by architecture</CardTitle>
                <CardDescription>
                  File names and digests are shared only after both peers compare their verification code and approve the session.
                </CardDescription>
              </CardHeader>
            </Card>
          </div>
        </section>

        <section className="py-16" id="faq">
          <div className="mb-6">
            <h2 className="text-2xl font-bold tracking-tight sm:text-3xl">Questions</h2>
          </div>
          <div className="space-y-3">
            <Card>
              <details className="group p-5">
                <summary className="cursor-pointer list-none font-semibold text-foreground flex items-center justify-between">
                  Where are my files stored?
                  <span className="text-muted-foreground text-xs group-open:hidden">Show</span>
                  <span className="text-muted-foreground text-xs hidden group-open:inline">Hide</span>
                </summary>
                <p className="mt-3 text-sm text-muted-foreground leading-relaxed">
                  Files move directly between the sender and recipient browsers. The signaling service exchanges temporary connection information only.
                </p>
              </details>
            </Card>
            <Card>
              <details className="group p-5">
                <summary className="cursor-pointer list-none font-semibold text-foreground flex items-center justify-between">
                  Can I close my browser after sharing the link?
                  <span className="text-muted-foreground text-xs group-open:hidden">Show</span>
                  <span className="text-muted-foreground text-xs hidden group-open:inline">Hide</span>
                </summary>
                <p className="mt-3 text-sm text-muted-foreground leading-relaxed">
                  Keep both tabs open and online until the transfer finishes and the SHA-256 verification completes.
                </p>
              </details>
            </Card>
            <Card>
              <details className="group p-5">
                <summary className="cursor-pointer list-none font-semibold text-foreground flex items-center justify-between">
                  Which browser should I use?
                  <span className="text-muted-foreground text-xs group-open:hidden">Show</span>
                  <span className="text-muted-foreground text-xs hidden group-open:inline">Hide</span>
                </summary>
                <p className="mt-3 text-sm text-muted-foreground leading-relaxed">
                  Desktop Chrome and Edge support saving directly to disk. Other browsers fall back to smaller in-memory downloads.
                </p>
              </details>
            </Card>
          </div>
        </section>
      </main>

      <footer className="border-t border-border/80">
        <div className="mx-auto flex w-full max-w-6xl flex-wrap items-center justify-between gap-4 px-5 py-8">
          <BrandMark />
          <nav className="flex flex-wrap items-center gap-5 text-sm text-muted-foreground" aria-label="Footer navigation">
            <Link href="/send-video-without-compression/" className="hover:text-foreground transition-colors">Video sharing</Link>
            <Link href="/supported-browsers/" className="hover:text-foreground transition-colors">Compatibility</Link>
            <Link href="/tools/transfer-time-calculator/" className="hover:text-foreground transition-colors">Transfer calculator</Link>
            <Link href="/tools/video-file-size-calculator/" className="hover:text-foreground transition-colors">Size calculator</Link>
            <Link href="/help/" className="hover:text-foreground transition-colors">Help</Link>
            <Link href="/privacy/" className="hover:text-foreground transition-colors">Privacy</Link>
            <Link href="/terms/" className="hover:text-foreground transition-colors">Acceptable use</Link>
          </nav>
        </div>
      </footer>
    </>
  );
}
