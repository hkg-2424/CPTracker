'use client';

import {
  ArrowDownToLine, ArrowLeftRight, ArrowRight, CalendarDays, Check, CircleCheck, Clock3, Flame, Layers3,
  LockKeyhole, Plus, RotateCcw, Timer, Zap,
} from 'lucide-react';
import Link from 'next/link';
import { useCallback, useState } from 'react';
import { errorMessage, getToday, rpc } from '@/lib/api';
import { formatDate } from '@/lib/dates';
import type { Difficulty, Extra, SessionDetail, Task } from '@/lib/types';
import { ProblemResults } from './catalog';
import { useRemote, useTracker } from './state';
import { DifficultyBadge, Empty, Loading, Modal, Notice, OpenProblem, PageHeader } from './ui';

export function Today() {
  const { account, revision, run } = useTracker();
  // A successful mutation, focus refresh, or midnight rollover reloads saved assignments.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const load = useCallback(() => getToday(), [account.date, revision]);
  const remote = useRemote(load);
  const detail = remote.data?.session.local_date === account.date ? remote.data : undefined;
  return <>
    <PageHeader title="Today" description="Your daily competitive programming practice.">
      <span className="date-pill"><CalendarDays size={16} />{formatDate(account.date, { weekday: 'long', month: 'long', day: 'numeric' })}</span>
    </PageHeader>
    {remote.error && <Notice>{remote.error} <button className="text-button" onClick={() => void run(() => getToday(), '')}>Retry</button></Notice>}
    {!detail && remote.loading && <Loading text="Preparing today’s practice…" />}
    {detail && <TodaySession key={detail.session.id} detail={detail} />}
  </>;
}

function TodaySession({ detail }: { detail: SessionDetail }) {
  const { account, busy, run, showDialog } = useTracker();
  const [extraPicker, setExtraPicker] = useState(false);
  const [pickerError, setPickerError] = useState('');
  const { session, minutes, tasks, extras } = detail;
  const complete = Boolean(session.completed_at);
  const percent = Math.round(session.solved / session.required * 100);
  const active = tasks.filter(task => task.status !== 'deferred');
  const sections: { title: string; slots: number[]; difficulty: Difficulty }[] = [
    { title: 'Easy challenge', slots: [1], difficulty: 'Easy' },
    { title: 'Medium challenges', slots: [2, 3, 4], difficulty: 'Medium' },
    ...(session.hard_replaced ? [{ title: 'Medium challenges replacing Hard', slots: [6, 7, 8], difficulty: 'Medium' as const }]
      : [{ title: 'Hard challenge', slots: [5], difficulty: 'Hard' as const }]),
  ];
  const shortage = active.length < session.required;
  const [reflection, setReflection] = useState(session.reflection ?? '');
  return <div className="today-layout">
    <div className="today-main">
      <section className={'quota-panel ' + (complete ? 'celebrate' : '')} aria-labelledby="quota-title">
        <div className="quota-main">
          <div className="quota-label"><span className="quota-icon">{complete ? <CircleCheck size={18} /> : <Zap size={18} />}</span><h2 id="quota-title">{complete ? 'Daily quota complete' : 'Daily quota'}</h2></div>
          <div className="quota-number">{session.solved}<span> / {session.required}</span></div>
          <p>{complete ? 'Extra Practice is unlocked.' : 'Required problems solved'}</p>
          <div className="quota-meta"><span><Check size={16} /> {session.required - session.solved} remaining</span>
            {minutes > 0 && <span><Timer size={16} /> {minutes} min today</span>}</div>
        </div>
        <div className="ring" aria-label={percent + '% quota complete'} role="img" style={{ '--percent': percent + '%' } as React.CSSProperties}>
          <strong>{percent}%</strong><small>complete</small>
        </div>
      </section>
      {shortage && <div className="inventory panel">
        <div><strong>More problems needed</strong><p>Add problems to your library, then fill the open slots.</p></div>
        <button className="button secondary" disabled={busy} onClick={() => void run(() => getToday(true), 'Available slots refreshed.')}>Fill open slots</button>
      </div>}
      <div className="daily-sections">
        {sections.map(({ title, slots, difficulty }) => {
          const items = active.filter(task => slots.includes(task.slot));
          const missing = slots.length - items.length;
          const available = Math.min(missing, detail.available?.[difficulty] ?? 0);
          const needed = missing - available;
          return <section className={'daily-section ' + (slots[0] === 6 ? 'hard-exchange' : '')} key={title} aria-label={title}>
            <div className="section-heading"><h2><span className={'level-dot ' + difficulty.toLowerCase()} />{title}</h2>
              <span>{items.filter(item => item.status === 'solved').length}/{slots.length} solved</span></div>
            {missing > 0 && <div className="slot-warning">
              <strong>{items.length} of {slots.length} {difficulty} assigned.</strong>{' '}
              {available > 0 ? available + (available === 1 ? ' available problem can' : ' available problems can') + ' fill open slots.' : 'No unused problems available.'}{' '}
              {needed > 0 && needed + ' more ' + (needed === 1 ? 'problem' : 'problems') + ' needed.'}
              <Link href="/import">Import problems <ArrowRight size={14} /></Link>
            </div>}
            {items.map(task => <PracticeCard key={task.id} session={session.id} task={task} />)}
          </section>;
        })}
      </div>
      {tasks.some(task => task.status === 'deferred') && <details className="panel log-panel">
        <summary>Replacement log</summary>
        <ul>{tasks.filter(task => task.status === 'deferred').map(task => {
          const replacements = tasks.filter(next => next.replaces_task_id === task.id);
          return <li key={task.id}>{task.snapshot.title} → {replacements.map(next => next.snapshot.title).join(', ')}</li>;
        })}</ul>
      </details>}
      <section className="panel extra-panel" aria-labelledby="extra-title">
        <div className="extra-heading"><span className="side-icon">{complete ? <Zap size={20} /> : <LockKeyhole size={19} />}</span>
          <div><h2 id="extra-title">Extra Practice</h2>
            <p>{complete ? (session.extra_solved ? session.extra_solved + ' extra solved today' : 'Pick a problem to keep practicing.') : 'Unlocks when you complete the daily quota.'}</p>
          </div>
          {complete && <button className="button primary" onClick={() => { setPickerError(''); setExtraPicker(true); }}><Plus size={17} /> Add a problem</button>}
        </div>
        {extras.map(extra => <PracticeCard key={extra.id} session={session.id} extra={extra} />)}
      </section>
      <details className="panel log-panel">
        <summary>Daily reflection</summary>
        <form className="form-stack detail-block" onSubmit={event => {
          event.preventDefault();
          void run(() => rpc('save_reflection', { p_session: session.id, p_reflection: reflection }), 'Reflection saved.');
        }}>
          <label>What did you learn today?<textarea maxLength={10000} rows={3} value={reflection} onChange={event => setReflection(event.target.value)} /></label>
          <div><button className="button secondary" disabled={busy}>Save reflection</button></div>
        </form>
      </details>
    </div>
    <aside className="today-side" aria-label="Practice overview">
      <section className="panel side-card">
        <div className="side-title"><span className="side-icon flame"><Flame size={19} /></span><h2>Training streak</h2></div>
        <div className="side-number">{account.streak.current}<span> {account.streak.current === 1 ? 'day' : 'days'}</span></div>
        <div className="side-foot"><span>Longest streak</span><strong>{account.streak.longest} {account.streak.longest === 1 ? 'day' : 'days'}</strong></div>
      </section>
      <section className="panel side-card">
        <h2>Practice queue</h2>
        <Link className="side-link" href="/backlog"><span className="side-icon"><Layers3 size={17} /></span><span>Backlog<small>Deferred and unfinished</small></span><strong>{detail.backlog_count}</strong><ArrowRight size={15} /></Link>
        <Link className="side-link" href="/revisit"><span className="side-icon teal"><RotateCcw size={17} /></span><span>Revisits due<small>Today and overdue</small></span><strong>{detail.due_count}</strong><ArrowRight size={15} /></Link>
      </section>
      {shortage && <section className="panel side-card">
        <div className="side-title"><span className="side-icon"><ArrowDownToLine size={19} /></span><h2>Problem library</h2></div>
        <p className="muted">Bring over your master spreadsheet or enter problems one at a time.</p>
        <div className="side-buttons"><Link className="button primary" href="/import">Import spreadsheet</Link>
          <button className="button secondary" onClick={() => showDialog({ kind: 'problem' })}><Plus size={16} /> Add manually</button></div>
      </section>}
      {minutes > 0 && <section className="panel side-card">
        <div className="side-title"><span className="side-icon teal"><Clock3 size={19} /></span><h2>Time logged today</h2></div>
        <div className="side-number">{minutes}<span> min</span></div>
      </section>}
    </aside>
    {extraPicker && <Modal title="Choose an extra problem" onClose={() => setExtraPicker(false)}>
      {pickerError && <Notice>{pickerError}</Notice>}
      <ProblemResults mode="extra" onAdd={async problem => {
        setPickerError('');
        if (await run(async () => {
          try {
            await rpc('add_extra_practice', { p_session: session.id, p_problem: problem.id });
          } catch (error) {
            setPickerError(errorMessage(error));
            throw error;
          }
        }, 'Added to Extra Practice.')) setExtraPicker(false);
      }} />
    </Modal>}
  </div>;
}

function PracticeCard({ session, task, extra }: { session: string; task?: Task; extra?: Extra }) {
  const { busy, run, showDialog } = useTracker();
  const item = task ?? extra;
  if (!item) return <Empty title="Problem unavailable" />;
  const display = item.snapshot;
  const { problem, status } = item;
  const solve = (next: 'attempted' | 'solved') => run(() => rpc('record_activity', {
    p_problem: problem.id, p_status: next, p_session: session, p_task: task?.id ?? null,
  }), next === 'solved' ? 'Problem solved.' : 'Attempt recorded.');
  const replace = (hard: boolean) => {
    if (!task) return;
    const action = () => rpc('replace_daily_task', { p_session: session, p_task: task.id, p_hard: hard });
    if (hard) showDialog({
      kind: 'confirm', title: 'Replace Hard with 3 Medium Problems',
      text: 'The Hard problem moves to your backlog. You’ll need to solve three additional Medium problems, along with the Easy and original three Medium slots, to complete today’s seven-problem quota.',
      label: 'Replace with 3 Medium', action, success: 'Hard replaced with three Medium problems.',
    });
    else void run(action, 'Medium problem replaced and the original deferred.');
  };

  return <article className={'practice-card ' + (status === 'solved' ? 'solved-card' : '')}>
    <div className="practice-top">
      <div>
        <div className="practice-title"><button className="text-button title-button" onClick={() => showDialog({ kind: 'details', problem })}>{display.title}</button>
          <DifficultyBadge difficulty={display.difficulty} /></div>
        <div className="practice-meta">{[display.platform || 'External problem', ...display.topics.slice(0, 4)].join(' · ')}</div>
      </div>
      <span className={'task-status ' + status}>{status === 'solved' && <Check size={14} />}{status === 'solved' ? 'Solved' : status === 'attempted' ? 'Attempted' : 'Pending'}</span>
    </div>
    <div className="actions wrap practice-actions">
      <OpenProblem url={display.url} />
      {status !== 'solved' && <>
        <button className="button solve-button" disabled={busy} onClick={() => void solve('solved')}><Check size={16} /> Mark solved</button>
        {status !== 'attempted' && <button className="button subtle" disabled={busy} onClick={() => void solve('attempted')}>Mark attempted</button>}
        <button className="button subtle" onClick={() => showDialog({ kind: 'attempt', problem, session, task: task?.id })}>Log solve details</button>
        {task?.snapshot.difficulty === 'Medium' && <button className="button subtle" disabled={busy} onClick={() => replace(false)}><ArrowLeftRight size={15} /> Skip / Replace</button>}
        {task?.snapshot.difficulty === 'Hard' && <button className="button subtle" disabled={busy} onClick={() => replace(true)}><ArrowLeftRight size={15} /> Replace Hard with 3 Medium Problems</button>}
      </>}
      <button className="button subtle" onClick={() => showDialog({ kind: 'revisit', problem })}><RotateCcw size={15} />{problem.revisit_date ? 'Revisit scheduled' : 'Revisit'}</button>
    </div>
  </article>;
}
