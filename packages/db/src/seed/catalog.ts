/**
 * Reference data — the catalogues every account shares.
 *
 * These are not sample rows: the amenity codes and policy codes here are
 * referenced by the search filters, the listing editor and the refund engine.
 * Adding an amenity is a one-line change in this file.
 */

import type { AmenityCategory, CancellationTier } from '@vrbo/shared/types';

export type AmenitySeed = {
  code: string;
  label: string;
  category: AmenityCategory;
  /** Shown as a filter chip in search when true. */
  filterable: boolean;
  icon: string;
};

export const AMENITIES: AmenitySeed[] = [
  // Popular — the chips that appear at the top of the filter sheet
  { code: 'wifi', label: 'WiFi', category: 'popular', filterable: true, icon: 'wifi' },
  { code: 'pool', label: 'Pool', category: 'popular', filterable: true, icon: 'pool' },
  { code: 'hot_tub', label: 'Hot tub', category: 'popular', filterable: true, icon: 'hot-tub' },
  { code: 'air_conditioning', label: 'Air conditioning', category: 'popular', filterable: true, icon: 'ac' },
  { code: 'heating', label: 'Heating', category: 'popular', filterable: true, icon: 'heat' },
  { code: 'kitchen', label: 'Kitchen', category: 'popular', filterable: true, icon: 'kitchen' },
  { code: 'washer', label: 'Washer', category: 'popular', filterable: true, icon: 'washer' },
  { code: 'dryer', label: 'Dryer', category: 'popular', filterable: true, icon: 'dryer' },
  { code: 'free_parking', label: 'Free parking', category: 'popular', filterable: true, icon: 'parking' },
  { code: 'pets_allowed', label: 'Pets allowed', category: 'popular', filterable: true, icon: 'pet' },

  // Kitchen
  { code: 'refrigerator', label: 'Refrigerator', category: 'kitchen', filterable: false, icon: 'fridge' },
  { code: 'oven', label: 'Oven', category: 'kitchen', filterable: false, icon: 'oven' },
  { code: 'stove', label: 'Stove', category: 'kitchen', filterable: false, icon: 'stove' },
  { code: 'microwave', label: 'Microwave', category: 'kitchen', filterable: false, icon: 'microwave' },
  { code: 'dishwasher', label: 'Dishwasher', category: 'kitchen', filterable: true, icon: 'dishwasher' },
  { code: 'coffee_maker', label: 'Coffee maker', category: 'kitchen', filterable: false, icon: 'coffee' },
  { code: 'dishes_utensils', label: 'Dishes & utensils', category: 'kitchen', filterable: false, icon: 'dishes' },
  { code: 'toaster', label: 'Toaster', category: 'kitchen', filterable: false, icon: 'toaster' },
  { code: 'blender', label: 'Blender', category: 'kitchen', filterable: false, icon: 'blender' },
  { code: 'wine_glasses', label: 'Wine glasses', category: 'kitchen', filterable: false, icon: 'wine' },

  // Bathroom
  { code: 'towels', label: 'Towels provided', category: 'bathroom', filterable: false, icon: 'towel' },
  { code: 'hair_dryer', label: 'Hair dryer', category: 'bathroom', filterable: false, icon: 'hairdryer' },
  { code: 'shampoo', label: 'Shampoo', category: 'bathroom', filterable: false, icon: 'shampoo' },
  { code: 'bathtub', label: 'Bathtub', category: 'bathroom', filterable: false, icon: 'bath' },

  // Bedroom
  { code: 'linens', label: 'Linens provided', category: 'bedroom', filterable: false, icon: 'bed' },
  { code: 'iron', label: 'Iron & board', category: 'bedroom', filterable: false, icon: 'iron' },
  { code: 'closet', label: 'Closet space', category: 'bedroom', filterable: false, icon: 'closet' },
  { code: 'blackout_curtains', label: 'Blackout curtains', category: 'bedroom', filterable: false, icon: 'curtain' },

  // Entertainment
  { code: 'tv', label: 'TV', category: 'entertainment', filterable: false, icon: 'tv' },
  { code: 'smart_tv', label: 'Smart TV', category: 'entertainment', filterable: false, icon: 'tv' },
  { code: 'streaming', label: 'Streaming services', category: 'entertainment', filterable: false, icon: 'play' },
  { code: 'game_console', label: 'Game console', category: 'entertainment', filterable: false, icon: 'game' },
  { code: 'books', label: 'Books', category: 'entertainment', filterable: false, icon: 'book' },
  { code: 'board_games', label: 'Board games', category: 'entertainment', filterable: false, icon: 'dice' },

  // Outdoor
  { code: 'bbq_grill', label: 'BBQ grill', category: 'outdoor', filterable: true, icon: 'grill' },
  { code: 'patio', label: 'Patio or balcony', category: 'outdoor', filterable: false, icon: 'patio' },
  { code: 'fire_pit', label: 'Fire pit', category: 'outdoor', filterable: false, icon: 'fire' },
  { code: 'outdoor_furniture', label: 'Outdoor furniture', category: 'outdoor', filterable: false, icon: 'chair' },
  { code: 'garden', label: 'Garden', category: 'outdoor', filterable: false, icon: 'plant' },
  { code: 'beach_access', label: 'Beach access', category: 'outdoor', filterable: true, icon: 'beach' },
  { code: 'waterfront', label: 'Waterfront', category: 'outdoor', filterable: true, icon: 'water' },
  { code: 'ski_in_out', label: 'Ski-in/ski-out', category: 'outdoor', filterable: true, icon: 'ski' },

  // Parking
  { code: 'garage', label: 'Garage', category: 'parking', filterable: false, icon: 'garage' },
  { code: 'ev_charger', label: 'EV charger', category: 'parking', filterable: true, icon: 'ev' },
  { code: 'street_parking', label: 'Street parking', category: 'parking', filterable: false, icon: 'parking' },

  // Safety
  { code: 'smoke_detector', label: 'Smoke detector', category: 'safety', filterable: false, icon: 'smoke' },
  { code: 'carbon_monoxide_detector', label: 'CO detector', category: 'safety', filterable: false, icon: 'co' },
  { code: 'fire_extinguisher', label: 'Fire extinguisher', category: 'safety', filterable: false, icon: 'extinguisher' },
  { code: 'first_aid_kit', label: 'First aid kit', category: 'safety', filterable: false, icon: 'aid' },
  { code: 'security_cameras', label: 'Exterior security cameras', category: 'safety', filterable: false, icon: 'camera' },

  // Accessibility
  { code: 'step_free_entry', label: 'Step-free entry', category: 'accessibility', filterable: true, icon: 'accessible' },
  { code: 'elevator', label: 'Elevator', category: 'accessibility', filterable: true, icon: 'elevator' },
  { code: 'wide_doorways', label: 'Wide doorways', category: 'accessibility', filterable: false, icon: 'door' },
  { code: 'roll_in_shower', label: 'Roll-in shower', category: 'accessibility', filterable: false, icon: 'shower' },

  // Family
  { code: 'crib', label: 'Crib', category: 'family', filterable: false, icon: 'crib' },
  { code: 'high_chair', label: 'High chair', category: 'family', filterable: false, icon: 'highchair' },
  { code: 'baby_gate', label: 'Baby gate', category: 'family', filterable: false, icon: 'gate' },
  { code: 'pack_n_play', label: 'Pack ‘n play', category: 'family', filterable: false, icon: 'crib' },

  // Workspace
  { code: 'workspace', label: 'Dedicated workspace', category: 'workspace', filterable: true, icon: 'desk' },
  { code: 'fast_wifi', label: 'Fast WiFi (100+ Mbps)', category: 'workspace', filterable: true, icon: 'wifi' },
  { code: 'printer', label: 'Printer', category: 'workspace', filterable: false, icon: 'printer' },

  // Location
  { code: 'lake_view', label: 'Lake view', category: 'location', filterable: false, icon: 'view' },
  { code: 'ocean_view', label: 'Ocean view', category: 'location', filterable: false, icon: 'view' },
  { code: 'mountain_view', label: 'Mountain view', category: 'location', filterable: false, icon: 'view' },
  { code: 'downtown', label: 'Walk to downtown', category: 'location', filterable: false, icon: 'city' },
];

export type PolicySeed = {
  code: string;
  label: string;
  description: string;
  tiers: CancellationTier[];
  refundCleaningAlways: boolean;
  refundServiceFee: boolean;
};

/**
 * Refund ladders. Tiers are stored in descending `daysBeforeCheckIn` order and
 * the engine takes the FIRST tier whose threshold the cancellation date meets,
 * so the most generous qualifying tier always wins.
 */
export const CANCELLATION_POLICIES: PolicySeed[] = [
  {
    code: 'relaxed',
    label: 'Relaxed',
    description: 'Full refund if you cancel at least 14 days before check-in.',
    tiers: [
      { daysBeforeCheckIn: 14, refundPct: 100, label: 'Full refund 14+ days before check-in' },
      { daysBeforeCheckIn: 7, refundPct: 50, label: '50% refund 7–13 days before check-in' },
      { daysBeforeCheckIn: 0, refundPct: 0, label: 'No refund within 7 days of check-in' },
    ],
    refundCleaningAlways: true,
    refundServiceFee: true,
  },
  {
    code: 'moderate',
    label: 'Moderate',
    description: 'Full refund if you cancel at least 30 days before check-in.',
    tiers: [
      { daysBeforeCheckIn: 30, refundPct: 100, label: 'Full refund 30+ days before check-in' },
      { daysBeforeCheckIn: 14, refundPct: 50, label: '50% refund 14–29 days before check-in' },
      { daysBeforeCheckIn: 0, refundPct: 0, label: 'No refund within 14 days of check-in' },
    ],
    refundCleaningAlways: true,
    refundServiceFee: false,
  },
  {
    code: 'firm',
    label: 'Firm',
    description: 'Full refund if you cancel at least 60 days before check-in.',
    tiers: [
      { daysBeforeCheckIn: 60, refundPct: 100, label: 'Full refund 60+ days before check-in' },
      { daysBeforeCheckIn: 30, refundPct: 50, label: '50% refund 30–59 days before check-in' },
      { daysBeforeCheckIn: 0, refundPct: 0, label: 'No refund within 30 days of check-in' },
    ],
    refundCleaningAlways: true,
    refundServiceFee: false,
  },
  {
    code: 'strict',
    label: 'Strict',
    description: 'Full refund only if you cancel at least 60 days before check-in.',
    tiers: [
      { daysBeforeCheckIn: 60, refundPct: 100, label: 'Full refund 60+ days before check-in' },
      { daysBeforeCheckIn: 0, refundPct: 0, label: 'No refund within 60 days of check-in' },
    ],
    refundCleaningAlways: true,
    refundServiceFee: false,
  },
  {
    code: 'non_refundable',
    label: 'No refund',
    description: 'This stay is non-refundable. Cleaning fees are still returned.',
    tiers: [{ daysBeforeCheckIn: 0, refundPct: 0, label: 'Non-refundable' }],
    refundCleaningAlways: true,
    refundServiceFee: false,
  },
];
