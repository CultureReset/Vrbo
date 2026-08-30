'use client';

import { use } from 'react';
import { Thread } from '@/components/messaging';

export default function HostThreadPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  return <Thread conversationId={id} apiPrefix="/partner" backHref="/host/inbox" />;
}
