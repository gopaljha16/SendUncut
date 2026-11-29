'use client';

import { useEffect, useRef, useState } from 'react';

export default function ShareTools({ invite, expiresAt }: { invite: string; expiresAt?: number }) {
  const [showQr, setShowQr] = useState(false);
  const [message, setMessage] = useState('');
  const canvas = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    if (!showQr) return;
    let active = true;
    import('qrcode')
      .then(({ toCanvas }) => {
        if (active && canvas.current) return toCanvas(canvas.current, invite, { width: 240, margin: 2, errorCorrectionLevel: 'M' });
      })
      .catch(() => {
        if (active) setMessage('QR code could not be generated. You can still copy the invitation link.');
      });
    return () => {
      active = false;
    };
  }, [invite, showQr]);

  async function copy() {
    try {
      await navigator.clipboard.writeText(invite);
      setMessage('Invitation copied.');
    } catch {
      setMessage('Select the invitation link to copy it.');
    }
  }

  async function share() {
    if (!navigator.share) return copy();
    try {
      await navigator.share({ title: 'SendUncut transfer', url: invite });
    } catch (error) {
      if (!(error instanceof DOMException && error.name === 'AbortError')) {
        setMessage('Sharing failed. You can copy the invitation link.');
      }
    }
  }

  return (
    <div className="share-card">
      <p>Send this private link to one recipient and keep this tab open.</p>
      <label className="field-label" htmlFor="invitation">Private invitation link</label>
      <input
        id="invitation"
        className="link-field mono"
        value={invite}
        readOnly
        onFocus={(event) => event.target.select()}
      />
      <div className="workspace-actions">
        <button type="button" className="button" onClick={copy}>Copy invitation</button>
        <button type="button" className="button secondary" onClick={share}>Share</button>
        <button type="button" className="button secondary" aria-expanded={showQr} onClick={() => setShowQr(!showQr)}>
          {showQr ? 'Hide QR code' : 'Show QR code'}
        </button>
      </div>
      {showQr && <canvas ref={canvas} className="invite-qr" role="img" aria-label="QR code for the private invitation" />}
      {expiresAt && (
        <p className="checkpoint-note">
          Invitation expires at{' '}
          <time dateTime={new Date(expiresAt).toISOString()}>
            {new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' }).format(expiresAt)}
          </time>.
        </p>
      )}
      {message && <p className="status-banner" role="status">{message}</p>}
    </div>
  );
}
