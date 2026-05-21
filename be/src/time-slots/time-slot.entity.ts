import {
  Column,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  Unique,
} from 'typeorm';
import { Court } from '../courts/court.entity';
import { BookingItem } from '../bookings/booking-item.entity';

@Entity('time_slots')
@Unique('UQ_time_slot_exact', ['court_id', 'slot_date', 'start_time'])
@Index('IDX_time_slot_lookup', ['court_id', 'slot_date'])
export class TimeSlot {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column('uuid')
  court_id!: string;

  @ManyToOne(() => Court)
  @JoinColumn({ name: 'court_id' })
  court!: Court;

  @Column({ type: 'date' })
  slot_date!: string;

  @Column({ type: 'time' })
  start_time!: string;

  @Column({ type: 'time' })
  end_time!: string;

  @Column({ type: 'boolean', default: true })
  is_available!: boolean;

  @Column('uuid', { nullable: true })
  booking_item_id!: string | null;

  @ManyToOne(() => BookingItem, (item) => item.time_slots, {
    nullable: true,
    onDelete: 'SET NULL',
  })
  @JoinColumn({ name: 'booking_item_id' })
  booking_item!: BookingItem | null;
}
