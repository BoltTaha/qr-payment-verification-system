const icons = {
  Total: (
    <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.75} d="M19 11H5m14 0a2 2 0 012 2v6a2 2 0 01-2 2H5a2 2 0 01-2-2v-6a2 2 0 012-2m14 0V9a2 2 0 00-2-2M5 11V9a2 2 0 012-2m0 0V5a2 2 0 012-2h6a2 2 0 012 2v2M7 7h10" />
    </svg>
  ),
  Completed: (
    <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.75} d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" />
    </svg>
  ),
  Fraudulent: (
    <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.75} d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
    </svg>
  ),
  Processing: (
    <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.75} d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" />
    </svg>
  ),
};

export default function StatsCards({ stats }) {
  const cards = [
    {
      label: 'Total',
      value: stats.total,
      icon: icons.Total,
      accent: 'from-slate-600 to-slate-800',
      ring: 'ring-slate-200',
      iconBg: 'bg-slate-100 text-slate-700',
    },
    {
      label: 'Completed',
      value: stats.completed,
      icon: icons.Completed,
      accent: 'from-emerald-600 to-teal-700',
      ring: 'ring-emerald-100',
      iconBg: 'bg-emerald-50 text-emerald-700',
    },
    {
      label: 'Fraudulent',
      value: stats.fraud,
      icon: icons.Fraudulent,
      accent: 'from-rose-600 to-red-800',
      ring: 'ring-rose-100',
      iconBg: 'bg-rose-50 text-rose-700',
    },
    {
      label: 'Processing',
      value: stats.processing,
      icon: icons.Processing,
      accent: 'from-amber-500 to-orange-600',
      ring: 'ring-amber-100',
      iconBg: 'bg-amber-50 text-amber-800',
    },
  ];

  return (
    <div className="mb-8 grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
      {cards.map((c) => (
        <div
          key={c.label}
          className={`group relative overflow-hidden rounded-2xl border border-white/60 bg-white p-4 shadow-soft ring-1 ${c.ring} transition hover:-translate-y-0.5 hover:shadow-lift sm:p-5`}
        >
          <div
            className={`pointer-events-none absolute -right-6 -top-6 h-24 w-24 rounded-full bg-gradient-to-br opacity-[0.15] ${c.accent}`}
            aria-hidden
          />
          <div className="relative flex items-start justify-between gap-3">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">{c.label}</p>
              <p className="mt-2 font-display text-3xl font-bold tabular-nums tracking-tight text-slate-900">
                {c.value ?? '—'}
              </p>
            </div>
            <div
              className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl ${c.iconBg} shadow-inner transition group-hover:scale-105`}
            >
              {c.icon}
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}
