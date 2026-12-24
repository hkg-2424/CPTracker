'use client';

import type { Session } from '@supabase/supabase-js';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import {
  ArrowDownToLine, BarChart3, BookOpen, CalendarDays, ChevronRight, CodeXml, Layers3, LayoutDashboard, LibraryBig,
  LogOut, Menu, Moon, RotateCcw, Settings2, Sun, X,
} from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { db, errorMessage, getContext, rpc } from '@/lib/api';
import { localDate } from '@/lib/dates';
import { pageNames, type Context, type PageName } from '@/lib/types';
import { Auth } from './auth';
import { Dialogs } from './problem-dialogs';
import { Today } from './today';
import { TopicPractice } from './topic-practice';
import { Catalog } from './catalog';
import { History, StatisticsPage } from './reports';
import { ImportPage, Settings } from './data-pages';
import { TrackerProvider, type DialogRequest } from './state';
import { Loading, Notice } from './ui';

const navigation = [
  { id: 'today', label: 'Today', icon: LayoutDashboard },
  { id: 'topic-practice', label: 'Topic Practice', icon: BookOpen },
  { id: 'library', label: 'Problem Library', icon: LibraryBig },
  { id: 'backlog', label: 'Backlog', icon: Layers3 },
  { id: 'revisit', label: 'Revisit', icon: RotateCcw },
  { id: 'history', label: 'History', icon: CalendarDays },
  { id: 'statistics', label: 'Statistics', icon: BarChart3 },
  { id: 'import', label: 'Import Problems', icon: ArrowDownToLine },
  { id: 'settings', label: 'Settings', icon: Settings2 },
] as const;

export function TrackerApp() {
  const [session, setSession] = useState<Session | null | undefined>(db ? undefined : null);
  const [recovery, setRecovery] = useState(false);
  useEffect(() => {
    const subscription = db?.auth.onAuthStateChange((event, next) => {
      if (event === 'PASSWORD_RECOVERY') setRecovery(true);
      if (event === 'SIGNED_OUT') setRecovery(false);
      setSession(next);
    });
    return () => subscription?.data.subscription.unsubscribe();
  }, []);
  if (session === undefined) return <main className="auth-page"><Loading text="Opening Practice Log…" /></main>;
  if (!session || recovery) return <Auth configured={Boolean(db)} recovery={recovery} onRecovered={() => setRecovery(false)} />;
  return <Workspace key={session.user.id} session={session} />;
}

function Workspace({ session }: { session: Session }) {
  const pathname = usePathname();
  const requested = pathname.slice(1) as PageName;
  const page = pageNames.includes(requested) ? requested : 'today';
  const [account, setAccount] = useState<Context>();
  const [status, setStatus] = useState<{ text: string; kind: 'error' | 'success' }>();
  const [initialError, setInitialError] = useState('');
  const [revision, setRevision] = useState(0);
  const [dialog, setDialog] = useState<DialogRequest>();
  const [busy, setBusy] = useState(false);
  const [menu, setMenu] = useState(false);
  const pending = useRef(false);
  const serial = useRef(0);
  const statusTimer = useRef<ReturnType<typeof setTimeout>>(undefined);

  const report = useCallback((text: string, kind: 'error' | 'success') => {
    clearTimeout(statusTimer.current);
    if (text) {
      setStatus({ text, kind });
      if (kind === 'success') statusTimer.current = setTimeout(() => setStatus(undefined), 4500);
    } else {
      setStatus(undefined);
    }
  }, []);

  const reload = useCallback(async () => {
    const request = ++serial.current;
    try {
      await rpc('open_today');
      const context = await getContext();
      if (request === serial.current) {
        setAccount(context);
        setInitialError('');
        setRevision(count => count + 1);
      }
    } catch (error) {
      if (request === serial.current) setInitialError(errorMessage(error));
    }
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => void reload(), 0);
    return () => { clearTimeout(timer); };
  }, [reload]);

  useEffect(() => {
    const timer = statusTimer;
    return () => { clearTimeout(timer.current); };
  }, []);

  useEffect(() => {
    const onFocus = () => { if (!pending.current) void reload(); };
    const timer = setInterval(() => {
      if (account && !pending.current && localDate(account.timezone) !== account.date) void reload();
    }, 30000);
    window.addEventListener('focus', onFocus);
    return () => { clearInterval(timer); window.removeEventListener('focus', onFocus); };
  }, [account, reload]);

  const run = useCallback(async (action: () => Promise<unknown>, success: string, refresh = true) => {
    if (pending.current) return false;
    pending.current = true;
    setBusy(true);
    report('', 'success');
    try {
      await action();
      if (refresh) await reload();
      if (success) report(success, 'success');
      return true;
    } catch (error) {
      report(errorMessage(error), 'error');
      if (refresh) await reload();
      return false;
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }, [reload, report]);

  const selected = navigation.find(item => item.id === page)!;
  const theme = account?.theme ?? 'dark';
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    return () => { delete document.documentElement.dataset.theme; };
  }, [theme]);
  const email = session.user.email ?? 'Your account';
  const themeIcon = theme === 'dark' ? <Sun size={17} /> : <Moon size={17} />;
  return <div className="shell">
    <a className="skip-link" href="#main">Skip to content</a>
    {menu && <button className="nav-scrim" onClick={() => setMenu(false)} aria-label="Close navigation" />}
    <aside className={'sidebar ' + (menu ? 'visible' : '')} id="sidebar">
      <Link className="brand" href="/" onClick={() => setMenu(false)}>
        <span className="brand-icon"><CodeXml size={25} /></span>
        <span>Practice Log<small>Competitive programming</small></span>
      </Link>
      <nav aria-label="Main navigation">
        <div className="nav-label">Practice</div>
        {navigation.slice(0, 7).map(({ id, label, icon: Icon }) =>
          <Link key={id} href={id === 'today' ? '/' : '/' + id} className={page === id ? 'selected' : ''}
            aria-current={page === id ? 'page' : undefined} onClick={() => setMenu(false)}><Icon size={18} />{label}</Link>)}
        <div className="nav-label tools-label">Workspace</div>
        {navigation.slice(7).map(({ id, label, icon: Icon }) =>
          <Link key={id} href={'/' + id} className={page === id ? 'selected' : ''}
            aria-current={page === id ? 'page' : undefined} onClick={() => setMenu(false)}><Icon size={18} />{label}</Link>)}
      </nav>
      <div className="sidebar-account">
        <span className="avatar" aria-hidden="true">{email.slice(0, 1).toUpperCase()}</span>
        <div><strong>Personal workspace</strong><small title={email}>{email}</small></div>
        <button className="button icon-button" title="Sign out" aria-label="Sign out" disabled={busy} onClick={() => void run(async () => {
          const result = await db!.auth.signOut();
          if (result.error) throw result.error;
        }, '', false)}><LogOut size={16} /></button>
      </div>
    </aside>
    <div className="workspace">
      <header className="topbar">
        <div className="breadcrumb">
          <button className="button icon-button mobile-menu" aria-label={menu ? 'Close navigation' : 'Open navigation'} aria-expanded={menu} aria-controls="sidebar" onClick={() => setMenu(!menu)}>{menu ? <X size={21} /> : <Menu size={21} />}</button>
          <span>Workspace</span><ChevronRight size={14} /><strong>{selected.label}</strong>
        </div>
        <button className="button icon-button" title={theme === 'dark' ? 'Use light theme' : 'Use dark theme'} aria-label={theme === 'dark' ? 'Use light theme' : 'Use dark theme'}
          disabled={!account || busy} onClick={() => account && void run(() => rpc('save_tracker_settings', {
            p_timezone: account.timezone, p_theme: theme === 'dark' ? 'light' : 'dark',
          }), 'Theme updated.')}>{themeIcon}</button>
      </header>
      <main id="main" className="main-content" tabIndex={-1}>
        {initialError && <Notice>{initialError} <button className="text-button" onClick={() => void reload()}>Retry</button></Notice>}
        {!account && !initialError && <Loading text="Loading your workspace…" />}
        {account && <TrackerProvider value={{ account, revision, busy, run, showDialog: request => { report('', 'success'); setDialog(request); } }}>
          {page === 'today' && <Today />}
          {page === 'topic-practice' && <TopicPractice />}
          {(page === 'library' || page === 'backlog' || page === 'revisit') && <Catalog key={page} mode={page} />}
          {page === 'history' && <History />}
          {page === 'statistics' && <StatisticsPage />}
          {page === 'import' && <ImportPage />}
          {page === 'settings' && <Settings />}
          {dialog && <Dialogs request={dialog} close={() => setDialog(undefined)} status={status?.kind === 'error' ? status.text : undefined} />}
        </TrackerProvider>}
      </main>
    </div>
    {status && !dialog && <div className="toast"><Notice kind={status.kind}>{status.text}
      <button className="button icon-button" aria-label="Dismiss message" onClick={() => setStatus(undefined)}><X size={15} /></button>
    </Notice></div>}
  </div>;
}
