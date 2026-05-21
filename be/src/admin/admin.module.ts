import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AuthModule } from '../auth/auth.module';
import { BookingItem } from '../bookings/booking-item.entity';
import { Booking } from '../bookings/booking.entity';
import { Court } from '../courts/court.entity';
import { RedisModule } from '../redis/redis.module';
import { TimeSlot } from '../time-slots/time-slot.entity';
import { User } from '../users/user.entity';
import { UsersModule } from '../users/users.module';
import { AdminController } from './admin.controller';
import { AdminService } from './admin.service';

@Module({
  imports: [
    AuthModule,
    UsersModule,
    RedisModule,
    TypeOrmModule.forFeature([Booking, BookingItem, Court, TimeSlot, User]),
  ],
  controllers: [AdminController],
  providers: [AdminService],
})
export class AdminModule {}
