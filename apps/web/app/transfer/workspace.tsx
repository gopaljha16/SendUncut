'use client';

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { MAX_FILES } from '@senduncut/protocol';
import type { Snapshot, TransferSession as Session } from '@senduncut/transfer-engine';
import {
  AlertCircle,
  AlertTriangle,
  Check,
  CheckCircle2,
  Download,
  File as FileIcon,
  Files,
  FolderOpen,
  HardDriveDownload,
  Loader2,
  Monitor,
  Pause,
  Play,
  RotateCcw,
  Trash2,
  ShieldCheck,
  UploadCloud,
  X,
} from 'lucide-react';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Progress } from '@/components/ui/progress';
import { formatBytes, formatDuration } from '@/lib/format';
import { cn } from '@/lib/utils';
import { filesFromDrop } from './dropped-files';
import ShareTools from './share-tools';
import LocalHistory from './local-history';

type DownloadItem = { id: number; name: string; url: string };
type SaveModule = typeof import('@senduncut/transfer-engine/save');

const subscribeHash = (notify: () => void) => {
  window.addEventListener('hashchange', notify);
  return () => window.removeEventListener('hashchange', notify);
};

const initialPhase = {
  connecting: 'Connecting',
  waiting: 'Waiting for the other person',
  approval: 'A recipient is waiting',
  compare: 'Verify the connection',
  'select-save': 'Choose where to save',
  running: 'Transfer in progress',
  complete: 'Transfer verified',
  failed: 'Transfer interrupted',
  canceled: 'Transfer canceled',
};

const phaseSteps = [
  { id: 'prepare', label: 'Select' },
  { id: 'verify', label: 'Verify' },
  { id: 'stream', label: 'Stream' },
  { id: 'done', label: 'Verified' },
] as const;

function currentStepIndex(phase?: Snapshot['phase']) {
  if (!phase || phase === 'connecting' || phase === 'waiting') return 0;
  if (phase === 'approval' || phase === 'compare') return 1;
  if (phase === 'select-save' || phase === 'running') return 2;
  return 3;
}

const fileKey = (file: File) => `${file.webkitRelativePath || file.name}:${file.size}:${file.lastModified}`;

// Set once an invitation has been redeemed in this tab, so a refresh can explain what happened.
const JOINED_KEY = 'senduncut:joined';
function joinedBefore() {
  try {
    return sessionStorage.getItem(JOINED_KEY) === '1';
  } catch {
    return false;
  }
}
function rememberJoined(joined: boolean) {
  try {
    if (joined) sessionStorage.setItem(JOINED_KEY, '1');
    else sessionStorage.removeItem(JOINED_KEY);
  } catch {}
}

function signalBase() {
  const configured = process.env.NEXT_PUBLIC_SIGNAL_URL;
  if (configured) return new URL(configured).origin;
  if (location.port === '3000' && ['localhost', '127.0.0.1'].includes(location.hostname)) {
    return location.protocol + '//' + location.hostname + ':8787';
  }
  return location.origin;
}

export default function Workspace() {
  const fragment = useSyncExternalStore(subscribeHash, () => window.location.hash, () => '');
  const current = useRef<Session | null>(null);
  const saveModule = useRef<SaveModule | null>(null);
  const objectUrls = useRef<string[]>([]);
  const wakeLock = useRef<WakeLockSentinel | null>(null);
  const transferIsActive = useRef(false);
  // The user's choice; the browser drops the actual lock whenever the tab is hidden.
  const wantAwake = useRef(false);
  const [files, setFiles] = useState<File[]>([]);
  const [snapshot, setSnapshot] = useState<Snapshot>();
  const [downloads, setDownloads] = useState<DownloadItem[]>([]);
  const [role, setRole] = useState<'sender' | 'receiver'>();
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [keepAwake, setKeepAwake] = useState(false);
  const [saveCapability, setSaveCapability] = useState({ single: false, folder: false, partial: false, downloadLimit: 0 });
  const usedInvitation = useSyncExternalStore(subscribeHash, joinedBefore, () => false) && !fragment && !snapshot && !role;
  const [excluded, setExcluded] = useState(() => new Set<number>());
  const active = snapshot && !['complete', 'failed', 'canceled'].includes(snapshot.phase);
  const isInvitation = fragment.startsWith('#') && fragment.length > 1;
  const composing = !snapshot && !(isInvitation && role !== 'sender') && !usedInvitation;

  useEffect(() => {
    const urls = objectUrls.current;
    return () => {
      current.current?.dispose();
      wakeLock.current?.release().catch(() => {});
      urls.forEach((url) => URL.revokeObjectURL(url));
    };
  }, []);

  useEffect(() => {
    transferIsActive.current = Boolean(active);
    if (!active) {
      wantAwake.current = false;
      wakeLock.current?.release().catch(() => {});
    }
  }, [active]);

  const acquireWakeLock = useCallback(async () => {
    if (wakeLock.current || !navigator.wakeLock) return;
    const sentinel = await navigator.wakeLock.request('screen');
    if (!transferIsActive.current || !wantAwake.current) return sentinel.release();
    wakeLock.current = sentinel;
    sentinel.addEventListener(
      'release',
      () => {
        if (wakeLock.current === sentinel) wakeLock.current = null;
        setKeepAwake(wantAwake.current);
      },
      { once: true }
    );
  }, []);

  // Screen sleep is the most common way to lose a long transfer, so hold the lock unless the user opts out.
  const running = snapshot?.phase === 'running';
  useEffect(() => {
    if (!running || !navigator.wakeLock) return;
    wantAwake.current = true;
    acquireWakeLock()
      .then(() => setKeepAwake(Boolean(wakeLock.current)))
      .catch(() => {});
  }, [running, acquireWakeLock]);

  useEffect(() => {
    const restore = () => {
      if (document.visibilityState === 'visible' && wantAwake.current && transferIsActive.current) {
        acquireWakeLock().catch(() => {});
      }
    };
    document.addEventListener('visibilitychange', restore);
    return () => document.removeEventListener('visibilitychange', restore);
  }, [acquireWakeLock]);

  useEffect(() => {
    if (!active) return;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      // Safari and older Firefox only show the leave-page prompt when returnValue is set.
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [active]);

  // Links inside the site change pages without a reload, so the browser's own leave-page prompt never shows.
  useEffect(() => {
    if (!active) return;
    const guard = (event: MouseEvent) => {
      if (event.button || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const link = (event.target as Element | null)?.closest?.('a[href]') as HTMLAnchorElement | null;
      if (!link || link.hasAttribute('download') || link.origin !== location.origin) return;
      if ((link.target && link.target !== '_self') || (link.pathname === location.pathname && link.hash)) return;
      if (window.confirm('Leaving this page stops the transfer. Leave anyway?')) return;
      event.preventDefault();
      event.stopPropagation();
    };
    document.addEventListener('click', guard, true);
    return () => document.removeEventListener('click', guard, true);
  }, [active]);

  // Accept drops anywhere on the page. Without this, a near miss makes the browser open the file itself.
  useEffect(() => {
    const hasFiles = (event: DragEvent) => Boolean(event.dataTransfer?.types.includes('Files'));
    const over = (event: DragEvent) => {
      if (!hasFiles(event)) return;
      event.preventDefault();
      if (composing && !busy) setDragging(true);
      else event.dataTransfer!.dropEffect = 'none';
    };
    const leave = (event: DragEvent) => {
      if (!event.relatedTarget) setDragging(false);
    };
    const drop = (event: DragEvent) => {
      if (!hasFiles(event)) return;
      event.preventDefault();
      setDragging(false);
      if (!composing || busy) return;
      filesFromDrop(event.dataTransfer!, MAX_FILES)
        .then(addFiles)
        .catch(() => setMessage('Some dropped items could not be read. Try the file or folder picker.'));
    };
    window.addEventListener('dragover', over);
    window.addEventListener('dragleave', leave);
    window.addEventListener('drop', drop);
    return () => {
      window.removeEventListener('dragover', over);
      window.removeEventListener('dragleave', leave);
      window.removeEventListener('drop', drop);
    };
  });

  function addFiles(selection: FileList | File[]) {
    const list = Array.from(selection);
    if (!list.length || busy || snapshot) return;
    const seen = new Set(files.map(fileKey));
    const unique = list.filter((file) => {
      const key = fileKey(file);
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
    const combined = [...files, ...unique];
    setFiles(combined.slice(0, MAX_FILES));
    const leftOut = combined.length - MAX_FILES;
    if (leftOut > 0) {
      setMessage(`${leftOut} ${leftOut === 1 ? 'file was' : 'files were'} not added. One transfer can include up to ${MAX_FILES} files, so send the rest separately or as a ZIP.`);
    }
    else if (unique.length < list.length) setMessage('Skipped duplicate files already in this transfer.');
    else setMessage('');
  }

  async function start(nextRole: 'sender' | 'receiver') {
    if (current.current || busy) return;
    setBusy(true);
    setMessage('');
    setRole(nextRole);
    try {
      const [engine, save] = await Promise.all([
        import('@senduncut/transfer-engine'),
        import('@senduncut/transfer-engine/save'),
      ]);
      saveModule.current = save;
      const session = new engine.TransferSession(nextRole, signalBase(), (state) => {
        if (state.phase === 'select-save') {
          setSaveCapability({ single: save.canSaveToDisk(1), folder: save.canSaveToDisk(2), partial: save.canContinuePartialFile(), downloadLimit: save.FALLBACK_BYTES });
        }
        if (nextRole === 'receiver' && state.phase === 'waiting') {
          // The invitation works once. Keep it in the address until then so a failed join can be retried.
          history.replaceState(history.state, '', location.pathname);
          rememberJoined(true);
        }
        // A disposed session may still report late changes; they must not reach a newer one.
        if (current.current !== session) return;
        if (state.phase === 'complete' || state.phase === 'canceled') rememberJoined(false);
        setSnapshot(state);
      });
      current.current = session;
      await session.start(nextRole === 'sender' ? files : fragment);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'The transfer could not start.');
    } finally {
      setBusy(false);
    }
  }

  async function chooseSave(useDownload: boolean, resumable = false, partial = false) {
    if (!snapshot || !saveModule.current || busy || !selected.length) return;
    setBusy(true);
    setMessage('');
    try {
      const open = resumable
        ? await saveModule.current.chooseResumableDestination(selected[0], partial)
        : await saveModule.current.chooseDestination(selected, useDownload, (entry, blob) => {
            const url = URL.createObjectURL(blob);
            objectUrls.current.push(url);
            setDownloads((previous) => [...previous, { id: entry.id, name: entry.name, url }]);
          });
      await current.current?.accept(open, selected.map(({ id }) => id));
    } catch (error) {
      if (!(error instanceof DOMException && error.name === 'AbortError')) {
        setMessage(error instanceof Error ? error.message : 'The save location could not be opened.');
      }
    } finally {
      setBusy(false);
    }
  }

  async function toggleWakeLock() {
    setMessage('');
    if (wantAwake.current) {
      wantAwake.current = false;
      setKeepAwake(false);
      await wakeLock.current?.release().catch(() => {});
      return;
    }
    if (!navigator.wakeLock) return setMessage('This browser cannot keep the screen awake for a transfer.');
    wantAwake.current = true;
    setKeepAwake(true);
    try {
      await acquireWakeLock();
    } catch {
      wantAwake.current = false;
      setKeepAwake(false);
      setMessage('The browser could not keep the screen awake. Keep this tab open.');
    }
  }

  const reset = useCallback((keepFiles = false) => {
    current.current?.dispose();
    current.current = null;
    objectUrls.current.splice(0).forEach((url) => URL.revokeObjectURL(url));
    setDownloads([]);
    setSnapshot(undefined);
    if (!keepFiles) setFiles([]);
    setExcluded(new Set());
    setRole(undefined);
    setMessage('');
    rememberJoined(false);
  }, []);

  // A new invitation can be opened in a tab that still shows the result of an earlier transfer.
  useEffect(() => {
    const open = () => {
      if (current.current && !active && location.hash.length > 1) reset();
    };
    window.addEventListener('hashchange', open);
    return () => window.removeEventListener('hashchange', open);
  }, [active, reset]);

  const total = files.reduce((sum, file) => sum + file.size, 0);
  const selected = snapshot?.entries.filter(({ id }) => !excluded.has(id)) ?? [];
  const directorySave = selected.length > 1 || selected.some((entry) => entry.folders?.length);
  const diskSave = directorySave ? saveCapability.folder : saveCapability.single;
  const canCheckpoint = selected.length === 1 && !directorySave && saveCapability.single && Boolean(snapshot?.resumable);
  const selectedSize = selected.reduce((sum, file) => sum + file.size, 0);
  const suggestCheckpoints = canCheckpoint && selectedSize >= 1_000_000_000;
  const fileTotal = snapshot?.entries.length ?? 0;
  const phase = snapshot?.phase;
  const canShare = role === 'sender' && (phase === 'waiting' || phase === 'approval');
  const activeStep = currentStepIndex(phase);
  const isErrorTerminal = phase === 'failed' || phase === 'canceled';
  const priorCompletedBytes = snapshot
    ? snapshot.entries.slice(0, snapshot.completed).reduce((sum, entry) => sum + entry.size, 0)
    : 0;
  const currentEntry = snapshot?.entries[snapshot.completed];
  const currentFileBytes =
    phase === 'running' && currentEntry
      ? Math.max(0, Math.min(currentEntry.size, snapshot.bytes - priorCompletedBytes))
      : 0;
  const percent = snapshot?.total ? Math.min(100, Math.floor((snapshot.bytes * 100) / snapshot.total)) : 0;
  const tabStatus =
    phase === 'running'
      ? `${percent}% ${snapshot?.paused ? 'paused' : role === 'sender' ? 'sent' : 'received'}`
      : phase === 'approval'
        ? 'Recipient waiting'
        : phase === 'compare'
          ? 'Verify code'
          : phase === 'complete'
            ? 'Verified'
            : phase === 'failed'
              ? 'Interrupted'
              : undefined;

  // Mirror progress in the tab title so a background transfer can be followed from the tab strip.
  useEffect(() => {
    if (!tabStatus) return;
    const original = document.title;
    document.title = tabStatus + ' · ' + original;
    return () => {
      document.title = original;
    };
  }, [tabStatus]);

  return (
    <div className="workspace space-y-6">
      <ol className="grid grid-cols-2 gap-2 sm:grid-cols-4" aria-label="Transfer phases">
        {phaseSteps.map((step, index) => {
          const isComplete = phase === 'complete' || index < activeStep;
          const isCurrent = !isComplete && index === activeStep;
          const stepLabel = index === 0 && isInvitation && !snapshot ? 'Join' : step.label;
          return (
            <li
              key={step.id}
              aria-current={isCurrent ? 'step' : undefined}
              className={cn(
                'flex items-center gap-2 rounded-lg border px-3 py-2 text-xs font-medium transition-colors',
                isComplete && !isErrorTerminal && 'border-emerald-500/35 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300',
                isCurrent && !isErrorTerminal && 'border-primary/50 bg-primary/15 text-foreground shadow-xs',
                index === activeStep && isErrorTerminal && 'border-red-500/40 bg-red-500/10 text-red-800 dark:text-red-300',
                !isComplete && !isCurrent && !(index === activeStep && isErrorTerminal) && 'border-border/70 bg-background/40 text-muted-foreground'
              )}
            >
              <span
                aria-hidden="true"
                className={cn(
                  'inline-flex size-5 shrink-0 items-center justify-center rounded-full text-[11px] font-semibold',
                  isComplete && !isErrorTerminal && 'bg-emerald-500/20 text-emerald-600 dark:text-emerald-300',
                  isCurrent && !isErrorTerminal && 'bg-primary text-primary-foreground',
                  index === activeStep && isErrorTerminal && 'bg-red-500/20 text-red-600 dark:text-red-300',
                  !isComplete && !isCurrent && !(index === activeStep && isErrorTerminal) && 'bg-secondary text-muted-foreground'
                )}
              >
                {isComplete && !isErrorTerminal ? <Check className="size-3" /> : index + 1}
              </span>
              <span>{stepLabel}</span>
            </li>
          );
        })}
      </ol>

      {usedInvitation && (
        <div className="phase-panel space-y-4">
          <div className="space-y-1.5">
            <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">This invitation was already used</h1>
            <p className="text-sm text-muted-foreground sm:text-base">
              Refreshing or leaving the page ended this transfer. Ask the sender for a new invitation and open it here.
            </p>
          </div>
          <Button variant="secondary" onClick={() => reset()}>Send files instead</Button>
        </div>
      )}

      {!snapshot && !usedInvitation && (
        <div className="phase-panel space-y-5" key={isInvitation && role !== 'sender' ? 'invite' : 'compose'}>
          {isInvitation && role !== 'sender' ? (
            <div className="space-y-4">
              <div className="space-y-1.5">
                <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">Receive original files</h1>
                <p className="text-sm text-muted-foreground sm:text-base">
                  Join when the sender is online. Compare the verification code with them before accepting any files.
                </p>
              </div>
              <Button size="lg" disabled={busy} onClick={() => start('receiver')}>
                {busy && <Loader2 className="animate-spin" />}
                Join transfer
              </Button>
            </div>
          ) : (
            <div className="space-y-5">
              <div className="space-y-1.5">
                <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">Send original files</h1>
                <p className="text-sm text-muted-foreground leading-relaxed">
                  Keep both tabs open until the transfer finishes. If it stops, create a new invitation: the recipient can skip files already saved in a folder, or continue a single file saved with checkpoints.
                </p>
              </div>

              <div
                className={cn(
                  'rounded-xl border-2 border-dashed p-5 text-center transition-colors sm:p-6',
                  dragging
                    ? 'border-primary bg-primary/10'
                    : 'border-border bg-background/50 hover:border-ring/50'
                )}
              >
                <div className="mx-auto mb-3 flex size-10 items-center justify-center rounded-full border border-border bg-secondary text-accent-foreground">
                  <UploadCloud className="size-5" />
                </div>
                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="rounded-lg border border-border bg-card/80 p-3.5 text-left">
                    <label htmlFor="source-files" className="mb-1.5 flex items-center gap-2 text-sm font-medium text-foreground cursor-pointer">
                      <Files className="size-4 text-accent-foreground" />
                      Choose files
                    </label>
                    <input
                      id="source-files"
                      type="file"
                      multiple
                      disabled={busy}
                      className="block w-full text-xs text-muted-foreground file:mr-3 file:rounded-md file:border file:border-border file:bg-secondary file:px-2.5 file:py-1.5 file:text-xs file:font-medium file:text-foreground hover:file:bg-secondary/80 cursor-pointer"
                      onChange={(event) => {
                        if (event.target.files) addFiles(event.target.files);
                        event.target.value = '';
                      }}
                    />
                  </div>
                  <div className="rounded-lg border border-border bg-card/80 p-3.5 text-left">
                    <label htmlFor="source-folder" className="mb-1.5 flex items-center gap-2 text-sm font-medium text-foreground cursor-pointer">
                      <FolderOpen className="size-4 text-accent-foreground" />
                      Choose folder
                    </label>
                    <input
                      id="source-folder"
                      type="file"
                      multiple
                      disabled={busy}
                      className="block w-full text-xs text-muted-foreground file:mr-3 file:rounded-md file:border file:border-border file:bg-secondary file:px-2.5 file:py-1.5 file:text-xs file:font-medium file:text-foreground hover:file:bg-secondary/80 cursor-pointer"
                      ref={(input) => input?.setAttribute('webkitdirectory', '')}
                      onChange={(event) => {
                        if (event.target.files) addFiles(event.target.files);
                        event.target.value = '';
                      }}
                    />
                  </div>
                </div>
                <p className="mt-3 text-xs text-muted-foreground">Or drop files or a whole folder anywhere on this page.</p>
              </div>

              {files.length > 0 && (
                <div className="space-y-3">
                  <div className="flex items-center justify-between gap-2 rounded-lg border border-border bg-secondary/50 px-3.5 py-2 text-sm font-medium tabular-nums">
                    <span>
                      {files.length} {files.length === 1 ? 'file' : 'files'} ready
                    </span>
                    <div className="flex items-center gap-2">
                      <Badge variant="secondary" className="font-mono">
                        {formatBytes(total)}
                      </Badge>
                      {files.length > 1 && (
                        <Button
                          variant="ghost"
                          size="sm"
                          disabled={busy}
                          onClick={() => {
                            setFiles([]);
                            setMessage('');
                          }}
                        >
                          <Trash2 className="size-3.5" />
                          Clear all
                        </Button>
                      )}
                    </div>
                  </div>
                  <ul className="max-h-60 divide-y divide-border/70 overflow-y-auto rounded-lg border border-border bg-background/50" aria-label="Selected files">
                    {files.map((file, index) => (
                      <li key={fileKey(file)} className="flex items-center justify-between gap-3 px-3.5 py-2.5 text-sm">
                        <div className="flex min-w-0 items-center gap-2.5">
                          <FileIcon className="size-4 shrink-0 text-muted-foreground" />
                          <span className="truncate font-medium">{file.webkitRelativePath || file.name}</span>
                        </div>
                        <div className="flex shrink-0 items-center gap-2">
                          <span className="font-mono text-xs text-muted-foreground tabular-nums">{formatBytes(file.size)}</span>
                          <Button
                            variant="ghost"
                            size="sm"
                            aria-label={'Remove ' + (file.webkitRelativePath || file.name)}
                            disabled={busy}
                            onClick={() => setFiles((previous) => previous.filter((_, position) => position !== index))}
                          >
                            <X className="size-3.5" />
                            <span className="sr-only sm:not-sr-only">Remove</span>
                          </Button>
                        </div>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              <Button size="lg" disabled={!files.length || busy} onClick={() => start('sender')}>
                {busy && <Loader2 className="animate-spin" />}
                Create invitation
              </Button>
            </div>
          )}
        </div>
      )}

      {snapshot && (
        <div className="phase-panel space-y-5" key={phase}>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">
              {snapshot.phase === 'running' && snapshot.paused ? 'Transfer paused' : initialPhase[snapshot.phase]}
            </h1>
            {snapshot.path === 'direct' && (
              <Badge variant="success">
                <CheckCircle2 className="size-3" />
                Direct connection
              </Badge>
            )}
          </div>

          {snapshot.message && (
            <Alert variant="destructive" role="alert">
              <AlertCircle />
              <span>{snapshot.message}</span>
            </Alert>
          )}

          {active && snapshot.connection && (
            <Alert variant="warning" role="status">
              <AlertTriangle />
              <span>
                {snapshot.connection === 'reconnecting'
                  ? 'The connection dropped. Keep both tabs open: the transfer continues by itself if the connection returns within 10 minutes.'
                  : 'Reconnecting to the invitation service.'}
              </span>
            </Alert>
          )}

          {active && snapshot.checking && (
            <Alert role="status">
              <Loader2 className="animate-spin" />
              <span>Checking files that are already saved. Large files can take a few minutes.</span>
            </Alert>
          )}

          {canShare && snapshot.invite && <ShareTools invite={snapshot.invite} expiresAt={snapshot.expiresAt} />}

          {phase === 'approval' && (
            <Button size="lg" onClick={() => current.current?.approve()}>
              <ShieldCheck />
              Approve recipient
            </Button>
          )}

          {phase === 'compare' && (
            <Card className="border-primary/35 bg-primary/8">
              <CardContent className="space-y-4 p-5">
                <div className="flex items-center gap-2 text-sm font-medium text-accent-foreground">
                  <ShieldCheck className="size-4" />
                  <span>Peer identity verification</span>
                </div>
                <p className="text-sm text-muted-foreground">
                  Compare this code with the other person over a channel you already trust. Continue only when every group matches.
                </p>
                <output
                  className="block rounded-lg border border-border bg-background px-4 py-3 text-center font-mono text-xl font-bold tracking-[0.2em] text-foreground tabular-nums sm:text-2xl"
                  aria-label="Peer verification code"
                >
                  {snapshot.code}
                </output>
                <div className="flex flex-wrap items-center gap-3">
                  <Button size="lg" disabled={snapshot.approvedLocally} onClick={() => current.current?.compare()}>
                    <Check />
                    Codes match
                  </Button>
                  {snapshot.approvedLocally && (
                    <p className="text-xs text-muted-foreground" role="status">
                      Waiting for the other person to finish verification or choose a destination.
                    </p>
                  )}
                </div>
              </CardContent>
            </Card>
          )}

          {fileTotal > 0 && ['select-save', 'running', 'complete'].includes(phase ?? '') && (
            <ul className="max-h-64 divide-y divide-border/70 overflow-y-auto rounded-lg border border-border bg-background/50" aria-label="Transfer files">
              {snapshot.entries.map((entry, index) => {
                const name = [...(entry.folders ?? []), entry.name].join('/');
                return (
                  <li key={entry.id} className="flex items-center justify-between gap-3 px-3.5 py-2.5 text-sm">
                    <div className="flex min-w-0 items-center gap-2.5">
                      {phase === 'select-save' && fileTotal > 1 && (
                        <input
                          type="checkbox"
                          aria-label={'Save ' + name}
                          checked={!excluded.has(entry.id)}
                          className="size-4 rounded border-input accent-primary cursor-pointer"
                          onChange={(event) => {
                            const next = new Set(excluded);
                            if (event.target.checked) next.delete(entry.id);
                            else next.add(entry.id);
                            setExcluded(next);
                          }}
                        />
                      )}
                      <FileIcon className="size-4 shrink-0 text-muted-foreground" />
                      <span className="truncate font-medium">{name}</span>
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                      <span className="font-mono text-xs text-muted-foreground tabular-nums">{formatBytes(entry.size)}</span>
                      {index < snapshot.completed && <Badge variant="success">Verified</Badge>}
                      {phase === 'running' && index === snapshot.completed && (
                        <Badge className="font-mono tabular-nums">
                          {entry.size ? Math.min(100, Math.floor((currentFileBytes * 100) / entry.size)) + '%' : 'Active'}
                        </Badge>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}

          {phase === 'select-save' && (
            <div className="space-y-3">
              {!selected.length ? (
                <p className="text-sm text-muted-foreground">Select at least one file to continue.</p>
              ) : diskSave ? (
                <div className="flex flex-wrap gap-3">
                  <Button size="lg" variant={suggestCheckpoints ? 'secondary' : 'default'} disabled={busy} onClick={() => chooseSave(false)}>
                    <HardDriveDownload />
                    {directorySave ? 'Choose destination folder' : 'Choose save location'}
                  </Button>
                  {canCheckpoint && (
                    <Button
                      size="lg"
                      className={cn(suggestCheckpoints && '-order-1')}
                      variant={suggestCheckpoints ? 'default' : 'secondary'}
                      disabled={busy}
                      onClick={() => chooseSave(false, true)}
                    >
                      Save with checkpoints
                    </Button>
                  )}
                  {canCheckpoint && saveCapability.partial && (
                    <Button size="lg" variant="outline" disabled={busy} onClick={() => chooseSave(false, true, true)}>
                      Continue a partial file
                    </Button>
                  )}
                </div>
              ) : selectedSize <= saveCapability.downloadLimit ? (
                <Button size="lg" disabled={busy} onClick={() => chooseSave(true)}>
                  <Download />
                  Prepare downloads
                </Button>
              ) : (
                <Alert variant="warning">
                  <AlertTriangle />
                  <span>
                    This browser cannot save a transfer this large. Ask the sender for a new invitation and open it in desktop Chrome or Edge.
                  </span>
                </Alert>
              )}
              {canCheckpoint && (
                <p className="text-xs text-muted-foreground leading-relaxed">
                  Checkpoints keep partial progress on disk. If the transfer stops, open a new invitation and choose <strong>Continue a partial file</strong>. Do not pick the partial file in a normal save window, because the browser empties it.
                </p>
              )}
              {directorySave && diskSave && (
                <p className="text-xs text-muted-foreground leading-relaxed">
                  Continuing an earlier transfer? Choose the same folder. Files that already match are checked and skipped.
                </p>
              )}
              {diskSave && selectedSize >= 1_000_000_000 && (
                <p className="text-xs text-muted-foreground leading-relaxed">
                  Browsers cannot see how much space a drive has left. Check that the destination has more than {formatBytes(selectedSize)} free, or about twice that when saving with checkpoints.
                </p>
              )}
            </div>
          )}

          {['running', 'complete'].includes(phase ?? '') && (
            <Card className="border-border/90 bg-background/50">
              <CardContent className="space-y-4 p-5">
                <div className="flex items-center justify-between gap-2 text-sm font-medium tabular-nums">
                  <label htmlFor="transfer-progress">
                    {formatBytes(snapshot.bytes)} of {formatBytes(snapshot.total)}
                  </label>
                  <span className="font-mono text-xs text-muted-foreground">
                    {snapshot.total ? Math.min(100, Math.round((snapshot.bytes * 100) / snapshot.total)) : phase === 'complete' ? 100 : 0}%
                  </span>
                </div>
                <Progress
                  id="transfer-progress"
                  value={snapshot.total ? snapshot.bytes : phase === 'complete' ? 1 : 0}
                  max={Math.max(snapshot.total, 1)}
                  data-elapsed-ms={Math.round(snapshot.elapsedMs)}
                  data-peak-buffered={snapshot.peakBuffered}
                />
                <div className="grid gap-3 sm:grid-cols-3">
                  <div className="rounded-lg border border-border bg-card/80 px-3.5 py-2.5">
                    <span className="block text-[11px] font-medium uppercase tracking-wider text-muted-foreground">Files</span>
                    <span className="mt-0.5 block text-sm font-semibold tabular-nums">
                      {snapshot.completed} of {fileTotal} files verified
                    </span>
                  </div>
                  {phase === 'running' && Boolean(snapshot.bytesPerSecond) && (
                    <div className="rounded-lg border border-border bg-card/80 px-3.5 py-2.5">
                      <span className="block text-[11px] font-medium uppercase tracking-wider text-muted-foreground">Throughput</span>
                      <span className="mt-0.5 block text-sm font-semibold tabular-nums">{formatBytes(snapshot.bytesPerSecond!)}/s</span>
                    </div>
                  )}
                  {phase === 'running' && snapshot.etaSeconds !== undefined && (
                    <div className="rounded-lg border border-border bg-card/80 px-3.5 py-2.5">
                      <span className="block text-[11px] font-medium uppercase tracking-wider text-muted-foreground">Remaining</span>
                      <span className="mt-0.5 block text-sm font-semibold tabular-nums">{formatDuration(snapshot.etaSeconds)} remaining</span>
                    </div>
                  )}
                  {phase === 'complete' && (
                    <div className="rounded-lg border border-border bg-card/80 px-3.5 py-2.5">
                      <span className="block text-[11px] font-medium uppercase tracking-wider text-muted-foreground">Elapsed</span>
                      <span className="mt-0.5 block text-sm font-semibold tabular-nums">
                        Finished in {formatDuration(snapshot.elapsedMs / 1_000)}
                      </span>
                    </div>
                  )}
                </div>
              </CardContent>
            </Card>
          )}

          {phase === 'complete' && (
            <div className="space-y-4">
              <Alert variant="success">
                <CheckCircle2 />
                <span className="font-medium">SHA-256 matched for every file.</span>
              </Alert>
              <details className="rounded-lg border border-border bg-background/50 p-4">
                <summary className="cursor-pointer text-sm font-semibold text-foreground">View SHA-256 hashes</summary>
                <dl className="verification-hashes mt-3 space-y-2.5">
                  {snapshot.entries.map((entry, index) => (
                    <div key={entry.id} className="space-y-0.5 rounded-md border border-border/60 bg-card/60 p-2.5">
                      <dt className="text-xs font-medium text-muted-foreground">{[...(entry.folders ?? []), entry.name].join('/')}</dt>
                      <dd className="m-0">
                        <code className="break-all font-mono text-xs text-foreground">{snapshot.hashes[index]}</code>
                      </dd>
                    </div>
                  ))}
                </dl>
              </details>
            </div>
          )}

          {!active && downloads.length > 0 && (
            <div className="space-y-2">
              {phase !== 'complete' && (
                <p className="text-sm text-muted-foreground">These files arrived and were verified before the transfer stopped.</p>
              )}
                <ul className="divide-y divide-border/70 rounded-lg border border-border bg-background/50" aria-label="Verified downloads">
                  {downloads.map((file) => (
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
          )}

          {phase === 'running' && (
            <div className="flex flex-wrap gap-3">
              <Button
                variant="secondary"
                disabled={snapshot.paused && !snapshot.pausedLocally}
                onClick={() => current.current?.setPaused(!snapshot.pausedLocally)}
              >
                {snapshot.pausedLocally ? <Play /> : <Pause />}
                {snapshot.pausedLocally ? 'Resume transfer' : 'Pause transfer'}
              </Button>
              <Button variant={keepAwake ? 'default' : 'outline'} aria-pressed={keepAwake} onClick={toggleWakeLock}>
                <Monitor />
                Keep screen awake
              </Button>
            </div>
          )}

          {active && (
            <div>
              <Button variant="destructive" size="sm" onClick={() => current.current?.cancel()}>
                <X />
                Cancel transfer
              </Button>
            </div>
          )}

          {phase === 'failed' && role === 'receiver' && (
            <p className="text-sm text-muted-foreground">Ask the sender for a fresh invitation. Open it to try again.</p>
          )}

          {!active && (
            <div className="flex flex-wrap gap-3">
              {role === 'sender' && files.length > 0 && (
                <Button onClick={() => reset(true)}>
                  <RotateCcw />
                  {phase === 'complete' ? 'Send these files to someone else' : 'Retry with selected files'}
                </Button>
              )}
              <Button variant="secondary" onClick={() => reset()}>
                Start over
              </Button>
            </div>
          )}
        </div>
      )}

      {(!snapshot || phase === 'complete') && (
        <LocalHistory
          key={phase ?? 'idle'}
          result={phase === 'complete' ? { bytes: snapshot!.bytes, count: snapshot!.completed } : undefined}
        />
      )}

      {message && (
        <Alert role="status">
          <AlertCircle />
          <span>{message}</span>
        </Alert>
      )}
    </div>
  );
}
