'use client';

import { use } from 'react';
import { Thread } from '@/components/messaging';

export default function ConversationPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  return (
    <div className="container" style={{ maxWidth: 720 }}>
      <Thread conversationId={id} apiPrefix="" backHref="/inbox" />
    </div>
  );
}
