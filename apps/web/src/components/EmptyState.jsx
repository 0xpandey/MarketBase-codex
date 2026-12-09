export default function EmptyState({ title, description, compact = false, children }) {
  return (
    <section className={`empty-state${compact ? ' empty-state-compact' : ''}`} aria-label={title}>
      {!compact && (
        <svg viewBox="0 0 40 40" aria-hidden="true" fill="none">
          <rect x="8" y="5" width="24" height="30" rx="4" />
          <path d="M14 14h12M14 20h12M14 26h7" />
        </svg>
      )}
      <strong>{title}</strong>
      {description && <p>{description}</p>}
      {children}
    </section>
  );
}
