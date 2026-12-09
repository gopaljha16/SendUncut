const readFile = (entry: FileSystemFileEntry) => new Promise<File>((resolve, reject) => entry.file(resolve, reject));
const readBatch = (reader: FileSystemDirectoryReader) =>
  new Promise<FileSystemEntry[]>((resolve, reject) => reader.readEntries(resolve, reject));

/**
 * Collects files from a drop, walking any dropped folders. Files found inside a folder get the
 * same webkitRelativePath the folder picker would give them, so the recipient keeps the layout.
 * The walk stops shortly after `limit` files so a huge folder cannot stall the page.
 */
export async function filesFromDrop(data: DataTransfer, limit: number): Promise<File[]> {
  // Entries must be read synchronously, before the drop event handler yields.
  const entries = Array.from(data.items ?? [])
    .filter((item) => item.kind === 'file')
    .map((item) => item.webkitGetAsEntry?.())
    .filter((entry): entry is FileSystemEntry => Boolean(entry));
  const plainFiles = Array.from(data.files);
  if (!entries.some((entry) => entry.isDirectory)) return plainFiles;

  const found: File[] = [];
  async function walk(entry: FileSystemEntry, parent: string) {
    if (found.length > limit) return;
    if (entry.isFile) {
      const file = await readFile(entry as FileSystemFileEntry);
      if (parent) Object.defineProperty(file, 'webkitRelativePath', { value: parent + file.name });
      found.push(file);
      return;
    }
    if (!entry.isDirectory) return;
    const reader = (entry as FileSystemDirectoryEntry).createReader();
    const folder = parent + entry.name + '/';
    for (let batch = await readBatch(reader); batch.length; batch = await readBatch(reader)) {
      for (const child of batch) await walk(child, folder);
      if (found.length > limit) return;
    }
  }
  for (const entry of entries) await walk(entry, '');
  return found;
}
