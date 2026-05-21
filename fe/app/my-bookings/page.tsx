'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { AppShell } from '../../components/AppShell';
import { Notice } from '../../components/Notice';
import {
  ApiError,
  cancelBooking,
  createBookingPayment,
  getBookingPayment,
  getMyBookings,
  getToken,
} from '../../lib/api';
import { formatMoney } from '../../lib/booking';
import {
  bookingDate,
  formatApiError,
  needsPayment,
  paymentStillPending,
  statusLabel,
  statusTone,
} from '../../lib/ui';
import type { Booking, PaymentInfo } from '../../lib/types';

export default function MyBookingsPage() {
  const [bookings, setBookings] = useState<Booking[]>([]);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [loading, setLoading] = useState(true);
  const [paymentBooking, setPaymentBooking] = useState<Booking | null>(null);
  const [paymentInfo, setPaymentInfo] = useState<PaymentInfo | null>(null);
  const [paymentLoadingId, setPaymentLoadingId] = useState('');
  const [cancelLoadingId, setCancelLoadingId] = useState('');
  const [refreshingPayment, setRefreshingPayment] = useState(false);
  const [now, setNow] = useState(Date.now());

  const stats = useMemo(() => {
    return {
      total: bookings.length,
      active: bookings.filter((booking) => booking.status !== 'cancelled').length,
      pending: bookings.filter((booking) => booking.payment_status === 'pending').length,
      paid: bookings.filter((booking) => booking.payment_status === 'paid').length,
    };
  }, [bookings]);

  useEffect(() => {
    void loadBookings();
  }, []);

  useEffect(() => {
    if (!paymentInfo || !paymentStillPending(paymentInfo)) return;
    const bookingId = paymentInfo.booking_id;
    const timer = window.setInterval(() => {
      setNow(Date.now());
      void refreshPayment(bookingId);
    }, 5000);
    return () => window.clearInterval(timer);
  }, [paymentInfo]);

  const remainingSeconds = paymentInfo?.expires_at
    ? Math.max(0, Math.floor((new Date(paymentInfo.expires_at).getTime() - now) / 1000))
    : 0;
  const qrExpired =
    paymentInfo?.payment_status === 'expired' ||
    (paymentInfo?.payment_status === 'pending' && remainingSeconds <= 0);

  async function loadBookings() {
    setLoading(true);
    setError('');
    try {
      setBookings(await getMyBookings(getToken()));
    } catch (err) {
      setError(formatApiError(err, 'Could not load bookings.'));
    } finally {
      setLoading(false);
    }
  }

  async function cancel(id: string) {
    if (cancelLoadingId || paymentLoadingId) return;
    if (!window.confirm('Cancel this booking? The slot will be released if payment is not already paid.')) return;
    setCancelLoadingId(id);
    setError('');
    setMessage('');
    try {
      await cancelBooking(id, getToken());
      if (paymentInfo?.booking_id === id) closePayment(false);
      setMessage('Booking cancelled.');
      await loadBookings();
    } catch (err) {
      setError(formatApiError(err, 'Could not cancel booking.'));
      await loadBookings();
    } finally {
      setCancelLoadingId('');
    }
  }

  async function openPayment(booking: Booking) {
    if (paymentLoadingId || cancelLoadingId || !needsPayment(booking)) return;
    setPaymentLoadingId(booking.id);
    setPaymentBooking(booking);
    setPaymentInfo(null);
    setError('');
    setMessage('');
    try {
      const payment = await createBookingPayment(booking.id, getToken());
      setPaymentInfo(payment);
      setNow(Date.now());
      await loadBookings();
    } catch (err) {
      setPaymentBooking(null);
      setError(formatApiError(err, 'Could not create payment.'));
      await loadBookings();
    } finally {
      setPaymentLoadingId('');
    }
  }

  async function refreshPayment(bookingId: string) {
    if (refreshingPayment) return;
    setRefreshingPayment(true);
    try {
      const next = await getBookingPayment(bookingId, getToken());
      setPaymentInfo(next);
      if (next.payment_status === 'paid') {
        setMessage('Payment confirmed.');
        await loadBookings();
      }
    } catch (err) {
      if (err instanceof ApiError && err.status === 404) closePayment(false);
    } finally {
      setRefreshingPayment(false);
    }
  }

  function closePayment(reload = true) {
    setPaymentBooking(null);
    setPaymentInfo(null);
    if (reload) void loadBookings();
  }

  return (
    <AppShell eyebrow="Account" requiredRole="user" title="Bookings and payments">
      <Notice error={error} message={message} />

      <section className="metrics">
        <article className="stat-card"><span>Total bookings</span><strong>{stats.total}</strong></article>
        <article className="stat-card"><span>Active</span><strong>{stats.active}</strong></article>
        <article className="stat-card"><span>Payment pending</span><strong>{stats.pending}</strong></article>
        <article className="stat-card"><span>Paid</span><strong>{stats.paid}</strong></article>
      </section>

      <section className="surface">
        <div className="toolbar">
          <div>
            <p className="eyebrow">Booking history</p>
            <h2>Track reservations and PayOS payments</h2>
            <p className="muted">Payment confirmation may arrive a few seconds after PayOS webhook processing.</p>
          </div>
          <div className="actions">
            <button disabled={loading} onClick={() => void loadBookings()}>Refresh</button>
            <Link className="button primary" href="/booking">Book again</Link>
          </div>
        </div>
      </section>

      <section className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Booking</th>
              <th>Slots</th>
              <th>Total</th>
              <th>Status</th>
              <th>Payment</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            {bookings.map((booking) => (
              <tr key={booking.id}>
                <td>
                  <strong>{bookingDate(booking)}</strong>
                  <div className="muted">{booking.id.slice(0, 8)}</div>
                </td>
                <td>
                  {booking.items.map((item) => (
                    <div key={item.id}>
                      <strong>{item.court?.name ?? 'Court'}</strong>{' '}
                      <span className="muted">{item.start_time.slice(0, 5)} - {item.end_time.slice(0, 5)}</span>
                    </div>
                  ))}
                </td>
                <td>{formatMoney(booking.total_price)} d</td>
                <td><span className={`status ${statusTone(booking.status)}`}>{statusLabel(booking.status)}</span></td>
                <td><span className={`status ${statusTone(booking.payment_status)}`}>{statusLabel(booking.payment_status)}</span></td>
                <td>
                  <div className="row-actions">
                    {needsPayment(booking) && (
                      <button disabled={Boolean(paymentLoadingId || cancelLoadingId)} onClick={() => void openPayment(booking)}>
                        {paymentLoadingId === booking.id ? 'Creating...' : 'Pay'}
                      </button>
                    )}
                    <button
                      className="danger"
                      disabled={booking.status === 'cancelled' || booking.payment_status === 'paid' || Boolean(cancelLoadingId || paymentLoadingId)}
                      onClick={() => void cancel(booking.id)}
                    >
                      {cancelLoadingId === booking.id ? 'Cancelling...' : 'Cancel'}
                    </button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {!loading && !bookings.length && <div className="empty-state">No bookings yet.</div>}
        {loading && <div className="empty-state">Loading bookings...</div>}
      </section>

      {paymentBooking && (
        <div className="modal-overlay">
          <section className="modal-panel">
            <div className="section-title">
              <div>
                <p className="eyebrow">PayOS checkout</p>
                <h2>{bookingDate(paymentBooking)}</h2>
              </div>
              <button onClick={() => closePayment()}>Close</button>
            </div>

            {!paymentInfo && <div className="empty-state">Creating secure payment link...</div>}
            {paymentInfo && (
              <>
                <div className="metrics">
                  <article className="stat-card"><span>Amount</span><strong>{formatMoney(paymentInfo.amount)} d</strong></article>
                  <article className="stat-card"><span>Status</span><strong>{statusLabel(paymentInfo.payment_status)}</strong></article>
                  <article className="stat-card"><span>Order</span><strong>{paymentInfo.payos_order_code ?? 'N/A'}</strong></article>
                  <article className="stat-card"><span>Expires</span><strong>{Math.floor(remainingSeconds / 60)}:{String(remainingSeconds % 60).padStart(2, '0')}</strong></article>
                </div>

                {paymentInfo.payment_status === 'paid' && (
                  <div className="empty-state">Payment confirmed. Your booking is marked as paid.</div>
                )}
                {paymentInfo.payment_status !== 'paid' && qrExpired && (
                  <div className="empty-state">This QR code expired. Close this panel and create a new PayOS link.</div>
                )}
                {paymentInfo.payment_status !== 'paid' && !qrExpired && (
                  <div className="qr-grid">
                    <img
                      alt="PayOS QR"
                      src={`https://api.qrserver.com/v1/create-qr-code/?size=260x260&data=${encodeURIComponent(paymentInfo.qr_code ?? paymentInfo.checkout_url ?? '')}`}
                    />
                    <div className="booking-stack">
                      <p className="muted">After transfer, webhook confirmation can be delayed. Use refresh to verify against the backend source of truth.</p>
                      <a className="button primary" href={paymentInfo.checkout_url ?? '#'} rel="noreferrer" target="_blank">Open PayOS checkout</a>
                      <button disabled={refreshingPayment} onClick={() => void refreshPayment(paymentInfo.booking_id)}>
                        {refreshingPayment ? 'Checking...' : 'I have paid'}
                      </button>
                    </div>
                  </div>
                )}
              </>
            )}
          </section>
        </div>
      )}
    </AppShell>
  );
}
