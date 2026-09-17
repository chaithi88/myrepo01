import type { Metadata } from 'next';

/** Generic title — never put student names or secrets in document title (referer/history). */
export const metadata: Metadata = {
  title: 'RideGuard Pickup Pass',
  description: 'Temporary pickup pass',
  robots: { index: false, follow: false },
  referrer: 'no-referrer',
};

export const dynamic = 'force-dynamic';

export default function TokenLayout({ children }: { children: React.ReactNode }) {
  return children;
}
