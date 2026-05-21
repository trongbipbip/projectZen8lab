export class CreateBookingItemDto {
  court_id!: string;
  booking_date!: string;
  start_time!: string;
  end_time!: string;
}

export class CreateBookingDto {
  items!: CreateBookingItemDto[];
  payment_method?: string;
}

export class HoldBookingDto {
  items!: CreateBookingItemDto[];
}

export class ConfirmBookingDto {
  hold_token!: string;
  payment_method!: string;
}

export class CancelHoldDto {
  hold_token!: string;
}
