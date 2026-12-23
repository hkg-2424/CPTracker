'use client';

import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import type { Context, Problem } from '@/lib/types';
import { errorMessage } from '@/lib/api';

export type DialogRequest =
  | { kind: 'problem'; problem?: Problem }
  | { kind: 'details'; problem: Problem }
  | { kind: 'attempt'; problem: Problem; session?: string; task?: string }
  | { kind: 'revisit'; problem: Problem; complete?: boolean }
  | { kind: 'confirm'; title: string; text: string; label: string; dangerous?: boolean; action: () => Promise<unknown>; success: string };

export interface TrackerState {
  account: Context;
  revision: number;
  busy: boolean;
  run: (action: () => Promise<unknown>, success: string, refresh?: boolean) => Promise<boolean>;
  showDialog: (request: DialogRequest) => void;
}

const State = createContext<TrackerState | null>(null);
export const TrackerProvider = ({ value, children }: { value: TrackerState; children: ReactNode }) => <State.Provider value={value}>{children}</State.Provider>;

export function useTracker() {
  const value = useContext(State);
  if (!value) throw new Error('Tracker state is unavailable.');
  return value;
}

export function useRemote<T>(load: () => Promise<T>) {
  const [state, setState] = useState<{ data?: T; error?: string; loaded?: () => Promise<T> }>({});
  useEffect(() => {
    let current = true;
    void load().then(data => {
      if (current) setState({ data, loaded: load });
    }, error => {
      if (current) setState(previous => ({ data: previous.data, error: errorMessage(error), loaded: load }));
    });
    return () => { current = false; };
  }, [load]);
  return { ...state, loading: state.loaded !== load };
}
