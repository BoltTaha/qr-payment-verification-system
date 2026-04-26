import { useState, useEffect, useCallback } from 'react';
import { fetchSubmissions, fetchStats } from '../api/client';
import StatsCards from '../components/StatsCards';
import SubmissionTable from '../components/SubmissionTable';
import DetailPanel from '../components/DetailPanel';
import Filters from '../components/Filters';

const AUTO_REFRESH_MS = 5000;

export default function Dashboard() {
  const [submissions, setSubmissions] = useState([]);
  const [stats, setStats] = useState({ total: 0, fraud: 0, completed: 0, processing: 0 });
  const [selected, setSelected] = useState(null);
  const [filters, setFilters] = useState({});
  const [pagination, setPagination] = useState({ page: 1, pages: 1, total: 0 });
  const [loading, setLoading] = useState(false);
  const [lastSyncAt, setLastSyncAt] = useState(null);

  const load = useCallback(
    async (params = {}, options = {}) => {
      const { silent = false } = options;
      if (!silent) setLoading(true);
      try {
        const [data, statsData] = await Promise.all([
          fetchSubmissions({ page: pagination.page, limit: 20, ...params }),
          fetchStats(),
        ]);
        setSubmissions(data.data);
        setPagination(data.pagination);
        setStats(statsData);
        setLastSyncAt(new Date());

        // If detail panel is open, keep it in sync with latest row payload.
        setSelected((prev) => {
          if (!prev) return prev;
          const updated = data.data.find((row) => row.submission_id === prev.submission_id);
          return updated || prev;
        });
      } catch (e) {
        console.error(e);
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [pagination.page]
  );

  useEffect(() => {
    load(filters);
  }, [filters]);

  // Auto-refresh without full-screen loading flicker.
  useEffect(() => {
    const id = setInterval(() => {
      load(filters, { silent: true });
    }, AUTO_REFRESH_MS);
    return () => clearInterval(id);
  }, [filters, load]);

  const handleFilter = (f) => {
    setFilters(f);
    setPagination((p) => ({ ...p, page: 1 }));
  };

  const handleUpdate = (updated) => {
    setSubmissions((prev) =>
      prev.map((s) => (s.submission_id === updated.submission_id ? updated : s))
    );
    setSelected(updated);
  };

  const handleDelete = (deletedId) => {
    setSubmissions((prev) => prev.filter((s) => s.submission_id !== deletedId));
    setSelected(null);
    load(filters, { silent: true });
  };

  return (
    <div className="min-h-screen flex flex-col">
      <header className="relative overflow-hidden border-b border-teal-900/30 bg-gradient-to-br from-slate-900 via-slate-900 to-teal-950 text-white shadow-lg">
        <div
          className="pointer-events-none absolute inset-0 opacity-[0.12]"
          style={{
            backgroundImage: `url("data:image/svg+xml,%3Csvg width='60' height='60' viewBox='0 0 60 60' xmlns='http://www.w3.org/2000/svg'%3E%3Cg fill='none' fill-rule='evenodd'%3E%3Cg fill='%23ffffff' fill-opacity='1'%3E%3Cpath d='M36 34v-4h-2v4h-4v2h4v4h2v-4h4v-2h-4zm0-30V0h-2v4h-4v2h4v4h2V6h4V4h-4zM6 34v-4H4v4H0v2h4v4h2v-4h4v-2H6zM6 4V0H4v4H0v2h4v4h2V6h4V4H6z'/%3E%3C/g%3E%3C/g%3E%3C/svg%3E")`,
          }}
        />
        <div className="relative mx-auto flex max-w-7xl flex-col gap-1 px-6 py-6 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <p className="mb-1 text-xs font-semibold uppercase tracking-[0.2em] text-teal-300/90">
              Operations
            </p>
            <h1 className="font-display text-3xl font-bold tracking-tight text-white sm:text-4xl">
              Payment verification
            </h1>
            <p className="mt-2 max-w-xl text-sm text-slate-300/95 text-balance">
              Review screenshots, fraud signals, and duplicate payments in one place.
            </p>
          </div>
          <div className="mt-4 flex items-center gap-3 sm:mt-0">
            <div className="rounded-lg border border-white/15 bg-white/10 px-3 py-2 text-xs text-slate-200">
              <span className="mr-2 inline-flex h-2 w-2 rounded-full bg-emerald-300" />
              Auto-refresh {Math.round(AUTO_REFRESH_MS / 1000)}s
              {lastSyncAt ? ` · last sync ${lastSyncAt.toLocaleTimeString()}` : ''}
            </div>
            <button
              type="button"
              onClick={() => load(filters)}
              disabled={loading}
              className="inline-flex items-center justify-center gap-2 self-start rounded-xl border border-white/15 bg-white/10 px-4 py-2.5 text-sm font-semibold text-white backdrop-blur-sm transition hover:bg-white/20 disabled:opacity-50"
            >
              <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden>
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={2}
                  d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15"
                />
              </svg>
              Refresh
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-8 sm:px-6 animate-fade-in">
        <StatsCards stats={stats} />

        <section className="rounded-2xl border border-slate-200/80 bg-white/90 p-5 shadow-soft backdrop-blur-sm sm:p-6">
          <div className="mb-5 flex flex-col gap-1 border-b border-slate-100 pb-4 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h2 className="font-display text-xl font-semibold text-slate-900">Submissions</h2>
              <p className="text-sm text-slate-500">
                {pagination.total > 0
                  ? `${pagination.total} total · page ${pagination.page} of ${pagination.pages || 1}`
                  : 'Filter or refresh to load records'}
              </p>
            </div>
          </div>

          <Filters onFilter={handleFilter} />

          {loading ? (
            <div className="flex flex-col items-center justify-center gap-3 rounded-xl border border-dashed border-slate-200 bg-slate-50/80 py-20">
              <div
                className="h-10 w-10 rounded-full border-2 border-teal-600/30 border-t-teal-600 animate-spin"
                aria-hidden
              />
              <p className="text-sm font-medium text-slate-500">Loading submissions…</p>
            </div>
          ) : (
            <SubmissionTable submissions={submissions} onSelect={setSelected} />
          )}

          {pagination.pages > 1 && (
            <nav
              className="mt-6 flex flex-wrap items-center justify-center gap-2 border-t border-slate-100 pt-5"
              aria-label="Pagination"
            >
              {Array.from({ length: pagination.pages }, (_, i) => i + 1).map((p) => (
                <button
                  key={p}
                  type="button"
                  onClick={() => {
                    setPagination((prev) => ({ ...prev, page: p }));
                    load({ ...filters, page: p });
                  }}
                  className={`min-w-[2.5rem] rounded-lg px-3 py-2 text-sm font-semibold transition ${
                    p === pagination.page
                      ? 'bg-slate-900 text-white shadow-md'
                      : 'border border-slate-200 bg-white text-slate-700 hover:border-teal-300 hover:bg-teal-50/50'
                  }`}
                >
                  {p}
                </button>
              ))}
            </nav>
          )}
        </section>

        <footer className="mt-10 pb-6 text-center text-xs text-slate-400">
          Verify admin · QR payment screenshot pipeline
        </footer>
      </main>

      {selected && (
        <DetailPanel
          submission={selected}
          onClose={() => setSelected(null)}
          onUpdate={handleUpdate}
          onDelete={handleDelete}
        />
      )}
    </div>
  );
}
