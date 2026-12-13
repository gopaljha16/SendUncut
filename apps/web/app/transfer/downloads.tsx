'use client';

import { useEffect, useRef, useState } from 'react';
import { Download } from 'lucide-react';
import { Button } from '@/components/ui/button';

export type DownloadItem = { id: number; name: string; url: string };

/** Files received by a browser that cannot write straight to disk. */
export function Downloads({ items, complete }: { items: DownloadItem[]; complete: boolean }) {
  const [saving, setSaving] = useState(false);
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  async function saveAll() {
    setSaving(true);
    for (const item of items) {
      if (!mounted.current) return;
      const link = document.createElement('a');
      link.href = item.url;
      link.download = item.name;
      link.click();
      // Browsers drop downloads that start in the same instant.
      await new Promise((resolve) => setTimeout(resolve, 400));
    }
    if (mounted.current) setSaving(false);
  }

  return (
    <div className="space-y-3">
      <p className="text-sm text-muted-foreground">
        {complete
          ? 'The files are still inside your browser. Download each one before you close this tab.'
          : 'These files arrived and were verified before the transfer stopped. Download them before you close this tab.'}
      </p>
      {items.length > 1 && (
        <Button size="lg" disabled={saving} onClick={saveAll}>
          <Download />
          Download all {items.length} files
        </Button>
      )}
      <ul className="max-h-64 divide-y divide-border/70 overflow-y-auto rounded-lg border border-border bg-background/50" aria-label="Verified downloads">
        {items.map((file) => (
          <li key={file.id} className="flex items-center justify-between gap-3 px-3.5 py-2.5 text-sm">
            <span className="truncate font-medium">{file.name}</span>
            <a
              href={file.url}
              download={file.name}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-accent-foreground hover:underline"
            >
              <Download className="size-3.5" />
              Download
            </a>
          </li>
        ))}
      </ul>
    </div>
  );
}
