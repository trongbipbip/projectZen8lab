import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AuthModule } from '../auth/auth.module';
import { Court } from '../courts/court.entity';
import { TimeSlot } from '../time-slots/time-slot.entity';
import { User } from '../users/user.entity';
import { UsersModule } from '../users/users.module';
import { BookingItem } from './booking-item.entity';
import { Booking } from './booking.entity';
import { BookingsController, PayOSWebhookController } from './bookings.controller';
import { BookingsService } from './bookings.service';

@Module({
  imports: [
    AuthModule,
    UsersModule,
    TypeOrmModule.forFeature([Booking, BookingItem, Court, TimeSlot, User]),
  ],
  controllers: [BookingsController, PayOSWebhookController],
  providers: [BookingsService],
})
export class BookingsModule {}
