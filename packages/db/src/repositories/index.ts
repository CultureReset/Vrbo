/**
 * Repository layer.
 *
 * Every SQL statement in the platform lives behind one of these modules.
 * Services in `@vrbo/core` compose repositories; they never write SQL, which
 * is what makes the storage engine replaceable.
 */

export * as users from './users.ts';
export * as accounts from './accounts.ts';
export * as properties from './properties.ts';
export * as rates from './rates.ts';
export * as bookings from './bookings.ts';
export * as payments from './payments.ts';
export * as messaging from './messaging.ts';
export * as reviews from './reviews.ts';
export * as misc from './misc.ts';
export * as housekeeping from './housekeeping.ts';
