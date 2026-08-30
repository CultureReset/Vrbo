'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { api } from '@/lib/api';
import { useSession } from '@/components/session';
import { ListingCard, type PropertySummary } from '@/components/listing-card';
import { Empty, Field, Segmented, Sheet, Spinner } from '@/components/ui';
import { Heart, Plus, Trash } from '@/components/icons';

type Wishlist = {
  id: string;
  name: string;
  propertyIds: string[];
  properties: PropertySummary[];
};

export default function SavedPage() {
  const { user, loading: sessionLoading } = useSession();
  const [lists, setLists] = useState<Wishlist[]>([]);
  const [active, setActive] = useState<string>('');
  const [loading, setLoading] = useState(true);
  const [createOpen, setCreateOpen] = useState(false);
  const [name, setName] = useState('');

  async function load() {
    const data = await api.get<Wishlist[]>('/wishlists');
    setLists(data);
    setActive((current) => current || data[0]?.id || '');
    setLoading(false);
  }

  useEffect(() => {
    if (!user) {
      setLoading(false);
      return;
    }
    void load().catch(() => setLoading(false));
  }, [user]);

  async function create() {
    if (!name.trim()) return;
    await api.post('/wishlists', { name: name.trim() });
    setName('');
    setCreateOpen(false);
    await load();
  }

  async function remove(id: string) {
    await api.delete(`/wishlists/${id}`);
    setActive('');
    await load();
  }

  if (sessionLoading || loading) return <Spinner label="Loading saved stays…" />;

  if (!user) {
    return (
      <div className="container">
        <Empty
          icon={<Heart size={48} />}
          title="Sign in to save stays"
          body="Tap the heart on any listing to keep it here and compare later."
          action={
            <Link href="/login?next=/saved" className="btn btn-primary">
              Sign in
            </Link>
          }
        />
      </div>
    );
  }

  const current = lists.find((l) => l.id === active) ?? lists[0];

  return (
    <div className="container stack stack-4">
      <div className="row-between">
        <h1 className="display t-2xl">Saved</h1>
        <button className="btn btn-secondary btn-sm" onClick={() => setCreateOpen(true)}>
          <Plus size={16} /> New list
        </button>
      </div>

      {lists.length === 0 ? (
        <Empty
          icon={<Heart size={48} />}
          title="Nothing saved yet"
          body="Tap the heart on any listing and it will show up here."
          action={
            <Link href="/search" className="btn btn-primary">
              Browse stays
            </Link>
          }
        />
      ) : (
        <>
          {lists.length > 1 && (
            <Segmented
              options={lists.map((l) => ({ value: l.id, label: `${l.name} (${l.propertyIds.length})` }))}
              value={current?.id ?? ''}
              onChange={setActive}
            />
          )}

          {current && (
            <>
              <div className="row-between">
                <p className="t-sm muted">
                  {current.properties.length === 1 ? '1 stay' : `${current.properties.length} stays`}
                </p>
                <button className="btn btn-ghost btn-sm" onClick={() => remove(current.id)}>
                  <Trash size={16} /> Delete list
                </button>
              </div>

              {current.properties.length === 0 ? (
                <Empty title="This list is empty" body="Save a stay to add it here." />
              ) : (
                <div className="grid grid-cards">
                  {current.properties.map((p) => (
                    <ListingCard key={p.id} property={p} saved />
                  ))}
                </div>
              )}
            </>
          )}
        </>
      )}

      <Sheet
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="New list"
        footer={
          <button className="btn btn-primary btn-block" onClick={create} disabled={!name.trim()}>
            Create list
          </button>
        }
      >
        <Field label="List name" hint="For example: Ski trip 2027, or Anniversary.">
          <input className="input" value={name} onChange={(e) => setName(e.target.value)} autoFocus />
        </Field>
      </Sheet>
    </div>
  );
}
