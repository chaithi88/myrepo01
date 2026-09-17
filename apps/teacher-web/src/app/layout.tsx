import type { Metadata } from 'next';
import { StaffProvider } from '@/components/StaffProvider';
import './globals.css';

export const metadata: Metadata = {
  title: 'RideGuard TeacherView',
  description: 'Classroom staging and pickup handoff — synthetic M1 demo',
  manifest: '/manifest.webmanifest',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        <StaffProvider>{children}</StaffProvider>
      </body>
    </html>
  );
}
