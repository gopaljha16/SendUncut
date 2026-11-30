'use client';

import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import type { Snapshot, TransferSession as Session } from '@senduncut/transfer-engine';
import ShareTools from './share-tools';
import LocalHistory from './local-history';

type Download = { id: number; name: string; url: string };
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

export function formatBytes(bytes: number) {
  const units = ['B', 'KB', 'MB', 'GB', 'TB', 'PB'];
  const index = bytes > 0 ? Math.min(units.length - 1, Math.floor(Math.log10(bytes) / 3)) : 0;
  return new Intl.NumberFormat(undefined, { maximumFractionDigits: index ? 1 : 0 }).format(bytes / (1000 ** index)) + ' ' + units[index];
}

function formatDuration(seconds: number) {
  if (seconds < 60) return Math.ceil(seconds) + ' sec';
  if (seconds < 3600) return Math.ceil(seconds / 60) + ' min';
  return (seconds / 3600).toFixed(1) + ' hr';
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
  const [files, setFiles] = useState<File[]>([]);
  const [snapshot, setSnapshot] = useState<Snapshot>();
  const [downloads, setDownloads] = useState<Download[]>([]);
  const [role, setRole] = useState<'sender' | 'receiver'>();
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [keepAwake, setKeepAwake] = useState(false);
  const [saveCapability, setSaveCapability] = useState({ single: false, folder: false, downloadLimit: 0 });
  const [availableStorage, setAvailableStorage] = useState<number>();
  const [excluded, setExcluded] = useState(() => new Set<number>());
  const active = snapshot && !['complete', 'failed', 'canceled'].includes(snapshot.phase);
  const isInvitation = fragment.startsWith('#') && fragment.length > 1;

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
    if (!active) wakeLock.current?.release().catch(() => {});
  }, [active]);

  useEffect(() => {
    if (!active) return;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [active]);

  useEffect(() => {
    if (snapshot?.phase !== 'select-save' || !navigator.storage?.estimate) return;
    let cancelled = false;
    navigator.storage
      .estimate()
      .then(({ quota, usage }) => {
        if (!cancelled && typeof quota === 'number' && typeof usage === 'number') {
          setAvailableStorage(Math.max(0, quota - usage));
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [snapshot?.phase]);

  function addFiles(selection: FileList | File[]) {
    const list = Array.from(selection);
    if (!list.length) return;
    const keyOf = (file: File) => `${file.webkitRelativePath || file.name}:${file.size}:${file.lastModified}`;
    const seen = new Set(files.map(keyOf));
    const unique = list.filter((file) => {
      const key = keyOf(file);
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
    const combined = [...files, ...unique];
    setFiles(combined.slice(0, 100));
    if (combined.length > 100) setMessage('One transfer can include up to 100 files.');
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
          setSaveCapability({ single: save.canSaveToDisk(1), folder: save.canSaveToDisk(2), downloadLimit: save.FALLBACK_BYTES });
        }
        setSnapshot(state);
      });
      current.current = session;
      if (nextRole === 'receiver') history.replaceState(history.state, '', location.pathname);
      await session.start(nextRole === 'sender' ? files : fragment);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'The transfer could not start.');
    } finally {
      setBusy(false);
    }
  }

  async function chooseSave(useDownload: boolean, resumable = false) {
    if (!snapshot || !saveModule.current || busy || !selected.length) return;
    setBusy(true);
    setMessage('');
    try {
      const open = resumable
        ? await saveModule.current.chooseResumableDestination(selected[0])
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
    try {
      if (wakeLock.current) return await wakeLock.current.release();
      if (!navigator.wakeLock) return setMessage('This browser cannot keep the screen awake for a transfer.');
      const sentinel = await navigator.wakeLock.request('screen');
      if (!transferIsActive.current) return await sentinel.release();
      wakeLock.current = sentinel;
      setKeepAwake(true);
      sentinel.addEventListener(
        'release',
        () => {
          if (wakeLock.current === sentinel) {
            wakeLock.current = null;
            setKeepAwake(false);
          }
        },
        { once: true }
      );
    } catch {
      setMessage('The browser could not keep the screen awake. Keep this tab open.');
    }
  }

  function reset(keepFiles = false) {
    current.current?.dispose();
    current.current = null;
    objectUrls.current.splice(0).forEach((url) => URL.revokeObjectURL(url));
    setDownloads([]);
    setSnapshot(undefined);
    if (!keepFiles) setFiles([]);
    setExcluded(new Set());
    setRole(undefined);
    setMessage('');
  }

  const total = files.reduce((sum, file) => sum + file.size, 0);
  const selected = snapshot?.entries.filter(({ id }) => !excluded.has(id)) ?? [];
  const directorySave = selected.length > 1 || selected.some((entry) => entry.folders?.length);
  const diskSave = directorySave ? saveCapability.folder : saveCapability.single;
  const selectedSize = selected.reduce((sum, file) => sum + file.size, 0);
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
  const storageWarning =
    phase === 'select-save' &&
    diskSave &&
    availableStorage !== undefined &&
    selectedSize > 0 &&
    availableStorage < selectedSize * (!directorySave && selected.length === 1 && snapshot?.resumable ? 2 : 1);

  return (
    <div className="workspace">
      <ol className="phase-stepper" aria-label="Transfer phases">
        {phaseSteps.map((step, index) => {
          const isComplete = phase === 'complete' || index < activeStep;
          const isCurrent = !isComplete && index === activeStep;
          const stepLabel = index === 0 && isInvitation && !snapshot ? 'Join' : step.label;
          const stepClass = [
            'phase-step',
            isComplete && !isErrorTerminal ? 'is-done' : '',
            isCurrent && !isErrorTerminal ? 'is-active' : '',
            index === activeStep && isErrorTerminal ? 'is-failed' : '',
          ]
            .filter(Boolean)
            .join(' ');
          return (
            <li key={step.id} className={stepClass} aria-current={isCurrent ? 'step' : undefined}>
              <span className="phase-step-num" aria-hidden="true">
                {isComplete && !isErrorTerminal ? '✓' : index + 1}
              </span>
              <span>{stepLabel}</span>
            </li>
          );
        })}
      </ol>

      {!snapshot && (
        <div className="phase-panel" key={isInvitation && role !== 'sender' ? 'invite' : 'compose'}>
          {isInvitation && role !== 'sender' ? (
            <>
              <h1>Receive original files</h1>
              <p>Join when the sender is online. Compare the verification code with them before accepting any files.</p>
              <button type="button" className="button" disabled={busy} onClick={() => start('receiver')}>
                Join transfer
              </button>
            </>
          ) : (
            <>
              <h1>Send original files</h1>
              <p>
                Keep both tabs open until the transfer finishes. After a refresh, create a new invitation. A recipient using checkpoint saving can continue a single file from its last saved checkpoint.
              </p>
              <div
                className={'drop-target' + (dragging ? ' dragging' : '')}
                onDragOver={(event) => {
                  event.preventDefault();
                  setDragging(true);
                }}
                onDragLeave={(event) => {
                  if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDragging(false);
                }}
                onDrop={(event) => {
                  event.preventDefault();
                  setDragging(false);
                  if (!busy) addFiles(event.dataTransfer.files);
                }}
              >
                <div className="drop-grid">
                  <div className="drop-picker-box">
                    <label htmlFor="source-files">Choose files</label>
                    <input
                      id="source-files"
                      type="file"
                      multiple
                      disabled={busy}
                      onChange={(event) => {
                        if (event.target.files) addFiles(event.target.files);
                        event.target.value = '';
                      }}
                    />
                  </div>
                  <div className="drop-picker-box">
                    <label htmlFor="source-folder">Choose folder</label>
                    <input
                      id="source-folder"
                      type="file"
                      multiple
                      disabled={busy}
                      ref={(input) => input?.setAttribute('webkitdirectory', '')}
                      onChange={(event) => {
                        if (event.target.files) addFiles(event.target.files);
                        event.target.value = '';
                      }}
                    />
                  </div>
                </div>
                <p>Or drag files anywhere into this box.</p>
              </div>
              {files.length > 0 && (
                <>
                  <div className="file-summary tabular">
                    <span>
                      {files.length} {files.length === 1 ? 'file' : 'files'} ready
                    </span>
                    <span className="file-size">{formatBytes(total)}</span>
                  </div>
                  <ul className="file-list" aria-label="Selected files">
                    {files.map((file, index) => (
                      <li key={file.name + '-' + index}>
                        <span className="file-name">{file.webkitRelativePath || file.name}</span>
                        <span className="file-size">{formatBytes(file.size)}</span>
                        <button
                          type="button"
                          className="text-button"
                          aria-label={'Remove ' + file.name}
                          disabled={busy}
                          onClick={() => setFiles(files.filter((_, position) => position !== index))}
                        >
                          Remove
                        </button>
                      </li>
                    ))}
                  </ul>
                </>
              )}
              <button type="button" className="button" disabled={!files.length || busy} onClick={() => start('sender')}>
                Create invitation
              </button>
            </>
          )}
        </div>
      )}

      {snapshot && (
        <div className="phase-panel" key={phase}>
          <div className="workspace-title">
            <h1>{snapshot.phase === 'running' && snapshot.paused ? 'Transfer paused' : initialPhase[snapshot.phase]}</h1>
            {snapshot.path === 'direct' && <span className="path-tag">Direct connection</span>}
          </div>

          {snapshot.message && (
            <p className="status-banner alert" role="alert">
              {snapshot.message}
            </p>
          )}

          {active && snapshot.connection && (
            <p className="status-banner warning" role="status">
              {snapshot.connection === 'reconnecting'
                ? 'Trying to restore the direct connection.'
                : 'Reconnecting to the invitation service.'}
            </p>
          )}

          {canShare && snapshot.invite && <ShareTools invite={snapshot.invite} expiresAt={snapshot.expiresAt} />}

          {phase === 'approval' && (
            <button type="button" className="button" onClick={() => current.current?.approve()}>
              Approve recipient
            </button>
          )}

          {phase === 'compare' && (
            <div className="verify-box">
              <p>Compare this code with the other person over a channel you already trust. Continue only when every group matches.</p>
              <output className="verify-code" aria-label="Peer verification code">
                {snapshot.code}
              </output>
              <div>
                <button type="button" className="button" disabled={snapshot.approvedLocally} onClick={() => current.current?.compare()}>
                  Codes match
                </button>
              </div>
              {snapshot.approvedLocally && (
                <p className="checkpoint-note" role="status">
                  Waiting for the other person to finish verification or choose a destination.
                </p>
              )}
            </div>
          )}

          {fileTotal > 0 && ['select-save', 'running', 'complete'].includes(phase ?? '') && (
            <ul className="file-list" aria-label="Transfer files">
              {snapshot.entries.map((entry, index) => {
                const name = [...(entry.folders ?? []), entry.name].join('/');
                return (
                  <li key={entry.id}>
                    {phase === 'select-save' && fileTotal > 1 && (
                      <input
                        type="checkbox"
                        aria-label={'Save ' + name}
                        checked={!excluded.has(entry.id)}
                        onChange={(event) => {
                          const next = new Set(excluded);
                          if (event.target.checked) next.delete(entry.id);
                          else next.add(entry.id);
                          setExcluded(next);
                        }}
                      />
                    )}
                    <span className="file-name">{name}</span>
                    <span className="file-size">{formatBytes(entry.size)}</span>
                    {index < snapshot.completed && <span className="verified">Verified</span>}
                    {phase === 'running' && index === snapshot.completed && (
                      <span className="file-active tabular">
                        {entry.size ? Math.min(100, Math.floor((currentFileBytes * 100) / entry.size)) + '%' : 'Active'}
                      </span>
                    )}
                  </li>
                );
              })}
            </ul>
          )}

          {phase === 'select-save' && (
            <div className="save-options">
              {!selected.length ? (
                <p>Select at least one file to continue.</p>
              ) : diskSave ? (
                <div className="workspace-actions">
                  <button type="button" className="button" disabled={busy} onClick={() => chooseSave(false)}>
                    {directorySave ? 'Choose destination folder' : 'Choose save location'}
                  </button>
                  {selected.length === 1 && !directorySave && snapshot.resumable && (
                    <button type="button" className="button secondary" disabled={busy} onClick={() => chooseSave(false, true)}>
                      Save with checkpoints
                    </button>
                  )}
                </div>
              ) : selectedSize <= saveCapability.downloadLimit ? (
                <div>
                  <button type="button" className="button" disabled={busy} onClick={() => chooseSave(true)}>
                    Prepare downloads
                  </button>
                </div>
              ) : (
                <p className="status-banner warning">
                  This browser cannot save a transfer this large. Ask the sender for a new invitation and open it in desktop Chrome or Edge.
                </p>
              )}
              {selected.length === 1 && !directorySave && diskSave && snapshot.resumable && (
                <p className="checkpoint-note">
                  Choose an empty file or your previous partial download. If either tab closes, use a fresh invitation and select the same file here. Keep it until both people see Transfer verified. Checking a large file can take time.
                </p>
              )}
              {storageWarning && availableStorage !== undefined && (
                <p className="status-banner warning" role="status">
                  Your browser reports about {formatBytes(availableStorage)} of available storage. Saving this transfer—especially with checkpoints—can temporarily need extra free space on the destination drive.
                </p>
              )}
            </div>
          )}

          {['running', 'complete'].includes(phase ?? '') && (
            <div className="telemetry-panel">
              <label className="field-label tabular" htmlFor="transfer-progress">
                {formatBytes(snapshot.bytes)} of {formatBytes(snapshot.total)}
              </label>
              <progress
                id="transfer-progress"
                value={snapshot.total ? snapshot.bytes : phase === 'complete' ? 1 : 0}
                max={Math.max(snapshot.total, 1)}
                data-elapsed-ms={Math.round(snapshot.elapsedMs)}
                data-peak-buffered={snapshot.peakBuffered}
              />
              <div className="transfer-statistics">
                <div className="stat-tile">
                  <span className="stat-label">Files</span>
                  <span className="stat-value">{snapshot.completed} of {fileTotal} files verified</span>
                </div>
                {phase === 'running' && Boolean(snapshot.bytesPerSecond) && (
                  <div className="stat-tile">
                    <span className="stat-label">Throughput</span>
                    <span className="stat-value">{formatBytes(snapshot.bytesPerSecond!)}/s</span>
                  </div>
                )}
                {phase === 'running' && snapshot.etaSeconds !== undefined && (
                  <div className="stat-tile">
                    <span className="stat-label">Remaining</span>
                    <span className="stat-value">{formatDuration(snapshot.etaSeconds)} remaining</span>
                  </div>
                )}
                {phase === 'complete' && (
                  <div className="stat-tile">
                    <span className="stat-label">Elapsed</span>
                    <span className="stat-value">Finished in {formatDuration(snapshot.elapsedMs / 1_000)}</span>
                  </div>
                )}
              </div>
            </div>
          )}

          {phase === 'complete' && (
            <>
              <p className="verified-banner">SHA-256 matched for every file.</p>
              <details>
                <summary>View SHA-256 hashes</summary>
                <dl className="verification-hashes">
                  {snapshot.entries.map((entry, index) => (
                    <div key={entry.id}>
                      <dt>{[...(entry.folders ?? []), entry.name].join('/')}</dt>
                      <dd>
                        <code>{snapshot.hashes[index]}</code>
                      </dd>
                    </div>
                  ))}
                </dl>
              </details>
              {downloads.length > 0 && (
                <ul className="file-list" aria-label="Verified downloads">
                  {downloads.map((file) => (
                    <li key={file.id}>
                      <span className="file-name">{file.name}</span>
                      <a href={file.url} download={file.name}>
                        Download
                      </a>
                    </li>
                  ))}
                </ul>
              )}
            </>
          )}

          {phase === 'running' && (
            <div className="workspace-actions">
              <button
                type="button"
                className="button secondary"
                disabled={snapshot.paused && !snapshot.pausedLocally}
                onClick={() => current.current?.setPaused(!snapshot.pausedLocally)}
              >
                {snapshot.pausedLocally ? 'Resume transfer' : 'Pause transfer'}
              </button>
              <button type="button" className="button secondary" aria-pressed={keepAwake} onClick={toggleWakeLock}>
                Keep screen awake
              </button>
            </div>
          )}

          {active && (
            <div>
              <button type="button" className="text-button cancel" onClick={() => current.current?.cancel()}>
                Cancel transfer
              </button>
            </div>
          )}

          {phase === 'failed' && role === 'receiver' && <p>Ask the sender for a fresh invitation. Open it to try again.</p>}

          {!active && (
            <button type="button" className="button secondary" onClick={() => reset(phase === 'failed' && role === 'sender')}>
              {phase === 'failed' && role === 'sender' ? 'Retry with selected files' : 'Start over'}
            </button>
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
        <p className="status-banner" role="status">
          {message}
        </p>
      )}
    </div>
  );
}
