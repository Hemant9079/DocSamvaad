import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'DocSamvaad',
  description: 'Study PDFs with flashcards and quizzes, match your resume to job descriptions, and edit and export your CV with DocSamvaad.',
};

export default function Layout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="en"><body suppressHydrationWarning>{children}</body></html>;
}
