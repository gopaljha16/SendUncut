import Link from 'next/link';
import ThemeSwitch from './theme-switch';

export default function Home() {
  return <>
    <a className="skip-link" href="#main">Skip to content</a>
    <header className="site-header">
      <Link className="wordmark" href="/" aria-label="SendUncut home"><span className="logo-mark" aria-hidden />SendUncut</Link>
      <nav aria-label="Main navigation"><a href="#how">How it works</a><a href="#faq">FAQ</a></nav>
      <div className="workspace-actions"><ThemeSwitch /><Link className="button small secondary" href="/transfer/">Open transfer</Link></div>
    </header>
    <main id="main">
      <section className="hero">
        <div className="hero-copy">
          <p className="eyebrow">Browser-to-browser file sharing</p>
          <h1>Send original files.<br /><em>Lose nothing.</em></h1>
          <p>Share the footage, photos and files you started with. SendUncut carries the original bytes directly between browsers.</p>
          <Link className="button" href="/transfer/">Start a transfer</Link>
          <p className="hero-note">Both people stay online during the transfer.</p>
        </div>
        <div className="route-graphic" aria-label="Illustration of a file moving from sender to recipient">
          <div className="route-grid" aria-hidden />
          <div className="route-nodes">
            <div className="route-node"><span className="device-icon" aria-hidden />Sender</div>
            <div className="route-connection"><span>Original bytes</span><div aria-hidden /></div>
            <div className="route-node"><span className="device-icon" aria-hidden />Recipient</div>
          </div>
        </div>
      </section>
      <section className="content-section" id="how">
        <h2>How it works</h2>
        <div className="steps">
          <div><h3>Choose your files</h3><p>Keep your footage, RAW images, archives and other originals on your device until you send them.</p></div>
          <div><h3>Share the invitation</h3><p>Send the link to one recipient. Keep this tab open while they connect.</p></div>
          <div><h3>Save the originals</h3><p>Your recipient chooses where to save and checks that the transfer matches the original bytes.</p></div>
        </div>
      </section>
      <section className="content-section faq" id="faq">
        <h2>Questions</h2>
        <details><summary>Where are my files stored?</summary><p>Files move between the sender and recipient. The signaling service exchanges temporary connection information.</p></details>
        <details><summary>Can I close my browser after sharing the link?</summary><p>Keep both tabs open and online until the transfer finishes.</p></details>
        <details><summary>Which browser should I use?</summary><p>Desktop Chrome and Edge support saving directly to disk. Other browsers may have tighter file size limits.</p></details>
      </section>
    </main>
    <footer className="site-footer">
      <Link className="wordmark" href="/"><span className="logo-mark" aria-hidden />SendUncut</Link>
      <nav className="workspace-actions" aria-label="Footer navigation">
        <Link href="/send-video-without-compression/">Video sharing</Link>
        <Link href="/tools/transfer-time-calculator/">Transfer calculator</Link>
        <Link href="/help/">Help</Link>
        <Link href="/privacy/">Privacy</Link>
        <Link href="/terms/">Acceptable use</Link>
      </nav>
    </footer>
  </>;
}
