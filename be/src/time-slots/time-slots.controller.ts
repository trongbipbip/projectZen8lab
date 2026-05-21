import { Controller, Get, Query } from '@nestjs/common';
import { TimeSlotsService } from './time-slots.service';

@Controller('time-slots')
export class TimeSlotsController {
  constructor(private readonly timeSlotsService: TimeSlotsService) {}

  @Get()
  findByCourtAndDate(
    @Query('court_id') courtId: string,
    @Query('date') date: string,
  ) {
    return this.timeSlotsService.findByCourtAndDate(courtId, date);
  }
}
