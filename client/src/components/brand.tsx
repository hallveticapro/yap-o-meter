export default function Brand({ large = false }: { large?: boolean }) {
  return (
    <span className={large ? "wordmark large" : "wordmark"}>
      <span className="sr-only">Yap-o-Meter</span>
      <span aria-hidden="true">Yap-</span>
      <svg viewBox="0 0 64 64" className="wordmark-face" aria-hidden="true">
        <circle cx="32" cy="32" r="29" fill="#ffbb23" stroke="currentColor" strokeWidth="5" />
        <path d="M10 34a23 23 0 0 1 42-14A24 24 0 0 0 10 34Z" fill="#fff5aa" />
        <ellipse cx="22" cy="27" rx="3.2" ry="5.5" fill="currentColor" />
        <ellipse cx="42" cy="27" rx="3.2" ry="5.5" fill="currentColor" />
        <ellipse cx="15" cy="36" rx="5" ry="3.4" fill="#fb8058" />
        <ellipse cx="49" cy="36" rx="5" ry="3.4" fill="#fb8058" />
        <path d="M21 37c2 11 20 11 22 0" fill="none" stroke="currentColor" strokeWidth="4.8" strokeLinecap="round" />
      </svg>
      <span aria-hidden="true">-Meter</span>
    </span>
  );
}
