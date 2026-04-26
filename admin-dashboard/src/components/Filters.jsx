import { useState } from 'react';

export default function Filters({ onFilter }) {
  const [search, setSearch] = useState('');
  const [fraud, setFraud] = useState('');
  const [status, setStatus] = useState('');

  const apply = () => {
    const params = {};
    if (search) params.search = search;
    if (fraud !== '') params.fraud = fraud;
    if (status) params.status = status;
    onFilter(params);
  };

  const reset = () => {
    setSearch('');
    setFraud('');
    setStatus('');
    onFilter({});
  };

  const inputClass =
    'rounded-xl border border-slate-200 bg-slate-50/80 px-3.5 py-2.5 text-sm text-slate-800 shadow-inner outline-none transition placeholder:text-slate-400 focus:border-teal-500 focus:bg-white focus:ring-2 focus:ring-teal-500/20';

  return (
    <div className="mb-6 rounded-2xl border border-slate-100 bg-gradient-to-b from-slate-50/80 to-white p-4 sm:p-5">
      <p className="mb-3 text-xs font-semibold uppercase tracking-wider text-slate-500">Filters</p>
      <div className="flex flex-col gap-3 lg:flex-row lg:flex-wrap lg:items-center">
        <input
          type="search"
          placeholder="Search TX ID, sender, receiver…"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && apply()}
          className={`${inputClass} min-w-0 flex-1 lg:min-w-[220px]`}
        />
        <select value={fraud} onChange={(e) => setFraud(e.target.value)} className={`${inputClass} lg:w-44`}>
          <option value="">All fraud status</option>
          <option value="false">Clean</option>
          <option value="true">Suspicious</option>
        </select>
        <select value={status} onChange={(e) => setStatus(e.target.value)} className={`${inputClass} lg:w-44`}>
          <option value="">All pipeline statuses</option>
          <option value="completed">Completed</option>
          <option value="fraud">Fraud</option>
          <option value="processing">Processing</option>
          <option value="reviewed">Reviewed</option>
        </select>
        <div className="flex flex-wrap gap-2 lg:ml-auto">
          <button
            type="button"
            onClick={apply}
            className="inline-flex items-center justify-center rounded-xl bg-gradient-to-r from-teal-600 to-teal-700 px-5 py-2.5 text-sm font-semibold text-white shadow-md transition hover:from-teal-500 hover:to-teal-600 hover:shadow-lg active:scale-[0.98]"
          >
            Apply filters
          </button>
          <button
            type="button"
            onClick={reset}
            className="rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 transition hover:bg-slate-50"
          >
            Reset
          </button>
        </div>
      </div>
    </div>
  );
}
