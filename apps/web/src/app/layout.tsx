import type { Metadata, Viewport } from 'next';
import './globals.css';
import { SessionProvider } from '@/components/session';
import { Header, TabBar } from '@/components/chrome';

export const metadata: Metadata = {
  title: {
    default: 'Vrbo — Book whole vacation homes',
    template: '%s · Vrbo',
  },
  description:
    'Book entire vacation homes — cabins, beach houses, condos and villas — with no shared spaces. Search, compare and reserve in a few taps.',
  manifest: '/manifest.webmanifest',
  appleWebApp: { capable: true, statusBarStyle: 'default', title: 'Vrbo' },
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  // Zoom stays enabled: disabling it is an accessibility failure, and the
  // 16px form fields already stop iOS from auto-zooming on focus.
  maximumScale: 5,
  themeColor: '#1b4a78',
  viewportFit: 'cover',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        <SessionProvider>
          <div className="shell">
            <Header />
            <main className="page">{children}</main>
            <TabBar />
          </div>
        </SessionProvider>
      </body>
    </html>
  );
}
