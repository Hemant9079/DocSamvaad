import { renderWorkspacePage } from '../components/workspace-page';

export default async function NotesPage({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string | string[] }>;
}) {
  const { tab } = await searchParams;
  return renderWorkspacePage('notes', tab === 'study' ? 'study' : 'chat');
}
