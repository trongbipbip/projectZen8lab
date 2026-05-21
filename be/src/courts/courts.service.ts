import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Brackets, IsNull, Repository } from 'typeorm';
import { BookingStatus } from '../bookings/booking.entity';
import { BookingItem } from '../bookings/booking-item.entity';
import { Court, CourtStatus } from './court.entity';
import { CreateCourtDto } from './dto/create-court.dto';
import { UpdateCourtDto } from './dto/update-court.dto';

type CourtListQuery = {
  page: number;
  limit: number;
  search?: string;
  location?: string;
};

@Injectable()
export class CourtsService {
  constructor(
    @InjectRepository(Court)
    private readonly courtRepo: Repository<Court>,
    @InjectRepository(BookingItem)
    private readonly bookingItemRepo: Repository<BookingItem>,
  ) {}

  async findAll(query: CourtListQuery) {
    const page = Number.isFinite(query.page) && query.page > 0 ? query.page : 1;
    const limit =
      Number.isFinite(query.limit) && query.limit > 0
        ? Math.min(query.limit, 50)
        : 10;
    const qb = this.courtRepo
      .createQueryBuilder('court')
      .where('court.deleted_at IS NULL');

    if (query.search?.trim()) {
      const keyword = `%${query.search.trim()}%`;
      qb.andWhere(
        new Brackets((sub) => {
          sub
            .where('court.name ILIKE :keyword', { keyword })
            .orWhere('court.location ILIKE :keyword', { keyword });
        }),
      );
    }

    if (query.location?.trim()) {
      qb.andWhere('court.location ILIKE :location', {
        location: `%${query.location.trim()}%`,
      });
    }

    const [data, total] = await qb
      .orderBy('court.name', 'ASC')
      .addOrderBy('court.created_at', 'DESC')
      .skip((page - 1) * limit)
      .take(limit)
      .getManyAndCount();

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

  async findOne(id: string) {
    const court = await this.courtRepo.findOne({
      where: { id, deleted_at: IsNull() },
    });

    if (!court) {
      throw new NotFoundException('Court not found');
    }

    return court;
  }

  async create(dto: CreateCourtDto) {
    const normalized = this.normalizeCourtPayload(dto);
    const court = this.courtRepo.create({
      ...normalized,
      price_per_hour: String(normalized.price_per_hour),
      status: (normalized.status as CourtStatus) ?? CourtStatus.ACTIVE,
    });

    return this.courtRepo.save(court);
  }

  async update(id: string, dto: UpdateCourtDto) {
    const court = await this.findOne(id);
    const normalized = this.normalizeCourtPayload(dto, court);
    const next = {
      ...normalized,
      price_per_hour:
        normalized.price_per_hour === undefined
          ? court.price_per_hour
          : String(normalized.price_per_hour),
      status: (normalized.status as CourtStatus) ?? court.status,
    };

    Object.assign(court, next);
    return this.courtRepo.save(court);
  }

  async softDelete(id: string) {
    const court = await this.findOne(id);
    const activeBookingCount = await this.bookingItemRepo
      .createQueryBuilder('item')
      .innerJoin('item.booking', 'booking')
      .where('item.court_id = :id', { id })
      .andWhere('item.cancelled_at IS NULL')
      .andWhere('booking.status != :cancelled', {
        cancelled: BookingStatus.CANCELLED,
      })
      .getCount();

    if (activeBookingCount > 0) {
      throw new ConflictException(
        'Cannot delete a court with active bookings. Disable it instead.',
      );
    }

    court.deleted_at = new Date();
    court.status = CourtStatus.INACTIVE;
    await this.courtRepo.save(court);

    return { deleted: true };
  }

  async getSchedule(id: string, date: string) {
    await this.findOne(id);

    const items = await this.bookingItemRepo
      .createQueryBuilder('item')
      .innerJoin('item.booking', 'booking')
      .where('item.court_id = :id', { id })
      .andWhere('item.booking_date = :date', { date })
      .andWhere('booking.status != :cancelled', {
        cancelled: BookingStatus.CANCELLED,
      })
      .orderBy('item.start_time', 'ASC')
      .getMany();

    return {
      court_id: id,
      date,
      booked_slots: items.map((item) => ({
        booking_item_id: item.id,
        start_time: item.start_time,
        end_time: item.end_time,
        item_price: item.item_price,
      })),
    };
  }

  async getStats(id: string, from?: string, to?: string) {
    await this.findOne(id);
    const today = new Date().toISOString().slice(0, 10);
    const startDate = from || today;
    const endDate = to || startDate;

    const raw = await this.bookingItemRepo
      .createQueryBuilder('item')
      .innerJoin('item.booking', 'booking')
      .select('COUNT(item.id)', 'booking_count')
      .addSelect(
        `COALESCE(SUM(EXTRACT(EPOCH FROM (item.end_time - item.start_time)) / 3600), 0)`,
        'booked_hours',
      )
      .where('item.court_id = :id', { id })
      .andWhere('item.booking_date BETWEEN :from AND :to', {
        from: startDate,
        to: endDate,
      })
      .andWhere('booking.status != :cancelled', {
        cancelled: BookingStatus.CANCELLED,
      })
      .getRawOne<{ booking_count: string; booked_hours: string }>();

    const bookedHours = Number(raw?.booked_hours ?? 0);
    const days = this.diffDays(startDate, endDate) + 1;
    const availableHours = days * 24;

    return {
      court_id: id,
      from: startDate,
      to: endDate,
      booking_count: Number(raw?.booking_count ?? 0),
      booked_hours: Number(bookedHours.toFixed(2)),
      available_hours: availableHours,
      utilization_rate:
        availableHours === 0
          ? 0
          : Number(((bookedHours / availableHours) * 100).toFixed(2)),
    };
  }

  private diffDays(from: string, to: string) {
    const start = new Date(`${from}T00:00:00.000Z`).getTime();
    const end = new Date(`${to}T00:00:00.000Z`).getTime();

    return Math.max(0, Math.floor((end - start) / 86400000));
  }

  private normalizeCourtPayload(
    dto: CreateCourtDto | UpdateCourtDto,
    current?: Court,
  ) {
    if ('name' in dto && dto.name !== undefined && !dto.name.trim()) {
      throw new BadRequestException('Court name is required');
    }

    if (
      dto.price_per_hour !== undefined &&
      (!Number.isFinite(Number(dto.price_per_hour)) ||
        Number(dto.price_per_hour) <= 0)
    ) {
      throw new BadRequestException('price_per_hour must be greater than 0');
    }

    if (dto.status !== undefined && !Object.values(CourtStatus).includes(dto.status as CourtStatus)) {
      throw new BadRequestException('Invalid court status');
    }

    if (dto.image_url && !/^https?:\/\/.+/i.test(dto.image_url)) {
      throw new BadRequestException('image_url must be an absolute URL');
    }

    const openingTime = dto.opening_time ?? current?.opening_time;
    const closingTime = dto.closing_time ?? current?.closing_time;
    if (openingTime !== undefined && !this.isValidTime(openingTime)) {
      throw new BadRequestException('Invalid opening_time');
    }
    if (closingTime !== undefined && !this.isValidTime(closingTime)) {
      throw new BadRequestException('Invalid closing_time');
    }
    if (
      openingTime !== undefined &&
      closingTime !== undefined &&
      this.timeToMinutes(openingTime) >= this.timeToMinutes(closingTime)
    ) {
      throw new BadRequestException('opening_time must be before closing_time');
    }

    return {
      ...dto,
      name: dto.name?.trim(),
      location: dto.location?.trim() || null,
      description: dto.description?.trim() || null,
      image_url: dto.image_url?.trim() || null,
      opening_time:
        dto.opening_time === undefined
          ? undefined
          : this.normalizeTime(dto.opening_time),
      closing_time:
        dto.closing_time === undefined
          ? undefined
          : this.normalizeTime(dto.closing_time),
    };
  }

  private isValidTime(value: string) {
    return /^([01]\d|2[0-3]):[0-5]\d(?::[0-5]\d)?$/.test(value);
  }

  private normalizeTime(value: string) {
    const [hour, minute] = value.split(':');
    return `${hour.padStart(2, '0')}:${minute.padStart(2, '0')}:00`;
  }

  private timeToMinutes(value: string) {
    const [hour, minute] = value.split(':').map(Number);
    return hour * 60 + minute;
  }
}
