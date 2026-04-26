import { useState, useEffect } from 'react';
import { deleteSubmission, getImageUrl, reviewSubmission } from '../api/client';
import FraudBadge from './FraudBadge';

const btnBase =
  'inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl px-3 py-2.5 text-sm font-bold shadow-sm transition active:scale-[0.98] disabled:opacity-50 sm:px-4';

export default function DetailPanel({ submission, onClose, onUpdate, onDelete }) {
  const [notes, setNotes] = useState(submission.admin_notes || '');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setNotes(submission.admin_notes || '');
  }, [submission.submission_id, submission.admin_notes]);

  const handleReview = async (status) => {
    setSaving(true);
    try {
      const updated = await reviewSubmission(submission.submission_id, {
        status,
        admin_notes: notes,
        reviewed_by: 'admin',
      });
      onUpdate(updated);
    } catch (e) {
      alert('Update failed: ' + e.message);
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!window.confirm('Delete this submission permanently?')) return;
    setSaving(true);
    try {
      await deleteSubmission(submission.submission_id);
      onDelete(submission.submission_id);
      onClose();
    } catch (e) {
      alert('Delete failed: ' + e.message);
    } finally {
      setSaving(false);
    }
  };

  const fields = [
    ['Transaction ID', submission.transaction_id],
    ['Date', submission.date ? new Date(submission.date).toLocaleDateString() : null],
    ['Time', submission.time],
    ['Amount', submission.amount ? `${submission.currency || ''} ${submission.amount.toLocaleString()}` : null],
    ['Sender', submission.sender_name],
    ['Receiver', submission.receiver_name],
    ['Method', submission.payment_method],
    ['Payment status', submission.payment_status],
    ['Submitted', submission.created_at ? new Date(submission.created_at).toLocaleString() : null],
    ['Merchant ref', submission.merchant_ref],
  ];

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-slate-900/55 backdrop-blur-sm animate-fade-in"
      onClick={onClose}
      role="presentation"
    >
      <aside
        className="flex h-full w-full max-w-lg flex-col overflow-y-auto border-l border-slate-200/80 bg-white shadow-lift animate-fade-in sm:rounded-l-3xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="sticky top-0 z-10 flex items-start justify-between gap-3 border-b border-slate-100 bg-gradient-to-br from-slate-900 via-slate-800 to-teal-950 px-5 py-5 text-white">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-teal-200/90">Submission</p>
            <h2 className="font-display mt-1 text-xl font-bold tracking-tight sm:text-2xl">Detail & review</h2>
            <p className="mt-1 break-all font-mono text-xs text-slate-300">{submission.submission_id}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl border border-white/20 bg-white/10 p-2 text-white transition hover:bg-white/20"
            aria-label="Close panel"
          >
            <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>

        {submission.image_path && (
          <div className="border-b border-slate-100 bg-gradient-to-b from-slate-50 to-white p-5">
            <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-slate-500">Payment screenshot</p>
            <div className="overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-inner ring-1 ring-slate-100">
              <img
                src={getImageUrl(submission.image_path)}
                alt="Payment screenshot"
                className="max-h-72 w-full object-contain"
              />
            </div>
            <a
              href={getImageUrl(submission.image_path)}
              target="_blank"
              rel="noreferrer"
              className="mt-3 inline-flex items-center gap-1.5 text-sm font-semibold text-teal-700 hover:text-teal-800"
            >
              <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M10 6H6a2 2 0 00-2 2v10a2 2 0 002 2h10a2 2 0 002-2v-4M14 4h6m0 0v6m0-6L10 14" />
              </svg>
              View full image
            </a>
          </div>
        )}

        <div className="border-b border-slate-100 p-5">
          <div className="mb-3 flex flex-wrap items-center gap-2">
            <span className="text-xs font-bold uppercase tracking-wider text-slate-500">Fraud assessment</span>
            <FraudBadge isSuspicious={submission.is_suspicious} isDuplicate={submission.is_duplicate} />
            {submission.fraud_confidence && (
              <span className="rounded-md bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-600">
                {submission.fraud_confidence} confidence
              </span>
            )}
          </div>
          {submission.fraud_reasons?.length > 0 && (
            <ul className="space-y-2 rounded-xl border border-rose-100 bg-rose-50/50 p-3 text-sm text-rose-900">
              {submission.fraud_reasons.map((r, i) => (
                <li key={i} className="flex gap-2">
                  <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-rose-400" aria-hidden />
                  <span>{r}</span>
                </li>
              ))}
            </ul>
          )}
          {submission.is_duplicate && submission.duplicate_of && (
            <div className="mt-4 space-y-3 rounded-2xl border border-violet-200/80 bg-gradient-to-br from-violet-50 to-white p-4 shadow-inner">
              <p className="text-sm font-semibold text-violet-950">
                Matched earlier submission{' '}
                {submission.duplicate_source_image_path ? (
                  <a
                    href={getImageUrl(submission.duplicate_source_image_path)}
                    target="_blank"
                    rel="noreferrer"
                    className="break-all font-mono text-base font-bold text-teal-700 underline decoration-teal-300 underline-offset-2 hover:text-teal-800"
                    title="Open original screenshot"
                  >
                    {submission.duplicate_of}
                  </a>
                ) : (
                  <span className="break-all font-mono text-base font-bold">{submission.duplicate_of}</span>
                )}
              </p>
              {submission.duplicate_source_image_path ? (
                <>
                  <div className="overflow-hidden rounded-xl border border-violet-100 bg-white">
                    <img
                      src={getImageUrl(submission.duplicate_source_image_path)}
                      alt="Original submission screenshot"
                      className="max-h-48 w-full object-contain"
                    />
                  </div>
                  <a
                    href={getImageUrl(submission.duplicate_source_image_path)}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1.5 text-sm font-bold text-teal-700 hover:text-teal-800"
                  >
                    <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M10 6H6a2 2 0 00-2 2v10a2 2 0 002 2h10a2 2 0 002-2v-4M14 4h6m0 0v6m0-6L10 14" />
                    </svg>
                    View full image
                  </a>
                  <p className="text-xs leading-relaxed text-violet-800/80">
                    Opens the original upload in a new tab — same file as the submission ID above.
                  </p>
                </>
              ) : (
                <p className="text-xs font-medium text-amber-800">
                  Original file unavailable (that submission may have been deleted).
                </p>
              )}
            </div>
          )}
        </div>

        <div className="border-b border-slate-100 p-5">
          <h3 className="mb-3 font-display text-sm font-bold uppercase tracking-wider text-slate-500">
            Extracted fields
          </h3>
          <dl className="space-y-2.5">
            {fields.map(([label, value]) => (
              <div
                key={label}
                className="flex flex-col gap-0.5 rounded-lg border border-slate-100 bg-slate-50/50 px-3 py-2 sm:flex-row sm:items-center sm:justify-between"
              >
                <dt className="text-xs font-semibold uppercase tracking-wide text-slate-500">{label}</dt>
                <dd className="text-right text-sm font-semibold text-slate-900 sm:max-w-[60%] sm:truncate">
                  {value || <span className="font-normal text-slate-300">—</span>}
                </dd>
              </div>
            ))}
          </dl>
        </div>

        <div className="border-b border-slate-100 p-5">
          <h3 className="mb-2 font-display text-sm font-bold uppercase tracking-wider text-slate-500">Admin notes</h3>
          <textarea
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            rows={3}
            className="w-full rounded-xl border border-slate-200 bg-slate-50/80 px-3 py-2.5 text-sm text-slate-800 shadow-inner outline-none transition focus:border-teal-500 focus:bg-white focus:ring-2 focus:ring-teal-500/20"
            placeholder="Internal notes for this submission…"
          />
        </div>

        <div className="flex flex-col gap-2 p-5 sm:flex-row sm:flex-wrap">
          <button
            type="button"
            onClick={() => handleReview('reviewed')}
            disabled={saving}
            className={`${btnBase} bg-sky-600 text-white hover:bg-sky-500`}
          >
            Mark reviewed
          </button>
          <button
            type="button"
            onClick={() => handleReview('fraud')}
            disabled={saving}
            className={`${btnBase} bg-rose-600 text-white hover:bg-rose-500`}
          >
            Flag fraud
          </button>
          <button
            type="button"
            onClick={() => handleReview('completed')}
            disabled={saving}
            className={`${btnBase} bg-emerald-600 text-white hover:bg-emerald-500`}
          >
            Approve
          </button>
        </div>
        <div className="px-5 pb-6">
          <button
            type="button"
            onClick={handleDelete}
            disabled={saving}
            className="w-full rounded-xl border-2 border-rose-200 bg-rose-50/50 py-3 text-sm font-bold text-rose-800 transition hover:bg-rose-100 disabled:opacity-50"
          >
            Delete submission
          </button>
        </div>
      </aside>
    </div>
  );
}
