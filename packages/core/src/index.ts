/**
 * Core domain layer.
 *
 * Importing this package installs the default module implementations, so a
 * consumer gets a working platform with one import. Everything commercial is
 * swappable — see `./modules/registry.ts`.
 */

import './bootstrap.ts';

export * from './modules/registry.ts';
export { installDefaultModules } from './bootstrap.ts';

// Pricing
export * from './pricing/quote.ts';
export * as pricingEngines from './pricing/engines.ts';

// Availability
export * from './availability/rules.ts';
export * from './availability/calendar.ts';

// Search
export * from './search/service.ts';
export { relevanceRanking, noopRanking } from './search/ranking.ts';

// Services
export * as bookingService from './booking/service.ts';
export * as cancellation from './booking/cancellation.ts';
export * as paymentService from './payments/service.ts';
export * as paymentCharge from './payments/charge.ts';
export * from './payments/provider.ts';
export * as housekeeping from './housekeeping/service.ts';
export * as payoutService from './payouts/service.ts';
export * as messagingService from './messaging/service.ts';
export * as reviewService from './reviews/service.ts';
export * as onboarding from './onboarding/service.ts';
export * as icalService from './ical/service.ts';
export * as analytics from './analytics/service.ts';
export * as jobs from './jobs/scheduler.ts';
