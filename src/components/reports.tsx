'use client';

import { ArrowDown, ArrowUp, CalendarDays, ChevronLeft, ChevronRight, CircleCheck, Flame, LibraryBig, Target } from 'lucide-react';
import Link from 'next/link';
import { useCallback, useState } from 'react';
import { client, rpc } from '@/lib/api';
import { formatDate, monthGrid, shiftMonth } from '@/lib/dates';
import { difficulties, type Session, type SessionDetail, type Statistics } from '@/lib/types';
import { useRemote, useTracker } from './state';
import { DifficultyBadge, Empty, Loading, Notice, OpenProblem, PageHeader } from './ui';

export function History() {
  const { account, revision } = useTracker();
  const [month, setMonth] = useState(account.date.slice(0, 7));
  const [selected, setSelected] = useState(account.date);
  const load = useCallback(async () => {
    const [sessions, earliest] = await Promise.all([
      client().from('daily_results').select('*').gte('local_date', month + '-01').lt('local_date', shiftMonth(month, 1) + '-01').order('local_date'),
      client().from('daily_sessions').select('local_date').order('local_date').limit(1).maybeSingle(),
    ]);
    if (sessions.error || earliest.error) throw new Error(sessions.error?.message || earliest.error?.message);
    return { sessions: sessions.data as Session[], earliest: earliest.data?.local_date as string | undefined };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [month, revision]);
  const remote = useRemote(load);
  const byDate = new Map(remote.data?.sessions.map(session => [session.local_date, session]));
  const selectedSession = byDate.get(selected);

  function changeMonth(amount: number) {
    const next = shiftMonth(month, amount);
    setMonth(next);
    setSelected(next === account.date.slice(0, 7) ? account.date : next + '-01');
  }

  return <>
    <PageHeader title="History" description="Review daily quotas, replacements, and extra practice." />
    <div className="history-layout">
      <section className="panel calendar-panel" aria-label="Practice calendar">
        <div className="calendar-header"><h2>{formatDate(month + '-01', { month: 'long', year: 'numeric' })}</h2>
          <div className="actions"><button className="button icon-button" aria-label="Previous month" onClick={() => changeMonth(-1)}><ChevronLeft size={19} /></button>
            <button className="button icon-button" aria-label="Next month" onClick={() => changeMonth(1)}><ChevronRight size={19} /></button></div></div>
        {remote.error && <Notice>{remote.error}</Notice>}
        {remote.loading && <Loading text="Loading sessions…" />}
        <div className="calendar-grid">
          {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map(day => <span className="weekday" key={day}>{day}</span>)}
          {monthGrid(month).map(day => {
            const session = byDate.get(day);
            const state = session ? session.completed_at ? 'complete' : session.solved > 0 ? 'partial' : 'incomplete'
              : day < account.date && remote.data?.earliest && day >= remote.data.earliest ? 'missed' : '';
            const outside = !day.startsWith(month);
            return <button key={day} disabled={outside} className={'calendar-cell ' + state + (selected === day ? ' selected' : '')}
              aria-pressed={selected === day} aria-current={day === account.date ? 'date' : undefined}
              aria-label={formatDate(day, { month: 'long', day: 'numeric' }) + (state ? ', ' + state : '') + (session?.extra_solved ? ', ' + session.extra_solved + ' extra solved' : '')}
              onClick={() => setSelected(day)}>
              {Number(day.slice(-2))}{session?.extra_solved ? <small>+{session.extra_solved}</small> : null}
            </button>;
          })}
        </div>
        <div className="calendar-legend"><span className="complete">Complete</span><span className="partial">Partial</span><span className="incomplete">Incomplete</span><span className="missed">Missed</span></div>
      </section>
      <section className="panel history-detail" aria-label="Selected date">
        <h2>{formatDate(selected, { weekday: 'long', month: 'long', day: 'numeric' })}</h2>
        {selectedSession ? <DayDetail key={selectedSession.id} session={selectedSession} />
          : <Empty title="No session on this date" icon={<CalendarDays size={24} />}>{selected === account.date ? <Link href="/">Open Today</Link> : 'Select a date to see its recorded practice.'}</Empty>}
      </section>
    </div>
  </>;
}

function DayDetail({ session }: { session: Session }) {
  const { revision } = useTracker();
  const load = useCallback(() => rpc<SessionDetail>('session_detail', { p_session: session.id }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [session.id, revision]);
  const remote = useRemote(load);
  return <>
    <p className="muted">{session.solved}/{session.required} required · {session.extra_solved} extra solved
      {remote.data?.minutes ? ' · ' + remote.data.minutes + ' min' : ''}</p>
    {session.hard_replaced && <Notice kind="info">Hard replaced with three additional Medium problems.</Notice>}
    {remote.error && <Notice>{remote.error}</Notice>}
    {remote.loading && <Loading />}
    {remote.data?.tasks.map(task => {
      const replaced = remote.data?.tasks.find(prior => prior.id === task.replaces_task_id);
      return <article key={task.id} className="history-task"><div>
        <strong>{task.snapshot.title}</strong>
        <p>{task.slot === 1 ? 'Easy' : task.slot === 5 ? 'Hard' : task.slot >= 6 ? 'Hard exchange' : 'Medium ' + (task.slot - 1)}
          {replaced && ' · Replaces ' + replaced.snapshot.title}</p>
      </div><span className={'task-status ' + task.status}>{task.status}</span><OpenProblem url={task.snapshot.url} compact /></article>;
    })}
    {!!remote.data?.extras.length && <div className="detail-block"><h3>Extra Practice</h3>
      {remote.data.extras.map(extra => <article key={extra.id} className="history-task"><strong>{extra.snapshot.title}</strong><span className={'task-status ' + extra.status}>{extra.status}</span><OpenProblem url={extra.snapshot.url} compact /></article>)}
    </div>}
    {session.reflection && <div className="detail-block"><h3>Daily reflection</h3><p className="stored-note">{session.reflection}</p></div>}
  </>;
}

export function StatisticsPage() {
  const { revision } = useTracker();
  const load = useCallback(() => rpc<Statistics>('tracker_statistics'),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [revision]);
  const remote = useRemote(load);
  return <>
    <PageHeader title="Statistics" description="Track consistency, first-time solves, and topics that need another pass." />
    {remote.error && <Notice>{remote.error}</Notice>}
    {remote.loading && <Loading text="Calculating your progress…" />}
    {remote.data && <Stats data={remote.data} />}
  </>;
}

function Stats({ data }: { data: Statistics }) {
  const [period, setPeriod] = useState<'week' | 'month'>('week');
  const [topicPage, setTopicPage] = useState(0);
  const { counts, periods, weekly } = data;
  const joined = data.complete + data.incomplete;
  const rate = joined ? Math.round(data.complete / joined * 100) : 0;
  const chart = data.activity.filter(entry => entry.date >= (period === 'week' ? data.week_start : data.month_start));
  const peak = Math.max(1, ...chart.map(entry => entry.solved));
  const unresolved = [...data.topics].sort((a, b) => b.attempted - a.attempted)[0];
  const practiced = [...data.topics].filter(topic => topic.this_week > 0).sort((a, b) => b.this_week - a.this_week).slice(0, 3);
  const weeklyChange = periods.week - periods.last_week;
  return <>
    <div className="metrics">
      <Metric icon={<LibraryBig size={19} />} title="Problems in library" value={counts.library} detail={counts.unsolved + ' currently unsolved'} />
      <Metric icon={<CircleCheck size={19} />} title="First-time solves" value={counts.first_solves} detail={counts.attempted + ' problems attempted'} />
      <Metric icon={<Target size={19} />} title="Quota completion" value={joined ? rate + '%' : '—'} detail={data.complete + ' complete · ' + data.incomplete + ' incomplete'} />
      <Metric icon={<Flame size={19} />} title="Current streak" value={data.streak.current} detail={data.streak.longest + ' days longest'} />
    </div>
    <div className="stats-grid">
      <section className="panel report-card">
        <div className="report-heading"><div><h2>First-time solve activity</h2><p>{periods.today} today · {periods.week} this week · {periods.month} this month</p></div>
          <div className="segmented"><button aria-pressed={period === 'week'} onClick={() => setPeriod('week')}>Week</button><button aria-pressed={period === 'month'} onClick={() => setPeriod('month')}>Month</button></div></div>
        <div className="chart" role="list" aria-label="First-time solves by date">
          {chart.map(entry => <div key={entry.date} role="listitem" aria-label={formatDate(entry.date) + ', ' + entry.solved + ' solved'} className="chart-column" title={formatDate(entry.date) + ' · ' + entry.solved + ' solved'}>
            <div className="chart-track"><span style={{ height: entry.solved ? entry.solved / peak * 100 + '%' : '2px' }} /></div>
            {(period === 'week' || chart.length < 10 || Number(entry.date.slice(-2)) % 5 === 1) && <small>{period === 'week' ? formatDate(entry.date, { weekday: 'short' }) : Number(entry.date.slice(-2))}</small>}
          </div>)}
        </div>
      </section>
      <section className="panel report-card">
        <div className="report-heading"><div><h2>Difficulty breakdown</h2><p>First-time solves</p></div></div>
        <div className="difficulty-report">{difficulties.map(difficulty => <div key={difficulty}>
          <div><DifficultyBadge difficulty={difficulty} /><strong>{data.difficulty[difficulty]}</strong></div>
          <progress className={difficulty.toLowerCase()} aria-label={difficulty + ' solves'} max={Math.max(counts.first_solves, 1)} value={data.difficulty[difficulty]} />
        </div>)}</div>
      </section>
    </div>
    <div className="stats-grid">
      <section className="panel report-card">
        <div className="report-heading"><div><h2>Weekly review</h2><p>Week of {formatDate(data.week_start)}</p></div>
          <span className="chip">{weeklyChange > 0 ? <ArrowUp size={14} /> : weeklyChange < 0 ? <ArrowDown size={14} /> : null}
            {weeklyChange > 0 ? '+' : ''}{weeklyChange} solves vs last week</span></div>
        <dl className="report-list">
          <div><dt>First-time solves</dt><dd>{periods.week}</dd></div><div><dt>Completed quotas</dt><dd>{weekly.quotas} · {weekly.previous_quotas} last week</dd></div>
          <div><dt>Difficulty</dt><dd>{weekly.difficulty.Easy} Easy · {weekly.difficulty.Medium} Medium · {weekly.difficulty.Hard} Hard</dd></div>
          <div><dt>Completed revisits</dt><dd>{weekly.reviews}</dd></div><div><dt>Deferred or unfinished</dt><dd>{weekly.unfinished}</dd></div>
          {!!practiced.length && <div><dt>Most practiced topics</dt><dd>{practiced.map(topic => topic.name).join(', ')}</dd></div>}
        </dl>
      </section>
      <section className="panel report-card">
        <div className="report-heading"><div><h2>Practice insights</h2><p>From your recorded attempts and reviews</p></div></div>
        <dl className="report-list">
          <div><dt>Problems deferred</dt><dd>{data.deferred}</dd></div><div><dt>Revisits completed</dt><dd>{data.reviews}</dd></div>
          <div><dt>Revisits due</dt><dd>{counts.due}</dd></div>
          {data.quality.average_minutes !== null && <div><dt>Average recorded solve time</dt><dd>{data.quality.average_minutes} min</dd></div>}
          {data.quality.independent !== null && <div><dt>Independent solve rate</dt><dd>{data.quality.independent}%</dd></div>}
          {data.quality.editorial !== null && <div><dt>Editorial-assisted solve rate</dt><dd>{data.quality.editorial}%</dd></div>}
        </dl>
        {!!unresolved?.attempted && <p className="muted">{unresolved.name} has the most attempted problems awaiting a solve ({unresolved.attempted}).</p>}
      </section>
    </div>
    <section className="panel report-card">
      <div className="report-heading"><div><h2>Topic analysis</h2><p>First-time solves and currently attempted problems</p></div></div>
      {!data.topics.length ? <Empty title="No topic data yet">Add topics to problems in your library to populate this view.</Empty>
        : <div className="table-scroll"><table><thead><tr><th>Topic</th><th>Solved</th><th>Attempted</th><th>Easy</th><th>Medium</th><th>Hard</th></tr></thead>
          <tbody>{data.topics.slice(topicPage * 15, (topicPage + 1) * 15).map(topic => <tr key={topic.name}><td>{topic.name}</td>
            <td>{topic.solved}</td><td>{topic.attempted}</td><td>{topic.easy}</td><td>{topic.medium}</td><td>{topic.hard}</td></tr>)}</tbody>
        </table></div>}
      {data.topics.length > 15 && <div className="pagination"><span>{topicPage * 15 + 1}–{Math.min((topicPage + 1) * 15, data.topics.length)} of {data.topics.length}</span><div className="actions">
        <button className="button secondary" disabled={topicPage === 0} onClick={() => setTopicPage(topicPage - 1)}>Previous</button>
        <button className="button secondary" disabled={(topicPage + 1) * 15 >= data.topics.length} onClick={() => setTopicPage(topicPage + 1)}>Next</button>
      </div></div>}
    </section>
  </>;
}

function Metric({ icon, title, value, detail }: { icon: React.ReactNode; title: string; value: string | number; detail: string }) {
  return <div className="panel metric"><span className="side-icon">{icon}</span><h2>{title}</h2><strong>{value}</strong><small>{detail}</small></div>;
}
