'use client';

import { useEffect, useRef, useState } from 'react';
import { Check, Copy, QrCode, Share2 } from 'lucide-react';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';

export default function ShareTools({ invite, expiresAt }: { invite: string; expiresAt?: number }) {
  const [showQr, setShowQr] = useState(false);
  const [copied, setCopied] = useState(false);
  const [message, setMessage] = useState('');
  const canvas = useRef<HTMLCanvasElement>(null);
  const copiedTimer = useRef<ReturnType<typeof setTimeout>>(undefined);

  useEffect(() => () => clearTimeout(copiedTimer.current), []);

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
      setCopied(true);
      setMessage('Invitation copied.');
      clearTimeout(copiedTimer.current);
      copiedTimer.current = setTimeout(() => setCopied(false), 2000);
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
    <Card className="border-border/90 bg-background/50">
      <CardContent className="space-y-4 p-5">
        <p className="text-sm text-muted-foreground">Send this private link to one recipient and keep this tab open.</p>
        <div className="space-y-2">
          <Label htmlFor="invitation">Private invitation link</Label>
          <Input
            id="invitation"
            className="font-mono text-xs"
            value={invite}
            readOnly
            onFocus={(event) => event.target.select()}
          />
        </div>
        <div className="flex flex-wrap gap-2.5">
          <Button onClick={copy}>
            {copied ? <Check /> : <Copy />}
            {copied ? 'Copied' : 'Copy invitation'}
          </Button>
          <Button variant="secondary" onClick={share}>
            <Share2 />
            Share
          </Button>
          <Button variant="outline" aria-expanded={showQr} onClick={() => setShowQr(!showQr)}>
            <QrCode />
            {showQr ? 'Hide QR code' : 'Show QR code'}
          </Button>
        </div>
        {showQr && (
          <div className="flex justify-start pt-1">
            <canvas
              ref={canvas}
              className="rounded-xl border border-border bg-white p-2.5 shadow-sm"
              role="img"
              aria-label="QR code for the private invitation"
            />
          </div>
        )}
        {expiresAt && (
          <p className="text-xs text-muted-foreground">
            Invitation expires at{' '}
            <time dateTime={new Date(expiresAt).toISOString()}>
              {new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' }).format(expiresAt)}
            </time>
            .
          </p>
        )}
        {message && (
          <Alert role="status">
            <span>{message}</span>
          </Alert>
        )}
      </CardContent>
    </Card>
  );
}
