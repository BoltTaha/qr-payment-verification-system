import FraudBadge from './FraudBadge';

function StatusPill({ status }) {
  const s = (status || '').toLowerCase();
  const map = {
    completed: 'bg-emerald-50 text-emerald-800 ring-emerald-200',
    fraud: 'bg-rose-50 text-rose-800 ring-rose-200',
    processing: 'bg-amber-50 text-amber-900 ring-amber-200',
    reviewed: 'bg-sky-50 text-sky-900 ring-sky-200',
    error: 'bg-slate-100 text-slate-700 ring-slate-200',
  };
  const cls = map[s] || 'bg-slate-50 text-slate-700 ring-slate-200';
  return (
    <span className={`inline-flex rounded-lg px-2 py-0.5 text-xs font-semibold capitalize ring-1 ring-inset ${cls}`}>
      {status || '—'}
    </span>
  );
}

export default function SubmissionTable({ submissions, onSelect }) {
  if (!submissions.length) {
    return (
      <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-slate-200 bg-slate-50/50 py-20 text-center">
        <div className="mb-3 flex h-14 w-14 items-center justify-center rounded-2xl bg-slate-200/60 text-slate-500">
          <svg className="h-7 w-7" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth={1.5}
              d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z"
            />
          </svg>
        </div>
        <p className="font-medium text-slate-600">No submissions match</p>
        <p className="mt-1 max-w-sm text-sm text-slate-400">Try clearing filters or refresh after new uploads.</p>
      </div>
    );
  }

  return (
    <div className="overflow-hidden rounded-2xl border border-slate-200/80 shadow-inner">
      <div className="overflow-x-auto">
        <table className="w-full min-w-[640px] text-left text-sm">
          <thead>
            <tr className="border-b border-slate-200 bg-gradient-to-r from-slate-900 to-slate-800 text-white">
              {['Submitted', 'Amount', 'Sender', 'Method', 'TX ID', 'Status', 'Risk'].map((h) => (
                <th key={h} className="whitespace-nowrap px-4 py-3.5 text-xs font-bold uppercase tracking-wider text-slate-200">
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 bg-white">
            {submissions.map((s) => (
              <tr
                key={s.submission_id}
                onClick={() => onSelect(s)}
                className={`group cursor-pointer transition-colors hover:bg-teal-50/40 ${
                  s.is_suspicious ? 'bg-rose-50/25' : ''
                }`}
              >
                <td className="px-4 py-3.5 text-slate-600 tabular-nums">
                  {s.created_at ? new Date(s.created_at).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }) : '—'}
                </td>
                <td className="px-4 py-3.5 font-semibold text-slate-900 tabular-nums">
                  {s.amount ? `${s.currency || 'PKR'} ${s.amount.toLocaleString()}` : '—'}
                </td>
                <td className="max-w-[140px] truncate px-4 py-3.5 text-slate-700" title={s.sender_name || ''}>
                  {s.sender_name || '—'}
                </td>
                <td className="px-4 py-3.5 text-slate-600">{s.payment_method || '—'}</td>
                <td className="px-4 py-3.5 font-mono text-xs text-slate-700">{s.transaction_id || '—'}</td>
                <td className="px-4 py-3.5">
                  <StatusPill status={s.status} />
                </td>
                <td className="px-4 py-3.5">
                  <FraudBadge isSuspicious={s.is_suspicious} isDuplicate={s.is_duplicate} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="border-t border-slate-100 bg-slate-50/80 px-4 py-2 text-center text-xs text-slate-500">
        Click a row to open details, screenshot, and review actions
      </p>
    </div>
  );
}
