export const difficulties = ['Easy', 'Medium', 'Hard'] as const;
export type Difficulty = typeof difficulties[number];
export type Status = 'unsolved' | 'attempted' | 'solved';
export type TaskStatus = 'pending' | 'attempted' | 'solved' | 'deferred';
export type Theme = 'dark' | 'light';

export interface ProblemInput {
  title: string;
  url: string;
  canonical_url: string;
  difficulty: Difficulty;
  platform?: string | null;
  external_id?: string | null;
  topics: string[];
  source?: string | null;
  notes?: string | null;
  archived?: boolean;
}

export interface Problem extends ProblemInput {
  id: string;
  workbook_slot?: number | null;
  archived: boolean;
  manual_metadata: boolean;
  created_at: string;
  status: Status;
  personal_notes: string | null;
  first_solved_at: string | null;
  last_solved_at: string | null;
  last_attempt_at: string | null;
  revisit_date: string | null;
  assigned: boolean;
  reasons?: string[];
  assigned_date?: string | null;
}

export interface Session {
  id: string;
  local_date: string;
  timezone: string;
  hard_replaced: boolean;
  reflection: string | null;
  completed_at: string | null;
  required: number;
  solved: number;
  extra_solved: number;
}

export interface Task {
  id: string;
  slot: number;
  status: TaskStatus;
  snapshot: Pick<Problem, 'id' | 'title' | 'url' | 'platform' | 'difficulty' | 'external_id' | 'topics'>;
  problem: Problem;
  replaces_task_id: string | null;
  assigned_at: string;
  deferred_at: string | null;
}

export interface Extra {
  id: string;
  status: Exclude<TaskStatus, 'deferred'>;
  problem: Problem;
  snapshot: Task['snapshot'];
}

export interface SessionDetail {
  session: Session;
  tasks: Task[];
  extras: Extra[];
  minutes: number;
  backlog_count: number;
  due_count: number;
  available: Partial<Record<Difficulty, number>>;
}

export interface Context {
  date: string;
  timezone: string;
  theme: Theme;
  streak: { current: number; longest: number };
}

export interface AttemptDetails {
  minutes?: number;
  attempt_count?: number;
  independent?: boolean;
  hints?: boolean;
  editorial?: boolean;
  approach?: string;
  observations?: string;
  mistakes?: string;
  takeaway?: string;
}

export interface Review {
  id: string;
  problem_id: string;
  scheduled_date: string;
  local_date: string;
  independent: boolean | null;
  remembered: boolean | null;
  forgotten: string | null;
  observations: string | null;
  next_date: string | null;
  problem_title: string;
}

export interface Statistics {
  counts: { library: number; first_solves: number; attempted: number; unsolved: number; due: number };
  deferred: number;
  reviews: number;
  complete: number;
  incomplete: number;
  streak: Context['streak'];
  difficulty: Record<Difficulty, number>;
  periods: { today: number; week: number; last_week: number; month: number };
  weekly: { quotas: number; previous_quotas: number; reviews: number; unfinished: number; difficulty: Record<Difficulty, number> };
  topics: { name: string; solved: number; attempted: number; easy: number; medium: number; hard: number; this_week: number }[];
  activity: { date: string; solved: number }[];
  week_start: string;
  month_start: string;
  quality: { average_minutes: number | null; independent: number | null; editorial: number | null };
}

export const pageNames = ['today', 'topic-practice', 'library', 'backlog', 'revisit', 'history', 'statistics', 'import', 'settings'] as const;
export type PageName = typeof pageNames[number];
