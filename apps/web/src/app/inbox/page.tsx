'use client';

import Link from 'next/link';
import { useSession } from '@/components/session';
import { InboxList } from '@/components/messaging';
import { Empty, Spinner } from '@/components/ui';
import { Chat } from '@/components/icons';

export default function InboxPage() {
  const { user, loading } = useSession();

  if (loading) return <Spinner label="Loading…" />;

  if (!user) {
    return (
      <div className="container">
        <Empty
          icon={<Chat size={48} />}
          title="Sign in to see your messages"
          body="Ask a host a question before you book, and keep the whole thread with your reservation."
          action={
            <Link href="/login?next=/inbox" className="btn btn-primary">
              Sign in
            </Link>
          }
        />
      </div>
    );
  }

  return (
    <div className="container stack stack-4">
      <h1 className="display t-2xl">Inbox</h1>
      <InboxList basePath="/inbox" apiPrefix="" />
    </div>
  );
}
