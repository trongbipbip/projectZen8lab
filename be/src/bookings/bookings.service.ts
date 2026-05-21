import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import { PayOS } from '@payos/node';
import Redis from 'ioredis';
import { DataSource, EntityManager, In, IsNull, Not, Repository } from 'typeorm';
import { BookingItem } from './booking-item.entity';
import { Booking, BookingStatus, PaymentStatus } from './booking.entity';
import {
  ConfirmBookingDto,
  CreateBookingDto,
  CreateBookingItemDto,
  HoldBookingDto,
} from './dto/create-booking.dto';
import { PayOSWebhookDto } from './dto/payos-webhook.dto';
import { Court, CourtStatus } from '../courts/court.entity';
import { TimeSlot } from '../time-slots/time-slot.entity';
import { REDIS_CLIENT } from '../redis/redis.module';
import { User } from '../users/user.entity';

type NormalizedBookingItem = CreateBookingItemDto & {
  startMinutes: number;
  endMinutes: number;
};

type BookingHold = {
  user_id: string;
  items: NormalizedBookingItem[];
  created_at: string;
};

const CASH_AT_COURT = 'cash_at_court';
const BANK_TRANSFER = 'bank_transfer';

@Injectable()
export class BookingsService {
  private readonly holdTtlSeconds = 15 * 60;
  private readonly releaseLockScript = `
    if redis.call("GET", KEYS[1]) == ARGV[1] then
      return redis.call("DEL", KEYS[1])
    end
    return 0
  `;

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
    private readonly configService: ConfigService,
  ) {}

  async findMine(userId: string) {
    await this.assertUserExists(userId);
    return this.bookingRepo.find({
      where: { user_id: userId },
      relations: { items: { court: true } },
      order: { created_at: 'DESC' },
    });
  }

  async findOne(id: string, userId?: string) {
    const booking = await this.bookingRepo.findOne({
      where: userId ? { id, user_id: userId } : { id },
      relations: { items: { court: true } },
    });

    if (!booking) {
      throw new NotFoundException('Booking not found');
    }

    return booking;
  }

  async hold(userId: string, dto: HoldBookingDto) {
    await this.assertUserExists(userId);
    const items = this.normalizeItems(dto.items);
    await this.assertCourtsAvailable(items);

    for (const item of items) {
      await this.assertNoOverlap(item, this.bookingItemRepo);
    }

    const holdToken = this.createHoldToken();
    const locks = await this.acquireLocks(items, holdToken, userId);
    const holdKey = this.holdKey(holdToken);

    try {
      const hold: BookingHold = {
        user_id: userId,
        items,
        created_at: new Date().toISOString(),
      };

      await this.redis.set(
        holdKey,
        JSON.stringify(hold),
        'EX',
        this.holdTtlSeconds,
      );

      return {
        hold_token: holdToken,
        expires_in_seconds: this.holdTtlSeconds,
        expires_at: new Date(
          Date.now() + this.holdTtlSeconds * 1000,
        ).toISOString(),
        items: items.map((item) => ({
          court_id: item.court_id,
          booking_date: item.booking_date,
          start_time: item.start_time,
          end_time: item.end_time,
        })),
      };
    } catch (error) {
      await this.releaseLocks(locks);
      throw error;
    }
  }

  async confirm(userId: string, dto: ConfirmBookingDto) {
    await this.assertUserExists(userId);
    if (dto.payment_method === BANK_TRANSFER) {
      throw new BadRequestException(
        'Bank transfer payment will be supported later',
      );
    }

    if (dto.payment_method !== CASH_AT_COURT) {
      throw new BadRequestException('Invalid payment_method');
    }

    if (!dto.hold_token) {
      throw new BadRequestException('hold_token is required');
    }

    const holdKey = this.holdKey(dto.hold_token);
    const rawHold = await this.redis.get(holdKey);
    if (!rawHold) {
      throw new ConflictException('Booking hold has expired');
    }

    const hold = this.parseHold(rawHold);
    if (hold.user_id !== userId) {
      throw new ConflictException('Booking hold does not belong to this user');
    }

    await this.assertLocksOwned(hold.items, dto.hold_token);

    try {
      return await this.dataSource.transaction(async (manager) => {
        const courtIds = [...new Set(hold.items.map((item) => item.court_id))];
        await this.acquireBookingAdvisoryLocks(manager, hold.items);

        const courts = await manager.find(Court, {
          where: {
            id: In(courtIds),
            status: CourtStatus.ACTIVE,
            deleted_at: IsNull(),
          },
        });

        if (courts.length !== courtIds.length) {
          throw new BadRequestException('One or more courts are not available');
        }

        const courtById = new Map(courts.map((court) => [court.id, court]));

        for (const item of hold.items) {
          this.assertItemWithinCourtHours(item, courtById.get(item.court_id)!);
          await this.assertNoOverlap(item, manager.getRepository(BookingItem));
        }

        const booking = manager.create(Booking, {
          user_id: userId,
          status: BookingStatus.PENDING,
          payment_status: PaymentStatus.UNPAID,
          total_price: '0',
        });
        await manager.save(booking);

        let totalPrice = 0;
        const savedItems: BookingItem[] = [];

        for (const item of hold.items) {
          const court = courtById.get(item.court_id)!;
          const itemPrice = this.calculateSlotPrice(
            court.price_per_hour,
            item.start_time,
          );
          totalPrice += itemPrice;

          const bookingItem = manager.create(BookingItem, {
            booking_id: booking.id,
            court_id: item.court_id,
            booking_date: item.booking_date,
            start_time: item.start_time,
            end_time: item.end_time,
            item_price: itemPrice.toFixed(2),
          });
          const savedItem = await manager.save(bookingItem);
          savedItems.push(savedItem);

          await manager.upsert(
            TimeSlot,
            {
              court_id: item.court_id,
              slot_date: item.booking_date,
              start_time: item.start_time,
              end_time: item.end_time,
              is_available: false,
              booking_item_id: savedItem.id,
            },
            ['court_id', 'slot_date', 'start_time'],
          );
        }

        booking.total_price = totalPrice.toFixed(2);
        booking.items = savedItems;

        return manager.save(booking);
      });
    } catch (error) {
      if (this.isUniqueViolation(error)) {
        throw new ConflictException('This time slot has already been booked');
      }

      throw error;
    } finally {
      await this.redis.del(holdKey);
      await this.releaseLocksForToken(hold.items, dto.hold_token);
    }
  }

  async cancelHold(userId: string, holdToken: string) {
    await this.assertUserExists(userId);
    if (!holdToken) {
      throw new BadRequestException('hold_token is required');
    }

    const holdKey = this.holdKey(holdToken);
    const rawHold = await this.redis.get(holdKey);
    if (!rawHold) {
      return { cancelled: true };
    }

    const hold = this.parseHold(rawHold);
    if (hold.user_id !== userId) {
      throw new ConflictException('Booking hold does not belong to this user');
    }

    await this.redis.del(holdKey);
    await this.releaseLocksForToken(hold.items, holdToken);

    return { cancelled: true };
  }

  async create(userId: string, dto: CreateBookingDto) {
    const paymentMethod = dto.payment_method ?? CASH_AT_COURT;
    const hold = await this.hold(userId, { items: dto.items });

    return this.confirm(userId, {
      hold_token: hold.hold_token,
      payment_method: paymentMethod,
    });
  }

  async cancel(id: string, userId: string) {
    await this.assertUserExists(userId);
    return this.dataSource.transaction(async (manager) => {
      const booking = await manager.findOne(Booking, {
        where: { id, user_id: userId, status: Not(BookingStatus.CANCELLED) },
        lock: { mode: 'pessimistic_write' },
      });

      if (!booking) {
        throw new NotFoundException('Booking not found');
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
      if (itemIds.length > 0) {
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

      return booking;
    });
  }

  async createPayOSPayment(id: string, userId: string) {
    await this.assertUserExists(userId);
    return this.dataSource.transaction(async (manager) => {
      const booking = await manager.findOne(Booking, {
        where: { id, user_id: userId },
        lock: { mode: 'pessimistic_write' },
      });

      if (!booking) {
        throw new NotFoundException('Booking not found');
      }

      if (booking.status === BookingStatus.CANCELLED) {
        throw new BadRequestException('Cannot pay for a cancelled booking');
      }

      if (booking.payment_status === PaymentStatus.PAID) {
        return this.paymentResponse(booking);
      }

      const now = new Date();
      if (
        booking.payment_status === PaymentStatus.PENDING &&
        booking.payment_expires_at &&
        booking.payment_expires_at.getTime() > now.getTime() &&
        booking.payos_qr_code
      ) {
        return this.paymentResponse(booking);
      }

      const amount = Math.round(Number(booking.total_price));
      if (!Number.isFinite(amount) || amount <= 0) {
        throw new BadRequestException('Invalid booking amount');
      }

      const orderCode = this.createOrderCode();
      const expiredAt = Math.floor(Date.now() / 1000) + 10 * 60;
      const items = await manager.find(BookingItem, {
        where: { booking_id: booking.id },
        relations: { court: true },
      });
      const payment = await this.getPayOSClient().paymentRequests.create({
        orderCode,
        amount,
        description: `ABC${orderCode}`,
        returnUrl: this.configService.get<string>(
          'PAYOS_RETURN_URL',
          'http://localhost:3001/my-bookings',
        ),
        cancelUrl: this.configService.get<string>(
          'PAYOS_CANCEL_URL',
          'http://localhost:3001/my-bookings',
        ),
        expiredAt,
        items: items.map((item) => ({
          name: item.court?.name ?? 'San abc',
          quantity: 1,
          price: Math.round(Number(item.item_price)),
        })),
      });

      booking.payment_status = PaymentStatus.PENDING;
      booking.payos_order_code = String(payment.orderCode);
      booking.payos_payment_link_id = payment.paymentLinkId;
      booking.payos_checkout_url = payment.checkoutUrl;
      booking.payos_qr_code = payment.qrCode;
      booking.payment_expires_at = new Date(expiredAt * 1000);

      return this.paymentResponse(await manager.save(booking));
    });
  }

  async getPaymentStatus(id: string, userId: string) {
    await this.assertUserExists(userId);
    const booking = await this.findOne(id, userId);
    await this.refreshPaymentStatus(booking);
    return this.paymentResponse(booking);
  }

  async handlePayOSWebhook(dto: PayOSWebhookDto) {
    const data = await this.getPayOSClient().webhooks.verify(dto);

    await this.dataSource.transaction(async (manager) => {
      const booking = await manager.findOne(Booking, {
        where: { payos_order_code: String(data.orderCode) },
        lock: { mode: 'pessimistic_write' },
      });

      if (
        !booking ||
        data.code !== '00' ||
        booking.status === BookingStatus.CANCELLED ||
        booking.payment_status === PaymentStatus.PAID
      ) {
        return;
      }

      booking.payment_status = PaymentStatus.PAID;
      booking.status = BookingStatus.PAID;
      booking.paid_at = booking.paid_at ?? new Date();
      await manager.save(booking);
    });

    return { success: true };
  }

  async findAvailableSlots(courtId: string, date: string, userId?: string) {
    if (!courtId || !date) {
      throw new BadRequestException('court_id and date are required');
    }

    const booked = await this.bookingItemRepo
      .createQueryBuilder('item')
      .innerJoin('item.booking', 'booking')
      .where('item.court_id = :courtId', { courtId })
      .andWhere('item.booking_date = :date', { date })
      .andWhere('booking.status != :cancelled', {
        cancelled: BookingStatus.CANCELLED,
      })
      .orderBy('item.start_time', 'ASC')
      .getMany();

    return {
      court_id: courtId,
      date,
      booked_slots: booked.map((item) => ({
        start_time: item.start_time,
        end_time: item.end_time,
      })),
      held_slots: await this.findHeldSlots(courtId, date, userId),
    };
  }

  private normalizeItems(
    items?: CreateBookingItemDto[],
  ): NormalizedBookingItem[] {
    if (!items?.length) {
      throw new BadRequestException('Booking must contain at least one item');
    }

    const normalized = items.map((item) => {
      const startMinutes = this.parseTime(item.start_time);
      const endMinutes = this.parseTime(item.end_time);

      if (!item.court_id || !item.booking_date || startMinutes >= endMinutes) {
        throw new BadRequestException('Invalid booking item');
      }

      if (endMinutes - startMinutes !== 90) {
        throw new BadRequestException(
          'Each booking slot must be exactly 1 hour 30 minutes',
        );
      }

      return {
        ...item,
        booking_date: this.normalizeDate(item.booking_date),
        start_time: this.normalizeTime(item.start_time),
        end_time: this.normalizeTime(item.end_time),
        startMinutes,
        endMinutes,
      };
    });

    const seen = new Set<string>();
    for (const item of normalized) {
      const key = this.slotKey(item);
      if (seen.has(key)) {
        throw new BadRequestException('Duplicate item in request');
      }
      seen.add(key);
    }

    for (let i = 0; i < normalized.length; i += 1) {
      for (let j = i + 1; j < normalized.length; j += 1) {
        const current = normalized[i];
        const next = normalized[j];
        const sameCourtAndDate =
          current.court_id === next.court_id &&
          current.booking_date === next.booking_date;
        const overlaps =
          current.startMinutes < next.endMinutes &&
          current.endMinutes > next.startMinutes;

        if (sameCourtAndDate && overlaps) {
          throw new BadRequestException('Booking items overlap each other');
        }
      }
    }

    return normalized.sort((a, b) =>
      this.slotKey(a).localeCompare(this.slotKey(b)),
    );
  }

  private async assertUserExists(userId: string) {
    const user = await this.userRepo.findOne({
      where: { id: userId, deleted_at: IsNull() },
    });

    if (!user) {
      throw new UnauthorizedException(
        'Current session is no longer valid. Please log in again.',
      );
    }
  }

  private getPayOSClient() {
    return new PayOS({
      clientId: this.configService.get<string>('PAYOS_CLIENT_ID'),
      apiKey: this.configService.get<string>('PAYOS_API_KEY'),
      checksumKey: this.configService.get<string>('PAYOS_CHECKSUM_KEY'),
    });
  }

  private async refreshPaymentStatus(booking: Booking) {
    if (
      booking.status === BookingStatus.CANCELLED ||
      booking.payment_status === PaymentStatus.PAID
    ) {
      return;
    }

    if (
      booking.payment_status === PaymentStatus.PENDING &&
      booking.payos_order_code
    ) {
      const payment = await this.getPayOSClient().paymentRequests.get(
        Number(booking.payos_order_code),
      );

      if (payment.status === 'PAID') {
        await this.markBookingPaidIfAllowed(booking.id);
        return;
      }
    }

    if (
      booking.payment_status === PaymentStatus.PENDING &&
      booking.payment_expires_at &&
      booking.payment_expires_at.getTime() <= Date.now()
    ) {
      await this.dataSource.transaction(async (manager) => {
        const locked = await manager.findOne(Booking, {
          where: { id: booking.id },
          lock: { mode: 'pessimistic_write' },
        });

        if (
          !locked ||
          locked.status === BookingStatus.CANCELLED ||
          locked.payment_status === PaymentStatus.PAID
        ) {
          return;
        }

        locked.payment_status = PaymentStatus.EXPIRED;
        await manager.save(locked);
      });
    }
  }

  private async markBookingPaidIfAllowed(id: string) {
    await this.dataSource.transaction(async (manager) => {
      const booking = await manager.findOne(Booking, {
        where: { id },
        lock: { mode: 'pessimistic_write' },
      });

      if (
        !booking ||
        booking.status === BookingStatus.CANCELLED ||
        booking.payment_status === PaymentStatus.PAID
      ) {
        return;
      }

      booking.payment_status = PaymentStatus.PAID;
      booking.status = BookingStatus.PAID;
      booking.paid_at = booking.paid_at ?? new Date();
      await manager.save(booking);
    });
  }

  private paymentResponse(booking: Booking) {
    const expired =
      booking.payment_status === PaymentStatus.PENDING &&
      booking.payment_expires_at !== null &&
      booking.payment_expires_at.getTime() <= Date.now();

    return {
      booking_id: booking.id,
      amount: Number(booking.total_price),
      payment_status: expired ? PaymentStatus.EXPIRED : booking.payment_status,
      payos_order_code: booking.payos_order_code,
      payos_payment_link_id: booking.payos_payment_link_id,
      checkout_url: booking.payos_checkout_url,
      qr_code: booking.payos_qr_code,
      expires_at: booking.payment_expires_at?.toISOString() ?? null,
      paid_at: booking.paid_at?.toISOString() ?? null,
    };
  }

  private createOrderCode() {
    return Number(`${Date.now()}${Math.floor(Math.random() * 90 + 10)}`.slice(-12));
  }

  private calculateSlotPrice(baseSlotPrice: string, startTime: string) {
    const fixedPricesByStartTime: Record<string, number> = {
      '16:30': 350000,
      '18:00': 400000,
      '19:30': 450000,
      '21:00': 300000,
    };

    return fixedPricesByStartTime[startTime.slice(0, 5)] ?? Number(baseSlotPrice);
  }

  private async assertNoOverlap(
    item: NormalizedBookingItem,
    repo: Repository<BookingItem>,
  ) {
    const existing = await repo
      .createQueryBuilder('item')
      .innerJoin('item.booking', 'booking')
      .where('item.court_id = :courtId', { courtId: item.court_id })
      .andWhere('item.booking_date = :date', { date: item.booking_date })
      .andWhere('booking.status != :cancelled', {
        cancelled: BookingStatus.CANCELLED,
      })
      .andWhere('item.cancelled_at IS NULL')
      .andWhere('item.start_time < :endTime', { endTime: item.end_time })
      .andWhere('item.end_time > :startTime', { startTime: item.start_time })
      .getOne();

    if (existing) {
      throw new ConflictException('This time slot has already been booked');
    }
  }

  private async assertCourtsAvailable(items: NormalizedBookingItem[]) {
    const courtIds = [...new Set(items.map((item) => item.court_id))];
    const courts = await this.courtRepo.find({
      where: {
        id: In(courtIds),
        status: CourtStatus.ACTIVE,
        deleted_at: IsNull(),
      },
    });

    if (courts.length !== courtIds.length) {
      throw new BadRequestException('One or more courts are not available');
    }

    const courtById = new Map(courts.map((court) => [court.id, court]));
    for (const item of items) {
      this.assertItemWithinCourtHours(item, courtById.get(item.court_id)!);
    }
  }

  private assertItemWithinCourtHours(item: NormalizedBookingItem, court: Court) {
    const openingMinutes = this.parseTime(court.opening_time);
    const closingMinutes = this.parseTime(court.closing_time);

    if (item.startMinutes < openingMinutes || item.endMinutes > closingMinutes) {
      throw new BadRequestException('Booking time is outside court operating hours');
    }
  }

  private async acquireLocks(
    items: NormalizedBookingItem[],
    token: string,
    userId: string,
  ) {
    const locks: { key: string; token: string }[] = [];

    for (const item of items) {
      const key = `booking-lock:${this.slotKey(item)}`;
      const ok = await this.redis.set(
        key,
        token,
        'EX',
        this.holdTtlSeconds,
        'NX',
      );

      if (ok !== 'OK') {
        const existingToken = await this.redis.get(key);
        if (
          existingToken &&
          (await this.isHoldOwnedByUser(existingToken, userId))
        ) {
          await this.redis.set(key, token, 'EX', this.holdTtlSeconds);
          locks.push({ key, token });
          continue;
        }

        await this.releaseLocks(locks);
        throw new ConflictException(
          'This time slot is being held by another user',
        );
      }

      locks.push({ key, token });
    }

    return locks;
  }

  private async releaseLocks(locks: { key: string; token: string }[]) {
    for (const lock of locks) {
      await this.redis.eval(this.releaseLockScript, 1, lock.key, lock.token);
    }
  }

  private async acquireBookingAdvisoryLocks(
    manager: EntityManager,
    items: NormalizedBookingItem[],
  ) {
    const lockKeys = [
      ...new Set(
        items.map((item) => `${item.court_id}:${item.booking_date}`),
      ),
    ].sort();

    for (const lockKey of lockKeys) {
      await manager.query('SELECT pg_advisory_xact_lock(hashtext($1))', [
        `booking:${lockKey}`,
      ]);
    }
  }

  private async assertLocksOwned(
    items: NormalizedBookingItem[],
    token: string,
  ) {
    for (const item of items) {
      const current = await this.redis.get(
        `booking-lock:${this.slotKey(item)}`,
      );
      if (current !== token) {
        throw new ConflictException('Booking hold has expired');
      }
    }
  }

  private async releaseLocksForToken(
    items: NormalizedBookingItem[],
    token: string,
  ) {
    const locks = items.map((item) => ({
      key: `booking-lock:${this.slotKey(item)}`,
      token,
    }));

    await this.releaseLocks(locks);
  }

  private async findHeldSlots(courtId: string, date: string, userId?: string) {
    const pattern = `booking-lock:${courtId}:${date}:*`;
    const slots: { start_time: string; end_time: string; held_by_me: boolean }[] = [];
    let cursor = '0';

    do {
      const [nextCursor, keys] = await this.redis.scan(
        cursor,
        'MATCH',
        pattern,
        'COUNT',
        100,
      );
      cursor = nextCursor;

      for (const key of keys) {
        const token = await this.redis.get(key);
        const times = key
          .replace(`booking-lock:${courtId}:${date}:`, '')
          .split(':');
        if (times.length === 6) {
          const heldByMe = token
            ? await this.isHoldOwnedByUser(token, userId)
            : false;
          slots.push({
            start_time: `${times[0]}:${times[1]}:${times[2]}`,
            end_time: `${times[3]}:${times[4]}:${times[5]}`,
            held_by_me: heldByMe,
          });
        }
      }
    } while (cursor !== '0');

    return slots.sort((a, b) => a.start_time.localeCompare(b.start_time));
  }

  private async isHoldOwnedByUser(token: string, userId?: string) {
    if (!userId) return false;
    const rawHold = await this.redis.get(this.holdKey(token));
    if (!rawHold) return false;

    try {
      const hold = JSON.parse(rawHold) as BookingHold;
      return hold.user_id === userId;
    } catch {
      return false;
    }
  }

  private parseHold(value: string): BookingHold {
    try {
      const hold = JSON.parse(value) as BookingHold;
      if (!hold.user_id || !Array.isArray(hold.items)) {
        throw new Error('Invalid hold payload');
      }

      return hold;
    } catch {
      throw new ConflictException('Booking hold is invalid');
    }
  }

  private createHoldToken() {
    return `${Date.now()}:${Math.random().toString(36).slice(2)}`;
  }

  private holdKey(token: string) {
    return `booking-hold:${token}`;
  }

  private parseTime(value: string) {
    const match = /^([01]\d|2[0-3]):([0-5]\d)(?::[0-5]\d)?$/.exec(value);
    if (!match) {
      throw new BadRequestException(
        'Invalid time format. Use HH:mm or HH:mm:ss',
      );
    }

    return Number(match[1]) * 60 + Number(match[2]);
  }

  private normalizeTime(value: string) {
    const [hour, minute] = value.split(':');
    return `${hour.padStart(2, '0')}:${minute.padStart(2, '0')}:00`;
  }

  private normalizeDate(value: string) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
      throw new BadRequestException('Invalid date format. Use YYYY-MM-DD');
    }

    return value;
  }

  private slotKey(item: CreateBookingItemDto) {
    return `${item.court_id}:${item.booking_date}:${item.start_time}:${item.end_time}`;
  }

  private isUniqueViolation(error: unknown) {
    return (
      typeof error === 'object' &&
      error !== null &&
      'code' in error &&
      error.code === '23505'
    );
  }
}
