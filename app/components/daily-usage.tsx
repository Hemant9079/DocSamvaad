import { useEffect, useState } from 'react';
import { ChartNoAxesColumn, ChevronDown } from 'lucide-react';
import type { dailyUsage } from '@/lib/rate-limit';

const labels: Record<string, string> = {
  edits: 'AI edits',
  regenerations: 'Resume regenerations',
  suggestions: 'Prompt suggestions',
};

export function DailyUsage({ open, onToggle }: { open: boolean; onToggle: () => void }) {
  const [usage, setUsage] = useState<Awaited<ReturnType<typeof dailyUsage>>>();
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    setUsage(undefined);
    setFailed(false);
    fetch('/api/usage', { signal: controller.signal, cache: 'no-store' })
      .then(response => {
        if (!response.ok) throw new Error('Usage unavailable');
        return response.json();
      })
      .then(setUsage)
      .catch(() => {
        if (!controller.signal.aborted) setFailed(true);
      });
    return () => controller.abort();
  }, [open]);

  return (
    <>
      <button type="button" aria-expanded={open} aria-controls="daily-usage" onClick={onToggle}>
        <ChartNoAxesColumn size={16} /> Daily limits
        <ChevronDown size={16} className="usage-chevron" />
      </button>
      <div id="daily-usage" hidden={!open} role="status">
        {failed && <small>Couldn’t load limits. Reopen to retry.</small>}
        {!failed && !usage && <small>Loading limits…</small>}
        {usage && (
          <>
            <dl>
              {usage.limits.map(({ key, remaining, limit }) => (
                <div key={key}>
                  <dt>{labels[key]}</dt>
                  <dd>{remaining} / {limit} left</dd>
                </div>
              ))}
            </dl>
            <small>Resets at {new Date(usage.resetsAt).toLocaleTimeString([], {
              hour: 'numeric', minute: '2-digit', timeZoneName: 'short',
            })}</small>
          </>
        )}
      </div>
    </>
  );
}
