/**
 * Default relevance ranking.
 *
 * Search order is a product decision, so it lives behind the `ranking` module
 * rather than being baked into a SQL `ORDER BY`. Every component contributes a
 * named, bounded term and the breakdown travels with the result, which is what
 * lets the admin ranking debugger explain why listing A outranked listing B.
 *
 * Terms (each 0..1 before weighting):
 *   quality      guest rating, shrunk toward the mean for thin review counts
 *   popularity   review volume, log-scaled so 400 reviews does not swamp 40
 *   value        price relative to the rest of the result set
 *   fit          how well the listing matches the filters that were applied
 *   conversion   signals that reduce friction: instant book, photo depth
 *   freshness    a small nudge for recently published listings
 */

import type { RankingStrategy, SearchParams } from '../modules/registry.ts';
import type { SearchResult } from '@vrbo/shared/types';

const WEIGHTS = {
  quality: 0.32,
  popularity: 0.18,
  value: 0.2,
  fit: 0.18,
  conversion: 0.08,
  freshness: 0.04,
};

/** Bayesian prior: a 5.0 from two guests should not beat a 4.8 from ninety. */
const PRIOR_RATING = 4.3;
const PRIOR_WEIGHT = 8;

/**
 * Median nightly rate of the current result set, injected by the search
 * service before scoring so `value` is relative rather than absolute.
 */
let referencePrice = 0;

export function setReferencePrice(minorUnits: number): void {
  referencePrice = minorUnits;
}

export const relevanceRanking: RankingStrategy = {
  name: 'relevance-ranking',

  score(result: Omit<SearchResult, 'score' | 'scoreBreakdown'>, params: SearchParams) {
    const p = result.property;

    // --- Quality ---------------------------------------------------------
    const rating = p.ratingAvg ?? PRIOR_RATING;
    const shrunk =
      (rating * p.ratingCount + PRIOR_RATING * PRIOR_WEIGHT) / (p.ratingCount + PRIOR_WEIGHT);
    // Map 3.0..5.0 onto 0..1; below 3 stars contributes nothing.
    const quality = clamp01((shrunk - 3) / 2);

    // --- Popularity ------------------------------------------------------
    const popularity = clamp01(Math.log10(p.ratingCount + 1) / 2); // 100 reviews ≈ 1.0

    // --- Value -----------------------------------------------------------
    // Cheaper than the set median scores above 0.5, dearer scores below it.
    const nightly = result.quote?.averageNightly ?? p.baseNightlyRate;
    const value =
      referencePrice > 0 && nightly > 0
        ? clamp01(0.5 + (referencePrice - nightly) / (2 * referencePrice))
        : 0.5;

    // --- Fit -------------------------------------------------------------
    let fitHits = 0;
    let fitChecks = 0;

    if (params.amenities && params.amenities.length > 0) {
      fitChecks++;
      const have = params.amenities.filter((a) => p.amenityCodes.includes(a)).length;
      fitHits += have / params.amenities.length;
    }
    if (params.bedrooms) {
      fitChecks++;
      // Exactly right scores best; oversized still counts, undersized does not.
      fitHits += p.bedrooms === params.bedrooms ? 1 : p.bedrooms > params.bedrooms ? 0.6 : 0;
    }
    const requestedGuests = (params.adults ?? 0) + (params.children ?? 0);
    if (requestedGuests > 0) {
      fitChecks++;
      const slack = p.maxGuests - requestedGuests;
      // A property that fits with 0–2 spare beds is the best match.
      fitHits += slack < 0 ? 0 : slack <= 2 ? 1 : clamp01(1 - (slack - 2) / 10);
    }
    if (params.propertyTypes && params.propertyTypes.length > 0) {
      fitChecks++;
      fitHits += params.propertyTypes.includes(p.propertyType) ? 1 : 0;
    }
    const fit = fitChecks === 0 ? 0.5 : fitHits / fitChecks;

    // --- Conversion ------------------------------------------------------
    const photoDepth = clamp01(p.photos.length / 12);
    const conversion = clamp01(0.55 * (p.instantBook ? 1 : 0) + 0.45 * photoDepth);

    // --- Freshness -------------------------------------------------------
    // Listings with no reviews yet get a visibility grace period.
    const freshness = p.ratingCount === 0 ? 0.8 : 0.2;

    const breakdown = {
      quality: round3(quality * WEIGHTS.quality),
      popularity: round3(popularity * WEIGHTS.popularity),
      value: round3(value * WEIGHTS.value),
      fit: round3(fit * WEIGHTS.fit),
      conversion: round3(conversion * WEIGHTS.conversion),
      freshness: round3(freshness * WEIGHTS.freshness),
    };

    const score = round3(Object.values(breakdown).reduce((s, v) => s + v, 0));
    return { score, breakdown };
  },
};

/** Ignores every signal and preserves insertion order. Useful in tests. */
export const noopRanking: RankingStrategy = {
  name: 'noop-ranking',
  score: () => ({ score: 0, breakdown: {} }),
};

function clamp01(n: number): number {
  return Number.isFinite(n) ? Math.min(1, Math.max(0, n)) : 0;
}

function round3(n: number): number {
  return Math.round(n * 1000) / 1000;
}
