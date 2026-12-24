import type { Difficulty, Status } from './types';

interface QuestionState {
  key: string;
  status: Status;
  is_final: boolean;
}

export type TopicQuestion = QuestionState & (
  | { locked: true }
  | { locked: false; title: string; url: string; platform: string; source: string; difficulty: Difficulty }
);

export interface TopicSection {
  position: number;
  title: string;
  goal: string;
  questions: TopicQuestion[];
}

export interface TopicTrackSummary {
  slug: string;
  title: string;
  total: number;
  solved: number;
}

export interface TopicTrack extends TopicTrackSummary {
  description: string;
  sections: TopicSection[];
}
