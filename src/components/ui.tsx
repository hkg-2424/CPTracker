'use client';

import { AlertCircle, ArrowUpRight, CircleCheck, LoaderCircle, X } from 'lucide-react';
import { useEffect, useId, useRef, type ReactNode } from 'react';
import { safeUrl } from '@/lib/problems';
import type { Difficulty } from '@/lib/types';

export function DifficultyBadge({ difficulty }: { difficulty: Difficulty }) {
  return <span className={'difficulty ' + difficulty.toLowerCase()}><span />{difficulty}</span>;
}

export function OpenProblem({ url, compact = false }: { url: string; compact?: boolean }) {
  const valid = safeUrl(url);
  if (!valid) return null;
  return <a className={compact ? 'button icon-button' : 'button secondary'} href={valid.href}
    target="_blank" rel="noopener noreferrer" aria-label="Open problem in a new tab" title="Open problem">
    {!compact && 'Open Problem'}<ArrowUpRight size={16} />
  </a>;
}

export function Notice({ children, kind = 'error' }: { children: ReactNode; kind?: 'error' | 'success' | 'info' }) {
  const Icon = kind === 'success' ? CircleCheck : AlertCircle;
  return <div className={'notice ' + kind} role={kind === 'error' ? 'alert' : 'status'}><Icon size={18} /> <div>{children}</div></div>;
}

export function Loading({ text = 'Loading…' }: { text?: string }) {
  return <div className="loading" role="status"><LoaderCircle size={19} className="spin" /> {text}</div>;
}

export function Empty({ title, children, icon }: { title: string; children?: ReactNode; icon?: ReactNode }) {
  return <div className="empty">{icon && <div className="empty-icon">{icon}</div>}<strong>{title}</strong>{children && <p>{children}</p>}</div>;
}

export function PageHeader({ title, description, children }: { title: string; description?: string; children?: ReactNode }) {
  return <header className="page-header">
    <div><h1>{title}</h1>{description && <p>{description}</p>}</div>
    {children && <div className="actions">{children}</div>}
  </header>;
}

export function Modal({ title, children, onClose }: { title: string; children: ReactNode; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const id = useId();
  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => { element?.close(); };
  }, []);
  return <dialog ref={dialog} aria-labelledby={id} onCancel={event => { event.preventDefault(); onClose(); }}>
    <div className="modal-header"><h2 id={id}>{title}</h2>
      <button className="button icon-button" aria-label="Close dialog" onClick={onClose}><X size={19} /></button>
    </div>
    {children}
  </dialog>;
}

export function Pagination({ page, total, setPage }: { page: number; total: number; setPage: (page: number) => void }) {
  if (total <= 20 && page === 0) return null;
  return <nav className="pagination" aria-label="Result pages">
    <span>{total ? page * 20 + 1 : 0}–{Math.min((page + 1) * 20, total)} of {total}</span>
    <div className="actions">
      <button className="button secondary" disabled={page === 0} onClick={() => setPage(page - 1)}>Previous</button>
      <button className="button secondary" disabled={(page + 1) * 20 >= total} onClick={() => setPage(page + 1)}>Next</button>
    </div>
  </nav>;
}

export function BooleanField({ name, label }: { name: string; label: string }) {
  return <label>{label}<select name={name} defaultValue="">
    <option value="">Unrecorded</option><option value="true">Yes</option><option value="false">No</option>
  </select></label>;
}

export function optionalBoolean(form: FormData, field: string) {
  const value = form.get(field);
  return value === 'true' ? true : value === 'false' ? false : undefined;
}

export function optionalText(form: FormData, field: string) {
  return String(form.get(field) ?? '').trim() || undefined;
}
