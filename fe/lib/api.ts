import type {
  AuthUser,
  AdminDashboard,
  AdminHealth,
  AdminPayment,
  AdminReport,
  AdminUserDetail,
  Availability,
  Booking,
  BookingItemInput,
  Court,
  CourtList,
  HoldBookingResponse,
  Page,
  PaymentInfo,
  Schedule,
  Stats,
  UserRole,
} from './types';

export const API_URL = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3000';

type ApiOptions = RequestInit & {
  token?: string;
};

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

type CourtPayload = {
  name?: string;
  location?: string;
  description?: string;
  price_per_hour?: number;
  image_url?: string | null;
  opening_time?: string;
  closing_time?: string;
  status?: string;
};

export async function apiRequest<T>(path: string, options: ApiOptions = {}) {
  const response = await fetch(`${API_URL}${path}`, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      ...(options.token ? { Authorization: `Bearer ${options.token}` } : {}),
      ...options.headers,
    },
  });

  const text = await response.text();
  const data = text ? JSON.parse(text) : null;

  if (!response.ok) {
    const message = Array.isArray(data?.message)
      ? data.message.join(', ')
      : data?.message;
    throw new ApiError(message || 'Request failed', response.status);
  }

  return data as T;
}

export function getToken() {
  if (typeof window === 'undefined') return '';
  return localStorage.getItem('access_token') ?? '';
}

export function getRole(): UserRole | '' {
  if (typeof window === 'undefined') return '';
  const stored = localStorage.getItem('user_role') as UserRole | null;
  if (stored === 'admin' || stored === 'user') return stored;

  const tokenRole = decodeRole(getToken());
  if (tokenRole) localStorage.setItem('user_role', tokenRole);
  return tokenRole;
}

export function saveSession(token: string, user?: AuthUser) {
  localStorage.setItem('access_token', token);
  localStorage.setItem('user_email', user?.email ?? '');
  localStorage.setItem('user_name', user?.name ?? user?.email ?? '');
  const role = user?.role ?? decodeRole(token);
  if (role) localStorage.setItem('user_role', role);
}

export function clearSession() {
  localStorage.removeItem('access_token');
  localStorage.removeItem('user_role');
  localStorage.removeItem('user_email');
  localStorage.removeItem('user_name');
}

export function getUserName() {
  if (typeof window === 'undefined') return '';
  return localStorage.getItem('user_name') || localStorage.getItem('user_email') || '';
}

export function defaultPathForRole(role: UserRole | '') {
  return role === 'admin' ? '/admin' : '/booking';
}

function decodeRole(token: string): UserRole | '' {
  try {
    const payload = JSON.parse(atob(token.split('.')[1] ?? '')) as { role?: UserRole };
    return payload.role === 'admin' || payload.role === 'user' ? payload.role : '';
  } catch {
    return '';
  }
}

export function login(email: string, password: string) {
  return apiRequest<{ access_token: string; user: AuthUser }>('/auth/login', {
    method: 'POST',
    body: JSON.stringify({ email, password }),
  });
}

export function register(name: string, email: string, password: string, phone?: string) {
  return apiRequest<{ access_token: string; user: AuthUser }>('/auth/register', {
    method: 'POST',
    body: JSON.stringify({ name, email, password, phone }),
  });
}

export async function getCourts(params: {
  page?: number;
  limit?: number;
  search?: string;
  location?: string;
} = {}) {
  const query = new URLSearchParams({
    page: String(params.page ?? 1),
    limit: String(params.limit ?? 10),
  });
  if (params.search) query.set('search', params.search);
  if (params.location) query.set('location', params.location);

  const result = await apiRequest<CourtList | Court[]>(`/courts?${query.toString()}`);
  if (!Array.isArray(result)) return result;

  return {
    data: result,
    meta: {
      page: 1,
      limit: result.length,
      total: result.length,
      total_pages: 1,
    },
  };
}

export function getSchedule(courtId: string, date: string) {
  return apiRequest<Schedule>(`/courts/${courtId}/schedule?date=${date}`);
}

export function getAvailability(courtId: string, date: string, token: string) {
  return apiRequest<Availability>(
    `/bookings/availability?court_id=${courtId}&date=${date}`,
    { token },
  );
}

export function getStats(courtId: string, from: string, to: string, token: string) {
  return apiRequest<Stats>(`/courts/${courtId}/stats?from=${from}&to=${to}`, { token });
}

export function createBooking(items: BookingItemInput[], token: string) {
  return apiRequest<Booking>('/bookings', {
    method: 'POST',
    token,
    body: JSON.stringify({ items }),
  });
}

export function holdBooking(items: BookingItemInput[], token: string) {
  return apiRequest<HoldBookingResponse>('/bookings/hold', {
    method: 'POST',
    token,
    body: JSON.stringify({ items }),
  });
}

export function confirmBooking(holdToken: string, token: string) {
  return apiRequest<Booking>('/bookings/confirm', {
    method: 'POST',
    token,
    body: JSON.stringify({
      hold_token: holdToken,
      payment_method: 'cash_at_court',
    }),
  });
}

export function cancelBookingHold(holdToken: string, token: string) {
  return apiRequest<{ cancelled: boolean }>('/bookings/hold/cancel', {
    method: 'POST',
    token,
    body: JSON.stringify({ hold_token: holdToken }),
  });
}

export function getMyBookings(token: string) {
  return apiRequest<Booking[]>('/bookings', { token });
}

export function cancelBooking(id: string, token: string) {
  return apiRequest<Booking>(`/bookings/${id}/cancel`, {
    method: 'PATCH',
    token,
  });
}

export function createBookingPayment(id: string, token: string) {
  return apiRequest<PaymentInfo>(`/bookings/${id}/payment`, {
    method: 'POST',
    token,
  });
}

export function getBookingPayment(id: string, token: string) {
  return apiRequest<PaymentInfo>(`/bookings/${id}/payment`, { token });
}

export function createCourt(input: CourtPayload, token: string) {
  return apiRequest<Court>('/courts', {
    method: 'POST',
    token,
    body: JSON.stringify(input),
  });
}

export function updateCourt(id: string, input: CourtPayload, token: string) {
  return apiRequest<Court>(`/courts/${id}`, {
    method: 'PATCH',
    token,
    body: JSON.stringify(input),
  });
}

export function deleteCourt(id: string, token: string) {
  return apiRequest<{ deleted: boolean }>(`/courts/${id}`, {
    method: 'DELETE',
    token,
  });
}

function withQuery(path: string, params: Record<string, string | number | undefined>) {
  const query = new URLSearchParams();
  Object.entries(params).forEach(([key, value]) => {
    if (value !== undefined && value !== '') query.set(key, String(value));
  });
  const text = query.toString();
  return text ? `${path}?${text}` : path;
}

export function getAdminDashboard(token: string) {
  return apiRequest<AdminDashboard>('/admin/dashboard', { token });
}

export function getAdminBookings(
  token: string,
  params: Record<string, string | number | undefined> = {},
) {
  return apiRequest<Page<Booking>>(withQuery('/admin/bookings', params), { token });
}

export function getAdminBooking(id: string, token: string) {
  return apiRequest<Booking & { conflicts?: unknown[] }>(`/admin/bookings/${id}`, { token });
}

export function adminCancelBooking(id: string, token: string, reason?: string) {
  return apiRequest<Booking>(`/admin/bookings/${id}/cancel`, {
    method: 'PATCH',
    token,
    body: JSON.stringify({ reason }),
  });
}

export function getAdminUsers(
  token: string,
  params: Record<string, string | number | undefined> = {},
) {
  return apiRequest<Page<AuthUser & { blocked_at?: string | null; created_at?: string }>>(
    withQuery('/admin/users', params),
    { token },
  );
}

export function getAdminUser(id: string, token: string) {
  return apiRequest<AdminUserDetail>(`/admin/users/${id}`, { token });
}

export function blockAdminUser(id: string, token: string) {
  return apiRequest<AuthUser & { blocked_at?: string | null }>(`/admin/users/${id}/block`, {
    method: 'PATCH',
    token,
  });
}

export function unblockAdminUser(id: string, token: string) {
  return apiRequest<AuthUser & { blocked_at?: string | null }>(`/admin/users/${id}/unblock`, {
    method: 'PATCH',
    token,
  });
}

export function updateAdminUserRole(id: string, role: UserRole, token: string) {
  return apiRequest<AuthUser>(`/admin/users/${id}/role`, {
    method: 'PATCH',
    token,
    body: JSON.stringify({ role }),
  });
}

export function getAdminPayments(
  token: string,
  params: Record<string, string | number | undefined> = {},
) {
  return apiRequest<Page<AdminPayment>>(withQuery('/admin/payments', params), { token });
}

export function getAdminReports(
  token: string,
  params: Record<string, string | number | undefined> = {},
) {
  return apiRequest<AdminReport>(withQuery('/admin/reports', params), { token });
}

export function getAdminHealth(token: string) {
  return apiRequest<AdminHealth>('/admin/health', { token });
}
