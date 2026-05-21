import {
  Column,
  CreateDateColumn,
  Entity,
  JoinColumn,
  ManyToOne,
  OneToMany,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import { User } from '../users/user.entity';
import { BookingItem } from './booking-item.entity';

export enum BookingStatus {
  PENDING = 'pending',
  PAID = 'paid',
  CANCELLED = 'cancelled',
}

export enum PaymentStatus {
  UNPAID = 'unpaid',
  PENDING = 'pending',
  PAID = 'paid',
  EXPIRED = 'expired',
  CANCELLED = 'cancelled',
}

@Entity('bookings')
export class Booking {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column('uuid')
  user_id!: string;

  @ManyToOne(() => User)
  @JoinColumn({ name: 'user_id' })
  user!: User;

  @Column({ type: 'decimal', precision: 10, scale: 2 })
  total_price!: string;

  @Column({
    type: 'varchar',
    length: 15,
    default: BookingStatus.PENDING,
  })
  status!: BookingStatus;

  @Column({
    type: 'varchar',
    length: 15,
    default: PaymentStatus.UNPAID,
  })
  payment_status!: PaymentStatus;

  @Column({ type: 'bigint', nullable: true, unique: true })
  payos_order_code!: string | null;

  @Column({ type: 'varchar', length: 100, nullable: true })
  payos_payment_link_id!: string | null;

  @Column({ type: 'text', nullable: true })
  payos_checkout_url!: string | null;

  @Column({ type: 'text', nullable: true })
  payos_qr_code!: string | null;

  @Column({ type: 'timestamp', nullable: true })
  payment_expires_at!: Date | null;

  @Column({ type: 'timestamp', nullable: true })
  paid_at!: Date | null;

  @OneToMany(() => BookingItem, (item) => item.booking, { cascade: true })
  items!: BookingItem[];

  @CreateDateColumn()
  created_at!: Date;

  @UpdateDateColumn()
  updated_at!: Date;
}
