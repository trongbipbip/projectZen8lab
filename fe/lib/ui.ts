import type { ApiError } from './api';
import type { Booking, Court, PaymentInfo } from './types';

export function courtImage(court?: Pick<Court, 'image_url' | 'name'> | null) {
  if (court?.image_url) return court.image_url;
  return 'https://images.unsplash.com/photo-1575361204480-aadea25e6e68?auto=format&fit=crop&w=1400&q=80';
}

export function statusLabel(value?: string | null) {
  const labels: Record<string, string> = {
    pending: 'Dang xu ly',
    paid: 'Da thanh toan',
    cancelled: 'Da huy',
    unpaid: 'Chua thanh toan',
    expired: 'Het han',
  };
  return value ? labels[value] ?? value : 'Khong ro';
}

export function statusTone(value?: string | null) {
  if (value === 'paid') return 'good';
  if (value === 'cancelled' || value === 'expired') return 'bad';
  if (value === 'pending') return 'warn';
  return 'muted';
}

export function formatApiError(err: unknown, fallback: string) {
  const maybe = err as ApiError;
  if (maybe?.status === 401) return 'Phien dang nhap da het han. Vui long dang nhap lai.';
  if (maybe?.status === 403) return 'Ban khong co quyen thuc hien thao tac nay.';
  if (maybe?.status === 409) return 'Du lieu vua thay doi boi nguoi khac. Vui long tai lai va thu lai.';
  return err instanceof Error ? err.message : fallback;
}

export function bookingDate(booking: Booking) {
  return booking.items[0]?.booking_date ?? booking.created_at?.slice(0, 10) ?? '';
}

export function needsPayment(booking: Booking) {
  return booking.status !== 'cancelled' && booking.payment_status !== 'paid';
}

export function paymentStillPending(payment?: PaymentInfo | null) {
  return payment?.payment_status === 'pending';
}
