import type { Metadata } from 'next';
import './globals.css';
import { TrackerApp } from '@/components/app';

export const metadata: Metadata = {
  title: 'Practice Log · Competitive Programming Tracker',
  description: 'Plan daily competitive programming practice and keep a record of what you learn.',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return <html lang="en"><body><TrackerApp />{children}</body></html>;
}
