import { BadRequestException, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { TimeSlot } from './time-slot.entity';

@Injectable()
export class TimeSlotsService {
  constructor(
    @InjectRepository(TimeSlot)
    private readonly timeSlotRepo: Repository<TimeSlot>,
  ) {}

  findByCourtAndDate(courtId: string, date: string) {
    if (!courtId || !date) {
      throw new BadRequestException('court_id and date are required');
    }

    return this.timeSlotRepo.find({
      where: { court_id: courtId, slot_date: date },
      relations: { court: true, booking_item: true },
      order: { start_time: 'ASC' },
    });
  }
}
