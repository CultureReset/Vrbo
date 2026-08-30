/**
 * Demo reservations.
 *
 * Deliberately built by calling the real booking service rather than inserting
 * rows: every seeded reservation has a genuine frozen quote, real payment rows,
 * held calendar nights and an audit trail. If the seed can produce it, the
 * platform can produce it.
 *
 * Produces a spread that exercises every screen — completed stays with
 * reviews, arrivals this week, requests awaiting a decision, a cancellation
 * with its refund, and payout batches over the finished stays.
 */

import type { Booking, GuestCounts, ReviewCategories } from '@vrbo/shared/types';
import { addDays, nowISO, today } from '@vrbo/shared/dates';
import { db as defaultDb, type Db } from '@vrbo/db/client';
import {
  bookings as bookingRepo,
  messaging as messageRepo,
  properties as propertyRepo,
  rates as rateRepo,
  reviews as reviewRepo,
  users as userRepo,
} from '@vrbo/db/repositories';
import { createBooking, cancelBooking, complete, checkIn } from './booking/service.ts';
import { runPayout } from './payouts/service.ts';
import { generateTurnovers } from './housekeeping/service.ts';
import { housekeeping as hkRepo } from '@vrbo/db/repositories';

const TRAVELER_EMAILS = [
  'jordan@example.com',
  'sam@example.com',
  'lena@example.com',
  'marcus@example.com',
  'hana@example.com',
  'theo@example.com',
];

const REVIEW_BODIES = [
  'Exactly as described and spotlessly clean. The host answered every question within minutes, and check-in could not have been simpler. We would book again without hesitating.',
  'A genuinely lovely place. Photos do not quite capture how much light the main room gets in the afternoon. Kitchen had everything we needed to cook properly for six.',
  'Great location — we walked everywhere and never moved the car after the first day. The beds were comfortable and the whole place felt well looked after.',
  'We had a small issue with the heating on the first night and the host had someone out within the hour. That kind of response is worth a lot. Would stay again.',
  'Perfect for our group. Plenty of space to spread out, good wifi for the two of us who had to work a couple of mornings, and the outdoor space got used every evening.',
  'Comfortable, quiet and very well equipped. The check-in instructions were clear and the local recommendations the host left were genuinely good, not just the obvious spots.',
  'Beautiful property in a great spot. A couple of things were showing their age, but nothing that affected the stay. Host was communicative throughout.',
  'One of the better places we have rented. Thoughtful touches everywhere — good coffee, proper knives, enough towels. It is clear the owners actually stay here themselves.',
];

const GUEST_MESSAGES = [
  'Hi! Travelling with two other couples — is the hot tub available in November?',
  'Looking forward to this. Is there parking for two cars?',
  'We arrive late on the Friday, around 11pm. Is that alright for check-in?',
  'Any chance of an early check-in? Our flight lands at 11am.',
  'Is the pool heated in March? Travelling with young kids.',
];

const REVIEW_TITLES = [
  'Would absolutely stay again',
  'Exactly as advertised',
  'Great base for the week',
  'Lovely spot, great host',
  'Comfortable and well equipped',
  'Better than the photos',
];

export type DemoSeedResult = {
  bookings: number;
  completed: number;
  upcoming: number;
  pending: number;
  cancelled: number;
  reviews: number;
  payouts: number;
  staff: number;
  tasks: number;
};

export function seedDemo(db: Db = defaultDb(), opts: { log?: (m: string) => void } = {}): DemoSeedResult {
  const log = opts.log ?? (() => {});
  const now = today();

  const travelers = TRAVELER_EMAILS.map((email) => userRepo.findUserByEmail(email, db)).filter(
    (u): u is NonNullable<typeof u> => Boolean(u),
  );
  if (travelers.length === 0) throw new Error('Run the reference seed first — no travelers found.');

  const props = propertyRepo.listPublishedProperties(db);
  const result: DemoSeedResult = {
    bookings: 0,
    completed: 0,
    upcoming: 0,
    pending: 0,
    cancelled: 0,
    reviews: 0,
    payouts: 0,
    staff: 0,
    tasks: 0,
  };

  // Deterministic pseudo-randomness — the same seed every run, so screenshots
  // and tests do not shift underneath you.
  let counter = 0;
  const pick = <T,>(arr: T[], salt: number) => arr[(salt + counter) % arr.length];
  const rand = (salt: number, max: number) => (hash(`${salt}:${counter}`) % max);

  // --- Past stays, completed, with reviews --------------------------------
  props.forEach((property, pi) => {
    // Open the calendar backwards so historic nights can be held.
    rateRepo.ensureAvailabilityRange(property.id, addDays(now, -400), addDays(now, 2), db);

    const pastCount = 3 + (pi % 3); // 3–5 completed stays each
    let cursor = addDays(now, -(20 + rand(pi, 25)));

    for (let i = 0; i < pastCount; i++) {
      counter++;
      const nights = 3 + rand(pi + i, 6);
      const checkOut = cursor;
      const checkIn = addDays(checkOut, -nights);
      cursor = addDays(checkIn, -(6 + rand(i, 14)));

      const traveler = travelers[(pi + i) % travelers.length];
      const guests = guestsFor(property.maxGuests, pi + i);

      try {
        const { booking } = createBooking(
          {
            propertyId: property.id,
            travelerId: traveler.id,
            checkIn,
            checkOut,
            guests,
            createdByHost: true, // bypasses lead-time rules for historic dates
            source: i % 3 === 0 ? 'mobile' : 'web',
            asOf: addDays(checkIn, -45),
            guest: {
              firstName: traveler.firstName,
              lastName: traveler.lastName,
              email: traveler.email,
              phone: traveler.phone,
            },
          },
          db,
        );
        result.bookings++;

        // Walk it through the lifecycle exactly as the scheduler would.
        checkIn_(booking, db);
        complete(booking.id, db);
        result.completed++;

        // Most stays get reviewed; leaving a few unreviewed is realistic.
        if (i % 4 !== 3) {
          seedReview(booking, traveler.id, pi + i, db);
          result.reviews++;
        }
      } catch {
        // A date collision with an earlier seeded stay — skip and move on.
      }
    }
  });
  log(`Seeded ${result.completed} completed stays and ${result.reviews} reviews`);

  // --- Upcoming confirmed stays -------------------------------------------
  props.forEach((property, pi) => {
    const upcomingCount = 2 + (pi % 3);
    let cursor = addDays(now, 3 + rand(pi, 10));

    for (let i = 0; i < upcomingCount; i++) {
      counter++;
      const nights = 3 + rand(pi + i, 7);
      const checkIn = cursor;
      const checkOut = addDays(checkIn, nights);
      cursor = addDays(checkOut, 4 + rand(i, 20));

      const traveler = travelers[(pi + i + 2) % travelers.length];

      try {
        createBooking(
          {
            propertyId: property.id,
            travelerId: traveler.id,
            checkIn,
            checkOut,
            guests: guestsFor(property.maxGuests, pi + i + 1),
            createdByHost: true,
            source: i % 2 === 0 ? 'mobile' : 'web',
            guestMessage: i === 0 ? pick(GUEST_MESSAGES, pi) : null,
            guest: {
              firstName: traveler.firstName,
              lastName: traveler.lastName,
              email: traveler.email,
              phone: traveler.phone,
            },
          },
          db,
        );
        result.bookings++;
        result.upcoming++;
      } catch {
        /* collision — skip */
      }
    }
  });
  log(`Seeded ${result.upcoming} upcoming reservations`);

  // --- Pending requests on the non-instant-book listings -------------------
  for (const property of props.filter((p) => !p.instantBook).slice(0, 5)) {
    counter++;
    const checkIn = addDays(now, 40 + rand(1, 60));
    const checkOut = addDays(checkIn, 4);
    const traveler = travelers[counter % travelers.length];

    try {
      createBooking(
        {
          propertyId: property.id,
          travelerId: traveler.id,
          checkIn,
          checkOut,
          guests: guestsFor(property.maxGuests, counter),
          guestMessage: pick(GUEST_MESSAGES, counter),
          source: 'mobile',
          guest: {
            firstName: traveler.firstName,
            lastName: traveler.lastName,
            email: traveler.email,
            phone: traveler.phone,
          },
        },
        db,
      );
      result.bookings++;
      result.pending++;
    } catch {
      /* collision — skip */
    }
  }
  log(`Seeded ${result.pending} pending requests`);

  // --- A cancellation, so the refund path has real data --------------------
  const cancellable = bookingRepo.listBookings(
    { statuses: ['confirmed'], from: addDays(now, 30), limit: 3, order: 'check_in ASC' },
    db,
  );
  for (const booking of cancellable.slice(0, 2)) {
    try {
      cancelBooking(
        booking.id,
        booking.travelerId,
        { reason: 'Change of plans — work trip moved.' },
        db,
      );
      result.cancelled++;
    } catch {
      /* not cancellable — skip */
    }
  }
  log(`Seeded ${result.cancelled} cancellations`);

  // --- Payout batches over the completed stays -----------------------------
  const accountIds = [...new Set(props.map((p) => p.accountId))];
  for (const accountId of accountIds) {
    try {
      if (runPayout(accountId, now, db)) result.payouts++;
    } catch {
      /* no payout method or nothing payable */
    }
  }
  log(`Seeded ${result.payouts} payout batches`);

  seedHostReplies(db);

  // --- Housekeeping ---------------------------------------------------------
  const accounts = [...new Set(props.map((p) => p.accountId))];
  for (const accountId of accounts) {
    result.staff += seedCleaners(accountId, props.filter((p) => p.accountId === accountId).map((p) => p.id), db);
    seedTurnoverTemplate(accountId, db);
    const generated = generateTurnovers(accountId, { from: addDays(now, -30), to: addDays(now, 45) }, db);
    result.tasks += generated.created;
  }
  assignAndProgressTasks(db);
  log(`Seeded ${result.staff} cleaners and ${result.tasks} housekeeping tasks`);

  return result;
}

// ---------------------------------------------------------------------------

/** Moves a booking to checked_in without the scheduler's date guard. */
function checkIn_(booking: Booking, db: Db): void {
  try {
    checkIn(booking.id, db);
  } catch {
    /* already advanced */
  }
}

function seedReview(booking: Booking, travelerId: string, salt: number, db: Db): void {
  const overall = [5, 5, 5, 4, 5, 4, 5, 3][salt % 8];
  const categories: ReviewCategories = {
    cleanliness: clamp(overall + jitter(salt, 1)),
    accuracy: clamp(overall + jitter(salt, 2)),
    checkIn: clamp(overall + jitter(salt, 3)),
    communication: clamp(overall + jitter(salt, 4)),
    location: clamp(overall + jitter(salt, 5)),
    value: clamp(overall + jitter(salt, 6)),
  };

  const review = reviewRepo.createReview(
    {
      bookingId: booking.id,
      propertyId: booking.propertyId,
      authorId: travelerId,
      direction: 'guest_to_host',
      overall,
      categories,
      title: REVIEW_TITLES[salt % REVIEW_TITLES.length],
      body: REVIEW_BODIES[salt % REVIEW_BODIES.length],
    },
    db,
  );

  // Historic reviews are past their double-blind window, so publish them.
  reviewRepo.publishReview(review.id, db);

  // A host responds to roughly every third review.
  if (salt % 3 === 0) {
    reviewRepo.respondToReview(
      review.id,
      'Thank you — it was a pleasure hosting you. You are welcome back any time.',
      db,
    );
  }
}

/** Gives a few threads a host reply, so the inbox is not all one-sided. */
function seedHostReplies(db: Db): void {
  const conversations = messageRepo.listConversations({ limit: 40 }, db);
  const replies = [
    'Thanks for getting in touch — yes, that works. I will send door codes the day before you arrive.',
    'Happy to help. The hot tub is open year-round and we top up the chemicals between every stay.',
    'That is fine. There is parking for two cars on the driveway, no permit needed.',
    'Late arrival is no problem at all — the lockbox is lit and I will leave the porch light on.',
  ];

  conversations.forEach((conversation, i) => {
    if (i % 3 !== 0) return;
    const existing = messageRepo.listMessages(conversation.id, {}, db);
    // Only reply where a guest actually wrote something.
    if (!existing.some((m) => m.senderRole === 'traveler')) return;
    if (existing.some((m) => m.senderRole === 'host')) return;

    const owner = db.get<{ user_id: string }>(
      "SELECT user_id FROM account_members WHERE account_id = ? AND role = 'owner' LIMIT 1",
      [conversation.accountId],
    );
    if (!owner) return;

    messageRepo.addMessage(
      {
        conversationId: conversation.id,
        senderId: owner.user_id,
        senderRole: 'host',
        body: replies[i % replies.length],
      },
      db,
    );
  });
}

const CLEANER_NAMES = [
  ['Rosa Delgado', 'cleaner', 9500],
  ['Ana Beltrán', 'cleaner', 9000],
  ['Dmitri Volkov', 'maintenance', 12000],
  ['Grace Adeyemi', 'cleaner', 9500],
  ['Tom Hargreaves', 'inspector', 7500],
] as const;

/** Two or three cleaners per account, one of them scoped to a single property. */
function seedCleaners(accountId: string, propertyIds: string[], db: Db): number {
  const count = Math.min(3, Math.max(2, propertyIds.length));
  const palette = ['#2f6fa8', '#b8532c', '#2c9464', '#8a5a00', '#6b4f9e'];

  for (let i = 0; i < count; i++) {
    const [name, role, rate] = CLEANER_NAMES[(propertyIds.length + i) % CLEANER_NAMES.length];
    hkRepo.createStaff(
      {
        accountId,
        name,
        role: role as 'cleaner',
        phone: `+1-555-01${String(10 + i).padStart(2, '0')}`,
        email: `${name.split(' ')[0].toLowerCase()}@cleaners.example`,
        // The last one is scoped to a single property, so the permission path
        // has real data behind it.
        propertyIds: i === count - 1 && propertyIds.length > 1 ? [propertyIds[0]] : [],
        defaultRate: rate,
        color: palette[i % palette.length],
      },
      db,
    );
  }
  return count;
}

function seedTurnoverTemplate(accountId: string, db: Db): void {
  const items = [
    ['Strip and remake all beds', null],
    ['Wash, dry and put away all linens', null],
    ['Clean and sanitise the kitchen', 'Kitchen'],
    ['Empty the fridge of guest food', 'Kitchen'],
    ['Deep clean every bathroom', 'Bathrooms'],
    ['Vacuum and mop all floors', null],
    ['Take out all rubbish and recycling', null],
    ['Restock consumables and toiletries', null],
    ['Check for damage and report anything found', null],
    ['Reset thermostat, close windows, lock up', null],
  ] as const;

  hkRepo.createTemplate(
    {
      accountId,
      propertyId: null,
      name: 'Standard turnover',
      kind: 'turnover',
      items: items.map(([label, room], i) => ({ id: `chk_${i}`, label, room, required: i < 8 })),
      durationMin: 150,
      active: true,
    },
    db,
  );
}

/**
 * Puts the seeded tasks into a realistic spread of states: past jobs finished
 * and verified, today's in progress, upcoming ones assigned, and a couple left
 * unassigned so the board has something to act on.
 */
function assignAndProgressTasks(db: Db): void {
  const now = today();
  const tasks = hkRepo.listTasks({ limit: 500 }, db);

  tasks.forEach((task, i) => {
    const staff = hkRepo
      .listStaff(task.accountId, {}, db)
      .filter((s) => hkRepo.staffCoversProperty(s, task.propertyId));
    if (staff.length === 0) return;

    // Leave roughly one in seven unassigned — that is the queue a manager works.
    if (i % 7 === 6 && task.dueDate >= now) return;

    const person = staff[i % staff.length];
    const past = task.dueDate < now;
    const isToday = task.dueDate === now;

    const checklist = task.checklist.map((item, idx) => ({
      ...item,
      done: past || (isToday && idx < Math.ceil(task.checklist.length / 2)),
      doneAt: past || (isToday && idx < Math.ceil(task.checklist.length / 2)) ? nowISO() : null,
    }));

    hkRepo.updateTask(
      task.id,
      {
        staffId: person.id,
        cost: person.defaultRate,
        checklist,
        status: past ? (i % 3 === 0 ? 'verified' : 'done') : isToday ? 'in_progress' : 'assigned',
        startedAt: past || isToday ? nowISO() : null,
        completedAt: past ? nowISO() : null,
        verifiedAt: past && i % 3 === 0 ? nowISO() : null,
      },
      db,
    );
  });
}

function guestsFor(maxGuests: number, salt: number): GuestCounts {
  const adults = Math.max(1, Math.min(maxGuests, 2 + (hash(String(salt)) % Math.max(1, maxGuests - 1))));
  const children = maxGuests - adults >= 2 && salt % 3 === 0 ? 2 : 0;
  return { adults, children, infants: 0, pets: 0 };
}

function jitter(salt: number, offset: number): number {
  return (hash(`${salt}-${offset}`) % 3) - 1;
}

function clamp(n: number): number {
  return Math.max(1, Math.min(5, n));
}

function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h);
}
