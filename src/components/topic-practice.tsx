'use client';

import { ArrowRight, BookOpen, Check, ChevronDown, CircleCheck, LockKeyhole } from 'lucide-react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Suspense, useCallback, useState } from 'react';
import { rpc } from '@/lib/api';
import type { TopicQuestion, TopicTrack, TopicTrackSummary } from '@/lib/topic-practice';
import { useRemote, useTracker } from './state';
import { DifficultyBadge, Loading, Notice, OpenProblem, PageHeader } from './ui';

export function TopicPractice() {
  return <>
    <PageHeader title="Topic Practice" description="Work through curated problems one section at a time." />
    <Suspense fallback={<Loading text="Loading tracks…" />}><TrackPicker /></Suspense>
  </>;
}

function TrackPicker() {
  const searchParams = useSearchParams();
  const { revision } = useTracker();
  const [retry, setRetry] = useState(0);
  const load = useCallback(() => rpc<TopicTrackSummary[]>('list_topic_tracks'),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [revision, retry]);
  const { data, error, loading } = useRemote(load);
  const requested = searchParams.get('track');
  const selected = data?.find(track => track.slug === requested) ?? data?.[0];

  return <>
    {error && <Notice>{error} <button className="text-button" onClick={() => setRetry(value => value + 1)}>Retry</button></Notice>}
    {loading && !data && <Loading text="Loading tracks…" />}
    {!!data?.length && <nav className="topic-picker" aria-label="Practice tracks">
      {data.map(track => <Link key={track.slug} href={'/topic-practice?track=' + encodeURIComponent(track.slug)}
        aria-current={track.slug === selected?.slug ? 'page' : undefined} scroll={false}>
        <strong>{track.title}</strong><small>{track.solved} / {track.total} solved</small>
      </Link>)}
    </nav>}
    {selected && <SelectedTrack key={selected.slug} slug={selected.slug} />}
  </>;
}

function SelectedTrack({ slug }: { slug: string }) {
  const { revision } = useTracker();
  const [retry, setRetry] = useState(0);
  const load = useCallback(() => rpc<TopicTrack>('get_topic_track', { p_track: slug }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [slug, revision, retry]);
  const { data, error, loading } = useRemote(load);

  return <>
    {error && <Notice>{error} <button className="text-button" onClick={() => setRetry(value => value + 1)}>Retry</button></Notice>}
    {loading && !data && <Loading text="Loading your track…" />}
    {data && <Track track={data} />}
  </>;
}

function Track({ track }: { track: TopicTrack }) {
  const questions = track.sections.flatMap(section => section.questions);
  const next = questions.find(question => !question.locked && question.status !== 'solved');
  const remaining = questions.filter(question => !question.is_final && question.status !== 'solved').length;

  function continueTrack() {
    if (!next) return;
    const question = document.getElementById(questionId(next));
    const section = question?.closest('details');
    if (section) section.open = true;
    question?.focus({ preventScroll: true });
    question?.scrollIntoView({ block: 'center' });
  }

  return <div className="topic-track">
    <section className="panel topic-overview" aria-labelledby="track-title">
      <div className="topic-overview-top">
        <span className="side-icon"><BookOpen size={21} /></span>
        <div><h2 id="track-title">{track.title}</h2><p className="muted">{track.description}</p></div>
        {next ? <button className="button primary" onClick={continueTrack}>Continue <ArrowRight size={16} /></button>
          : <span className="task-status solved"><CircleCheck size={15} /> Track complete</span>}
      </div>
      <div className="topic-progress">
        <span>{track.solved} of {track.total} questions solved</span>
        <progress aria-label={track.title + ' progress'} max={track.total} value={track.solved} />
        {next && <small>Up next · {next.locked || next.is_final ? 'Final challenge' : next.title}</small>}
      </div>
    </section>
    {track.sections.map(section => {
      const solved = section.questions.filter(question => question.status === 'solved').length;
      const hasFinal = section.questions.some(question => question.is_final);
      return <details key={section.position} className="panel topic-section"
        open={hasFinal || section.questions.some(question => question.key === next?.key)}>
        <summary>
          <span><strong>{section.title}</strong><small>{section.goal}</small></span>
          <span className="topic-section-count">{solved}/{section.questions.length}<span className="sr-only"> solved</span></span>
          <ChevronDown size={17} />
        </summary>
        <div className="topic-question-list">
          {section.questions.map(question => <Question key={question.key} track={track.slug} question={question}
            isNext={question.key === next?.key} remaining={remaining} />)}
        </div>
      </details>;
    })}
  </div>;
}

function questionId(question: TopicQuestion) {
  return 'topic-question-' + question.key;
}

function Question({ track, question, isNext, remaining }: { track: string; question: TopicQuestion; isNext: boolean; remaining: number }) {
  const { busy, run } = useTracker();
  if (question.locked) return <div className="topic-question topic-locked">
    <span className="side-icon"><LockKeyhole size={17} /></span>
    <div><strong>Final problem locked</strong><p className="muted">Solve {remaining} more {remaining === 1 ? 'question' : 'questions'} to unlock it.</p></div>
  </div>;

  function record(status: 'attempted' | 'solved') {
    void run(() => rpc('record_topic_practice', { p_track: track, p_question: question.key, p_status: status }),
      status === 'solved' ? 'Topic question solved.' : 'Topic attempt recorded.');
  }

  return <article id={questionId(question)} tabIndex={-1} className={'topic-question' + (isNext ? ' next-question' : '')} aria-labelledby={questionId(question) + '-title'}>
    <div className="topic-question-info">
      <h3 id={questionId(question) + '-title'}>{question.title}</h3>
      <p className="practice-meta">{question.platform} · {question.is_final ? 'Topic hidden' : question.source}</p>
    </div>
    <div className="actions wrap topic-question-actions">
      {!question.is_final && <DifficultyBadge difficulty={question.difficulty} />}
      {question.status === 'solved' ? <span className="task-status solved"><Check size={14} /> Solved</span>
        : question.status === 'attempted' ? <span className="task-status attempted">Attempted</span> : null}
      <OpenProblem url={question.url} />
      {question.status === 'unsolved' && <button className="button subtle" disabled={busy} onClick={() => record('attempted')}>Mark attempted</button>}
      {question.status !== 'solved' && <button className="button solve-button" disabled={busy} onClick={() => record('solved')}><Check size={16} /> Mark solved</button>}
    </div>
  </article>;
}
