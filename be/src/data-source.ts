import { DataSource } from 'typeorm';
import { BookingItem } from './bookings/booking-item.entity';
import { Booking } from './bookings/booking.entity';
import { Court } from './courts/court.entity';
import { TimeSlot } from './time-slots/time-slot.entity';
import { User } from './users/user.entity';

export default new DataSource({
  type: 'postgres',
  host: process.env.DB_HOST ?? 'localhost',
  port: Number(process.env.DB_PORT ?? 5432),
  username: process.env.DB_USERNAME ?? 'postgres',
  password: process.env.DB_PASSWORD ?? '123456',
  database: process.env.DB_DATABASE ?? 'football_booking',
  entities: [Booking, BookingItem, Court, TimeSlot, User],
  migrations: [__dirname + '/migrations/*{.ts,.js}'],
  synchronize: false,
});
