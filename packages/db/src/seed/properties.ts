/**
 * Property fixtures.
 *
 * Twelve listings spread across five partner accounts of different shapes
 * (individual owner, company, property manager) so every dashboard surface has
 * something realistic to render: multi-property calendars, seasonal rate
 * ladders, per-property tax rules and staff with scoped access.
 */

import type { BedType, PropertyType } from '@vrbo/shared/types';

export type BedroomSeed = { name: string; beds: { type: BedType; count: number }[] };

export type RateRuleSeed = {
  name: string;
  /** Month/day window, expanded to concrete dates for each seeded year. */
  from: string; // 'MM-DD'
  to: string; // 'MM-DD'
  nightly: number;
  weekend?: number;
  minNights?: number;
  priority: number;
};

export type FeeSeed = {
  code: string;
  label: string;
  calculation: 'flat' | 'per_night' | 'per_guest_per_night' | 'per_guest' | 'percent_of_rent';
  value: number;
  taxable?: boolean;
  appliesAboveGuests?: number;
  refundable?: boolean;
};

export type TaxSeed = {
  code: string;
  label: string;
  calculation: 'percent' | 'flat_per_night' | 'flat_per_stay';
  value: number;
  appliesTo: ('rent' | 'fees' | 'cleaning')[];
  exemptAfterNights?: number;
};

export type PropertySeed = {
  key: string;
  accountKey: string;
  reference: string;
  title: string;
  headline: string;
  description: string;
  propertyType: PropertyType;
  city: string;
  region: string;
  country: string;
  postalCode: string;
  address1: string;
  lat: number;
  lng: number;
  timezone: string;
  maxGuests: number;
  bedrooms: number;
  beds: number;
  bathrooms: number;
  sizeSqft: number;
  baseNightlyRate: number;
  cleaningFee: number;
  securityDeposit: number;
  policyCode: string;
  instantBook: boolean;
  amenities: string[];
  bedroomConfig: BedroomSeed[];
  rateRules: RateRuleSeed[];
  losDiscounts: { minNights: number; discountPct: number }[];
  fees: FeeSeed[];
  taxes: TaxSeed[];
  stayRules: {
    minNights: number;
    maxNights: number;
    advanceNoticeDays: number;
    bookingWindowDays: number;
    checkInDays: number[];
    checkOutDays: number[];
    turnoverDays: number;
  };
  houseRules: {
    checkInFrom: string;
    checkInTo: string;
    checkOutBy: string;
    petsAllowed: boolean;
    petFee: number;
    maxPets: number;
    smokingAllowed: boolean;
    eventsAllowed: boolean;
    minimumAge?: number;
    additionalRules?: string;
  };
  photoCount: number;
  photoRooms: string[];
};

/** Standard tax bundles, so a jurisdiction is described once. */
const FL_TAXES: TaxSeed[] = [
  { code: 'fl_transient', label: 'Florida transient rental tax', calculation: 'percent', value: 6, appliesTo: ['rent', 'cleaning'], exemptAfterNights: 182 },
  { code: 'county_tourist', label: 'County tourist development tax', calculation: 'percent', value: 5, appliesTo: ['rent', 'cleaning'], exemptAfterNights: 182 },
];
const CO_TAXES: TaxSeed[] = [
  { code: 'co_lodging', label: 'Colorado lodging tax', calculation: 'percent', value: 2.9, appliesTo: ['rent'] },
  { code: 'city_lodging', label: 'City lodging tax', calculation: 'percent', value: 8.2, appliesTo: ['rent', 'fees'] },
];
const generic = (label: string, pct: number): TaxSeed[] => [
  { code: 'lodging', label, calculation: 'percent', value: pct, appliesTo: ['rent', 'cleaning'] },
];

const STANDARD_SAFETY = ['smoke_detector', 'carbon_monoxide_detector', 'fire_extinguisher', 'first_aid_kit'];
const STANDARD_KITCHEN = ['kitchen', 'refrigerator', 'oven', 'stove', 'microwave', 'dishwasher', 'coffee_maker', 'dishes_utensils', 'toaster'];
const STANDARD_BASICS = ['wifi', 'heating', 'towels', 'linens', 'tv'];

export const PROPERTIES: PropertySeed[] = [
  {
    key: 'aspen_chalet',
    accountKey: 'summit',
    reference: 'SUM-101',
    title: 'Slopeside Alpine Chalet with Hot Tub',
    headline: 'Ski-in/ski-out · Private hot tub · Sleeps 10',
    description:
      'A timber-and-stone chalet forty steps from the lift line. The great room opens onto a south-facing deck with a private hot tub and an uninterrupted view down the valley. Two living levels mean a group of ten never feels on top of each other: the lower level has its own den, bunk room and boot-dryer mudroom, while the upper floor keeps the primary suite quiet and separate.\n\nWinter mornings you can be clicked in before the first chair. In summer the same deck looks out over wildflower meadows, and the trailhead at the end of the road connects to eleven miles of singletrack.',
    propertyType: 'chalet',
    city: 'Aspen',
    region: 'Colorado',
    country: 'US',
    postalCode: '81611',
    address1: '412 Ridgeline Road',
    lat: 39.1911,
    lng: -106.8175,
    timezone: 'America/Denver',
    maxGuests: 10,
    bedrooms: 4,
    beds: 6,
    bathrooms: 3.5,
    sizeSqft: 3200,
    baseNightlyRate: 89000,
    cleaningFee: 35000,
    securityDeposit: 100000,
    policyCode: 'firm',
    instantBook: false,
    amenities: [...STANDARD_BASICS, ...STANDARD_KITCHEN, ...STANDARD_SAFETY, 'hot_tub', 'ski_in_out', 'fire_pit', 'washer', 'dryer', 'free_parking', 'garage', 'mountain_view', 'workspace', 'smart_tv', 'streaming', 'board_games', 'patio', 'air_conditioning', 'ev_charger'],
    bedroomConfig: [
      { name: 'Primary suite', beds: [{ type: 'king', count: 1 }] },
      { name: 'Bedroom 2', beds: [{ type: 'queen', count: 1 }] },
      { name: 'Bedroom 3', beds: [{ type: 'queen', count: 1 }] },
      { name: 'Bunk room', beds: [{ type: 'bunk', count: 2 }, { type: 'single', count: 1 }] },
    ],
    rateRules: [
      { name: 'Ski high season', from: '12-15', to: '03-31', nightly: 145000, weekend: 165000, minNights: 5, priority: 50 },
      { name: 'Holiday peak', from: '12-20', to: '01-03', nightly: 210000, minNights: 7, priority: 100 },
      { name: 'Summer', from: '06-01', to: '09-15', nightly: 72000, weekend: 85000, priority: 20 },
      { name: 'Mud season', from: '04-15', to: '05-31', nightly: 48000, priority: 20 },
    ],
    losDiscounts: [{ minNights: 7, discountPct: 8 }, { minNights: 21, discountPct: 15 }],
    fees: [
      { code: 'resort', label: 'Resort fee', calculation: 'per_night', value: 4500 },
      { code: 'ski_storage', label: 'Ski storage & boot dryer', calculation: 'flat', value: 7500, taxable: false },
    ],
    taxes: CO_TAXES,
    stayRules: { minNights: 3, maxNights: 60, advanceNoticeDays: 2, bookingWindowDays: 540, checkInDays: [0, 5, 6], checkOutDays: [], turnoverDays: 0 },
    houseRules: { checkInFrom: '16:00', checkInTo: '22:00', checkOutBy: '10:00', petsAllowed: false, petFee: 0, maxPets: 0, smokingAllowed: false, eventsAllowed: false, minimumAge: 25, additionalRules: 'Ski boots off in the mudroom. Hot tub closes at 22:00 out of respect for neighbours.' },
    photoCount: 12,
    photoRooms: ['Exterior', 'Great room', 'Kitchen', 'Primary suite', 'Deck & hot tub', 'Bunk room'],
  },
  {
    key: 'destin_condo',
    accountKey: 'coastal',
    reference: 'CST-204',
    title: 'Gulf-Front Condo with Balcony over the Sand',
    headline: 'Direct beach access · Heated pool · Sleeps 6',
    description:
      'Ninth-floor corner unit where the balcony hangs directly over the dune line — close enough that you sleep with the doors open and wake to the surf. Floor-to-ceiling glass runs the length of the living room, so the Gulf is the first thing you see from the front door.\n\nThe building has a heated pool, a boardwalk straight onto the sand, and covered parking. Restaurants at Destin Commons are eight minutes by car; the harbour boardwalk is ten.',
    propertyType: 'condo',
    city: 'Destin',
    region: 'Florida',
    country: 'US',
    postalCode: '32541',
    address1: '1200 Scenic Gulf Drive, Unit 902',
    lat: 30.3935,
    lng: -86.4958,
    timezone: 'America/Chicago',
    maxGuests: 6,
    bedrooms: 2,
    beds: 3,
    bathrooms: 2,
    sizeSqft: 1240,
    baseNightlyRate: 32000,
    cleaningFee: 17500,
    securityDeposit: 50000,
    policyCode: 'moderate',
    instantBook: true,
    amenities: [...STANDARD_BASICS, ...STANDARD_KITCHEN, ...STANDARD_SAFETY, 'pool', 'beach_access', 'waterfront', 'ocean_view', 'air_conditioning', 'washer', 'dryer', 'free_parking', 'elevator', 'patio', 'smart_tv', 'streaming', 'step_free_entry', 'high_chair', 'crib'],
    bedroomConfig: [
      { name: 'Primary bedroom', beds: [{ type: 'king', count: 1 }] },
      { name: 'Guest bedroom', beds: [{ type: 'queen', count: 1 }] },
      { name: 'Living room', beds: [{ type: 'sofa_bed', count: 1 }] },
    ],
    rateRules: [
      { name: 'Spring break', from: '03-01', to: '04-15', nightly: 46000, minNights: 4, priority: 60 },
      { name: 'Summer peak', from: '05-25', to: '08-15', nightly: 52000, weekend: 58000, minNights: 5, priority: 70 },
      { name: 'Shoulder', from: '09-01', to: '10-31', nightly: 27000, priority: 20 },
      { name: 'Winter', from: '11-01', to: '02-28', nightly: 21000, priority: 10 },
    ],
    losDiscounts: [{ minNights: 7, discountPct: 10 }, { minNights: 28, discountPct: 22 }],
    fees: [
      { code: 'resort', label: 'Resort & amenity fee', calculation: 'per_night', value: 2500 },
      { code: 'beach_setup', label: 'Beach chair setup (2 chairs + umbrella)', calculation: 'per_night', value: 4000, taxable: false },
    ],
    taxes: FL_TAXES,
    stayRules: { minNights: 3, maxNights: 90, advanceNoticeDays: 1, bookingWindowDays: 450, checkInDays: [], checkOutDays: [], turnoverDays: 0 },
    houseRules: { checkInFrom: '16:00', checkInTo: '23:00', checkOutBy: '10:00', petsAllowed: false, petFee: 0, maxPets: 0, smokingAllowed: false, eventsAllowed: false, minimumAge: 25, additionalRules: 'No glass on the balcony or pool deck. Building quiet hours 22:00–08:00.' },
    photoCount: 10,
    photoRooms: ['Balcony view', 'Living room', 'Kitchen', 'Primary bedroom', 'Pool', 'Beach'],
  },
  {
    key: 'gatlinburg_cabin',
    accountKey: 'smoky',
    reference: 'RDG-310',
    title: 'Smoky Mountain Cabin with Wraparound Porch',
    headline: 'Hot tub · Mountain views · Pet friendly',
    description:
      'A proper log cabin on four wooded acres, ten minutes above the Gatlinburg strip but far enough up the ridge that all you hear is the creek. The wraparound porch catches the sunset over three ranges, and there is a hot tub at the quiet end of it.\n\nInside: a stone fireplace, a game loft with a pool table, and a kitchen big enough to actually cook in. Dogs are genuinely welcome — there is a fenced side yard and a towel bin by the door for muddy paws.',
    propertyType: 'cabin',
    city: 'Gatlinburg',
    region: 'Tennessee',
    country: 'US',
    postalCode: '37738',
    address1: '885 Wears Valley Trail',
    lat: 35.7143,
    lng: -83.5102,
    timezone: 'America/New_York',
    maxGuests: 8,
    bedrooms: 3,
    beds: 5,
    bathrooms: 2.5,
    sizeSqft: 2100,
    baseNightlyRate: 27500,
    cleaningFee: 15000,
    securityDeposit: 40000,
    policyCode: 'moderate',
    instantBook: true,
    amenities: [...STANDARD_BASICS, ...STANDARD_KITCHEN, ...STANDARD_SAFETY, 'hot_tub', 'pets_allowed', 'fire_pit', 'bbq_grill', 'mountain_view', 'washer', 'dryer', 'free_parking', 'patio', 'outdoor_furniture', 'board_games', 'game_console', 'air_conditioning', 'workspace'],
    bedroomConfig: [
      { name: 'Main-floor primary', beds: [{ type: 'king', count: 1 }] },
      { name: 'Upstairs bedroom', beds: [{ type: 'queen', count: 1 }] },
      { name: 'Loft', beds: [{ type: 'bunk', count: 1 }, { type: 'sofa_bed', count: 1 }] },
    ],
    rateRules: [
      { name: 'Fall leaf season', from: '10-01', to: '11-10', nightly: 42000, weekend: 48000, minNights: 3, priority: 70 },
      { name: 'Summer', from: '06-01', to: '08-15', nightly: 34000, weekend: 39000, priority: 40 },
      { name: 'Winter quiet', from: '01-05', to: '02-28', nightly: 19500, priority: 10 },
    ],
    losDiscounts: [{ minNights: 5, discountPct: 7 }, { minNights: 14, discountPct: 15 }],
    fees: [{ code: 'pet', label: 'Pet fee', calculation: 'per_guest', value: 5000, taxable: false }],
    taxes: generic('Tennessee lodging tax', 9.75),
    stayRules: { minNights: 2, maxNights: 30, advanceNoticeDays: 0, bookingWindowDays: 400, checkInDays: [], checkOutDays: [], turnoverDays: 0 },
    houseRules: { checkInFrom: '15:00', checkInTo: '23:59', checkOutBy: '11:00', petsAllowed: true, petFee: 5000, maxPets: 2, smokingAllowed: false, eventsAllowed: false, additionalRules: 'Dogs only, please — and never left alone in the cabin. Put the fire out before bed.' },
    photoCount: 11,
    photoRooms: ['Exterior', 'Porch & hot tub', 'Living room', 'Kitchen', 'Loft', 'Primary bedroom'],
  },
  {
    key: 'scottsdale_villa',
    accountKey: 'desert',
    reference: 'DSB-402',
    title: 'Desert Modern Villa with Heated Pool',
    headline: 'Private pool · Casita · Walk to Old Town',
    description:
      'Low-slung desert modern on a corner lot in Old Town, with a walled courtyard, a heated saltwater pool and a detached casita that gives one couple total privacy. Butted-glass corners frame Camelback from the living room.\n\nThe kitchen was built for entertaining — full-height slab, six-burner range, and a pass-through window to the ramada with its own grill and bar seating. Everything on Main Street is a ten-minute walk.',
    propertyType: 'villa',
    city: 'Scottsdale',
    region: 'Arizona',
    country: 'US',
    postalCode: '85251',
    address1: '7120 East Cactus Wren Road',
    lat: 33.4942,
    lng: -111.926,
    timezone: 'America/Phoenix',
    maxGuests: 8,
    bedrooms: 4,
    beds: 4,
    bathrooms: 3,
    sizeSqft: 2850,
    baseNightlyRate: 48000,
    cleaningFee: 22500,
    securityDeposit: 75000,
    policyCode: 'firm',
    instantBook: false,
    amenities: [...STANDARD_BASICS, ...STANDARD_KITCHEN, ...STANDARD_SAFETY, 'pool', 'hot_tub', 'air_conditioning', 'bbq_grill', 'patio', 'outdoor_furniture', 'fire_pit', 'washer', 'dryer', 'free_parking', 'garage', 'ev_charger', 'workspace', 'fast_wifi', 'smart_tv', 'streaming', 'downtown', 'step_free_entry', 'mountain_view'],
    bedroomConfig: [
      { name: 'Primary suite', beds: [{ type: 'king', count: 1 }] },
      { name: 'Bedroom 2', beds: [{ type: 'queen', count: 1 }] },
      { name: 'Bedroom 3', beds: [{ type: 'queen', count: 1 }] },
      { name: 'Casita', beds: [{ type: 'king', count: 1 }] },
    ],
    rateRules: [
      { name: 'Spring training & peak', from: '02-15', to: '04-30', nightly: 78000, weekend: 92000, minNights: 4, priority: 70 },
      { name: 'Winter sun', from: '11-01', to: '02-14', nightly: 62000, priority: 40 },
      { name: 'Summer heat', from: '06-01', to: '09-15', nightly: 26000, priority: 10 },
    ],
    losDiscounts: [{ minNights: 7, discountPct: 10 }, { minNights: 30, discountPct: 30 }],
    fees: [
      { code: 'pool_heat', label: 'Pool heating (optional, per night)', calculation: 'per_night', value: 6500 },
      { code: 'extra_guest', label: 'Extra guest fee (over 6)', calculation: 'per_guest_per_night', value: 3500, appliesAboveGuests: 6 },
    ],
    taxes: [
      { code: 'az_tpt', label: 'Arizona transaction privilege tax', calculation: 'percent', value: 5.5, appliesTo: ['rent', 'fees', 'cleaning'] },
      { code: 'scottsdale_bed', label: 'Scottsdale transient tax', calculation: 'percent', value: 5.0, appliesTo: ['rent', 'cleaning'] },
    ],
    stayRules: { minNights: 3, maxNights: 120, advanceNoticeDays: 1, bookingWindowDays: 540, checkInDays: [], checkOutDays: [], turnoverDays: 1 },
    houseRules: { checkInFrom: '16:00', checkInTo: '21:00', checkOutBy: '10:00', petsAllowed: true, petFee: 12500, maxPets: 1, smokingAllowed: false, eventsAllowed: false, minimumAge: 25, additionalRules: 'City ordinance: no amplified sound outdoors after 22:00. Pool heat must be requested 24h ahead.' },
    photoCount: 12,
    photoRooms: ['Exterior', 'Pool & ramada', 'Living room', 'Kitchen', 'Primary suite', 'Casita'],
  },
  {
    key: 'obx_house',
    accountKey: 'coastal',
    reference: 'CST-215',
    title: 'Oceanfront House with Private Boardwalk',
    headline: 'Sleeps 14 · Pool & rec room · Dune-top decks',
    description:
      'Six bedrooms stacked over three levels on the dune line, with a private boardwalk down to a quiet stretch of beach. Every level has a deck; the top one is where everybody ends up at sunset.\n\nGround floor is the group floor — rec room with a pool table, a second fridge, and a door straight out to the pool and outdoor shower. Built for two or three families travelling together, with enough bathrooms that it actually works.',
    propertyType: 'house',
    city: 'Nags Head',
    region: 'North Carolina',
    country: 'US',
    postalCode: '27959',
    address1: '9412 South Old Oregon Inlet Road',
    lat: 35.9082,
    lng: -75.5988,
    timezone: 'America/New_York',
    maxGuests: 14,
    bedrooms: 6,
    beds: 9,
    bathrooms: 5.5,
    sizeSqft: 4100,
    baseNightlyRate: 61000,
    cleaningFee: 39500,
    securityDeposit: 100000,
    policyCode: 'firm',
    instantBook: false,
    amenities: [...STANDARD_BASICS, ...STANDARD_KITCHEN, ...STANDARD_SAFETY, 'pool', 'hot_tub', 'beach_access', 'waterfront', 'ocean_view', 'air_conditioning', 'washer', 'dryer', 'free_parking', 'bbq_grill', 'patio', 'outdoor_furniture', 'game_console', 'board_games', 'smart_tv', 'streaming', 'crib', 'high_chair', 'workspace'],
    bedroomConfig: [
      { name: 'Top-floor primary', beds: [{ type: 'king', count: 1 }] },
      { name: 'Oceanfront king', beds: [{ type: 'king', count: 1 }] },
      { name: 'Bedroom 3', beds: [{ type: 'queen', count: 1 }] },
      { name: 'Bedroom 4', beds: [{ type: 'queen', count: 1 }] },
      { name: 'Bunk room', beds: [{ type: 'bunk', count: 2 }] },
      { name: 'Ground-floor suite', beds: [{ type: 'queen', count: 1 }, { type: 'sofa_bed', count: 1 }] },
    ],
    rateRules: [
      { name: 'Peak summer', from: '06-15', to: '08-20', nightly: 118000, minNights: 7, priority: 80 },
      { name: 'Early/late summer', from: '05-15', to: '06-14', nightly: 74000, minNights: 4, priority: 50 },
      { name: 'Autumn', from: '09-01', to: '10-31', nightly: 46000, priority: 20 },
      { name: 'Off season', from: '11-15', to: '03-15', nightly: 32000, priority: 10 },
    ],
    losDiscounts: [{ minNights: 10, discountPct: 6 }],
    fees: [
      { code: 'linen', label: 'Linen & towel package', calculation: 'per_guest', value: 3500 },
      { code: 'pool_heat', label: 'Pool heat (per night)', calculation: 'per_night', value: 9500 },
    ],
    taxes: generic('Dare County occupancy tax', 12.75),
    stayRules: { minNights: 4, maxNights: 60, advanceNoticeDays: 2, bookingWindowDays: 540, checkInDays: [6], checkOutDays: [6], turnoverDays: 0 },
    houseRules: { checkInFrom: '16:00', checkInTo: '20:00', checkOutBy: '10:00', petsAllowed: true, petFee: 15000, maxPets: 2, smokingAllowed: false, eventsAllowed: false, minimumAge: 25, additionalRules: 'Saturday-to-Saturday in peak season. Rinse sand at the outdoor shower before coming in.' },
    photoCount: 14,
    photoRooms: ['Exterior', 'Ocean deck', 'Great room', 'Kitchen', 'Primary bedroom', 'Rec room', 'Pool'],
  },
  {
    key: 'tahoe_cabin',
    accountKey: 'summit',
    reference: 'SUM-118',
    title: 'Lakefront Cabin with Private Dock',
    headline: 'On the water · Wood stove · Kayaks included',
    description:
      'A 1940s cabin that has been carefully brought forward rather than gutted — original knotty pine, a working wood stove, and a wall of new glass facing the lake. The lawn runs down to a private dock with two kayaks and a paddleboard.\n\nSummer is swimming and long evenings on the dock; winter it is twenty-five minutes to three ski areas and the stove does the rest. The road is plowed and the driveway is flat, which matters here in February.',
    propertyType: 'cabin',
    city: 'Tahoe City',
    region: 'California',
    country: 'US',
    postalCode: '96145',
    address1: '260 Lakeshore Lane',
    lat: 39.1721,
    lng: -120.1435,
    timezone: 'America/Los_Angeles',
    maxGuests: 6,
    bedrooms: 3,
    beds: 4,
    bathrooms: 2,
    sizeSqft: 1650,
    baseNightlyRate: 41000,
    cleaningFee: 19500,
    securityDeposit: 60000,
    policyCode: 'moderate',
    instantBook: true,
    amenities: [...STANDARD_BASICS, ...STANDARD_KITCHEN, ...STANDARD_SAFETY, 'waterfront', 'lake_view', 'fire_pit', 'bbq_grill', 'washer', 'dryer', 'free_parking', 'patio', 'outdoor_furniture', 'board_games', 'books', 'workspace', 'mountain_view'],
    bedroomConfig: [
      { name: 'Lakeside bedroom', beds: [{ type: 'queen', count: 1 }] },
      { name: 'Bedroom 2', beds: [{ type: 'queen', count: 1 }] },
      { name: 'Bunk nook', beds: [{ type: 'bunk', count: 1 }] },
    ],
    rateRules: [
      { name: 'Summer lake season', from: '06-15', to: '09-10', nightly: 68000, weekend: 79000, minNights: 3, priority: 60 },
      { name: 'Ski season', from: '12-15', to: '03-31', nightly: 58000, weekend: 68000, minNights: 3, priority: 50 },
      { name: 'Shoulder', from: '04-01', to: '05-31', nightly: 29000, priority: 10 },
    ],
    losDiscounts: [{ minNights: 7, discountPct: 12 }],
    fees: [{ code: 'watercraft', label: 'Kayak & paddleboard use', calculation: 'flat', value: 0, taxable: false }],
    taxes: generic('Placer County TOT', 10),
    stayRules: { minNights: 2, maxNights: 45, advanceNoticeDays: 1, bookingWindowDays: 400, checkInDays: [], checkOutDays: [], turnoverDays: 0 },
    houseRules: { checkInFrom: '16:00', checkInTo: '22:00', checkOutBy: '10:00', petsAllowed: true, petFee: 8000, maxPets: 2, smokingAllowed: false, eventsAllowed: false, additionalRules: 'Life jackets are in the boathouse and are not optional for kids on the dock.' },
    photoCount: 10,
    photoRooms: ['Lake view', 'Dock', 'Living room', 'Kitchen', 'Bedroom', 'Exterior'],
  },
  {
    key: 'austin_loft',
    accountKey: 'marla',
    reference: 'MW-501',
    title: 'Downtown Loft Two Blocks off Rainey Street',
    headline: 'Walk everywhere · Rooftop pool · Fast WiFi',
    description:
      'Corner loft on the fourteenth floor with concrete floors, twelve-foot glass and a skyline view that gets genuinely good after dark. Two blocks to Rainey, ten minutes on foot to the convention centre, and the hike-and-bike trail is at the end of the street.\n\nThe building has a rooftop pool, a gym, and secure garage parking. The desk is a real desk with a monitor arm — this is a comfortable place to work for a week.',
    propertyType: 'loft',
    city: 'Austin',
    region: 'Texas',
    country: 'US',
    postalCode: '78701',
    address1: '54 Rainey Street, Unit 1408',
    lat: 30.2591,
    lng: -97.7397,
    timezone: 'America/Chicago',
    maxGuests: 4,
    bedrooms: 1,
    beds: 2,
    bathrooms: 1.5,
    sizeSqft: 980,
    baseNightlyRate: 24500,
    cleaningFee: 12000,
    securityDeposit: 30000,
    policyCode: 'relaxed',
    instantBook: true,
    amenities: [...STANDARD_BASICS, ...STANDARD_KITCHEN, ...STANDARD_SAFETY, 'pool', 'air_conditioning', 'washer', 'dryer', 'elevator', 'workspace', 'fast_wifi', 'smart_tv', 'streaming', 'downtown', 'step_free_entry', 'ev_charger', 'printer'],
    bedroomConfig: [
      { name: 'Bedroom', beds: [{ type: 'king', count: 1 }] },
      { name: 'Living area', beds: [{ type: 'sofa_bed', count: 1 }] },
    ],
    rateRules: [
      { name: 'SXSW', from: '03-08', to: '03-20', nightly: 89000, minNights: 4, priority: 100 },
      { name: 'ACL weekends', from: '10-03', to: '10-15', nightly: 62000, minNights: 3, priority: 90 },
      { name: 'Spring & autumn', from: '04-01', to: '06-15', nightly: 29500, priority: 20 },
      { name: 'Summer', from: '07-01', to: '08-31', nightly: 19500, priority: 10 },
    ],
    losDiscounts: [{ minNights: 7, discountPct: 15 }, { minNights: 28, discountPct: 32 }],
    fees: [{ code: 'parking', label: 'Garage parking (per night)', calculation: 'per_night', value: 2900, taxable: false }],
    taxes: generic('Austin hotel occupancy tax', 15),
    stayRules: { minNights: 2, maxNights: 90, advanceNoticeDays: 0, bookingWindowDays: 365, checkInDays: [], checkOutDays: [], turnoverDays: 0 },
    houseRules: { checkInFrom: '15:00', checkInTo: '23:59', checkOutBy: '11:00', petsAllowed: false, petFee: 0, maxPets: 0, smokingAllowed: false, eventsAllowed: false, minimumAge: 21, additionalRules: 'Building requires registering guest vehicles at the front desk.' },
    photoCount: 9,
    photoRooms: ['Living area', 'Skyline view', 'Kitchen', 'Bedroom', 'Rooftop pool'],
  },
  {
    key: 'maui_villa',
    accountKey: 'coastal',
    reference: 'CST-233',
    title: 'Oceanfront Villa with Infinity Pool',
    headline: 'Whale watching from the lanai · Sleeps 8',
    description:
      'A single-level villa on a low bluff, with an infinity pool that reads straight into the channel. From December to April you watch whales from the lanai without getting up. The lawn ends at a lava shelf with steps down to a protected swimming cove.\n\nOpen plan through the middle, bedrooms split to either end. Outdoor shower, covered grill station, and a lanai big enough to eat every meal on — which is what everybody ends up doing.',
    propertyType: 'villa',
    city: 'Lahaina',
    region: 'Hawaii',
    country: 'US',
    postalCode: '96761',
    address1: '4820 Lower Honoapiilani Road',
    lat: 20.9498,
    lng: -156.6825,
    timezone: 'Pacific/Honolulu',
    maxGuests: 8,
    bedrooms: 4,
    beds: 5,
    bathrooms: 3.5,
    sizeSqft: 2950,
    baseNightlyRate: 95000,
    cleaningFee: 42500,
    securityDeposit: 150000,
    policyCode: 'strict',
    instantBook: false,
    amenities: [...STANDARD_BASICS, ...STANDARD_KITCHEN, ...STANDARD_SAFETY, 'pool', 'waterfront', 'ocean_view', 'beach_access', 'air_conditioning', 'bbq_grill', 'patio', 'outdoor_furniture', 'washer', 'dryer', 'free_parking', 'smart_tv', 'streaming', 'workspace', 'fast_wifi', 'step_free_entry', 'crib'],
    bedroomConfig: [
      { name: 'Oceanfront primary', beds: [{ type: 'king', count: 1 }] },
      { name: 'Bedroom 2', beds: [{ type: 'king', count: 1 }] },
      { name: 'Bedroom 3', beds: [{ type: 'queen', count: 1 }] },
      { name: 'Bedroom 4', beds: [{ type: 'double', count: 2 }] },
    ],
    rateRules: [
      { name: 'Holiday peak', from: '12-18', to: '01-05', nightly: 245000, minNights: 10, priority: 100 },
      { name: 'Winter high', from: '01-06', to: '03-31', nightly: 168000, minNights: 5, priority: 70 },
      { name: 'Summer', from: '06-15', to: '08-20', nightly: 142000, minNights: 5, priority: 60 },
      { name: 'Low season', from: '09-01', to: '11-30', nightly: 88000, priority: 20 },
    ],
    losDiscounts: [{ minNights: 14, discountPct: 10 }],
    fees: [{ code: 'departure_clean', label: 'Departure deep clean', calculation: 'flat', value: 15000 }],
    taxes: [
      { code: 'hi_tat', label: 'Hawaii transient accommodations tax', calculation: 'percent', value: 10.25, appliesTo: ['rent', 'cleaning'] },
      { code: 'hi_get', label: 'Hawaii general excise tax', calculation: 'percent', value: 4.712, appliesTo: ['rent', 'fees', 'cleaning'] },
      { code: 'maui_tat', label: 'Maui County TAT', calculation: 'percent', value: 3, appliesTo: ['rent', 'cleaning'] },
    ],
    stayRules: { minNights: 5, maxNights: 90, advanceNoticeDays: 3, bookingWindowDays: 540, checkInDays: [], checkOutDays: [], turnoverDays: 1 },
    houseRules: { checkInFrom: '16:00', checkInTo: '20:00', checkOutBy: '10:00', petsAllowed: false, petFee: 0, maxPets: 0, smokingAllowed: false, eventsAllowed: false, minimumAge: 25, additionalRules: 'Reef-safe sunscreen only. Do not walk on the lava shelf at high tide.' },
    photoCount: 13,
    photoRooms: ['Ocean view', 'Infinity pool', 'Lanai', 'Great room', 'Kitchen', 'Primary bedroom'],
  },
  {
    key: 'parkcity_condo',
    accountKey: 'summit',
    reference: 'SUM-126',
    title: 'Ski-In/Ski-Out Condo at Canyons Village',
    headline: 'Steps to the gondola · Shared hot tubs · Sleeps 6',
    description:
      'Second-floor condo about ninety seconds from the Cabriolet, which in practice means you ski home to the door. Heated garage, ski lockers at the base, and three shared hot tubs in the complex.\n\nOpen kitchen-living with a gas fireplace, plus a bunk room that kids reliably prefer to the actual bedrooms. Main Street is a free ten-minute bus ride.',
    propertyType: 'condo',
    city: 'Park City',
    region: 'Utah',
    country: 'US',
    postalCode: '84098',
    address1: '3720 Sundial Court, Unit 214',
    lat: 40.6884,
    lng: -111.5561,
    timezone: 'America/Denver',
    maxGuests: 6,
    bedrooms: 2,
    beds: 4,
    bathrooms: 2,
    sizeSqft: 1180,
    baseNightlyRate: 38000,
    cleaningFee: 18500,
    securityDeposit: 50000,
    policyCode: 'firm',
    instantBook: true,
    amenities: [...STANDARD_BASICS, ...STANDARD_KITCHEN, ...STANDARD_SAFETY, 'hot_tub', 'ski_in_out', 'mountain_view', 'washer', 'dryer', 'free_parking', 'garage', 'elevator', 'smart_tv', 'streaming', 'workspace', 'air_conditioning'],
    bedroomConfig: [
      { name: 'Primary bedroom', beds: [{ type: 'king', count: 1 }] },
      { name: 'Bunk room', beds: [{ type: 'bunk', count: 2 }] },
    ],
    rateRules: [
      { name: 'Holiday peak', from: '12-20', to: '01-02', nightly: 128000, minNights: 7, priority: 100 },
      { name: 'Ski high', from: '01-03', to: '03-25', nightly: 82000, weekend: 95000, minNights: 4, priority: 60 },
      { name: 'Sundance week', from: '01-18', to: '01-29', nightly: 105000, minNights: 5, priority: 90 },
      { name: 'Summer', from: '06-01', to: '09-15', nightly: 26000, priority: 10 },
    ],
    losDiscounts: [{ minNights: 7, discountPct: 9 }],
    fees: [{ code: 'resort', label: 'Village resort fee', calculation: 'per_night', value: 3900 }],
    taxes: generic('Utah transient room tax', 12.5),
    stayRules: { minNights: 3, maxNights: 45, advanceNoticeDays: 1, bookingWindowDays: 450, checkInDays: [], checkOutDays: [], turnoverDays: 0 },
    houseRules: { checkInFrom: '16:00', checkInTo: '22:00', checkOutBy: '10:00', petsAllowed: false, petFee: 0, maxPets: 0, smokingAllowed: false, eventsAllowed: false, minimumAge: 25 },
    photoCount: 9,
    photoRooms: ['Living room', 'Kitchen', 'Primary bedroom', 'Bunk room', 'Exterior'],
  },
  {
    key: 'savannah_townhome',
    accountKey: 'marla',
    reference: 'MW-512',
    title: 'Historic District Townhome with Courtyard',
    headline: '1857 row house · Private garden · Off Forsyth Park',
    description:
      'An 1857 row house half a block from Forsyth Park, restored with the plaster mouldings and heart-pine floors intact and the mechanicals quietly brought up to date. Twelve-foot ceilings on the parlour floor, and a walled brick courtyard with a fig tree and a table that seats six.\n\nEverything in the historic district is walkable from the stoop. Two off-street parking spots at the rear, which is rare down here.',
    propertyType: 'townhome',
    city: 'Savannah',
    region: 'Georgia',
    country: 'US',
    postalCode: '31401',
    address1: '218 West Gaston Street',
    lat: 32.0625,
    lng: -81.0998,
    timezone: 'America/New_York',
    maxGuests: 6,
    bedrooms: 3,
    beds: 3,
    bathrooms: 2.5,
    sizeSqft: 2200,
    baseNightlyRate: 31000,
    cleaningFee: 16500,
    securityDeposit: 40000,
    policyCode: 'moderate',
    instantBook: false,
    amenities: [...STANDARD_BASICS, ...STANDARD_KITCHEN, ...STANDARD_SAFETY, 'air_conditioning', 'washer', 'dryer', 'free_parking', 'patio', 'garden', 'outdoor_furniture', 'downtown', 'workspace', 'books', 'smart_tv'],
    bedroomConfig: [
      { name: 'Parlour-floor primary', beds: [{ type: 'queen', count: 1 }] },
      { name: 'Bedroom 2', beds: [{ type: 'queen', count: 1 }] },
      { name: 'Bedroom 3', beds: [{ type: 'double', count: 1 }] },
    ],
    rateRules: [
      { name: 'St Patrick’s week', from: '03-13', to: '03-19', nightly: 98000, minNights: 4, priority: 100 },
      { name: 'Spring', from: '03-20', to: '05-31', nightly: 42000, weekend: 49000, priority: 50 },
      { name: 'Autumn', from: '09-15', to: '11-15', nightly: 39000, priority: 40 },
      { name: 'Summer humidity', from: '06-15', to: '08-31', nightly: 24000, priority: 10 },
    ],
    losDiscounts: [{ minNights: 5, discountPct: 8 }, { minNights: 21, discountPct: 18 }],
    fees: [],
    taxes: [
      { code: 'ga_lodging', label: 'Georgia lodging tax', calculation: 'percent', value: 8, appliesTo: ['rent'] },
      { code: 'savannah_fee', label: 'Savannah nightly excise', calculation: 'flat_per_night', value: 500, appliesTo: ['rent'] },
    ],
    stayRules: { minNights: 2, maxNights: 30, advanceNoticeDays: 1, bookingWindowDays: 400, checkInDays: [], checkOutDays: [], turnoverDays: 0 },
    houseRules: { checkInFrom: '16:00', checkInTo: '20:00', checkOutBy: '11:00', petsAllowed: true, petFee: 7500, maxPets: 1, smokingAllowed: false, eventsAllowed: false, minimumAge: 25, additionalRules: 'This is a shared party wall in a residential block — no gatherings, and keep the courtyard quiet after 22:00.' },
    photoCount: 10,
    photoRooms: ['Exterior', 'Parlour', 'Kitchen', 'Courtyard', 'Primary bedroom'],
  },
  {
    key: 'palmsprings_house',
    accountKey: 'desert',
    reference: 'DSB-418',
    title: 'Mid-Century Pool House with Mountain Views',
    headline: 'Butterfly roof · Saltwater pool · Firepit',
    description:
      'A 1961 butterfly-roof house in the Racquet Club neighbourhood, restored with terrazzo, clerestory glass and original breeze block. The back yard is the point: saltwater pool, sunken firepit, and the San Jacintos filling the whole western sky.\n\nMisters on the covered patio make even July usable in the evening. Downtown Palm Springs is a five-minute drive, and the tram is fifteen.',
    propertyType: 'house',
    city: 'Palm Springs',
    region: 'California',
    country: 'US',
    postalCode: '92262',
    address1: '2044 North Vista Grande Avenue',
    lat: 33.8422,
    lng: -116.5453,
    timezone: 'America/Los_Angeles',
    maxGuests: 6,
    bedrooms: 3,
    beds: 3,
    bathrooms: 2,
    sizeSqft: 1850,
    baseNightlyRate: 42000,
    cleaningFee: 20000,
    securityDeposit: 60000,
    policyCode: 'moderate',
    instantBook: true,
    amenities: [...STANDARD_BASICS, ...STANDARD_KITCHEN, ...STANDARD_SAFETY, 'pool', 'hot_tub', 'air_conditioning', 'fire_pit', 'bbq_grill', 'patio', 'outdoor_furniture', 'washer', 'dryer', 'free_parking', 'mountain_view', 'workspace', 'smart_tv', 'streaming', 'ev_charger', 'step_free_entry'],
    bedroomConfig: [
      { name: 'Primary bedroom', beds: [{ type: 'king', count: 1 }] },
      { name: 'Bedroom 2', beds: [{ type: 'queen', count: 1 }] },
      { name: 'Bedroom 3', beds: [{ type: 'queen', count: 1 }] },
    ],
    rateRules: [
      { name: 'Festival weekends', from: '04-10', to: '04-25', nightly: 145000, minNights: 4, priority: 100 },
      { name: 'Winter & spring high', from: '01-05', to: '04-09', nightly: 68000, weekend: 82000, minNights: 3, priority: 60 },
      { name: 'Autumn', from: '10-15', to: '12-15', nightly: 52000, priority: 30 },
      { name: 'Summer', from: '06-15', to: '09-10', nightly: 22000, priority: 10 },
    ],
    losDiscounts: [{ minNights: 7, discountPct: 12 }, { minNights: 28, discountPct: 28 }],
    fees: [{ code: 'pool_heat', label: 'Pool & spa heat (per night)', calculation: 'per_night', value: 7500 }],
    taxes: generic('Palm Springs transient occupancy tax', 11.5),
    stayRules: { minNights: 2, maxNights: 90, advanceNoticeDays: 1, bookingWindowDays: 450, checkInDays: [], checkOutDays: [], turnoverDays: 0 },
    houseRules: { checkInFrom: '16:00', checkInTo: '22:00', checkOutBy: '11:00', petsAllowed: true, petFee: 10000, maxPets: 2, smokingAllowed: false, eventsAllowed: false, minimumAge: 25, additionalRules: 'City vacation-rental ordinance: maximum 6 people day or night, no amplified music outdoors at any hour.' },
    photoCount: 11,
    photoRooms: ['Pool & mountains', 'Exterior', 'Living room', 'Kitchen', 'Primary bedroom', 'Firepit'],
  },
  {
    key: 'brokenbow_treehouse',
    accountKey: 'smoky',
    reference: 'RDG-322',
    title: 'Modern Treehouse Cabin on Twelve Wooded Acres',
    headline: 'Off-grid feel · Outdoor tub · Total quiet',
    description:
      'A small, sharply built cabin on stilts among the pines, reached by a gravel drive and a short boardwalk. One room does everything: a wall of glass at the treetops, a wood stove, a proper bed, and a galley kitchen that has what you need.\n\nOutside there is a cedar soaking tub on the deck and a firepit below. No neighbours within sight. Beavers Bend State Park is twelve minutes; the nearest grocery is twenty, so bring what you need.',
    propertyType: 'tiny_home',
    city: 'Broken Bow',
    region: 'Oklahoma',
    country: 'US',
    postalCode: '74728',
    address1: '3390 Hochatown Pine Road',
    lat: 34.1315,
    lng: -94.6899,
    timezone: 'America/Chicago',
    maxGuests: 2,
    bedrooms: 1,
    beds: 1,
    bathrooms: 1,
    sizeSqft: 520,
    baseNightlyRate: 21500,
    cleaningFee: 11000,
    securityDeposit: 25000,
    policyCode: 'relaxed',
    instantBook: true,
    amenities: ['wifi', 'heating', 'towels', 'linens', 'kitchen', 'refrigerator', 'microwave', 'coffee_maker', 'dishes_utensils', ...STANDARD_SAFETY, 'hot_tub', 'fire_pit', 'bbq_grill', 'patio', 'outdoor_furniture', 'air_conditioning', 'free_parking', 'mountain_view', 'books', 'blackout_curtains'],
    bedroomConfig: [{ name: 'Sleeping loft', beds: [{ type: 'queen', count: 1 }] }],
    rateRules: [
      { name: 'Autumn colour', from: '10-01', to: '11-15', nightly: 32000, weekend: 38000, priority: 60 },
      { name: 'Spring & summer weekends', from: '04-01', to: '08-31', nightly: 26000, weekend: 31000, priority: 40 },
      { name: 'Winter', from: '12-01', to: '02-28', nightly: 17500, priority: 10 },
    ],
    losDiscounts: [{ minNights: 4, discountPct: 10 }],
    fees: [{ code: 'firewood', label: 'Firewood bundle', calculation: 'flat', value: 3500, taxable: false }],
    taxes: generic('McCurtain County lodging tax', 8.5),
    stayRules: { minNights: 2, maxNights: 21, advanceNoticeDays: 0, bookingWindowDays: 365, checkInDays: [], checkOutDays: [], turnoverDays: 0 },
    houseRules: { checkInFrom: '15:00', checkInTo: '23:59', checkOutBy: '11:00', petsAllowed: true, petFee: 5000, maxPets: 1, smokingAllowed: false, eventsAllowed: false, additionalRules: 'Two guests maximum — the septic system is sized for two. Pack out what you bring in.' },
    photoCount: 9,
    photoRooms: ['Exterior', 'Deck & tub', 'Interior', 'Kitchen', 'Forest'],
  },
];

export type AccountSeed = {
  key: string;
  displayName: string;
  legalName: string | null;
  type: 'individual' | 'company' | 'property_manager';
  commissionPct: number;
  supportEmail: string;
  supportPhone: string;
  taxIdLast4: string;
};

export const ACCOUNTS: AccountSeed[] = [
  { key: 'summit', displayName: 'Summit Stays', legalName: 'Summit Stays Co. LLC', type: 'company', commissionPct: 5, supportEmail: 'stay@summitstays.example', supportPhone: '+1-970-555-0142', taxIdLast4: '4417' },
  { key: 'coastal', displayName: 'Coastal Escapes', legalName: 'Coastal Escapes Property Management LLC', type: 'property_manager', commissionPct: 4.5, supportEmail: 'guests@coastalescapes.example', supportPhone: '+1-850-555-0177', taxIdLast4: '9032' },
  { key: 'smoky', displayName: 'Ridgeline Cabins', legalName: 'Ridgeline Cabin Co.', type: 'property_manager', commissionPct: 5, supportEmail: 'hello@ridgelinecabins.example', supportPhone: '+1-865-555-0113', taxIdLast4: '2210' },
  { key: 'desert', displayName: 'Desert Bloom Rentals', legalName: 'Desert Bloom Rentals Inc.', type: 'company', commissionPct: 5.5, supportEmail: 'stay@desertbloom.example', supportPhone: '+1-480-555-0198', taxIdLast4: '7745' },
  { key: 'marla', displayName: 'Marla Whitfield', legalName: null, type: 'individual', commissionPct: 6, supportEmail: 'marla@whitfieldstays.example', supportPhone: '+1-512-555-0164', taxIdLast4: '1188' },
];
