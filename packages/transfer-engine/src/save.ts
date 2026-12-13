import { BATCH_BYTES, FALLBACK_BYTES, type Entry } from '@senduncut/protocol';

export { FALLBACK_BYTES };

// write() must finish with the bytes before resolving: the caller then hands the buffer to the hash worker.
export type Destination = {
  /** Bytes that are already on disk. Both browsers hash them before the transfer continues after them. */
  prefix?: File;
  /** The existing file is only a guess: if its bytes differ, open a new file instead of failing. */
  restartable?: boolean;
  savedFile?(): Promise<File>;
  write(bytes: Uint8Array<ArrayBuffer>): Promise<void>;
  close(): Promise<void>;
  abort(): Promise<void>;
  /** Commits what has arrived so far, so that a later transfer can continue from it. */
  keep?(): Promise<void>;
};
export type OpenDestination = (entry: Entry, options?: { resume?: boolean }) => Promise<Destination>;
type PickerWindow = Window & {
  showSaveFilePicker?: (settings: { suggestedName: string }) => Promise<FileSystemFileHandle>;
  showOpenFilePicker?: (settings: { multiple: boolean }) => Promise<FileSystemFileHandle[]>;
  showDirectoryPicker?: (settings: { mode: 'readwrite' }) => Promise<FileSystemDirectoryHandle>;
};

type PermissionHandle = FileSystemFileHandle & { requestPermission?(settings: { mode: 'readwrite' }): Promise<PermissionState> };
let partialAwaitingPermission: PermissionHandle | undefined;

/** Picks a partial file. The save picker cannot be used for this because it empties the file that is chosen. */
async function choosePartialFile() {
  const handle = partialAwaitingPermission ??
    (await (window as PickerWindow).showOpenFilePicker!({ multiple: false }))[0] as PermissionHandle;
  partialAwaitingPermission = undefined;
  try {
    if ((await handle.requestPermission?.({ mode: 'readwrite' }) ?? 'granted') !== 'granted') {
      throw new Error('Allow changes to the partial file so the transfer can continue it.');
    }
  } catch (error) {
    if (!(error instanceof DOMException && error.name === 'SecurityError')) throw error;
    // The click that opened the picker no longer counts. The next click asks for the same file.
    partialAwaitingPermission = handle;
    throw new Error('Press “Continue a partial file” once more to allow changes to ' + handle.name + '.');
  }
  return handle;
}

export function canContinuePartialFile() {
  return Boolean((window as PickerWindow).showOpenFilePicker);
}

export async function chooseResumableDestination(entry: Entry, partial = false): Promise<OpenDestination> {
  const handle = partial ? await choosePartialFile()
    : await (window as PickerWindow).showSaveFilePicker!({ suggestedName: entry.name });
  return async () => {
    const settings = { keepExistingData: true, mode: 'exclusive' };
    let writer = await handle.createWritable(settings);
    try {
      const prefix = await handle.getFile();
      if (prefix.size > entry.size || (prefix.size !== entry.size && prefix.size % BATCH_BYTES !== 0)) {
        throw new Error('That file is not a partial copy from this transfer. Choose the partial file or save to a new one.');
      }
      let position = prefix.size;
      let checkpoint = position;
      let stopped = false;
      await writer.seek(position);
      return {
        prefix, savedFile: () => handle.getFile(),
        async write(bytes) {
          await writer.write(bytes);
          position += bytes.length;
          // Each checkpoint can make the browser copy the whole file again, so space them out as it grows.
          if (position < entry.size && position - checkpoint >= Math.max(8 * BATCH_BYTES, checkpoint / 2)) {
            await writer.close();
            writer = await handle.createWritable(settings);
            if (stopped) return writer.abort();
            if ((await handle.getFile()).size !== position) throw new Error('The destination changed between checkpoints.');
            await writer.seek(position);
            checkpoint = position;
          }
        },
        close: () => writer.close(),
        abort() { stopped = true; return writer.abort(); },
        keep() { stopped = true; return writer.close(); },
      };
    } catch (error) { await writer.abort(); throw error; }
  };
}

/** Browsers refuse a few names, such as shortcut files, with a TypeError. Adjust those instead of failing the transfer. */
async function allowedName(parent: FileSystemDirectoryHandle, name: string) {
  for (const candidate of [name, '_' + name, name + '.file']) {
    try {
      await parent.getFileHandle(candidate);
      return candidate;
    } catch (error) {
      if (!(error instanceof TypeError)) return candidate;
    }
  }
  return 'received-file';
}

async function openFolder(parent: FileSystemDirectoryHandle, name: string) {
  try {
    return await parent.getDirectoryHandle(name, { create: true });
  } catch (error) {
    if (!(error instanceof TypeError)) throw error;
    return parent.getDirectoryHandle('_' + name, { create: true });
  }
}

const STAGE_PREFIX = 'senduncut-';

/** How much this browser can receive without writing straight to a chosen file: more than memory allows if it has private disk storage. */
export async function downloadLimit() {
  try {
    if (!('createWritable' in FileSystemFileHandle.prototype) || !navigator.locks) return FALLBACK_BYTES;
    await navigator.storage.getDirectory();
    const { quota = 0, usage = 0 } = await navigator.storage.estimate();
    return Math.max(FALLBACK_BYTES, Math.floor((quota - usage) * 0.9));
  } catch {
    return FALLBACK_BYTES;
  }
}

/** Receives into the browser's private storage, then offers each file as a download backed by disk instead of memory. */
async function stageDownloads(onDownload: (entry: Entry, blob: Blob) => void): Promise<OpenDestination> {
  const name = STAGE_PREFIX + crypto.randomUUID();
  // The lock lasts as long as this tab, which marks the folder as in use for clearStagedDownloads().
  await new Promise<void>((resolve) => {
    navigator.locks.request(name, () => { resolve(); return new Promise(() => {}); }).catch(() => {});
  });
  const folder = await (await navigator.storage.getDirectory()).getDirectoryHandle(name, { create: true });
  return async (entry) => {
    const handle = await folder.getFileHandle(String(entry.id), { create: true });
    const writer = await handle.createWritable();
    return {
      write: (bytes) => writer.write(bytes),
      async close() {
        await writer.close();
        const file = await handle.getFile();
        if (file.size !== entry.size) throw new Error('The prepared download is incomplete. Start a new transfer.');
        // A generic type keeps the browser from opening received pages or scripts on this site.
        onDownload(entry, file.slice(0, file.size, 'application/octet-stream'));
      },
      async abort() {
        await writer.abort();
        await folder.removeEntry(String(entry.id)).catch(() => {});
      },
    };
  };
}

/** Deletes temporary copies left by tabs that have since closed. */
export async function clearStagedDownloads() {
  if (!navigator.locks || !navigator.storage?.getDirectory) return;
  const root = await navigator.storage.getDirectory();
  const names: string[] = [];
  for await (const name of (root as FileSystemDirectoryHandle & { keys(): AsyncIterable<string> }).keys()) {
    if (name.startsWith(STAGE_PREFIX)) names.push(name);
  }
  for (const name of names) {
    await navigator.locks.request(name, { ifAvailable: true }, async (lock) => {
      if (lock) await root.removeEntry(name, { recursive: true });
    });
  }
}

export function canSaveToDisk(count: number) {
  const picker = window as PickerWindow;
  return count === 1 ? Boolean(picker.showSaveFilePicker) : Boolean(picker.showDirectoryPicker);
}

export async function chooseDestination(entries: Entry[], useDownload: boolean, onDownload: (entry: Entry, blob: Blob) => void): Promise<OpenDestination> {
  const picker = window as PickerWindow;
  if (useDownload) {
    const total = entries.reduce((sum, entry) => sum + entry.size, 0);
    if (total > await downloadLimit()) throw new Error('Use a desktop browser with direct disk saving for this transfer.');
    if (total > FALLBACK_BYTES) return stageDownloads(onDownload);
    return async (entry) => {
      // The session transfers each written buffer to the hash worker right after write()
      // resolves, which detaches it. Copy into a Blob now so the download keeps the bytes.
      const parts: Blob[] = [];
      return {
        async write(bytes) { parts.push(new Blob([bytes])); },
        async close() {
          const blob = new Blob(parts, { type: 'application/octet-stream' });
          parts.length = 0;
          if (blob.size !== entry.size) throw new Error('The prepared download is incomplete. Start a new transfer.');
          onDownload(entry, blob);
        },
        async abort() { parts.length = 0; },
      };
    };
  }
  const useDirectory = entries.length > 1 || entries.some((entry) => entry.folders?.length);
  if (!useDirectory && picker.showSaveFilePicker) {
    const handle = await picker.showSaveFilePicker({ suggestedName: entries[0].name });
    return async () => handle.createWritable();
  }
  if (useDirectory && picker.showDirectoryPicker) {
    const directory = await picker.showDirectoryPicker({ mode: 'readwrite' });
    // Files written by this transfer. Two selected files can share a path, and neither may stand in for the other.
    const taken = new Set<string>();
    return async (entry, { resume = false } = {}) => {
      let parent = directory;
      const folders = entry.folders ?? [];
      for (const folder of folders) parent = await openFolder(parent, folder);
      const allowed = await allowedName(parent, entry.name);
      const extensionIndex = allowed.lastIndexOf('.');
      const extension = extensionIndex > 0 ? allowed.slice(extensionIndex) : '';
      const stem = extension ? allowed.slice(0, extensionIndex) : allowed;
      for (let suffix = 0; suffix < 1_000; suffix++) {
        const name = suffix ? stem + ' (' + suffix + ')' + extension : allowed;
        const path = [...folders, name].join('/').toLowerCase();
        if (taken.has(path)) continue;
        let existing: File | undefined;
        try {
          existing = await (await parent.getFileHandle(name)).getFile();
        } catch (error) {
          if (error instanceof DOMException && error.name === 'TypeMismatchError') continue;
          if (!(error instanceof DOMException) || error.name !== 'NotFoundError') throw error;
        }
        if (existing && resume && existing.size === entry.size && entry.size > 0) {
          taken.add(path);
          return {
            prefix: existing, restartable: true,
            async write() { throw new Error('This file is already complete.'); },
            async close() {}, async abort() {},
          };
        }
        // An empty file is what an interrupted save leaves behind, so it is safe to fill.
        if (existing?.size) continue;
        const writer = await (await parent.getFileHandle(name, { create: true })).createWritable();
        taken.add(path);
        return {
          write: (bytes) => writer.write(bytes),
          close: () => writer.close(),
          async abort() {
            await writer.abort();
            if (!existing) await parent.removeEntry(name).catch(() => {});
          },
        };
      }
      throw new Error('Could not find an unused name in the destination folder.');
    };
  }
  throw new Error('This browser cannot save these files directly to disk.');
}
