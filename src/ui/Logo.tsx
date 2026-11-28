export function Mark({ size = 26 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden>
      <rect x="2.1" y="2.1" width="27.8" height="27.8" rx="6.5" fill="none" stroke="currentColor" strokeWidth="3.2" />
      <path d="M10.5 24V15.5a5.5 5.5 0 0 1 11 0V24" fill="none" stroke="currentColor" strokeWidth="3.2" strokeLinejoin="round" />
      <circle cx="16" cy="18.5" r="2.1" fill="currentColor" />
    </svg>
  );
}

export function Logo() {
  return (
    <div className="logo">
      <Mark />
      <span>AIRLOCK</span>
    </div>
  );
}
