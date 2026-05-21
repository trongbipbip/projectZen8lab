import 'reflect-metadata';
import * as bcrypt from 'bcrypt';
import { DataSource, IsNull, Repository } from 'typeorm';
import { BookingItem } from './bookings/booking-item.entity';
import { Booking } from './bookings/booking.entity';
import { Court, CourtStatus } from './courts/court.entity';
import { TimeSlot } from './time-slots/time-slot.entity';
import { User, UserRole } from './users/user.entity';

const dataSource = new DataSource({
  type: 'postgres',
  host: 'localhost',
  port: 5432,
  username: 'postgres',
  password: '123456',
  database: 'football_booking',
  entities: [User, Court, Booking, BookingItem, TimeSlot],
  synchronize: false,
});

async function upsertUser(
  repo: Repository<User>,
  data: {
    id: string;
    name: string;
    email: string;
    password: string;
    role: UserRole;
    phone?: string;
  },
) {
  const existing = await repo.findOne({ where: { email: data.email } });
  if (existing) return existing;

  const passwordHash = await bcrypt.hash(data.password, 10);
  return repo.save(
    repo.create({
      id: data.id,
      name: data.name,
      email: data.email,
      phone: data.phone ?? null,
      password_hash: passwordHash,
      role: data.role,
    }),
  );
}

async function upsertCourt(
  repo: Repository<Court>,
  data: {
    name: string;
    location: string;
    description: string;
    price_per_hour: string;
  },
) {
  const existing = await repo.findOne({
    where: { name: data.name, deleted_at: IsNull() },
  });
  if (existing) return existing;

  return repo.save(
    repo.create({
      ...data,
      status: CourtStatus.ACTIVE,
    }),
  );
}

async function resetApplicationData() {
  await dataSource.query(`
    TRUNCATE TABLE
      time_slots,
      booking_items,
      bookings,
      courts,
      users
    RESTART IDENTITY CASCADE
  `);
}

async function ensureBookingSlotIndexes() {
  await dataSource.query(
    'DROP INDEX IF EXISTS "UQ_booking_item_exact_slot"',
  );
  await dataSource.query(
    'DROP INDEX IF EXISTS "UQ_booking_item_active_exact_slot"',
  );
  await dataSource.query(`
    CREATE UNIQUE INDEX "UQ_booking_item_active_exact_slot"
    ON booking_items (court_id, booking_date, start_time, end_time)
    WHERE cancelled_at IS NULL
  `);
}

async function seed() {
  await dataSource.initialize();

  const userRepo = dataSource.getRepository(User);
  const courtRepo = dataSource.getRepository(Court);

  await resetApplicationData();
  await ensureBookingSlotIndexes();

  await upsertUser(userRepo, {
    id: '00000000-0000-4000-8000-000000000001',
    name: 'Admin Demo',
    email: 'admin@example.com',
    password: '123456',
    role: UserRole.ADMIN,
    phone: '0900000001',
  });

  await upsertUser(userRepo, {
    id: '00000000-0000-4000-8000-000000000002',
    name: 'User Demo',
    email: 'user@example.com',
    password: '123456',
    role: UserRole.USER,
    phone: '0900000002',
  });

  await Promise.all(
    [1, 2, 3, 4, 5].map((courtNumber) =>
      upsertCourt(courtRepo, {
        name: `San ${courtNumber}`,
        location: 'abc',
        description: `San ${courtNumber} trong cum san bong abc.`,
        price_per_hour: '300000.00',
      }),
    ),
  );

  console.log('Database reset and seeded for abc');
  console.log('Facility: abc');
  console.log('Courts  : San 1, San 2, San 3, San 4, San 5');
  console.log('Admin: admin@example.com / 123456');
  console.log('User : user@example.com / 123456');

  await dataSource.destroy();
}

seed().catch(async (error) => {
  console.error(error);
  if (dataSource.isInitialized) {
    await dataSource.destroy();
  }
  process.exit(1);
});
