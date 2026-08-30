'use client';

import { InboxList } from '@/components/messaging';

export default function HostInboxPage() {
  return (
    <div className="stack stack-4">
      <h1 className="display t-2xl">Inbox</h1>
      <InboxList basePath="/host/inbox" apiPrefix="/partner" />
    </div>
  );
}
