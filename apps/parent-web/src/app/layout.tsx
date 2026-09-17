import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'RideGuard ParentView Today (synthetic)',
  description:
    'Parent Today — linked children only. Local synthetic demo. Not production-ready. Not Enhanced.',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
