'use client';

import { BookOpen, Check } from 'lucide-react';
import { useCallback } from 'react';
import { rpc } from '@/lib/api';
import { useRemote, useTracker } from './state';
import { Loading, Notice } from './ui';

export function SharedWorkbook() {
  const { busy, revision, run } = useTracker();
  const load = useCallback(() => rpc<{ enabled: boolean; total: number }>('shared_workbook_status'),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [revision]);
  const { data, error, loading } = useRemote(load);

  if (error) return <Notice>{error}</Notice>;
  if (loading && !data) return <Loading text="Checking the shared workbook…" />;
  if (!data?.total) return null;

  return <section className="panel data-panel data-action shared-workbook" aria-label="Shared workbook">
    <span className="side-icon"><BookOpen size={19} /></span>
    <div>
      <h2>Shared master workbook</h2>
      <p>{data.enabled ? data.total.toLocaleString() + ' workbook questions linked to your library.'
        : 'Add ' + data.total.toLocaleString() + ' questions to your library and use them for daily practice.'}</p>
    </div>
    {data.enabled ? <span className="task-status solved"><Check size={15} /> Linked</span>
      : <button className="button primary" disabled={busy} onClick={() => void run(
        () => rpc('use_shared_workbook'), 'Shared workbook linked. Available daily slots were filled.',
      )}>Use shared workbook</button>}
  </section>;
}
