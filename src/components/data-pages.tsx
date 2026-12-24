'use client';

import { ArrowDownToLine, FileSpreadsheet, FileUp, Plus, UploadCloud } from 'lucide-react';
import Link from 'next/link';
import { useMemo, useRef, useState } from 'react';
import { allMetadata, download, errorMessage, rpc } from '@/lib/api';
import { previewSpreadsheet, problemCsv, readSpreadsheet } from '@/lib/spreadsheet';
import { useTracker } from './state';
import { SharedWorkbook } from './shared-workbook';
import { DifficultyBadge, Empty, Loading, Notice, PageHeader, Pagination } from './ui';

type Result = { added: number; updated: number; skipped: number; rejected: { row: string; message: string }[] };
type Sheets = Awaited<ReturnType<typeof readSpreadsheet>>;
type Identity = Awaited<ReturnType<typeof allMetadata>>;

export function ImportPage() {
  const { busy, run, showDialog } = useTracker();
  const [sheets, setSheets] = useState<Sheets>([]);
  const [selected, setSelected] = useState<string[]>([]);
  const [identities, setIdentities] = useState<Identity>([]);
  const [fileName, setFileName] = useState('');
  const [reading, setReading] = useState(false);
  const [over, setOver] = useState(false);
  const [error, setError] = useState('');
  const [ratings, setRatings] = useState(true);
  const [policy, setPolicy] = useState('merge');
  const [filter, setFilter] = useState('all');
  const [page, setPage] = useState(0);
  const [result, setResult] = useState<Result>();
  const [processed, setProcessed] = useState(0);
  const input = useRef<HTMLInputElement>(null);

  const preview = useMemo(() => previewSpreadsheet(sheets.filter(sheet => selected.includes(sheet.name)), identities, ratings), [sheets, selected, identities, ratings]);
  const rows = preview.rows;
  const duplicates = rows.filter(row => row.duplicate);
  const invalid = rows.filter(row => row.issue);
  const eligible = rows.filter(row => row.problem && row.duplicate !== 'file' && row.duplicate !== 'shared');
  const missing = rows.filter(row => row.missing);
  const displayed = filter === 'duplicates' ? duplicates : filter === 'invalid' ? invalid : filter === 'missing' ? missing : rows;
  const parseBlocked = sheets.some(sheet => selected.includes(sheet.name) && sheet.parseIssues?.length);

  async function choose(file?: File) {
    if (!file || reading || busy) return;
    setReading(true);
    setError('');
    setOver(false);
    setResult(undefined);
    setProcessed(0);
    setSheets([]);
    setPage(0);
    setFileName(file.name);
    try {
      const [parsed, existing] = await Promise.all([readSpreadsheet(file), allMetadata()]);
      setSheets(parsed);
      setSelected(parsed.map(sheet => sheet.name));
      setIdentities(existing);
    } catch (error) {
      setError(errorMessage(error));
    } finally {
      setReading(false);
      if (input.current) input.current.value = '';
    }
  }

  async function performImport() {
    if (parseBlocked || !eligible.length) return;
    const summary: Result = { added: 0, updated: 0, skipped: rows.filter(row => row.duplicate === 'file' || row.duplicate === 'shared').length, rejected: [] };
    setProcessed(0);
    setResult(undefined);
    const passed = await run(async () => {
      for (let offset = 0; offset < eligible.length; offset += 250) {
        const batch = eligible.slice(offset, offset + 250).map(row => ({ ...row.problem!, row: row.row }));
        const response = await rpc<Result>('import_problems', { p_rows: batch, p_policy: policy });
        summary.added += response.added;
        summary.updated += response.updated;
        summary.skipped += response.skipped;
        summary.rejected.push(...response.rejected);
        setProcessed(offset + batch.length);
        setResult({ ...summary, rejected: [...summary.rejected] });
      }
    }, '');
    if (passed) {
      try {
        setIdentities(await allMetadata());
      } catch (error) {
        setError(errorMessage(error));
      }
    }
  }

  return <>
    <PageHeader title="Import Problems" description="Add problems from your master spreadsheet.">
      <a className="button secondary" href="/problem-template.csv" download><ArrowDownToLine size={17} /> Download template</a>
      <button className="button secondary" onClick={() => showDialog({ kind: 'problem' })}><Plus size={17} /> Add manually</button>
    </PageHeader>
    {!fileName && <SharedWorkbook />}
    <section className="panel data-panel">
      <div className={'drop-zone ' + (over ? 'drag-over' : '')}
        onDragOver={event => { event.preventDefault(); if (!busy && !reading) setOver(true); }}
        onDragLeave={() => setOver(false)}
        onDrop={event => { event.preventDefault(); setOver(false); void choose(event.dataTransfer.files[0]); }}>
        <span className="drop-icon">{fileName ? <FileSpreadsheet size={27} /> : <UploadCloud size={28} />}</span>
        <h2>{fileName || 'Drop your spreadsheet here'}</h2><p>CSV or XLSX · up to 10 MB</p>
        <input ref={input} type="file" accept=".csv,.xlsx" aria-label="Spreadsheet file" hidden onChange={event => void choose(event.target.files?.[0])} />
        <button className="button primary" disabled={busy || reading} onClick={() => input.current?.click()}><FileUp size={17} /> {fileName ? 'Choose another file' : 'Choose file'}</button>
      </div>
      {reading && <Loading text="Reading the spreadsheet and checking your library…" />}
      {error && <Notice>{error}</Notice>}
      {sheets.length > 0 && <div className="import-options">
        {sheets.length > 1 && <details>
          <summary>Worksheets ({selected.length}/{sheets.length} selected)</summary>
          <div className="worksheet-list">{sheets.map(sheet => <label key={sheet.name} className="checkbox">
            <input type="checkbox" disabled={busy} checked={selected.includes(sheet.name)} onChange={event => {
              setPage(0);
              setSelected(current => event.target.checked ? [...current, sheet.name] : current.filter(name => name !== sheet.name));
            }} /> {sheet.name}
          </label>)}</div>
        </details>}
        <label className="checkbox"><input type="checkbox" checked={ratings} disabled={busy} onChange={event => { setPage(0); setRatings(event.target.checked); }} />
          Map numeric Codeforces, AtCoder, and CodeChef ratings to difficulty</label>
        <p className="muted">Codeforces uses Easy up to 1200 and Medium up to 1800. AtCoder uses Easy below 800 and Medium below 1600.
          CodeChef uses Easy below 1200 and Medium below 1800. Higher recognized ratings count as Hard.</p>
        {!!preview.warnings.length && <details><summary>{preview.warnings.length} worksheet {preview.warnings.length === 1 ? 'message' : 'messages'}</summary>
          <ul className="muted">{preview.warnings.map((warning, index) => <li key={index}>{warning}</li>)}</ul></details>}
      </div>}
    </section>
    {sheets.length > 0 && <section className="panel data-panel">
      <div className="report-heading"><div><h2>Import preview</h2><p>Review what will be added, updated, or skipped.</p></div></div>
      <div className="preview-counts">
        {[['Total rows', rows.length], ['Valid', rows.length - invalid.length], ['Duplicates', duplicates.length], ['Invalid', invalid.length], ['Missing required fields', missing.length]].map(([label, value]) =>
          <div key={label}><strong>{value}</strong><span>{label}</span></div>)}
      </div>
      <div className="form-grid detail-block">
        <label>Show rows<select value={filter} onChange={event => { setPage(0); setFilter(event.target.value); }}>
          <option value="all">All rows</option><option value="duplicates">Duplicates</option><option value="invalid">Invalid rows</option><option value="missing">Missing required fields</option>
        </select></label>
        <label>Existing metadata<select value={policy} disabled={busy} onChange={event => setPolicy(event.target.value)}>
          <option value="merge">Update imported metadata</option><option value="add_only">Add new problems only</option>
        </select></label>
      </div>
      <p className="muted">Reimports preserve progress, personal notes, and revisit dates. Manually edited metadata takes precedence.</p>
      {!displayed.length ? <Empty title="No rows in this view" /> : <div className="table-scroll"><table>
        <thead><tr><th>Row</th><th>Problem</th><th>Difficulty</th><th>Result</th></tr></thead>
        <tbody>{displayed.slice(page * 20, (page + 1) * 20).map(row => <tr key={row.row}>
          <td>{row.row}</td><td>{row.title || '—'}</td><td>{row.problem ? <DifficultyBadge difficulty={row.problem.difficulty} /> : '—'}</td>
          <td className={row.issue ? 'error-text' : ''}>{row.issue || (row.duplicate === 'file' ? 'Duplicate in file' : row.duplicate === 'manual' ? 'Manual metadata kept'
            : row.duplicate === 'shared' ? 'Already in shared workbook'
            : row.duplicate === 'existing' ? policy === 'merge' ? 'Existing · update if changed' : 'Existing · skip' : 'Add')}</td>
        </tr>)}</tbody>
      </table></div>}
      <Pagination page={page} total={displayed.length} setPage={setPage} />
      {parseBlocked && <Notice>Fix the CSV parsing errors and select the file again before importing.</Notice>}
      <div className="dialog-actions"><button className="button primary" disabled={!eligible.length || busy || reading || parseBlocked} onClick={() => void performImport()}>
        {busy ? 'Importing… ' + processed + '/' + eligible.length : 'Import ' + eligible.length + ' valid ' + (eligible.length === 1 ? 'row' : 'rows')}
      </button></div>
      {result && <Notice kind="info">
        {result.added} added · {result.updated} updated · {result.skipped} skipped · {result.rejected.length + invalid.length} rejected
        {busy && ' · ' + processed + ' processed'}
        {result.rejected.length > 0 && <ul>{result.rejected.map(row => <li key={row.row}>{row.row} · {row.message}</li>)}</ul>}
        {!busy && <p><Link href="/">Open Today to fill available slots</Link></p>}
      </Notice>}
    </section>}
  </>;
}

export function Settings() {
  const { account, busy, run, showDialog } = useTracker();
  const [restoreError, setRestoreError] = useState('');
  const [reading, setReading] = useState(false);
  const timezones = useMemo(() => typeof Intl.supportedValuesOf === 'function' ? Intl.supportedValuesOf('timeZone') : [], []);

  async function restore(file?: File) {
    if (!file) return;
    setRestoreError('');
    setReading(true);
    try {
      if (file.size > 25 * 1024 * 1024) throw new Error('Choose a backup smaller than 25 MB.');
      const contents: unknown = JSON.parse(await file.text());
      if (!contents || typeof contents !== 'object' || !('version' in contents) || contents.version !== 1) throw new Error('Choose a version 1 Practice Log backup.');
      showDialog({ kind: 'confirm', title: 'Restore this backup?',
        text: 'Restore “' + file.name + '” into this empty account, including its settings, progress, practice sessions, notes, and revisit history.',
        label: 'Restore backup', action: () => rpc('restore_tracker_backup', { p_backup: contents }), success: 'Backup restored.',
      });
    } catch (error) {
      setRestoreError(errorMessage(error));
    } finally {
      setReading(false);
    }
  }

  return <>
    <PageHeader title="Settings" description="Manage your timezone, appearance, and data." />
    <section className="panel data-panel">
      <div className="report-heading"><div><h2>Practice preferences</h2><p>Your timezone determines when a new daily session starts.</p></div></div>
      <form className="form-stack" key={account.timezone + account.theme} onSubmit={event => {
        event.preventDefault();
        const form = new FormData(event.currentTarget);
        void run(() => rpc('save_tracker_settings', { p_timezone: String(form.get('timezone')).trim(), p_theme: form.get('theme') }), 'Settings saved.');
      }}>
        <div className="form-grid">
          <label>Timezone<input name="timezone" list="timezones" required defaultValue={account.timezone} maxLength={80} />
            <datalist id="timezones">{[...new Set(['Asia/Kolkata', 'UTC', ...timezones])].map(zone => <option key={zone} value={zone} />)}</datalist>
          </label>
          <label>Theme<select name="theme" defaultValue={account.theme}><option value="dark">Dark</option><option value="light">Light</option></select></label>
        </div>
        <div><button className="button primary" disabled={busy}>{busy ? 'Saving…' : 'Save settings'}</button></div>
      </form>
    </section>
    <section className="panel data-panel">
      <div className="report-heading"><div><h2>Export and recovery</h2><p>Download your library or keep a full copy of your tracker data.</p></div></div>
      <div className="data-action"><div><h3>Problem metadata</h3><p>Download all active and archived problems as CSV.</p></div>
        <button className="button secondary" disabled={busy} onClick={() => void run(async () => {
          download('practice-log-problems.csv', problemCsv(await allMetadata()), 'text/csv;charset=utf-8');
        }, 'CSV exported.', false)}><ArrowDownToLine size={17} /> Export CSV</button></div>
      <div className="data-action"><div><h3>Full tracker backup</h3><p>Includes daily history, topic practice progress, personal notes, attempts, and revisits.</p></div>
        <button className="button secondary" disabled={busy} onClick={() => void run(async () => {
          const data = await rpc('export_tracker_backup');
          download('practice-log-' + account.date + '.json', JSON.stringify(data, null, 2), 'application/json');
        }, 'Backup exported.', false)}><ArrowDownToLine size={17} /> Export JSON</button></div>
      <div className="data-action"><div><h3>Restore a backup</h3><p>Choose a backup in a fresh account to protect your current history.</p></div>
        <label className="button secondary"><FileUp size={17} /> {reading ? 'Reading…' : 'Choose JSON backup'}
          <input type="file" accept=".json,application/json" className="sr-only" aria-label="Choose JSON backup" disabled={busy || reading}
            onChange={event => { const file = event.target.files?.[0]; event.target.value = ''; void restore(file); }} /></label></div>
      {restoreError && <Notice>{restoreError}</Notice>}
    </section>
  </>;
}
