export type WorkspaceSection = 'notes' | 'resume' | 'editor' | 'history';
export type WorkspaceSubTab = 'chat' | 'study';

export function sectionPath(section: WorkspaceSection, subTab: WorkspaceSubTab = 'chat'): string {
  if (section === 'notes') {
    return subTab === 'study' ? '/notes?tab=study' : '/notes';
  }
  return `/${section}`;
}

export function parseWorkspaceLocation(pathname: string, search = ''): {
  section: WorkspaceSection;
  subTab: WorkspaceSubTab;
} {
  const clean = pathname.replace(/\/+$/, '') || '/';
  if (clean === '/resume') return { section: 'resume', subTab: 'chat' };
  if (clean === '/editor') return { section: 'editor', subTab: 'chat' };
  if (clean === '/history') return { section: 'history', subTab: 'chat' };
  const params = new URLSearchParams(search);
  return {
    section: 'notes',
    subTab: params.get('tab') === 'study' ? 'study' : 'chat',
  };
}
