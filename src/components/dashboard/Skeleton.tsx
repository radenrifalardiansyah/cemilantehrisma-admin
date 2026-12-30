// Penanda tempat selagi satu bagian dasbor dimuat: ukurannya mengikuti isi aslinya supaya tata letak tidak melompat.
export default function Skeleton({ width = '100%', height = 14, radius = 6 }: { width?: number | string; height?: number | string; radius?: number }) {
  return <span aria-hidden="true" className="block animate-pulse motion-reduce:animate-none" style={{ width, height, borderRadius: radius, background: 'var(--surface-2)' }} />;
}

export function SkeletonRows({ rows = 5, label }: { rows?: number; label: string }) {
  return (
    <div role="status" aria-label={label}>
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="px-5 py-3.5 flex items-center gap-3">
          <div className="flex-1 space-y-2"><Skeleton width="55%" /><Skeleton width="30%" height={10} /></div>
          <Skeleton width={72} />
        </div>
      ))}
    </div>
  );
}
