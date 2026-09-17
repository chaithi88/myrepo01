import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'RideGuard Pickup Pass (synthetic)',
  description:
    'Delegate mobile-web pickup pass — synthetic demo. No ads. Not production. Not Enhanced/G1.',
  robots: { index: false, follow: false },
  referrer: 'no-referrer',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <head>
        <meta name="referrer" content="no-referrer" />
      </head>
      <body>{children}</body>
    </html>
  );
}
