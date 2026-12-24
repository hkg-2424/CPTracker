'use client';

import { Archive, Check, LibraryBig, Plus, RotateCcw, Search, SlidersHorizontal, Sparkles } from 'lucide-react';
import Link from 'next/link';
import { useCallback, useDeferredValue, useEffect, useState } from 'react';
import { client, getToday, rpc } from '@/lib/api';
import { formatDate } from '@/lib/dates';
import { difficulties, type Problem, type Review } from '@/lib/types';
import { useRemote, useTracker } from './state';
import { SharedWorkbook } from './shared-workbook';
import { DifficultyBadge, Empty, Loading, Notice, OpenProblem, PageHeader, Pagination } from './ui';

type Mode = 'library' | 'backlog' | 'revisit' | 'extra';
type Facets = { platforms: string[]; topics: string[] };

const descriptions = {
  library: 'Search and organize your collection of programming problems.',
  backlog: 'Return to deferred problems, unfinished assignments, and past attempts.',
  revisit: 'Review approaches and problems you want to remember.',
};

export function Catalog({ mode }: { mode: Exclude<Mode, 'extra'> }) {
  const { showDialog } = useTracker();
  const [reviews, setReviews] = useState(false);
  const title = mode === 'library' ? 'Problem Library' : mode === 'backlog' ? 'Backlog' : 'Revisit';
  return <>
    <PageHeader title={title} description={descriptions[mode]}>
      {mode === 'library' && <><Link className="button secondary" href="/import">Import problems</Link>
        <button className="button primary" onClick={() => showDialog({ kind: 'problem' })}><Plus size={17} /> Add problem</button></>}
    </PageHeader>
    {mode === 'library' && <SharedWorkbook />}
    {mode === 'revisit' && <nav className="tabs" aria-label="Revisit views">
      <button className={!reviews ? 'selected' : ''} aria-pressed={!reviews} onClick={() => setReviews(false)}>Scheduled</button>
      <button className={reviews ? 'selected' : ''} aria-pressed={reviews} onClick={() => setReviews(true)}>Completed history</button>
    </nav>}
    {mode === 'revisit' && reviews ? <ReviewList /> : <ProblemResults mode={mode} />}
  </>;
}

export function ProblemResults({ mode, onAdd }: { mode: Mode; onAdd?: (problem: Problem) => Promise<void> }) {
  const { account, revision, showDialog, busy, run } = useTracker();
  const [search, setSearch] = useState('');
  const query = useDeferredValue(search);
  const [filter, setFilter] = useState<Record<string, string>>({});
  const [page, setPage] = useState(0);
  const [advanced, setAdvanced] = useState(mode !== 'library');
  const load = useCallback(() => {
    return rpc<{ items: Problem[]; total: number }>('find_problems', { p_filter: { ...filter, search: query }, p_mode: mode, p_page: page });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, page, query, filter, revision]);
  const loadFacets = useCallback(() => rpc<Facets>('library_facets'),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [revision]);
  const results = useRemote(load);
  const facets = useRemote(loadFacets);
  const problems = results.data?.items ?? [];
  const total = results.data?.total ?? 0;

  useEffect(() => {
    if (!results.loading && !results.error && page > 0 && page * 20 >= total) {
      const timer = setTimeout(() => setPage(Math.max(0, Math.ceil(total / 20) - 1)), 0);
      return () => clearTimeout(timer);
    }
  }, [page, results.loading, results.error, total]);

  function update(name: string, value: string) {
    setFilter(current => ({ ...current, [name]: value }));
    setPage(0);
  }

  function addBacklog(problem: Problem) {
    void run(async () => {
      const today = await getToday();
      await rpc('add_extra_practice', { p_session: today.session.id, p_problem: problem.id });
    }, 'Added to today’s Extra Practice.');
  }

  async function recommend() {
    const best = await rpc<{ items: Problem[] }>('find_problems', { p_filter: { ...filter, search: query }, p_mode: 'extra', p_page: 0 });
    if (best.items[0]) await onAdd?.(best.items[0]);
  }

  return <section className={mode === 'extra' ? 'picker' : 'panel library-panel'} aria-label="Problem results">
    <div className="filter-bar">
      <label className="search-input"><Search size={18} /><span className="sr-only">Search by title or problem ID</span>
        <input value={search} placeholder="Search title or problem ID" onChange={event => { setPage(0); setSearch(event.target.value); }} /></label>
      <Filter label="Difficulty" name="difficulty" values={difficulties.map(value => [value, value])} filter={filter} update={update} />
      <button className="button secondary" aria-expanded={advanced} onClick={() => setAdvanced(value => !value)}><SlidersHorizontal size={16} /> Filters</button>
      {mode === 'extra' && <button className="button primary" disabled={busy || results.loading || !total}
        onClick={() => void recommend().catch(error => void run(() => Promise.reject(error), '', false))}><Sparkles size={16} /> Recommend one</button>}
    </div>
    {advanced && <div className="filter-grid">
      <Filter label="Topic" name="topic" values={(facets.data?.topics ?? []).map(value => [value, value])} filter={filter} update={update} />
      {(mode === 'library' || mode === 'extra') && <Filter label="Platform" name="platform" values={(facets.data?.platforms ?? []).map(value => [value, value])} filter={filter} update={update} />}
      {mode === 'library' && <>
        <Filter label="Status" name="status" values={[[ 'unsolved', 'Unsolved'], ['attempted', 'Attempted'], ['solved', 'Solved']]} filter={filter} update={update} />
        <Filter label="Revisit status" name="practice" values={[[ 'revisit', 'Marked for revisit']]} filter={filter} update={update} />
        <Filter label="Visibility" name="archive" empty="Active only" values={[[ 'archived', 'Archived'], ['all', 'All problems']]} filter={filter} update={update} />
        <Filter label="Sort" name="sort" empty="Title A–Z" values={[[ 'difficulty', 'Difficulty'], ['recent', 'Recently added'], ['solved', 'Recently solved']]} filter={filter} update={update} />
      </>}
      {mode === 'backlog' && <>
        <label>Assigned date<input type="date" value={filter.assigned_date ?? ''} onChange={event => update('assigned_date', event.target.value)} /></label>
        <Filter label="Reason" name="reason" values={['Deferred', 'Unfinished', 'Attempted'].map(value => [value, value])} filter={filter} update={update} />
      </>}
      {mode === 'extra' && <Filter label="Practice history" name="practice" values={[
        ['deferred', 'Previously skipped'], ['attempted', 'Previously attempted'], ['unassigned', 'Never assigned'], ['revisit', 'Marked for revisit'],
      ]} filter={filter} update={update} />}
      {mode === 'revisit' && <Filter label="Due date" name="due" values={[[ 'overdue', 'Overdue'], ['today', 'Due today'], ['upcoming', 'Upcoming']]} filter={filter} update={update} />}
      {Object.values(filter).some(Boolean) && <button className="button subtle filter-clear" onClick={() => { setFilter({}); setPage(0); }}>Clear filters</button>}
    </div>}
    {facets.error && advanced && <Notice>{facets.error}</Notice>}
    {results.error && <Notice>{results.error}</Notice>}
    {results.loading && <Loading text="Finding problems…" />}
    {!results.loading && !results.error && <>
      <div className="result-count">{total} {total === 1 ? 'problem' : 'problems'}</div>
      {!problems.length && <Empty icon={mode === 'revisit' ? <RotateCcw size={24} /> : <LibraryBig size={24} />}
        title={mode === 'backlog' && !search && !Object.values(filter).some(Boolean) ? 'Your backlog is clear' : 'No matching problems'}>
        {mode === 'library' ? <>Adjust your filters, <Link href="/import">import a spreadsheet</Link>, or add a problem.</>
          : mode === 'revisit' ? 'Schedule a revisit from any problem’s details.' : 'Problems that match these filters will appear here.'}
      </Empty>}
      {problems.map(problem => <article className="library-row" key={problem.id}>
        <div className="library-row-main">
          <button className="text-button title-button" onClick={() => showDialog({ kind: 'details', problem })}>{problem.title}</button>
          <div className="practice-meta">{[problem.platform, problem.external_id, ...problem.topics.slice(0, 5)].filter(Boolean).join(' · ')}</div>
          {mode === 'backlog' && <div className="tag-list">{problem.reasons?.map(reason => <span key={reason} className="chip">{reason}</span>)}
            {problem.assigned_date && <span className="chip">{formatDate(problem.assigned_date)}</span>}</div>}
        </div>
        <div className="actions wrap library-actions">
          <DifficultyBadge difficulty={problem.difficulty} />
          {mode === 'library' && <span className={'task-status ' + problem.status}>{problem.archived ? 'Archived' : problem.status}</span>}
          {mode === 'revisit' && problem.revisit_date && <span className={'chip ' + (problem.revisit_date < account.date ? 'overdue' : '')}>
            {problem.revisit_date < account.date ? 'Overdue · ' : problem.revisit_date === account.date ? 'Due today · ' : 'Upcoming · '}{formatDate(problem.revisit_date)}
          </span>}
          <OpenProblem url={problem.url} compact />
          {mode === 'backlog' && <>
            <button className="button secondary" disabled={busy} onClick={() => void run(() => rpc('record_activity', { p_problem: problem.id, p_status: 'solved' }), 'Problem solved.')}><Check size={16} /> Mark solved</button>
            <button className="button secondary" disabled={busy} onClick={() => addBacklog(problem)}><Plus size={16} /> Extra Practice</button>
            <button className="button icon-button" aria-label="Schedule revisit" title="Schedule revisit" onClick={() => showDialog({ kind: 'revisit', problem })}><RotateCcw size={16} /></button>
            <button className="button icon-button" aria-label="Archive problem" title="Archive problem" disabled={busy}
              onClick={() => void run(() => rpc('set_problem_archive', { p_problem: problem.id, p_archived: true }), 'Problem archived.')}><Archive size={16} /></button>
          </>}
          {mode === 'revisit' && <button className="button primary" onClick={() => showDialog({ kind: 'revisit', problem, complete: true })}>Complete revisit</button>}
          {mode === 'extra' && <button className="button primary" disabled={busy} onClick={() => void onAdd?.(problem)}><Plus size={16} /> Add</button>}
        </div>
      </article>)}
      <Pagination page={page} total={total} setPage={setPage} />
    </>}
  </section>;
}

function Filter({ label, name, values, filter, update, empty = 'All' }: {
  label: string; name: string; values: readonly (readonly [string, string])[]; filter: Record<string, string>;
  update: (name: string, value: string) => void; empty?: string;
}) {
  return <label className="filter-field">{label}<select value={filter[name] ?? ''} onChange={event => update(name, event.target.value)}>
    <option value="">{empty}</option>{values.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
  </select></label>;
}

function ReviewList() {
  const { revision } = useTracker();
  const [page, setPage] = useState(0);
  const load = useCallback(async () => {
    const { data, count, error } = await client().from('revisit_log').select('*', { count: 'exact' })
      .order('completed_at', { ascending: false }).order('id').range(page * 20, (page + 1) * 20 - 1);
    if (error) throw new Error(error.message);
    return { reviews: data as Review[], count: count ?? 0 };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [page, revision]);
  const remote = useRemote(load);
  return <section className="panel library-panel">
    {remote.error && <Notice>{remote.error}</Notice>}
    {remote.loading && <Loading />}
    {!remote.loading && remote.data?.reviews.length === 0 && <Empty title="No completed revisits" icon={<RotateCcw size={23} />}>Your review notes will appear here.</Empty>}
    {remote.data?.reviews.map(review => <article key={review.id} className="library-row">
      <div className="library-row-main"><h3>{review.problem_title}</h3>
        <p className="muted">Reviewed {formatDate(review.local_date)} · Scheduled {formatDate(review.scheduled_date)}{review.next_date && ' · Next ' + formatDate(review.next_date)}</p>
        <div className="tag-list">
          {review.independent !== null && <span className="chip">Independent solve · {review.independent ? 'Yes' : 'No'}</span>}
          {review.remembered !== null && <span className="chip">Remembered approach · {review.remembered ? 'Yes' : 'No'}</span>}
        </div>
        {review.forgotten && <p>{review.forgotten}</p>}{review.observations && <p>{review.observations}</p>}
      </div>
    </article>)}
    <Pagination page={page} total={remote.data?.count ?? 0} setPage={setPage} />
  </section>;
}
