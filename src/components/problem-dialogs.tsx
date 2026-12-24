'use client';

import { Archive, Check, Clock3, FilePenLine, RotateCcw, Trash2 } from 'lucide-react';
import { useCallback, useState, type FormEvent } from 'react';
import { client, rpc } from '@/lib/api';
import { addDays, formatDate } from '@/lib/dates';
import { validateProblem } from '@/lib/problems';
import { difficulties, type AttemptDetails, type Problem, type Status } from '@/lib/types';
import { useRemote, useTracker, type DialogRequest } from './state';
import { BooleanField, DifficultyBadge, Loading, Modal, Notice, OpenProblem, optionalBoolean, optionalText } from './ui';

export function Dialogs({ request, close, status }: { request: DialogRequest; close: () => void; status?: string }) {
  const { busy, run } = useTracker();
  const error = status ? <Notice>{status}</Notice> : null;
  if (request.kind === 'confirm') {
    return <Modal title={request.title} onClose={close}>
      <p className="dialog-copy">{request.text}</p>{error}
      <div className="dialog-actions"><button className="button secondary" onClick={close}>Cancel</button>
        <button className={'button ' + (request.dangerous ? 'danger' : 'primary')} disabled={busy}
          onClick={() => void run(request.action, request.success).then(ok => { if (ok) close(); })}>{busy ? 'Saving…' : request.label}</button>
      </div>
    </Modal>;
  }
  if (request.kind === 'problem') return <ProblemEditor key={request.problem?.id ?? 'new'} problem={request.problem} close={close} error={error} />;
  if (request.kind === 'details') return <ProblemDetails key={request.problem.id} problem={request.problem} close={close} error={error} />;
  if (request.kind === 'attempt') return <SolveDetails key={request.problem.id} request={request} close={close} error={error} />;
  return <RevisitEditor key={request.problem.id + request.complete} problem={request.problem} complete={request.complete} close={close} error={error} />;
}

function ProblemEditor({ problem, close, error }: { problem?: Problem; close: () => void; error: React.ReactNode }) {
  const { busy, run } = useTracker();
  const [validation, setValidation] = useState('');
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const values = Object.fromEntries([...new FormData(event.currentTarget)].map(([key, value]) => [key, String(value)]));
    const parsed = validateProblem(values);
    if (!parsed.problem) { setValidation(parsed.error); return; }
    setValidation('');
    const ok = await run(() => rpc('save_problem', { p_input: parsed.problem, p_problem: problem?.id ?? null }), problem ? 'Problem updated.' : 'Problem added.');
    if (ok) close();
  }
  return <Modal title={problem ? 'Edit problem' : 'Add a problem'} onClose={close}>
    <form className="form-stack" onSubmit={save}>
      <label>Title<input name="title" required defaultValue={problem?.title} maxLength={300} /></label>
      <label>Problem URL<input name="url" required type="url" defaultValue={problem?.url} maxLength={2000} placeholder="https://" /></label>
      <div className="form-grid">
        <label>Difficulty<select name="difficulty" defaultValue={problem?.difficulty ?? 'Medium'}>{difficulties.map(d => <option key={d}>{d}</option>)}</select></label>
        <label>Platform<input name="platform" defaultValue={problem?.platform ?? ''} maxLength={80} /></label>
        <label>Platform problem ID<input name="external_id" defaultValue={problem?.external_id ?? ''} maxLength={100} /></label>
        <label>Source<input name="source" defaultValue={problem?.source ?? ''} maxLength={300} /></label>
      </div>
      <label>Topics <small>Separate topics with commas.</small><input name="topics" defaultValue={problem?.topics.join(', ')} /></label>
      <label>Problem metadata notes<textarea name="notes" maxLength={10000} rows={3} defaultValue={problem?.notes ?? ''} /></label>
      {validation && <Notice>{validation}</Notice>}{error}
      <div className="dialog-actions"><button type="button" className="button secondary" onClick={close}>Cancel</button>
        <button className="button primary" disabled={busy}>{busy ? 'Saving…' : 'Save problem'}</button></div>
    </form>
  </Modal>;
}

type Attempt = AttemptDetails & { id: string; outcome: Status; activity: string; local_date: string };

function ProblemDetails({ problem, close, error }: { problem: Problem; close: () => void; error: React.ReactNode }) {
  const { busy, revision, run, showDialog } = useTracker();
  const [notes, setNotes] = useState(problem.personal_notes ?? '');
  const load = useCallback(async () => {
    const [current, attempts] = await Promise.all([
      client().from('problem_library').select('*').eq('id', problem.id).single(),
      client().from('problem_attempts').select('*').eq('problem_id', problem.id).order('completed_at', { ascending: false }).limit(20),
    ]);
    if (current.error || attempts.error) throw new Error(current.error?.message || attempts.error?.message);
    return { current: current.data as Problem, attempts: attempts.data as Attempt[] };
  // Load saved records again when a mutation finishes.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [problem.id, revision]);
  const data = useRemote(load);
  const current = data.data?.current ?? problem;

  function archive() {
    void run(() => rpc('set_problem_archive', { p_problem: current.id, p_archived: !current.archived }), current.archived ? 'Problem restored.' : 'Problem archived.');
  }

  return <Modal title={current.title} onClose={close}>
    <div className="actions detail-meta"><DifficultyBadge difficulty={current.difficulty} />{current.platform && <span className="muted">{current.platform}</span>}{current.archived && <span className="chip">Archived</span>}</div>
    {current.topics.length > 0 && <div className="tag-list">{current.topics.map(topic => <span className="chip" key={topic}>{topic}</span>)}</div>}
    {current.notes && <p className="dialog-copy">{current.notes}</p>}
    <div className="actions wrap">
      <OpenProblem url={current.url} />
      <button className="button secondary" onClick={() => showDialog({ kind: 'problem', problem: current })}><FilePenLine size={15} /> Edit metadata</button>
      <button className="button secondary" onClick={() => showDialog({ kind: 'revisit', problem: current })}><RotateCcw size={15} />
        {current.revisit_date ? 'Manage revisit' : 'Mark for revisit'}</button>
    </div>
    <div className="form-grid detail-block">
      <label>Global status<select value={current.status} disabled={busy} onChange={event => {
        const next = event.target.value;
        void run(() => rpc('record_activity', { p_problem: current.id, p_status: next }), 'Global status updated.');
      }}><option value="unsolved">Unsolved</option><option value="attempted">Attempted</option><option value="solved">Solved</option></select></label>
      <div className="field-button"><button className="button secondary" onClick={() => showDialog({ kind: 'attempt', problem: current })}><Clock3 size={15} /> Log a solve</button></div>
    </div>
    <form className="form-stack detail-block" onSubmit={event => {
      event.preventDefault();
      void run(() => rpc('save_personal_notes', { p_problem: current.id, p_notes: notes }), 'Personal notes saved.');
    }}>
      <label>Personal solution notes<textarea rows={3} value={notes} maxLength={10000} onChange={event => setNotes(event.target.value)} /></label>
      <div><button className="button secondary" disabled={busy}>Save notes</button></div>
    </form>
    <div className="detail-block">
      <h3>Recent attempts</h3>
      {data.loading && !data.data && <Loading />}
      {data.error && <Notice>{data.error}</Notice>}
      {data.data?.attempts.length === 0 && <p className="muted">No attempts recorded yet.</p>}
      {data.data?.attempts.map(attempt => <details className="attempt-entry" key={attempt.id}>
        <summary>{formatDate(attempt.local_date)} · {attempt.outcome === 'solved' ? 'Solved' : 'Attempted'} · {attempt.activity}
          {attempt.minutes && ' · ' + attempt.minutes + ' min'}</summary>
        <div className="muted">
          {attempt.attempt_count != null && <p>Attempts recorded: {attempt.attempt_count}</p>}
          {attempt.independent != null && <p>Independent solve: {attempt.independent ? 'Yes' : 'No'}</p>}
          {attempt.hints != null && <p>Used hints: {attempt.hints ? 'Yes' : 'No'}</p>}
          {attempt.editorial != null && <p>Read editorial: {attempt.editorial ? 'Yes' : 'No'}</p>}
          {attempt.approach && <p>Approach: {attempt.approach}</p>}
          {attempt.observations && <p>Observations: {attempt.observations}</p>}
          {attempt.mistakes && <p>Mistakes: {attempt.mistakes}</p>}
          {attempt.takeaway && <p>Takeaway: {attempt.takeaway}</p>}
        </div>
      </details>)}
    </div>
    {error}
    <div className="dialog-actions">
      <button className="button secondary" disabled={busy} onClick={archive}><Archive size={15} />{current.archived ? 'Restore' : 'Archive'}</button>
      {current.workbook_slot == null && <button className="button danger-outline" onClick={() => showDialog({ kind: 'confirm', title: 'Delete this problem?',
        text: 'Remove “' + current.title + '” from your library. Problems with practice history or notes can be archived.',
        label: 'Delete problem', dangerous: true, action: () => rpc('delete_problem', { p_problem: current.id }), success: 'Problem deleted.',
      })}><Trash2 size={15} /> Delete</button>}
    </div>
  </Modal>;
}

function SolveDetails({ request, close, error }: { request: Extract<DialogRequest, { kind: 'attempt' }>; close: () => void; error: React.ReactNode }) {
  const { busy, run } = useTracker();
  const { problem, session, task } = request;
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const details: AttemptDetails = {
      minutes: optionalText(form, 'minutes') ? Number(form.get('minutes')) : undefined,
      attempt_count: optionalText(form, 'attempt_count') ? Number(form.get('attempt_count')) : undefined,
      independent: optionalBoolean(form, 'independent'), hints: optionalBoolean(form, 'hints'), editorial: optionalBoolean(form, 'editorial'),
      approach: optionalText(form, 'approach'), observations: optionalText(form, 'observations'),
      mistakes: optionalText(form, 'mistakes'), takeaway: optionalText(form, 'takeaway'),
    };
    const ok = await run(() => rpc('record_activity', { p_problem: problem.id, p_status: 'solved',
      p_session: session ?? null, p_task: task ?? null, p_details: details }), 'Solve recorded.');
    if (ok) close();
  }
  return <Modal title="Log a solve" onClose={close}>
    <p className="dialog-copy">{problem.title}. All details are optional.</p>
    <form className="form-stack" onSubmit={submit}>
      <div className="form-grid">
        <label>Time spent (minutes)<input name="minutes" type="number" min={1} max={1440} /></label>
        <label>Number of attempts<input name="attempt_count" type="number" min={1} max={1000} /></label>
        <BooleanField name="independent" label="Solved independently" />
        <BooleanField name="hints" label="Used hints" /><BooleanField name="editorial" label="Read the editorial" />
      </div>
      <label>Solution approach<textarea name="approach" rows={2} maxLength={10000} /></label>
      <label>Important observations<textarea name="observations" rows={2} maxLength={10000} /></label>
      <label>Mistakes<textarea name="mistakes" rows={2} maxLength={10000} /></label>
      <label>Personal takeaway<textarea name="takeaway" rows={2} maxLength={10000} /></label>
      {error}
      <div className="dialog-actions"><button className="button secondary" type="button" onClick={close}>Cancel</button>
        <button className="button primary" disabled={busy}><Check size={16} /> {busy ? 'Saving…' : 'Mark solved'}</button></div>
    </form>
  </Modal>;
}

function RevisitEditor({ problem, complete, close, error }: { problem: Problem; complete?: boolean; close: () => void; error: React.ReactNode }) {
  const { account, busy, run } = useTracker();
  const [interval, setIntervalValue] = useState(complete ? '' : '7');
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const date = interval === 'custom' ? optionalText(form, 'custom') : interval ? addDays(account.date, Number(interval)) : null;
    const ok = await run(() => complete ? rpc('complete_revisit', { p_problem: problem.id, p_scheduled: problem.revisit_date,
      p_next: date, p_details: { independent: optionalBoolean(form, 'independent'), remembered: optionalBoolean(form, 'remembered'),
        forgotten: optionalText(form, 'forgotten'), observations: optionalText(form, 'observations') },
    }) : rpc('schedule_revisit', { p_problem: problem.id, p_date: date }), complete ? 'Revisit recorded.' : 'Revisit scheduled.');
    if (ok) close();
  }
  return <Modal title={complete ? 'Complete revisit' : 'Schedule revisit'} onClose={close}>
    <p className="dialog-copy">{problem.title}{problem.revisit_date ? ' · Scheduled for ' + formatDate(problem.revisit_date) : ''}</p>
    <form className="form-stack" onSubmit={save}>
      {complete && <>
        <div className="form-grid"><BooleanField name="independent" label="Solved independently" /><BooleanField name="remembered" label="Remembered the approach" /></div>
        <label>What had you forgotten?<textarea name="forgotten" maxLength={10000} rows={2} /></label>
        <label>New observations<textarea name="observations" maxLength={10000} rows={2} /></label>
      </>}
      <label>{complete ? 'Schedule another revisit' : 'Revisit in'}<select value={interval} onChange={event => setIntervalValue(event.target.value)}>
        {complete && <option value="">No follow-up</option>}
        {[1, 3, 7, 14, 30].map(days => <option key={days} value={days}>{days} {days === 1 ? 'day' : 'days'}</option>)}
        <option value="custom">Pick a date</option>
      </select></label>
      {interval === 'custom' && <label>Revisit date<input type="date" required name="custom" min={complete ? addDays(account.date, 1) : account.date} /></label>}
      {error}
      <div className="dialog-actions">
        {!complete && problem.revisit_date && <button className="button secondary" type="button" disabled={busy}
          onClick={() => void run(() => rpc('schedule_revisit', { p_problem: problem.id, p_date: null }), 'Revisit removed.').then(ok => { if (ok) close(); })}>Remove revisit</button>}
        <button className="button primary" disabled={busy}>{busy ? 'Saving…' : complete ? 'Complete revisit' : 'Save schedule'}</button>
      </div>
    </form>
  </Modal>;
}
