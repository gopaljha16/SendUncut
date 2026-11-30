import Link from 'next/link';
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
      <header className="site-header">
        <Link className="wordmark" href="/" aria-label="SendUncut home">
          <span className="logo-mark" aria-hidden="true" />
          SendUncut
        </Link>
        <nav aria-label="Main navigation">
          <a href="#how">How it works</a>
          <a href="#why">Why direct</a>
          <a href="#faq">FAQ</a>
        </nav>
        <div className="workspace-actions">
          <ThemeSwitch />
          <Link className="button small secondary" href="/transfer/">Open transfer</Link>
        </div>
      </header>
      <main id="main">
        <section className="hero">
          <div className="hero-copy">
            <p className="eyebrow">
              <span className="eyebrow-dot" aria-hidden="true" />
              Browser-to-browser file sharing
            </p>
            <h1>Send original files.<br /><em>Lose nothing.</em></h1>
            <p className="hero-lead">
              Share 4K/8K footage, RAW photos, and large archives directly between browsers with zero re-encoding and SHA-256 byte verification.
            </p>
            <div className="hero-actions">
              <Link className="button" href="/transfer/">Start a transfer</Link>
              <Link className="button secondary" href="/tools/transfer-time-calculator/">Estimate time</Link>
            </div>
            <p className="hero-note">Both people stay online during the transfer. No server storage.</p>
            <div className="hero-pills" aria-label="Highlights">
              <span className="pill">No compression</span>
              <span className="pill">Direct WebRTC stream</span>
              <span className="pill">SHA-256 verified</span>
            </div>
          </div>
          <div className="route-graphic" aria-label="Illustration of a file moving from sender to recipient">
            <div className="route-grid" aria-hidden="true" />
            <div>
              <div className="route-nodes">
                <div className="route-node">
                  <span className="device-icon" aria-hidden="true" />
                  Sender
                </div>
                <div className="route-connection">
                  <span>Original bytes</span>
                  <div className="route-track" aria-hidden="true">
                    <div className="route-pulse" />
                  </div>
                </div>
                <div className="route-node">
                  <span className="device-icon" aria-hidden="true" />
                  Recipient
                </div>
              </div>
              <p className="route-caption">DTLS-encrypted DataChannel · Peer-verified handshake</p>
            </div>
          </div>
        </section>

        <section className="content-section" id="how">
          <div className="section-header">
            <h2>How it works</h2>
            <p className="section-subtitle">Three clear steps from file selection to verified disk write.</p>
          </div>
          <div className="steps">
            <div className="step-card">
              <span className="step-index">01</span>
              <h3>Choose your files</h3>
              <p>Keep your footage, RAW images, folders and archives on your device until your recipient connects.</p>
            </div>
            <div className="step-card">
              <span className="step-index">02</span>
              <h3>Verify &amp; connect</h3>
              <p>Share the single-use invitation link or QR code, approve the recipient, and match the verification code.</p>
            </div>
            <div className="step-card">
              <span className="step-index">03</span>
              <h3>Save the originals</h3>
              <p>Your recipient writes straight to disk and verifies that every file matches its original SHA-256 digest.</p>
            </div>
          </div>
        </section>

        <section className="content-section" id="why">
          <div className="section-header">
            <h2>Built for original media</h2>
            <p className="section-subtitle">No cloud uploads, no transcoding, and no silent metadata stripping.</p>
          </div>
          <div className="capabilities-grid">
            <div className="capability-card">
              <h3>Exact byte-for-byte delivery</h3>
              <p>Codecs, frame rates, color profiles, and EXIF/sidecar metadata arrive untouched, confirmed by streaming SHA-256 digests.</p>
            </div>
            <div className="capability-card">
              <h3>Desktop disk streaming</h3>
              <p>On desktop Chrome and Edge, files stream sequentially to the recipient’s chosen file or folder with bounded memory.</p>
            </div>
            <div className="capability-card">
              <h3>Pause, reconnect &amp; checkpoints</h3>
              <p>Pause and resume live transfers, survive temporary signaling drops, or opt into single-file disk checkpoints.</p>
            </div>
            <div className="capability-card">
              <h3>Private by architecture</h3>
              <p>File names and digests are shared only after both peers compare their verification code and approve the session.</p>
            </div>
          </div>
        </section>

        <section className="content-section faq" id="faq">
          <div className="section-header">
            <h2>Questions</h2>
          </div>
          <div className="faq-list">
            <details>
              <summary>Where are my files stored?</summary>
              <p>Files move directly between the sender and recipient browsers. The signaling service exchanges temporary connection information only.</p>
            </details>
            <details>
              <summary>Can I close my browser after sharing the link?</summary>
              <p>Keep both tabs open and online until the transfer finishes and the SHA-256 verification completes.</p>
            </details>
            <details>
              <summary>Which browser should I use?</summary>
              <p>Desktop Chrome and Edge support saving directly to disk. Other browsers fall back to smaller in-memory downloads.</p>
            </details>
          </div>
        </section>
      </main>
      <footer className="site-footer">
        <Link className="wordmark" href="/">
          <span className="logo-mark" aria-hidden="true" />
          SendUncut
        </Link>
        <nav className="workspace-actions" aria-label="Footer navigation">
          <Link href="/send-video-without-compression/">Video sharing</Link>
          <Link href="/supported-browsers/">Compatibility</Link>
          <Link href="/tools/transfer-time-calculator/">Transfer calculator</Link>
          <Link href="/tools/video-file-size-calculator/">Size calculator</Link>
          <Link href="/help/">Help</Link>
          <Link href="/privacy/">Privacy</Link>
          <Link href="/terms/">Acceptable use</Link>
        </nav>
      </footer>
    </>
  );
}
