import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'DocSamvaad',
  description: 'A student workspace for notes, college information, and resumes.',
};

export default function Layout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="en"><body suppressHydrationWarning>{children}</body></html>;
}
