export default function BrandLogo({ size = 'md' }) {
  const boxSize = size === 'sm' ? 'h-8 w-8' : 'h-9 w-9';

  return (
    <span
      className={`flex ${boxSize} shrink-0 items-center justify-center rounded-xl border border-emerald-400/40 bg-gradient-to-br from-emerald-400 via-emerald-500 to-green-600 text-zinc-950 shadow-md shadow-emerald-500/20`}
    >
      <svg viewBox="0 0 24 24" fill="none" className="h-5 w-5" aria-hidden="true">
        <rect x="3" y="4" width="18" height="13" rx="3" stroke="currentColor" strokeWidth="2.2" />
        <path
          d="M12 8v6m0 0-2.75-2.75M12 14l2.75-2.75M7 20h10"
          stroke="currentColor"
          strokeWidth="2.2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    </span>
  );
}
