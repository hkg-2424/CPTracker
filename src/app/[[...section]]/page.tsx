import { notFound } from 'next/navigation';
import { pageNames, type PageName } from '@/lib/types';

export function generateStaticParams() {
  return [{ section: [] }, ...pageNames.map(section => ({ section: [section] }))];
}

export default async function Page({ params }: { params: Promise<{ section?: string[] }> }) {
  const { section } = await params;
  if (section?.length && (section.length !== 1 || !pageNames.includes(section[0] as PageName))) notFound();
  return null;
}
