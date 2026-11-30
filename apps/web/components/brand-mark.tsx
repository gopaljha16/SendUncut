import Link from 'next/link';

export function BrandMark({ href = '/' }: { href?: string }) {
  return (
    <Link
      href={href}
      aria-label="SendUncut home"
      className="inline-flex items-center gap-2.5 text-lg font-bold tracking-tight whitespace-nowrap text-foreground hover:opacity-90 transition-opacity"
    >
      <span
        aria-hidden="true"
        className="relative inline-block size-6 -skew-x-10 rounded-md bg-linear-to-br from-indigo-500 to-indigo-400 shadow-md shadow-indigo-500/35"
      >
        <span className="absolute inset-1.5 rounded-[2px] border-2 border-white" />
      </span>
      <span>SendUncut</span>
    </Link>
  );
}
