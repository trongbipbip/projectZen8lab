import {
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { AuthRequest, JwtAuthGuard } from '../auth/jwt-auth.guard';
import { BookingsService } from './bookings.service';
import {
  CancelHoldDto,
  ConfirmBookingDto,
  CreateBookingDto,
  HoldBookingDto,
} from './dto/create-booking.dto';
import { PayOSWebhookDto } from './dto/payos-webhook.dto';

@Controller('bookings')
@UseGuards(JwtAuthGuard)
export class BookingsController {
  constructor(private readonly bookingsService: BookingsService) {}

  @Get()
  findMine(@Req() request: AuthRequest) {
    return this.bookingsService.findMine(request.user.id);
  }

  @Get('availability')
  availability(
    @Query('court_id') courtId: string,
    @Query('date') date: string,
    @Req() request: AuthRequest,
  ) {
    return this.bookingsService.findAvailableSlots(
      courtId,
      date,
      request.user.id,
    );
  }

  @Get(':id')
  findOne(@Param('id') id: string, @Req() request: AuthRequest) {
    return this.bookingsService.findOne(id, request.user.id);
  }

  @Post()
  create(@Req() request: AuthRequest, @Body() dto: CreateBookingDto) {
    return this.bookingsService.create(request.user.id, dto);
  }

  @Post('hold')
  hold(@Req() request: AuthRequest, @Body() dto: HoldBookingDto) {
    return this.bookingsService.hold(request.user.id, dto);
  }

  @Post('confirm')
  confirm(@Req() request: AuthRequest, @Body() dto: ConfirmBookingDto) {
    return this.bookingsService.confirm(request.user.id, dto);
  }

  @Post('hold/cancel')
  cancelHold(@Req() request: AuthRequest, @Body() dto: CancelHoldDto) {
    return this.bookingsService.cancelHold(request.user.id, dto.hold_token);
  }

  @Post(':id/payment')
  createPayment(@Param('id') id: string, @Req() request: AuthRequest) {
    return this.bookingsService.createPayOSPayment(id, request.user.id);
  }

  @Get(':id/payment')
  paymentStatus(@Param('id') id: string, @Req() request: AuthRequest) {
    return this.bookingsService.getPaymentStatus(id, request.user.id);
  }

  @Patch(':id/cancel')
  cancel(@Param('id') id: string, @Req() request: AuthRequest) {
    return this.bookingsService.cancel(id, request.user.id);
  }
}

@Controller('bookings/payos-webhook')
export class PayOSWebhookController {
  constructor(private readonly bookingsService: BookingsService) {}

  @Post()
  payOSWebhook(@Body() dto: PayOSWebhookDto) {
    return this.bookingsService.handlePayOSWebhook(dto);
  }
}
