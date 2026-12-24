import { headers } from 'next/headers';
import { authConfigured, getUser } from '@/lib/auth';
import { Login } from './login';
import { Workspace } from './workspace';

export default async function Page() {
  const requestHeaders = await headers();
  const configured = authConfigured();
  const user = configured ? await getUser(requestHeaders) : undefined;
  return user ? <Workspace name={user.name} email={user.email} /> : <Login configured={configured} />;
}
