import type { Metadata } from 'next';
import { serverFetch, qs } from '@/lib/api';
import { SearchResults } from './results';
import type { PropertySummary, QuoteSummary } from '@/components/listing-card';

export const metadata: Metadata = { title: 'Search stays' };

export type SearchResponse = {
  results: { property: PropertySummary; quote: QuoteSummary | null; score: number }[];
  total: number;
  page: number;
  pageSize: number;
  facets: {
    propertyTypes: { value: string; count: number }[];
    amenities: { value: string; count: number }[];
    priceHistogram: { bucket: number; count: number }[];
    bedrooms: { value: number; count: number }[];
  };
  bounds: { north: number; south: number; east: number; west: number } | null;
};

type Amenity = { id: string; code: string; label: string; category: string; filterable: boolean };

/**
 * Rendered on the server so a shared search URL is crawlable and loads with
 * results already in the HTML. All filtering interaction then happens client
 * side in `SearchResults`.
 */
export default async function SearchPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const flat: Record<string, string> = {};
  for (const [key, value] of Object.entries(params)) {
    if (typeof value === 'string') flat[key] = value;
    else if (Array.isArray(value) && value[0]) flat[key] = value[0];
  }

  const [initial, amenities] = await Promise.all([
    serverFetch<SearchResponse>(`/search${qs(flat)}`),
    serverFetch<Amenity[]>('/amenities', { revalidate: 3600 }),
  ]);

  return (
    <SearchResults
      initial={initial}
      initialParams={flat}
      amenities={(amenities ?? []).filter((a) => a.filterable)}
    />
  );
}
