// Bottom-center toast for lost-session auto-recovery results.
//
// Displays after AuthContext's checkOrphans finishes running. Two shapes:
//
//   - Success list: one line per recovered session (date, studies, duration).
//     Small "Discard instead" link per line for the rare oh-crap case where
//     the rad actually wanted to reject the recovery. 5-second auto-dismiss
//     for the whole toast; hover keeps it open. Manual "Dismiss" too.
//   - Failure list: shown persistently (no auto-dismiss) with a Retry button
//     per failed session. A failed recovery must not silently drop out of
//     the user's attention — the session stays orphaned until retry succeeds
//     or is manually discarded.
//
// Both are rendered simultaneously if a mixed batch resolves that way.
//
// Midnight Protection on (owner, 2026-12-16): each recovered session also asks
// for Epic's total at its start (prefilled) and now, so the interrupted session
// gets its Epic RVU with the same math as Stop; the next Start's baseline then
// prefills from it. The toast stays up until dismissed.

import { useEffect, useState } from 'react';

export interface RecoveredSession {
  sessionId: string;
  date: string;              // e.g., "Mon, Jul 8"
  studies: number;
  duration: string;          // e.g., "8h 32m"
  epicStartGuess?: string;   // previous same-day session's Epic end total, '0' if first of the day, '' if unknown
  epicAskable?: boolean;     // started and ended today (Epic's running total applies)
}

export interface FailedRecovery {
  sessionId: string;
  date: string;
  reason: string;
}

interface Props {
  recovered: RecoveredSession[];
  failed: FailedRecovery[];
  onDismiss: () => void;
  onDiscard: (sessionId: string) => void;
  onRetry: (sessionId: string) => void;
  askEpic: boolean;          // Midnight Protection is on
  onSaveEpic: (sessionId: string, start: string, now: string) => Promise<string | null>; // error text, or null when saved
}

function EpicRow({ s, onSaveEpic }: { s: RecoveredSession; onSaveEpic: Props['onSaveEpic'] }) {
  const [start, setStart] = useState(s.epicStartGuess ?? '');
  const [now, setNow] = useState('');
  const [status, setStatus] = useState<string>('');
  const [saving, setSaving] = useState(false);
  if (status === 'saved') return <div className="text-xs text-green-400">Epic total saved for this session.</div>;
  return (
    <div className="space-y-1">
      <div className="flex items-center gap-2 text-xs">
        <label className="text-gray-400">Epic at start</label>
        <input type="number" step="0.01" min="0" value={start} onChange={e => setStart(e.target.value)}
          className="w-20 bg-gray-700 text-white rounded px-1.5 py-0.5 focus:outline-none focus:ring-1 focus:ring-blue-500" />
        <label className="text-gray-400">Epic now</label>
        <input type="number" step="0.01" min="0" value={now} onChange={e => setNow(e.target.value)} placeholder="total"
          className="w-20 bg-gray-700 text-white rounded px-1.5 py-0.5 focus:outline-none focus:ring-1 focus:ring-blue-500" />
        <button disabled={saving || now.trim() === '' || start.trim() === ''} onClick={async () => {
          setSaving(true);
          const err = await onSaveEpic(s.sessionId, start, now).catch(() => 'Could not save; try again');
          setSaving(false);
          setStatus(err ?? 'saved');
        }} className="px-2 py-0.5 rounded bg-green-700 hover:bg-green-600 disabled:opacity-50 text-white">Save</button>
      </div>
      {status && status !== 'saved' && <div className="text-xs text-red-400">{status}</div>}
      {s.epicStartGuess === '' && start.trim() === '' && (
        <div className="text-[11px] text-yellow-400">The earlier session today has no Epic total: enter Epic’s total at this session’s start.</div>
      )}
      <div className="text-[11px] text-gray-500">Only if you haven't read anything since the interruption.</div>
    </div>
  );
}

const SUCCESS_AUTO_DISMISS_MS = 5000;

export function RecoveryToast({ recovered, failed, onDismiss, onDiscard, onRetry, askEpic, onSaveEpic }: Props) {
  const [hovered, setHovered] = useState(false);

  // Auto-dismiss on success-only path. Suppressed while hovered so a rad who
  // needs an extra beat to read or click Discard doesn't lose their chance.
  // Failure list disables auto-dismiss entirely — failure needs to persist
  // until acknowledged.
  useEffect(() => {
    if (failed.length > 0 || hovered || askEpic) return; // Epic boxes wait for the rad
    if (recovered.length === 0) return;
    const t = setTimeout(onDismiss, SUCCESS_AUTO_DISMISS_MS);
    return () => clearTimeout(t);
  }, [recovered.length, failed.length, hovered, askEpic, onDismiss]);

  if (recovered.length === 0 && failed.length === 0) return null;

  return (
    <div
      className="fixed bottom-4 left-1/2 -translate-x-1/2 z-[100] w-full max-w-md px-4 pointer-events-none"
    >
      <div
        onMouseEnter={() => setHovered(true)}
        onMouseLeave={() => setHovered(false)}
        className="bg-gray-800 border border-gray-700 rounded-lg shadow-xl p-4 space-y-2 pointer-events-auto"
        role="status"
        aria-live="polite"
      >
        {recovered.length > 0 && (
          <div className="space-y-1.5">
            <div className="text-xs uppercase tracking-wider text-green-400 font-semibold">
              {recovered.length === 1 ? 'Lost Session Recovered' : `${recovered.length} Lost Sessions Recovered`}
            </div>
            {recovered.map((s) => (
              <div key={s.sessionId} className="space-y-1">
              <div className="flex items-baseline justify-between gap-2 text-sm">
                <div className="text-white">
                  {s.date} — {s.studies} stud{s.studies === 1 ? 'y' : 'ies'}, {s.duration}
                </div>
                <button
                  onClick={() => onDiscard(s.sessionId)}
                  className="text-xs text-gray-500 hover:text-red-400 underline decoration-dotted underline-offset-2 transition-colors"
                  title="Reject this recovery — writes zeroed data over the session"
                >
                  Discard instead
                </button>
              </div>
              {askEpic && (s.epicAskable
                ? <EpicRow s={s} onSaveEpic={onSaveEpic} />
                : <div className="text-[11px] text-gray-500">Not today’s session (or it crossed midnight): its Epic total can’t be recovered here.</div>)}
              </div>
            ))}
          </div>
        )}
        {failed.length > 0 && (
          <div className={`space-y-1.5 ${recovered.length > 0 ? 'pt-2 border-t border-gray-700' : ''}`}>
            <div className="text-xs uppercase tracking-wider text-red-400 font-semibold">
              {failed.length === 1 ? 'Lost Session Recovery Failed' : `${failed.length} Recoveries Failed`}
            </div>
            {failed.map((s) => (
              <div key={s.sessionId} className="flex items-baseline justify-between gap-2 text-sm">
                <div className="text-white truncate">
                  <span className="text-gray-400">{s.date}: </span>{s.reason}
                </div>
                <button
                  onClick={() => onRetry(s.sessionId)}
                  className="text-xs px-2 py-0.5 rounded bg-red-900/40 hover:bg-red-800 text-red-300 hover:text-white transition-colors shrink-0"
                >
                  Retry
                </button>
              </div>
            ))}
          </div>
        )}
        <div className="pt-2 border-t border-gray-700 flex justify-end">
          <button
            onClick={onDismiss}
            className="text-xs text-gray-500 hover:text-white uppercase tracking-wider transition-colors"
          >
            Dismiss
          </button>
        </div>
      </div>
    </div>
  );
}
