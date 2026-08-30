/**
 * Per-table codecs.
 *
 * Declares only the columns whose SQL representation differs from the domain
 * shape — booleans stored as 0/1, arrays stored as CSV, objects stored as JSON.
 * Every other column round-trips untouched. Repositories and the seed both
 * read from here, so there is exactly one definition of "how is this stored".
 */

import type { Codec } from './client.ts';

export const userCodec: Codec = { roles: 'csv' };

export const accountCodec: Codec = {};

export const accountMemberCodec: Codec = { property_ids: 'csv' };

export const payoutMethodCodec: Codec = { is_default: 'bool' };

export const cancellationPolicyCodec: Codec = {
  tiers: 'json',
  refund_cleaning_always: 'bool',
  refund_service_fee: 'bool',
};

export const propertyCodec: Codec = { instant_book: 'bool' };

export const photoCodec: Codec = {};

export const amenityCodec: Codec = { filterable: 'bool' };

export const bedroomCodec: Codec = { beds: 'json' };

export const houseRulesCodec: Codec = {
  pets_allowed: 'bool',
  smoking_allowed: 'bool',
  events_allowed: 'bool',
  children_welcome: 'bool',
};

export const availabilityCodec: Codec = {};

export const rateRuleCodec: Codec = { enabled: 'bool' };

export const stayRuleCodec: Codec = { check_in_days: 'csv', check_out_days: 'csv' };

export const losDiscountCodec: Codec = { enabled: 'bool' };

export const promotionCodec: Codec = { enabled: 'bool' };

export const feeCodec: Codec = { taxable: 'bool', refundable: 'bool', enabled: 'bool' };

export const taxCodec: Codec = { applies_to: 'csv', enabled: 'bool' };

export const bookingCodec: Codec = { guests: 'json', quote: 'json' };

export const bookingGuestCodec: Codec = { is_primary: 'bool' };

export const paymentCodec: Codec = {};

export const refundCodec: Codec = {};

export const payoutCodec: Codec = {};

export const payoutLineCodec: Codec = {};

export const conversationCodec: Codec = {};

export const messageCodec: Codec = { attachments: 'json' };

export const reviewCodec: Codec = { categories: 'json' };

export const wishlistCodec: Codec = {};

export const savedSearchCodec: Codec = { params: 'json', alerts_enabled: 'bool' };

export const channelCodec: Codec = { enabled: 'bool' };

export const auditCodec: Codec = { changes: 'json' };

export const staffCodec: Codec = { property_ids: 'csv', active: 'bool' };

export const taskTemplateCodec: Codec = { items: 'json', active: 'bool' };

export const taskCodec: Codec = {
  checklist: 'json',
  photos: 'json',
  is_same_day: 'bool',
};

export const taskEventCodec: Codec = {};

/** Lookup by table name, used by generic helpers and the admin data browser. */
export const CODECS: Record<string, Codec> = {
  users: userCodec,
  accounts: accountCodec,
  account_members: accountMemberCodec,
  payout_methods: payoutMethodCodec,
  cancellation_policies: cancellationPolicyCodec,
  properties: propertyCodec,
  property_photos: photoCodec,
  amenities: amenityCodec,
  property_amenities: {},
  bedrooms: bedroomCodec,
  house_rules: houseRulesCodec,
  availability_days: availabilityCodec,
  rate_rules: rateRuleCodec,
  stay_rules: stayRuleCodec,
  los_discounts: losDiscountCodec,
  promotions: promotionCodec,
  fee_definitions: feeCodec,
  tax_definitions: taxCodec,
  bookings: bookingCodec,
  booking_guests: bookingGuestCodec,
  payments: paymentCodec,
  refunds: refundCodec,
  payouts: payoutCodec,
  payout_lines: payoutLineCodec,
  conversations: conversationCodec,
  messages: messageCodec,
  reviews: reviewCodec,
  wishlists: wishlistCodec,
  saved_searches: savedSearchCodec,
  channel_connections: channelCodec,
  audit_events: auditCodec,
  staff: staffCodec,
  task_templates: taskTemplateCodec,
  tasks: taskCodec,
  task_events: taskEventCodec,
};
