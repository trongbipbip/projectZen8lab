export type UserRole = 'user' | 'admin';

export type AuthUser = {
  id: string;
  email: string;
  name?: string;
  phone?: string | null;
  role: UserRole;
};

export type Court = {
  id: string;
  name: string;
  location: string | null;
  description: string | null;
  price_per_hour: string;
  image_url?: string | null;
  opening_time?: string;
  closing_time?: string;
  status: 'active' | 'inactive' | string;
  created_at?: string;
  updated_at?: string | null;
  deleted_at?: string | null;
};

export type CourtList = {
  data: Court[];
  meta: {
    page: number;
    limit: number;
    total: number;
    total_pages: number;
  };
};

export type BookingItem = {
  id: string;
  booking_date: string;
  start_time: string;
  end_time: string;
  item_price: string;
  court?: Court;
};

export type Booking = {
  id: string;
  user_id?: string;
  user?: AuthUser;
  total_price: string;
  status: 'pending' | 'paid' | 'cancelled' | string;
  payment_status: 'unpaid' | 'pending' | 'paid' | 'expired' | 'cancelled' | string;
  payos_order_code?: string | null;
  payment_expires_at?: string | null;
  paid_at?: string | null;
  created_at: string;
  items: BookingItem[];
};

export type Page<T> = {
  data: T[];
  meta: {
    page: number;
    limit: number;
    total: number;
    total_pages: number;
  };
};

export type Schedule = {
  court_id: string;
  date: string;
  booked_slots: Array<{
    booking_item_id: string;
    start_time: string;
    end_time: string;
    item_price: string;
  }>;
};

export type Availability = {
  court_id: string;
  date: string;
  booked_slots: Array<{
    start_time: string;
    end_time: string;
  }>;
  held_slots: Array<{
    start_time: string;
    end_time: string;
    held_by_me?: boolean;
  }>;
};

export type Stats = {
  court_id: string;
  from: string;
  to: string;
  booking_count: number;
  booked_hours: number;
  available_hours: number;
  utilization_rate: number;
};

export type BookingItemInput = {
  court_id: string;
  booking_date: string;
  start_time: string;
  end_time: string;
};

export type PaymentInfo = {
  booking_id: string;
  amount: number;
  payment_status: 'unpaid' | 'pending' | 'paid' | 'expired' | 'cancelled' | string;
  payos_order_code: string | null;
  payos_payment_link_id: string | null;
  checkout_url: string | null;
  qr_code: string | null;
  expires_at: string | null;
  paid_at: string | null;
};

export type HoldBookingResponse = {
  hold_token: string;
  expires_in_seconds: number;
  expires_at: string;
  items: BookingItemInput[];
};

export type AdminDashboard = {
  total_bookings: number;
  active_bookings: number;
  cancelled_bookings: number;
  pending_payments: number;
  total_revenue: number;
  recent_bookings: Booking[];
  court_utilization: Array<{
    court_id: string;
    court_name: string;
    booking_count: string;
  }>;
  booking_trends: Array<{
    day: string;
    booking_count: string;
    cancelled_count: string;
  }>;
};

export type AdminPayment = {
  booking_id: string;
  user_id: string;
  user?: Pick<AuthUser, 'id' | 'email' | 'name'>;
  amount: number;
  booking_status: string;
  payment_status: string;
  payos_order_code: string | null;
  payos_payment_link_id: string | null;
  checkout_url: string | null;
  payment_expires_at: string | null;
  paid_at: string | null;
  updated_at: string;
};

export type AdminUserDetail = {
  user: AuthUser & {
    blocked_at?: string | null;
    created_at?: string;
    updated_at?: string | null;
  };
  recent_bookings: Booking[];
  payment_history: AdminPayment[];
};

export type AdminReport = {
  from: string;
  to: string;
  revenue: number;
  most_booked_courts: Array<{ court_id: string; court_name: string; booking_count: string }>;
  peak_booking_times: Array<{ start_time: string; booking_count: string }>;
  cancellation_rate: number;
  booking_trends: Array<{ day: string; booking_count: string; cancelled_count: string }>;
};

export type AdminHealth = {
  database: 'ok' | 'error' | string;
  redis: 'ok' | 'error' | string;
  held_slots: number;
  checked_at: string;
};
