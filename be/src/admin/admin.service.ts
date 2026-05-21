import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import Redis from 'ioredis';
import { Brackets, DataSource, In, IsNull, Repository } from 'typeorm';
import { BookingItem } from '../bookings/booking-item.entity';
import { Booking, BookingStatus, PaymentStatus } from '../bookings/booking.entity';
import { Court } from '../courts/court.entity';
import { REDIS_CLIENT } from '../redis/redis.module';
import { TimeSlot } from '../time-slots/time-slot.entity';
import { User, UserRole } from '../users/user.entity';

type Query = Record<string, string | undefined>;

@Injectable()
export class AdminService {
  constructor(
    private readonly dataSource: DataSource,
    @InjectRepository(Booking)
    private readonly bookingRepo: Repository<Booking>,
    @InjectRepository(BookingItem)
    private readonly bookingItemRepo: Repository<BookingItem>,
    @InjectRepository(Court)
    private readonly courtRepo: Repository<Court>,
    @InjectRepository(User)
    private readonly userRepo: Repository<User>,
    @Inject(REDIS_CLIENT)
    private readonly redis: Redis,
  ) {}

  async dashboard() {
    const [
      totalBookings,
      activeBookings,
      cancelledBookings,
      pendingPayments,
      revenue,
      recentBookings,
      utilization,
      trends,
    ] = await Promise.all([
      this.bookingRepo.count(),
      this.bookingRepo
        .createQueryBuilder('booking')
        .where('booking.status != :cancelled', {
          cancelled: BookingStatus.CANCELLED,
        })
        .getCount(),
      this.bookingRepo.count({ where: { status: BookingStatus.CANCELLED } }),
      this.bookingRepo.count({ where: { payment_status: PaymentStatus.PENDING } }),
      this.totalRevenue(),
      this.recentBookings(10),
      this.courtUtilization(),
      this.bookingTrends(),
    ]);

    return {
      total_bookings: totalBookings,
      active_bookings: activeBookings,
      cancelled_bookings: cancelledBookings,
      pending_payments: pendingPayments,
      total_revenue: revenue,
      recent_bookings: recentBookings,
      court_utilization: utilization,
      booking_trends: trends,
    };
  }

  async findBookings(query: Query) {
    const { page, limit } = this.pagination(query);
    const qb = this.bookingRepo
      .createQueryBuilder('booking')
      .leftJoinAndSelect('booking.user', 'user')
      .leftJoinAndSelect('booking.items', 'item')
      .leftJoinAndSelect('item.court', 'court');

    if (query.status) {
      qb.andWhere('booking.status = :status', { status: query.status });
    }
    if (query.payment_status) {
      qb.andWhere('booking.payment_status = :paymentStatus', {
        paymentStatus: query.payment_status,
      });
    }
    if (query.from) {
      qb.andWhere('booking.created_at >= :from', { from: query.from });
    }
    if (query.to) {
      qb.andWhere('booking.created_at < (:to::date + INTERVAL \'1 day\')', {
        to: query.to,
      });
    }
    if (query.q?.trim()) {
      const keyword = `%${query.q.trim()}%`;
      qb.andWhere(
        new Brackets((sub) => {
          sub
            .where('booking.id::text ILIKE :keyword', { keyword })
            .orWhere('user.email ILIKE :keyword', { keyword })
            .orWhere('user.name ILIKE :keyword', { keyword })
            .orWhere('court.name ILIKE :keyword', { keyword });
        }),
      );
    }

    const [data, total] = await qb
      .orderBy('booking.created_at', 'DESC')
      .skip((page - 1) * limit)
      .take(limit)
      .getManyAndCount();

    return this.page(data.map((booking) => this.sanitizeBooking(booking)), total, page, limit);
  }

  async findBooking(id: string) {
    const booking = await this.bookingRepo.findOne({
      where: { id },
      relations: { user: true, items: { court: true } },
    });

    if (!booking) {
      throw new NotFoundException('Booking not found');
    }

    const conflicts = await this.findBookingConflicts(booking);
    return { ...this.sanitizeBooking(booking), conflicts };
  }

  async cancelBooking(id: string, actorId: string, reason?: string) {
    return this.dataSource.transaction(async (manager) => {
      const booking = await manager.findOne(Booking, {
        where: { id },
        lock: { mode: 'pessimistic_write' },
      });

      if (!booking) {
        throw new NotFoundException('Booking not found');
      }
      if (booking.status === BookingStatus.CANCELLED) {
        return booking;
      }

      booking.status = BookingStatus.CANCELLED;
      if (booking.payment_status !== PaymentStatus.PAID) {
        booking.payment_status = PaymentStatus.CANCELLED;
      }

      await manager.save(booking);

      const items = await manager.find(BookingItem, {
        where: { booking_id: booking.id },
      });
      const itemIds = items.map((item) => item.id);
      if (itemIds.length) {
        await manager.update(
          BookingItem,
          { id: In(itemIds) },
          { cancelled_at: new Date() },
        );
        await manager.update(
          TimeSlot,
          { booking_item_id: In(itemIds) },
          { is_available: true, booking_item_id: null },
        );
      }

      void actorId;
      void reason;
      return booking;
    });
  }

  async findUsers(query: Query) {
    const { page, limit } = this.pagination(query);
    const qb = this.userRepo
      .createQueryBuilder('user')
      .where('user.deleted_at IS NULL');

    if (query.role) {
      qb.andWhere('user.role = :role', { role: query.role });
    }
    if (query.status === 'blocked') {
      qb.andWhere('user.blocked_at IS NOT NULL');
    }
    if (query.status === 'active') {
      qb.andWhere('user.blocked_at IS NULL');
    }
    if (query.q?.trim()) {
      const keyword = `%${query.q.trim()}%`;
      qb.andWhere(
        new Brackets((sub) => {
          sub
            .where('user.email ILIKE :keyword', { keyword })
            .orWhere('user.name ILIKE :keyword', { keyword })
            .orWhere('user.phone ILIKE :keyword', { keyword });
        }),
      );
    }

    const [data, total] = await qb
      .select([
        'user.id',
        'user.name',
        'user.email',
        'user.phone',
        'user.role',
        'user.created_at',
        'user.updated_at',
        'user.blocked_at',
      ])
      .orderBy('user.created_at', 'DESC')
      .skip((page - 1) * limit)
      .take(limit)
      .getManyAndCount();

    return this.page(data, total, page, limit);
  }

  async findUser(id: string) {
    const user = await this.userRepo.findOne({
      where: { id, deleted_at: IsNull() },
      select: {
        id: true,
        name: true,
        email: true,
        phone: true,
        role: true,
        created_at: true,
        updated_at: true,
        blocked_at: true,
        deleted_at: true,
      },
    });

    if (!user) {
      throw new NotFoundException('User not found');
    }

    const bookings = await this.bookingRepo.find({
      where: { user_id: id },
      relations: { items: { court: true } },
      order: { created_at: 'DESC' },
      take: 20,
    });

    return {
      user,
      recent_bookings: bookings,
      payment_history: bookings
        .filter((booking) => booking.payos_order_code)
        .map((booking) => this.paymentSummary(booking)),
    };
  }

  async blockUser(id: string, actorId: string) {
    if (id === actorId) {
      throw new ConflictException('Admins cannot block themselves');
    }

    const user = await this.userRepo.findOne({
      where: { id, deleted_at: IsNull() },
    });
    if (!user) {
      throw new NotFoundException('User not found');
    }

    if (user.role === UserRole.ADMIN) {
      await this.assertAnotherActiveAdmin(id);
    }

    user.blocked_at = user.blocked_at ?? new Date();
    user.updated_at = new Date();
    return this.sanitizeUser(await this.userRepo.save(user));
  }

  async unblockUser(id: string) {
    const user = await this.userRepo.findOne({
      where: { id, deleted_at: IsNull() },
    });
    if (!user) {
      throw new NotFoundException('User not found');
    }

    user.blocked_at = null;
    user.updated_at = new Date();
    return this.sanitizeUser(await this.userRepo.save(user));
  }

  async updateUserRole(id: string, actorId: string, role?: UserRole) {
    if (!role || !Object.values(UserRole).includes(role)) {
      throw new BadRequestException('Invalid role');
    }
    if (id === actorId && role !== UserRole.ADMIN) {
      throw new ConflictException('Admins cannot demote themselves');
    }

    const user = await this.userRepo.findOne({
      where: { id, deleted_at: IsNull() },
    });
    if (!user) {
      throw new NotFoundException('User not found');
    }

    if (user.role === UserRole.ADMIN && role !== UserRole.ADMIN) {
      await this.assertAnotherActiveAdmin(id);
    }

    user.role = role;
    user.updated_at = new Date();
    return this.sanitizeUser(await this.userRepo.save(user));
  }

  async findPayments(query: Query) {
    const { page, limit } = this.pagination(query);
    const qb = this.bookingRepo
      .createQueryBuilder('booking')
      .leftJoinAndSelect('booking.user', 'user')
      .where(
        new Brackets((sub) => {
          sub
            .where('booking.payos_order_code IS NOT NULL')
            .orWhere('booking.payment_status IN (:...statuses)', {
              statuses: [
                PaymentStatus.PENDING,
                PaymentStatus.PAID,
                PaymentStatus.EXPIRED,
                PaymentStatus.CANCELLED,
              ],
            });
        }),
      );

    if (query.payment_status) {
      qb.andWhere('booking.payment_status = :paymentStatus', {
        paymentStatus: query.payment_status,
      });
    }
    if (query.q?.trim()) {
      const keyword = `%${query.q.trim()}%`;
      qb.andWhere(
        new Brackets((sub) => {
          sub
            .where('booking.payos_order_code::text ILIKE :keyword', { keyword })
            .orWhere('booking.payos_payment_link_id ILIKE :keyword', { keyword })
            .orWhere('user.email ILIKE :keyword', { keyword });
        }),
      );
    }

    const [bookings, total] = await qb
      .orderBy('booking.updated_at', 'DESC')
      .skip((page - 1) * limit)
      .take(limit)
      .getManyAndCount();

    return this.page(
      bookings.map((booking) => this.paymentSummary(booking)),
      total,
      page,
      limit,
    );
  }

  async reports(query: Query) {
    const from = query.from || new Date(Date.now() - 30 * 86400000).toISOString().slice(0, 10);
    const to = query.to || new Date().toISOString().slice(0, 10);

    const [revenue, mostBookedCourts, peakTimes, cancellationRate, trends] =
      await Promise.all([
        this.totalRevenue(from, to),
        this.mostBookedCourts(from, to),
        this.peakTimes(from, to),
        this.cancellationRate(from, to),
        this.bookingTrends(from, to),
      ]);

    return {
      from,
      to,
      revenue,
      most_booked_courts: mostBookedCourts,
      peak_booking_times: peakTimes,
      cancellation_rate: cancellationRate,
      booking_trends: trends,
    };
  }

  async health() {
    const [db, redis, heldSlots] = await Promise.all([
      this.dataSource.query('SELECT 1 AS ok').then(() => 'ok').catch(() => 'error'),
      this.redis.ping().then(() => 'ok').catch(() => 'error'),
      this.countRedisKeys('booking-lock:*'),
    ]);

    return {
      database: db,
      redis,
      held_slots: heldSlots,
      checked_at: new Date().toISOString(),
    };
  }

  private async recentBookings(limit: number) {
    const bookings = await this.bookingRepo.find({
      relations: { user: true, items: { court: true } },
      order: { created_at: 'DESC' },
      take: limit,
    });

    return bookings.map((booking) => this.sanitizeBooking(booking));
  }

  private async totalRevenue(from?: string, to?: string) {
    const qb = this.bookingRepo
      .createQueryBuilder('booking')
      .select('COALESCE(SUM(booking.total_price), 0)', 'total')
      .where('booking.payment_status = :paid', { paid: PaymentStatus.PAID });

    if (from) qb.andWhere('booking.created_at >= :from', { from });
    if (to) {
      qb.andWhere('booking.created_at < (:to::date + INTERVAL \'1 day\')', {
        to,
      });
    }

    const raw = await qb.getRawOne<{ total: string }>();
    return Number(raw?.total ?? 0);
  }

  private async courtUtilization() {
    return this.bookingItemRepo
      .createQueryBuilder('item')
      .innerJoin('item.booking', 'booking')
      .innerJoin('item.court', 'court')
      .select('court.id', 'court_id')
      .addSelect('court.name', 'court_name')
      .addSelect('COUNT(item.id)', 'booking_count')
      .where('item.cancelled_at IS NULL')
      .andWhere('booking.status != :cancelled', {
        cancelled: BookingStatus.CANCELLED,
      })
      .groupBy('court.id')
      .addGroupBy('court.name')
      .orderBy('booking_count', 'DESC')
      .limit(10)
      .getRawMany();
  }

  private async bookingTrends(from?: string, to?: string) {
    const qb = this.bookingRepo
      .createQueryBuilder('booking')
      .select("DATE_TRUNC('day', booking.created_at)", 'day')
      .addSelect('COUNT(booking.id)', 'booking_count')
      .addSelect(
        `COUNT(*) FILTER (WHERE booking.status = '${BookingStatus.CANCELLED}')`,
        'cancelled_count',
      )
      .groupBy('day')
      .orderBy('day', 'ASC')
      .limit(60);

    if (from) qb.andWhere('booking.created_at >= :from', { from });
    if (to) {
      qb.andWhere('booking.created_at < (:to::date + INTERVAL \'1 day\')', {
        to,
      });
    }

    return qb.getRawMany();
  }

  private async mostBookedCourts(from: string, to: string) {
    return this.bookingItemRepo
      .createQueryBuilder('item')
      .innerJoin('item.booking', 'booking')
      .innerJoin('item.court', 'court')
      .select('court.id', 'court_id')
      .addSelect('court.name', 'court_name')
      .addSelect('COUNT(item.id)', 'booking_count')
      .where('item.booking_date BETWEEN :from AND :to', { from, to })
      .andWhere('booking.status != :cancelled', {
        cancelled: BookingStatus.CANCELLED,
      })
      .groupBy('court.id')
      .addGroupBy('court.name')
      .orderBy('booking_count', 'DESC')
      .limit(10)
      .getRawMany();
  }

  private async peakTimes(from: string, to: string) {
    return this.bookingItemRepo
      .createQueryBuilder('item')
      .innerJoin('item.booking', 'booking')
      .select('item.start_time', 'start_time')
      .addSelect('COUNT(item.id)', 'booking_count')
      .where('item.booking_date BETWEEN :from AND :to', { from, to })
      .andWhere('booking.status != :cancelled', {
        cancelled: BookingStatus.CANCELLED,
      })
      .groupBy('item.start_time')
      .orderBy('booking_count', 'DESC')
      .limit(10)
      .getRawMany();
  }

  private async cancellationRate(from: string, to: string) {
    const raw = await this.bookingRepo
      .createQueryBuilder('booking')
      .select('COUNT(*)', 'total')
      .addSelect(
        `COUNT(*) FILTER (WHERE booking.status = '${BookingStatus.CANCELLED}')`,
        'cancelled',
      )
      .where('booking.created_at >= :from', { from })
      .andWhere('booking.created_at < (:to::date + INTERVAL \'1 day\')', { to })
      .getRawOne<{ total: string; cancelled: string }>();

    const total = Number(raw?.total ?? 0);
    const cancelled = Number(raw?.cancelled ?? 0);
    return total === 0 ? 0 : Number(((cancelled / total) * 100).toFixed(2));
  }

  private async findBookingConflicts(booking: Booking) {
    if (!booking.items.length) return [];

    const conflictRows: BookingItem[] = [];
    for (const item of booking.items) {
      const rows = await this.bookingItemRepo
        .createQueryBuilder('item')
        .innerJoin('item.booking', 'booking')
        .where('item.id != :itemId', { itemId: item.id })
        .andWhere('item.court_id = :courtId', { courtId: item.court_id })
        .andWhere('item.booking_date = :date', { date: item.booking_date })
        .andWhere('item.cancelled_at IS NULL')
        .andWhere('booking.status != :cancelled', {
          cancelled: BookingStatus.CANCELLED,
        })
        .andWhere('item.start_time < :endTime', { endTime: item.end_time })
        .andWhere('item.end_time > :startTime', { startTime: item.start_time })
        .getMany();
      conflictRows.push(...rows);
    }

    return conflictRows;
  }

  private paymentSummary(booking: Booking) {
    return {
      booking_id: booking.id,
      user_id: booking.user_id,
      user: booking.user
        ? {
            id: booking.user.id,
            email: booking.user.email,
            name: booking.user.name,
          }
        : undefined,
      amount: Number(booking.total_price),
      booking_status: booking.status,
      payment_status: booking.payment_status,
      payos_order_code: booking.payos_order_code,
      payos_payment_link_id: booking.payos_payment_link_id,
      checkout_url: booking.payos_checkout_url,
      payment_expires_at: booking.payment_expires_at,
      paid_at: booking.paid_at,
      updated_at: booking.updated_at,
    };
  }

  private sanitizeBooking(booking: Booking) {
    const user = booking.user ? this.sanitizeUser(booking.user) : undefined;
    return {
      ...booking,
      user,
    };
  }

  private sanitizeUser(user: User) {
    const { password_hash, ...safeUser } = user;
    void password_hash;
    return safeUser;
  }

  private async assertAnotherActiveAdmin(excludedId: string) {
    const count = await this.userRepo.count({
      where: {
        role: UserRole.ADMIN,
        deleted_at: IsNull(),
        blocked_at: IsNull(),
      },
    });
    const excluded = await this.userRepo.findOne({ where: { id: excludedId } });
    if (excluded?.role === UserRole.ADMIN && count <= 1) {
      throw new ConflictException('At least one active admin is required');
    }
  }

  private async countRedisKeys(pattern: string) {
    let cursor = '0';
    let count = 0;
    do {
      const [nextCursor, keys] = await this.redis.scan(
        cursor,
        'MATCH',
        pattern,
        'COUNT',
        100,
      );
      cursor = nextCursor;
      count += keys.length;
    } while (cursor !== '0');
    return count;
  }

  private pagination(query: Query) {
    const page = Math.max(1, Number(query.page ?? 1) || 1);
    const limit = Math.min(100, Math.max(1, Number(query.limit ?? 20) || 20));
    return { page, limit };
  }

  private page<T>(data: T[], total: number, page: number, limit: number) {
    return {
      data,
      meta: {
        page,
        limit,
        total,
        total_pages: Math.ceil(total / limit),
      },
    };
  }
}
