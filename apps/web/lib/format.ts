const units = ['B', 'KB', 'MB', 'GB', 'TB', 'PB'];
// Intl.NumberFormat is expensive to construct and progress renders several times a second.
const wholeNumber = new Intl.NumberFormat(undefined, { maximumFractionDigits: 0 });
const oneDecimal = new Intl.NumberFormat(undefined, { maximumFractionDigits: 1 });

/** Decimal (1000-based) byte size, matching how drives and network speeds are labelled. */
export function formatBytes(bytes: number) {
  const index = bytes > 0 ? Math.min(units.length - 1, Math.floor(Math.log10(bytes) / 3)) : 0;
  return (index ? oneDecimal : wholeNumber).format(bytes / 1000 ** index) + ' ' + units[index];
}

export function formatDuration(seconds: number) {
  if (seconds < 60) return Math.ceil(seconds) + ' sec';
  if (seconds < 3600) return Math.ceil(seconds / 60) + ' min';
  return (seconds / 3600).toFixed(1) + ' hr';
}
