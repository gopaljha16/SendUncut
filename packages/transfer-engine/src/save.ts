import { BATCH_BYTES, FALLBACK_BYTES, type Entry } from '@senduncut/protocol';

export { FALLBACK_BYTES };

// write() must finish with the bytes before resolving: the caller then hands the buffer to the hash worker.
export type Destination = { prefix?: File; savedFile?(): Promise<File>; write(bytes: Uint8Array<ArrayBuffer>): Promise<void>; close(): Promise<void>; abort(): Promise<void> };
export type OpenDestination = (entry: Entry) => Promise<Destination>;
type PickerWindow = Window & {
  showSaveFilePicker?: (settings: { suggestedName: string }) => Promise<FileSystemFileHandle>;
  showDirectoryPicker?: (settings: { mode: 'readwrite' }) => Promise<FileSystemDirectoryHandle>;
};

export async function chooseResumableDestination(entry: Entry): Promise<OpenDestination> {
  const handle = await (window as PickerWindow).showSaveFilePicker!({ suggestedName: entry.name });
  return async () => {
    const settings = { keepExistingData: true, mode: 'exclusive' };
    let writer = await handle.createWritable(settings);
    try {
      const prefix = await handle.getFile();
      if (prefix.size > entry.size || (prefix.size !== entry.size && prefix.size % BATCH_BYTES !== 0)) {
        throw new Error('Choose the saved partial file from this transfer or an empty destination.');
      }
      let position = prefix.size;
      let checkpoint = position;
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
            if ((await handle.getFile()).size !== position) throw new Error('The destination changed between checkpoints.');
            await writer.seek(position);
            checkpoint = position;
          }
        },
        close: () => writer.close(),
        abort: () => writer.abort(),
      };
    } catch (error) { await writer.abort(); throw error; }
  };
}

export function canSaveToDisk(count: number) {
  const picker = window as PickerWindow;
  return count === 1 ? Boolean(picker.showSaveFilePicker) : Boolean(picker.showDirectoryPicker);
}

export async function chooseDestination(entries: Entry[], useDownload: boolean, onDownload: (entry: Entry, blob: Blob) => void): Promise<OpenDestination> {
  const picker = window as PickerWindow;
  if (useDownload) {
    const total = entries.reduce((sum, entry) => sum + entry.size, 0);
    if (total > FALLBACK_BYTES) throw new Error('Use a desktop browser with direct disk saving for this transfer.');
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
    return async (entry) => {
      let parent = directory;
      for (const folder of entry.folders ?? []) parent = await parent.getDirectoryHandle(folder, { create: true });
      const extensionIndex = entry.name.lastIndexOf('.');
      const extension = extensionIndex > 0 ? entry.name.slice(extensionIndex) : '';
      const stem = extension ? entry.name.slice(0, extensionIndex) : entry.name;
      for (let suffix = 0; suffix < 1_000; suffix++) {
        const name = suffix ? stem + ' (' + suffix + ')' + extension : entry.name;
        try {
          await parent.getFileHandle(name);
        } catch (error) {
          if (error instanceof DOMException && error.name === 'TypeMismatchError') continue;
          if (!(error instanceof DOMException) || error.name !== 'NotFoundError') throw error;
          return (await parent.getFileHandle(name, { create: true })).createWritable();
        }
      }
      throw new Error('Could not find an unused name in the destination folder.');
    };
  }
  throw new Error('This browser cannot save these files directly to disk.');
}
