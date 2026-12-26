import { headers } from 'next/headers';
import { authConfigured, getUser } from '@/lib/auth';
import type { WorkspaceSection, WorkspaceSubTab } from '@/lib/routes';
import { Login } from '../login';
import { Workspace } from '../workspace';

export async function renderWorkspacePage(
  initialSection: WorkspaceSection,
  initialSubTab: WorkspaceSubTab = 'chat',
) {
  const requestHeaders = await headers();
  const configured = authConfigured();
  const user = configured ? await getUser(requestHeaders) : undefined;
  return user ? (
    <Workspace
      name={user.name}
      email={user.email}
      initialSection={initialSection}
      initialSubTab={initialSubTab}
    />
  ) : (
    <Login configured={configured} />
  );
}
