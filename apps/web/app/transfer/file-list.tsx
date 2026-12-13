'use client';

import { memo } from 'react';
import { File as FileIcon, X } from 'lucide-react';
import type { Entry } from '@senduncut/protocol';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { formatBytes } from '@/lib/format';

// A transfer can list thousands of files, so rows skip layout while out of view and only re-render when they change.
const rowClass = 'flex items-center justify-between gap-3 px-3.5 py-2.5 text-sm [content-visibility:auto] [contain-intrinsic-size:auto_2.75rem]';
const listClass = 'divide-y divide-border/70 overflow-y-auto rounded-lg border border-border bg-background/50';

export const fileKey = (file: File) => `${file.webkitRelativePath || file.name}:${file.size}:${file.lastModified}`;
export const entryPath = (entry: Entry) => [...(entry.folders ?? []), entry.name].join('/');

type SelectedRowProps = { file: File; disabled: boolean; onRemove: (file: File) => void };
const SelectedRow = memo(function SelectedRow({ file, disabled, onRemove }: SelectedRowProps) {
  const path = file.webkitRelativePath || file.name;
  return (
    <li className={rowClass}>
      <div className="flex min-w-0 items-center gap-2.5">
        <FileIcon className="size-4 shrink-0 text-muted-foreground" />
        <span className="truncate font-medium">{path}</span>
      </div>
      <div className="flex shrink-0 items-center gap-2">
        <span className="font-mono text-xs text-muted-foreground tabular-nums">{formatBytes(file.size)}</span>
        <Button variant="ghost" size="sm" aria-label={'Remove ' + path} disabled={disabled} onClick={() => onRemove(file)}>
          <X className="size-3.5" />
          <span className="sr-only sm:not-sr-only">Remove</span>
        </Button>
      </div>
    </li>
  );
});

export function SelectedFiles({ files, disabled, onRemove }: { files: File[]; disabled: boolean; onRemove: (file: File) => void }) {
  return (
    <ul className={'max-h-60 ' + listClass} aria-label="Selected files">
      {files.map((file) => <SelectedRow key={fileKey(file)} file={file} disabled={disabled} onRemove={onRemove} />)}
    </ul>
  );
}

type TransferRowProps = {
  entry: Entry;
  checked?: boolean;
  status?: string;
  onToggle: (id: number, checked: boolean) => void;
};
const TransferRow = memo(function TransferRow({ entry, checked, status, onToggle }: TransferRowProps) {
  const path = entryPath(entry);
  return (
    <li className={rowClass}>
      <div className="flex min-w-0 items-center gap-2.5">
        {checked !== undefined && (
          <input
            type="checkbox"
            aria-label={'Save ' + path}
            checked={checked}
            className="size-4 rounded border-input accent-primary cursor-pointer"
            onChange={(event) => onToggle(entry.id, event.target.checked)}
          />
        )}
        <FileIcon className="size-4 shrink-0 text-muted-foreground" />
        <span className="truncate font-medium">{path}</span>
      </div>
      <div className="flex shrink-0 items-center gap-2">
        <span className="font-mono text-xs text-muted-foreground tabular-nums">{formatBytes(entry.size)}</span>
        {status && (
          <Badge variant={status === 'Verified' ? 'success' : 'default'} className={status === 'Verified' ? undefined : 'font-mono tabular-nums'}>
            {status}
          </Badge>
        )}
      </div>
    </li>
  );
});

type TransferFilesProps = {
  entries: Entry[];
  completed: number;
  activeStatus?: string;
  excluded?: Set<number>;
  onToggle: (id: number, checked: boolean) => void;
};
export function TransferFiles({ entries, completed, activeStatus, excluded, onToggle }: TransferFilesProps) {
  return (
    <ul className={'max-h-64 ' + listClass} aria-label="Transfer files">
      {entries.map((entry, index) => (
        <TransferRow
          key={entry.id}
          entry={entry}
          checked={excluded && !excluded.has(entry.id)}
          status={index < completed ? 'Verified' : index === completed ? activeStatus : undefined}
          onToggle={onToggle}
        />
      ))}
    </ul>
  );
}
