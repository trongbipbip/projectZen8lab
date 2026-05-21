'use client';

import { FormEvent, useEffect, useMemo, useState } from 'react';
import { AppShell } from '../../components/AppShell';
import { Notice } from '../../components/Notice';
import { SubmitButton } from '../../components/SubmitButton';
import {
  adminCancelBooking,
  blockAdminUser,
  createCourt,
  deleteCourt,
  getAdminBookings,
  getAdminDashboard,
  getAdminHealth,
  getAdminPayments,
  getAdminReports,
  getAdminUsers,
  getCourts,
  getToken,
  unblockAdminUser,
  updateAdminUserRole,
  updateCourt,
} from '../../lib/api';
import { formatMoney, todayISO } from '../../lib/booking';
import { bookingDate, courtImage, formatApiError, statusLabel, statusTone } from '../../lib/ui';
import type {
  AdminDashboard,
  AdminHealth,
  AdminPayment,
  AdminReport,
  AuthUser,
  Booking,
  Court,
  CourtList,
  Page,
  UserRole,
} from '../../lib/types';

type Tab = 'dashboard' | 'bookings' | 'courts' | 'users' | 'payments';

const initialCourtForm = {
  name: '',
  location: '',
  description: '',
  price_per_hour: '300000',
  image_url: '',
  opening_time: '06:00',
  closing_time: '22:30',
  status: 'active',
};

export default function AdminPage() {
  const [tab, setTab] = useState<Tab>('dashboard');
  const [dashboard, setDashboard] = useState<AdminDashboard | null>(null);
  const [report, setReport] = useState<AdminReport | null>(null);
  const [health, setHealth] = useState<AdminHealth | null>(null);
  const [bookings, setBookings] = useState<Page<Booking> | null>(null);
  const [users, setUsers] = useState<Page<AuthUser & { blocked_at?: string | null; created_at?: string }> | null>(null);
  const [payments, setPayments] = useState<Page<AdminPayment> | null>(null);
  const [courts, setCourts] = useState<CourtList>({ data: [], meta: { page: 1, limit: 20, total: 0, total_pages: 1 } });
  const [selectedCourt, setSelectedCourt] = useState<Court | null>(null);
  const [courtForm, setCourtForm] = useState(initialCourtForm);
  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);

  const token = getToken();
  const today = todayISO();

  useEffect(() => {
    const tabFromUrl = new URLSearchParams(window.location.search).get('tab') as Tab | null;
    if (tabFromUrl && ['dashboard', 'bookings', 'courts', 'users', 'payments'].includes(tabFromUrl)) {
      setTab(tabFromUrl);
    }
    void loadOverview();
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void loadTab(tab);
    }, 250);
    return () => window.clearTimeout(timer);
  }, [tab, query, statusFilter]);

  const maxCourtBookings = useMemo(() => {
    return Math.max(1, ...(dashboard?.court_utilization ?? []).map((item) => Number(item.booking_count)));
  }, [dashboard]);

  async function run(task: () => Promise<void>, fallback = 'Admin request failed.') {
    setLoading(true);
    setError('');
    setMessage('');
    try {
      await task();
    } catch (err) {
      setError(formatApiError(err, fallback));
    } finally {
      setLoading(false);
    }
  }

  async function loadOverview() {
    await run(async () => {
      const [nextDashboard, nextReport, nextHealth] = await Promise.all([
        getAdminDashboard(token),
        getAdminReports(token, { from: today, to: today }),
        getAdminHealth(token),
      ]);
      setDashboard(nextDashboard);
      setReport(nextReport);
      setHealth(nextHealth);
      setBookings({ data: nextDashboard.recent_bookings, meta: { page: 1, limit: 10, total: nextDashboard.recent_bookings.length, total_pages: 1 } });
      await loadCourts();
    });
  }

  async function loadTab(nextTab: Tab) {
    if (nextTab === 'dashboard') {
      await loadOverview();
      return;
    }
    await run(async () => {
      if (nextTab === 'bookings') {
        setBookings(await getAdminBookings(token, { page: 1, limit: 20, q: query, status: statusFilter }));
      }
      if (nextTab === 'courts') await loadCourts();
      if (nextTab === 'users') {
        setUsers(await getAdminUsers(token, { page: 1, limit: 20, q: query, status: statusFilter }));
      }
      if (nextTab === 'payments') {
        setPayments(await getAdminPayments(token, { page: 1, limit: 20, q: query, payment_status: statusFilter }));
      }
    });
  }

  async function loadCourts() {
    setCourts(await getCourts({ page: 1, limit: 50, search: query }));
  }

  function editCourt(court: Court) {
    setSelectedCourt(court);
    setCourtForm({
      name: court.name,
      location: court.location ?? '',
      description: court.description ?? '',
      price_per_hour: court.price_per_hour,
      image_url: court.image_url ?? '',
      opening_time: court.opening_time?.slice(0, 5) ?? '06:00',
      closing_time: court.closing_time?.slice(0, 5) ?? '22:30',
      status: court.status,
    });
  }

  async function saveCourt(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    setError('');
    setMessage('');
    try {
      const payload = {
        ...courtForm,
        price_per_hour: Number(courtForm.price_per_hour),
        image_url: courtForm.image_url || null,
      };
      if (selectedCourt) {
        await updateCourt(selectedCourt.id, payload, token);
        setMessage('Court updated.');
      } else {
        await createCourt(payload, token);
        setMessage('Court created.');
      }
      setSelectedCourt(null);
      setCourtForm(initialCourtForm);
      await loadCourts();
    } catch (err) {
      setError(formatApiError(err, 'Could not save court.'));
    } finally {
      setSaving(false);
    }
  }

  async function removeCourt(court: Court) {
    if (!window.confirm(`Delete ${court.name}? Courts with active bookings cannot be deleted.`)) return;
    await run(async () => {
      await deleteCourt(court.id, token);
      setMessage('Court deleted.');
      await loadCourts();
    }, 'Could not delete court.');
  }

  async function cancelAdminBooking(id: string) {
    if (!window.confirm('Cancel this booking and release unpaid slots?')) return;
    await run(async () => {
      await adminCancelBooking(id, token, 'Admin cancellation');
      setMessage('Booking cancelled.');
      await loadTab('bookings');
      await loadOverview();
    }, 'Could not cancel booking.');
  }

  async function toggleBlockUser(user: AuthUser & { blocked_at?: string | null }) {
    if (!window.confirm(`${user.blocked_at ? 'Unblock' : 'Block'} ${user.email}?`)) return;
    await run(async () => {
      if (user.blocked_at) await unblockAdminUser(user.id, token);
      else await blockAdminUser(user.id, token);
      setMessage('User status updated.');
      await loadTab('users');
    }, 'Could not update user.');
  }

  async function changeRole(user: AuthUser, role: UserRole) {
    await run(async () => {
      await updateAdminUserRole(user.id, role, token);
      setMessage('User role updated.');
      await loadTab('users');
    }, 'Could not update role.');
  }

  return (
    <AppShell eyebrow="Admin operations" requiredRole="admin" title="Operations dashboard">
      <Notice error={error} message={message} />

      <div className="tabs">
        {(['dashboard', 'bookings', 'courts', 'users', 'payments'] as Tab[]).map((item) => (
          <button className={tab === item ? 'primary' : ''} key={item} onClick={() => { setTab(item); setQuery(''); setStatusFilter(''); }}>
            {item[0].toUpperCase() + item.slice(1)}
          </button>
        ))}
      </div>

      {tab !== 'dashboard' && (
        <section className="surface toolbar">
          <label>
            Search
            <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search by email, court, booking or payment ref" />
          </label>
          <div className="filters">
            <label>
              Status
              <select value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)}>
                <option value="">All</option>
                {tab === 'users' ? (
                  <>
                    <option value="active">Active</option>
                    <option value="blocked">Blocked</option>
                  </>
                ) : (
                  <>
                    <option value="pending">Pending</option>
                    <option value="paid">Paid</option>
                    <option value="cancelled">Cancelled</option>
                    <option value="expired">Expired</option>
                  </>
                )}
              </select>
            </label>
          </div>
        </section>
      )}

      {tab === 'dashboard' && dashboard && (
        <section className="admin-stack">
          <div className="metrics">
            <article className="stat-card"><span>Total bookings</span><strong>{dashboard.total_bookings}</strong></article>
            <article className="stat-card"><span>Active bookings</span><strong>{dashboard.active_bookings}</strong></article>
            <article className="stat-card"><span>Pending payments</span><strong>{dashboard.pending_payments}</strong></article>
            <article className="stat-card"><span>Total revenue</span><strong>{formatMoney(dashboard.total_revenue)} d</strong></article>
          </div>

          <div className="booking-layout">
            <section className="surface">
              <div className="section-title">
                <div><p className="eyebrow">Utilization</p><h2>Most active courts</h2></div>
                <span className={`status ${health?.redis === 'ok' ? 'good' : 'bad'}`}>Redis {health?.redis ?? '...'}</span>
              </div>
              <div className="bars">
                {dashboard.court_utilization.map((item) => (
                  <div className="bar-row" key={item.court_id}>
                    <strong>{item.court_name}</strong>
                    <div className="bar-track"><div className="bar-fill" style={{ width: `${(Number(item.booking_count) / maxCourtBookings) * 100}%` }} /></div>
                    <span>{item.booking_count}</span>
                  </div>
                ))}
              </div>
            </section>
            <section className="surface">
              <div className="section-title">
                <div><p className="eyebrow">Today</p><h2>Revenue and health</h2></div>
                <span className={`status ${health?.database === 'ok' ? 'good' : 'bad'}`}>DB {health?.database ?? '...'}</span>
              </div>
              <div className="metrics">
                <article className="stat-card"><span>Today revenue</span><strong>{formatMoney(report?.revenue ?? 0)} d</strong></article>
                <article className="stat-card"><span>Cancel rate</span><strong>{report?.cancellation_rate ?? 0}%</strong></article>
                <article className="stat-card"><span>Held slots</span><strong>{health?.held_slots ?? 0}</strong></article>
                <article className="stat-card"><span>Cancelled</span><strong>{dashboard.cancelled_bookings}</strong></article>
              </div>
            </section>
          </div>

          <AdminBookingTable bookings={bookings?.data ?? []} onCancel={cancelAdminBooking} />
        </section>
      )}

      {tab === 'bookings' && (
        <AdminBookingTable bookings={bookings?.data ?? []} loading={loading} onCancel={cancelAdminBooking} />
      )}

      {tab === 'courts' && (
        <section className="booking-layout">
          <div className="court-grid">
            {courts.data.map((court) => (
              <article className="court-card" key={court.id}>
                <img alt={court.name} src={courtImage(court)} />
                <div className="court-card-body">
                  <div>
                    <h3>{court.name}</h3>
                    <p className="muted">{court.location || 'No location'} | {court.opening_time?.slice(0, 5)} - {court.closing_time?.slice(0, 5)}</p>
                    <span className={`status ${court.status === 'active' ? 'good' : 'muted'}`}>{court.status}</span>
                  </div>
                  <strong>{formatMoney(court.price_per_hour)} d</strong>
                  <div className="row-actions">
                    <button onClick={() => editCourt(court)}>Edit</button>
                    <button className="danger" onClick={() => void removeCourt(court)}>Delete</button>
                  </div>
                </div>
              </article>
            ))}
          </div>

          <form className="surface form-grid" onSubmit={saveCourt}>
            <div><p className="eyebrow">Court editor</p><h2>{selectedCourt ? selectedCourt.name : 'Create court'}</h2></div>
            <label>Name<input value={courtForm.name} onChange={(e) => setCourtForm({ ...courtForm, name: e.target.value })} required /></label>
            <label>Location<input value={courtForm.location} onChange={(e) => setCourtForm({ ...courtForm, location: e.target.value })} /></label>
            <label>Image URL<input value={courtForm.image_url} onChange={(e) => setCourtForm({ ...courtForm, image_url: e.target.value })} placeholder="https://..." /></label>
            <label>Price<input min="1" type="number" value={courtForm.price_per_hour} onChange={(e) => setCourtForm({ ...courtForm, price_per_hour: e.target.value })} /></label>
            <div className="filters">
              <label>Open<input type="time" value={courtForm.opening_time} onChange={(e) => setCourtForm({ ...courtForm, opening_time: e.target.value })} /></label>
              <label>Close<input type="time" value={courtForm.closing_time} onChange={(e) => setCourtForm({ ...courtForm, closing_time: e.target.value })} /></label>
            </div>
            <label>Status<select value={courtForm.status} onChange={(e) => setCourtForm({ ...courtForm, status: e.target.value })}><option value="active">active</option><option value="inactive">inactive</option></select></label>
            <label>Description<textarea value={courtForm.description} onChange={(e) => setCourtForm({ ...courtForm, description: e.target.value })} /></label>
            <SubmitButton className="primary full" loading={saving}>{selectedCourt ? 'Save court' : 'Create court'}</SubmitButton>
            {selectedCourt && <button onClick={() => { setSelectedCourt(null); setCourtForm(initialCourtForm); }} type="button">Cancel edit</button>}
          </form>
        </section>
      )}

      {tab === 'users' && (
        <section className="table-wrap">
          <table>
            <thead><tr><th>User</th><th>Role</th><th>Status</th><th>Joined</th><th>Actions</th></tr></thead>
            <tbody>
              {(users?.data ?? []).map((user) => (
                <tr key={user.id}>
                  <td><strong>{user.name}</strong><div className="muted">{user.email}</div></td>
                  <td>
                    <select value={user.role} onChange={(event) => void changeRole(user, event.target.value as UserRole)}>
                      <option value="user">user</option>
                      <option value="admin">admin</option>
                    </select>
                  </td>
                  <td><span className={`status ${user.blocked_at ? 'bad' : 'good'}`}>{user.blocked_at ? 'Blocked' : 'Active'}</span></td>
                  <td>{user.created_at?.slice(0, 10)}</td>
                  <td><button className={user.blocked_at ? '' : 'danger'} onClick={() => void toggleBlockUser(user)}>{user.blocked_at ? 'Unblock' : 'Block'}</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}

      {tab === 'payments' && (
        <section className="table-wrap">
          <table>
            <thead><tr><th>Payment</th><th>User</th><th>Amount</th><th>Booking</th><th>Status</th><th>PayOS</th></tr></thead>
            <tbody>
              {(payments?.data ?? []).map((payment) => (
                <tr key={payment.booking_id}>
                  <td><strong>{payment.booking_id.slice(0, 8)}</strong><div className="muted">{payment.updated_at?.slice(0, 10)}</div></td>
                  <td>{payment.user?.email ?? payment.user_id}</td>
                  <td>{formatMoney(payment.amount)} d</td>
                  <td><span className={`status ${statusTone(payment.booking_status)}`}>{statusLabel(payment.booking_status)}</span></td>
                  <td><span className={`status ${statusTone(payment.payment_status)}`}>{statusLabel(payment.payment_status)}</span></td>
                  <td><div>{payment.payos_order_code ?? 'N/A'}</div><div className="muted">{payment.payos_payment_link_id ?? 'No link'}</div></td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}

      {loading && <div className="empty-state">Loading admin data...</div>}
    </AppShell>
  );
}

function AdminBookingTable({
  bookings,
  loading,
  onCancel,
}: {
  bookings: Booking[];
  loading?: boolean;
  onCancel: (id: string) => Promise<void>;
}) {
  return (
    <section className="table-wrap">
      <table>
        <thead><tr><th>Booking</th><th>User</th><th>Slots</th><th>Total</th><th>Status</th><th>Payment</th><th>Actions</th></tr></thead>
        <tbody>
          {bookings.map((booking) => (
            <tr key={booking.id}>
              <td><strong>{bookingDate(booking)}</strong><div className="muted">{booking.id.slice(0, 8)}</div></td>
              <td>{booking.user?.email ?? booking.user_id ?? 'N/A'}</td>
              <td>{booking.items.map((item) => <div key={item.id}>{item.court?.name ?? 'Court'} {item.start_time.slice(0, 5)}-{item.end_time.slice(0, 5)}</div>)}</td>
              <td>{formatMoney(booking.total_price)} d</td>
              <td><span className={`status ${statusTone(booking.status)}`}>{statusLabel(booking.status)}</span></td>
              <td><span className={`status ${statusTone(booking.payment_status)}`}>{statusLabel(booking.payment_status)}</span></td>
              <td>
                <button className="danger" disabled={booking.status === 'cancelled'} onClick={() => void onCancel(booking.id)}>
                  Cancel
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {!loading && !bookings.length && <div className="empty-state">No bookings found.</div>}
    </section>
  );
}
