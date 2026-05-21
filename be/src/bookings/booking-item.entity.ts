import {
  Column,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  OneToMany,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { Court } from '../courts/court.entity';
import { TimeSlot } from '../time-slots/time-slot.entity';
import { Booking } from './booking.entity';

@Entity('booking_items')
@Index('UQ_booking_item_active_exact_slot', [
  'court_id',
  'booking_date',
  'start_time',
  'end_time',
], {
  unique: true,
  where: 'cancelled_at IS NULL',
})
@Index('IDX_booking_item_lookup', ['court_id', 'booking_date'])
export class BookingItem {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column('uuid')
  booking_id!: string;

  @ManyToOne(() => Booking, (booking) => booking.items, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'booking_id' })
  booking!: Booking;

  @Column('uuid')
  court_id!: string;

  @ManyToOne(() => Court)
  @JoinColumn({ name: 'court_id' })
  court!: Court;

  @Column({ type: 'date' })
  booking_date!: string;

  @Column({ type: 'time' })
  start_time!: string;

  @Column({ type: 'time' })
  end_time!: string;

  @Column({ type: 'decimal', precision: 10, scale: 2 })
  item_price!: string;

  @Column({ type: 'timestamp', nullable: true })
  cancelled_at!: Date | null;

  @OneToMany(() => TimeSlot, (slot) => slot.booking_item)
  time_slots!: TimeSlot[];
}
