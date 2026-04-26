const base =
  'inline-flex items-center rounded-full px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-wide ring-1 ring-inset';

export default function FraudBadge({ isSuspicious, isDuplicate }) {
  if (isDuplicate) {
    return (
      <span className={`${base} bg-violet-100 text-violet-900 ring-violet-300/60`}>Duplicate</span>
    );
  }
  if (isSuspicious) {
    return (
      <span className={`${base} bg-rose-100 text-rose-900 ring-rose-300/60`}>Fraud</span>
    );
  }
  return (
    <span className={`${base} bg-emerald-100 text-emerald-900 ring-emerald-300/60`}>Clear</span>
  );
}
