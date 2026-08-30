/**
 * Partner onboarding.
 *
 * The path from "I have a spare house" to a live listing, modelled as an
 * ordered, resumable wizard. Two ideas make it work:
 *
 *  1. The draft listing is a real `properties` row from step one. Every step
 *    PATCHes it, so a partner can leave at any point and come back to exactly
 *    where they were — there is no separate half-built draft format.
 *  2. Each step declares its own completion check. `progress()` runs all of
 *    them, which is what powers the checklist, the progress bar, and the
 *    server-side guard that refuses to publish an incomplete listing.
 */

import type { Account, OnboardingStep, Property, PropertyDetail } from '@vrbo/shared/types';
import { ONBOARDING_STEPS } from '@vrbo/shared/types';
import { unprocessable } from '@vrbo/shared/errors';
import { db as defaultDb, type Db } from '@vrbo/db/client';
import {
  accounts as accountRepo,
  properties as propertyRepo,
  rates as rateRepo,
  users as userRepo,
} from '@vrbo/db/repositories';

export type StepStatus = {
  step: OnboardingStep;
  label: string;
  description: string;
  complete: boolean;
  /** Why it is not complete yet — rendered under the step in the checklist. */
  blocker: string | null;
  /** Steps a partner may skip and still publish. */
  optional: boolean;
};

export type OnboardingProgress = {
  accountId: string;
  propertyId: string | null;
  steps: StepStatus[];
  completedCount: number;
  requiredCount: number;
  percent: number;
  nextStep: OnboardingStep | null;
  canPublish: boolean;
};

type StepDef = {
  step: OnboardingStep;
  label: string;
  description: string;
  optional?: boolean;
  check(ctx: { account: Account; detail: PropertyDetail | null }): string | null;
};

/**
 * The wizard. Each `check` returns null when satisfied, or the blocker text.
 * Adding a step is a single entry here — the UI renders whatever this exports.
 */
const STEPS: StepDef[] = [
  {
    step: 'account_type',
    label: 'About you',
    description: 'Tell us whether you are an individual owner, a company, or a property manager.',
    check: ({ account }) => (account.displayName.trim() ? null : 'Add the name guests will see.'),
  },
  {
    step: 'property_basics',
    label: 'Property basics',
    description: 'Property type, and how many guests it sleeps.',
    check: ({ detail }) =>
      !detail
        ? 'Start a listing first.'
        : detail.property.maxGuests >= 1 && detail.property.bedrooms >= 1
          ? null
          : 'Set the guest capacity and bedroom count.',
  },
  {
    step: 'location',
    label: 'Location',
    description: 'Where the property is. Guests see an approximate pin until they book.',
    check: ({ detail }) =>
      detail && detail.property.city && detail.property.country && detail.property.lat !== 0
        ? null
        : 'Add the address and drop the map pin.',
  },
  {
    step: 'layout',
    label: 'Rooms & beds',
    description: 'Which beds are in which room, so guests know who sleeps where.',
    check: ({ detail }) =>
      detail && detail.bedroomConfig.length > 0 ? null : 'Describe at least one sleeping area.',
  },
  {
    step: 'amenities',
    label: 'Amenities',
    description: 'What the property offers. These drive search filters.',
    check: ({ detail }) =>
      detail && detail.amenities.length >= 4 ? null : 'Select at least four amenities.',
  },
  {
    step: 'photos',
    label: 'Photos',
    description: 'At least five. The first is the cover image guests see in search.',
    check: ({ detail }) =>
      detail && detail.photos.length >= 5
        ? null
        : `Add ${5 - (detail?.photos.length ?? 0)} more photo(s).`,
  },
  {
    step: 'title_description',
    label: 'Title & description',
    description: 'What makes this place worth the trip.',
    check: ({ detail }) => {
      if (!detail) return 'Start a listing first.';
      if (detail.property.title.trim().length < 12) return 'Write a title of at least 12 characters.';
      if (detail.property.description.trim().length < 120) {
        return 'Write a description of at least 120 characters.';
      }
      return null;
    },
  },
  {
    step: 'pricing',
    label: 'Pricing',
    description: 'Your base nightly rate, cleaning fee and any extras.',
    check: ({ detail }) =>
      detail && detail.property.baseNightlyRate > 0 ? null : 'Set a base nightly rate.',
  },
  {
    step: 'availability',
    label: 'Availability',
    description: 'Minimum stay, notice period, and how far ahead guests can book.',
    check: ({ detail }) =>
      detail?.stayRule && detail.stayRule.minNights >= 1 ? null : 'Set your minimum stay.',
  },
  {
    step: 'policies',
    label: 'Rules & policies',
    description: 'House rules and the cancellation policy guests agree to.',
    check: ({ detail }) =>
      detail?.property.cancellationPolicyId && detail.houseRules
        ? null
        : 'Choose a cancellation policy.',
  },
  {
    step: 'payout',
    label: 'How you get paid',
    description: 'Where we send your earnings after each stay begins.',
    check: ({ account }) => (account.payoutMethodId ? null : 'Add a payout method.'),
  },
  {
    step: 'review',
    label: 'Review & publish',
    description: 'A final look before your listing goes live.',
    optional: true,
    check: () => null,
  },
];

export function stepDefinitions(): { step: OnboardingStep; label: string; description: string }[] {
  return STEPS.map((s) => ({ step: s.step, label: s.label, description: s.description }));
}

/**
 * Creates the partner account and the first draft listing in one go, and
 * grants the user the `host` role. This is what "add a customer" runs.
 */
export function startOnboarding(
  input: {
    userId: string;
    displayName: string;
    type?: Account['type'];
    legalName?: string | null;
    currency?: string;
  },
  db: Db = defaultDb(),
): { account: Account; property: Property } {
  return db.tx(() => {
    const account = accountRepo.createAccount(
      {
        displayName: input.displayName,
        legalName: input.legalName ?? null,
        type: input.type ?? 'individual',
        currency: input.currency ?? 'USD',
      },
      input.userId,
      db,
    );

    userRepo.grantRole(input.userId, 'host', db);
    const property = propertyRepo.createProperty({ accountId: account.id }, db);

    accountRepo.updateAccount(
      account.id,
      { onboardingStatus: 'in_progress', onboardingStep: 'property_basics' },
      db,
    );

    return { account: accountRepo.findAccountById(account.id, db)!, property };
  });
}

export function progress(
  accountId: string,
  propertyId: string | null,
  db: Db = defaultDb(),
): OnboardingProgress {
  const account = accountRepo.findAccountById(accountId, db);
  if (!account) throw unprocessable('Unknown account.');

  // Fall back to the account's first draft when no listing was named.
  const targetId =
    propertyId ??
    propertyRepo.listPropertiesByAccount(accountId, {}, db).find((p) => p.status === 'draft')?.id ??
    null;
  const detail = targetId ? (propertyRepo.loadPropertyDetail(targetId, db) ?? null) : null;

  const steps: StepStatus[] = STEPS.map((def) => {
    const blocker = def.check({ account, detail });
    return {
      step: def.step,
      label: def.label,
      description: def.description,
      complete: blocker === null,
      blocker,
      optional: def.optional ?? false,
    };
  });

  const required = steps.filter((s) => !s.optional);
  const completedCount = required.filter((s) => s.complete).length;
  const nextStep = steps.find((s) => !s.complete && !s.optional)?.step ?? null;

  return {
    accountId,
    propertyId: targetId,
    steps,
    completedCount,
    requiredCount: required.length,
    percent: required.length ? Math.round((completedCount / required.length) * 100) : 0,
    nextStep,
    canPublish: completedCount === required.length,
  };
}

/** Records which step the partner is on, so the wizard resumes in place. */
export function advanceTo(accountId: string, step: OnboardingStep, db: Db = defaultDb()): Account {
  if (!ONBOARDING_STEPS.includes(step)) throw unprocessable(`Unknown onboarding step "${step}".`);
  return accountRepo.updateAccount(accountId, { onboardingStep: step }, db)!;
}

/**
 * Publishes the listing, refusing if any required step is outstanding. The
 * blockers come back in the error so the UI can jump straight to the gap.
 */
export function publishListing(propertyId: string, db: Db = defaultDb()): Property {
  const property = propertyRepo.findPropertyById(propertyId, db);
  if (!property) throw unprocessable('Unknown listing.');

  const state = progress(property.accountId, propertyId, db);
  if (!state.canPublish) {
    const blockers = state.steps.filter((s) => !s.complete && !s.optional);
    throw unprocessable('This listing is not ready to publish yet.', {
      blockers: blockers.map((b) => ({ step: b.step, label: b.label, blocker: b.blocker })),
    });
  }

  return db.tx(() => {
    // Open a bookable calendar window if the listing has none yet.
    rateRepo.ensureAvailabilityRange(propertyId, todayISO(), plusDays(todayISO(), 540), db);

    const published = propertyRepo.setPropertyStatus(propertyId, 'published', db)!;
    accountRepo.updateAccount(
      property.accountId,
      { onboardingStatus: 'complete', onboardingStep: 'published', status: 'active' },
      db,
    );
    return published;
  });
}

export function unpublishListing(propertyId: string, db: Db = defaultDb()): Property {
  return propertyRepo.setPropertyStatus(propertyId, 'paused', db)!;
}

/** Adds another listing to an account that is already live. */
export function addListing(accountId: string, db: Db = defaultDb()): Property {
  return propertyRepo.createProperty({ accountId }, db);
}

function todayISO(): string {
  return new Date().toISOString().slice(0, 10);
}

function plusDays(date: string, days: number): string {
  return new Date(new Date(`${date}T00:00:00Z`).getTime() + days * 86_400_000)
    .toISOString()
    .slice(0, 10);
}
