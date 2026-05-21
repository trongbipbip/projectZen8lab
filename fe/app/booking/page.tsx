'use client';

import { FormEvent, useEffect, useMemo, useRef, useState } from 'react';
import { AppShell } from '../../components/AppShell';
import { Notice } from '../../components/Notice';
import { SubmitButton } from '../../components/SubmitButton';
import {
  ApiError,
  cancelBookingHold,
  confirmBooking,
  getAvailability,
  getCourts,
  getToken,
  holdBooking,
} from '../../lib/api';
import {
  bookingSlots,
  calculateSlotPrice,
  formatMoney,
  parseSlotKey,
  slotKey,
  todayISO,
} from '../../lib/booking';
import { courtImage, formatApiError } from '../../lib/ui';
import type { Availability, BookingItemInput, Court, CourtList } from '../../lib/types';

type AvailabilityMap = Record<string, Availability>;
type Plan = Record<string, string>;

export default function BookingPage() {
  const [courts, setCourts] = useState<CourtList>({
    data: [],
    meta: { page: 1, limit: 20, total: 0, total_pages: 1 },
  });
  const [selectedCourtId, setSelectedCourtId] = useState('');
  const [date, setDate] = useState(todayISO());
  const [availability, setAvailability] = useState<AvailabilityMap>({});
  const [plan, setPlan] = useState<Plan>({});
  const [holdExpiresAt, setHoldExpiresAt] = useState('');
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [loading, setLoading] = useState(false);
  const [holdLoading, setHoldLoading] = useState(false);
  const [availabilityLoading, setAvailabilityLoading] = useState(false);
  const holdTokenRef = useRef('');
  const availabilityRequestRef = useRef(0);

  const activeCourts = useMemo(
    () => courts.data.filter((court) => court.status === 'active'),
    [courts.data],
  );
  const selectedCourt = activeCourts.find((court) => court.id === selectedCourtId) ?? activeCourts[0];
  const selectedItems = itemsFromPlan(plan);
  const total = selectedItems.reduce((sum, item) => {
    const court = activeCourts.find((entry) => entry.id === item.court_id);
    return sum + calculateSlotPrice(court?.price_per_hour ?? 0, item.start_time);
  }, 0);
  const remainingHoldSeconds = holdExpiresAt
    ? Math.max(0, Math.floor((new Date(holdExpiresAt).getTime() - Date.now()) / 1000))
    : 0;

  useEffect(() => {
    const courtFromUrl = new URLSearchParams(window.location.search).get('court') ?? '';
    if (courtFromUrl) setSelectedCourtId(courtFromUrl);
    void getCourts({ page: 1, limit: 20 }).then((result) => {
      setCourts(result);
      if (!courtFromUrl) setSelectedCourtId(result.data.find((court) => court.status === 'active')?.id ?? '');
    });
    return () => {
      void releaseCurrentHold();
    };
  }, []);

  useEffect(() => {
    if (activeCourts.length) {
      void resetForAvailabilityChange();
    }
  }, [date, activeCourts.length]);

  useEffect(() => {
    if (!holdExpiresAt) return;
    const delay = new Date(holdExpiresAt).getTime() - Date.now();
    if (delay <= 0) {
      expireCurrentHold();
      return;
    }
    const timer = window.setTimeout(expireCurrentHold, delay);
    const ticker = window.setInterval(() => setHoldExpiresAt((value) => value), 1000);
    return () => {
      window.clearTimeout(timer);
      window.clearInterval(ticker);
    };
  }, [holdExpiresAt]);

  async function resetForAvailabilityChange() {
    await releaseCurrentHold();
    setPlan({});
    await loadAvailability(activeCourts);
  }

  async function loadAvailability(nextCourts = activeCourts) {
    const requestId = availabilityRequestRef.current + 1;
    availabilityRequestRef.current = requestId;
    setAvailabilityLoading(true);
    try {
      const token = getToken();
      const entries = await Promise.all(
        nextCourts.map(async (court) => [court.id, await getAvailability(court.id, date, token)] as const),
      );
      if (availabilityRequestRef.current === requestId) {
        setAvailability(Object.fromEntries(entries));
      }
    } finally {
      if (availabilityRequestRef.current === requestId) setAvailabilityLoading(false);
    }
  }

  async function releaseCurrentHold() {
    const token = holdTokenRef.current;
    if (!token) return;
    holdTokenRef.current = '';
    setHoldExpiresAt('');
    try {
      await cancelBookingHold(token, getToken());
    } catch {
      // Best effort. Redis TTL is the final cleanup for abandoned holds.
    }
  }

  function expireCurrentHold() {
    if (!holdTokenRef.current) return;
    holdTokenRef.current = '';
    setHoldExpiresAt('');
    setPlan({});
    setMessage('Your temporary hold expired. Choose a slot again to continue.');
    void loadAvailability(activeCourts);
  }

  function itemsFromPlan(nextPlan: Plan): BookingItemInput[] {
    return activeCourts
      .filter((court) => nextPlan[court.id])
      .map((court) => {
        const [start_time, end_time] = parseSlotKey(nextPlan[court.id]);
        return { court_id: court.id, booking_date: date, start_time, end_time };
      });
  }

  async function replaceHold(nextPlan: Plan) {
    setHoldLoading(true);
    try {
      await releaseCurrentHold();
      const items = itemsFromPlan(nextPlan);
      if (!items.length) return;
      const hold = await holdBooking(items, getToken());
      holdTokenRef.current = hold.hold_token;
      setHoldExpiresAt(hold.expires_at);
      await loadAvailability(activeCourts);
    } finally {
      setHoldLoading(false);
    }
  }

  function timeToMinutes(value: string) {
    const [hour, minute] = value.slice(0, 5).split(':').map(Number);
    return hour * 60 + minute;
  }

  function overlaps(startA: string, endA: string, startB: string, endB: string) {
    return timeToMinutes(startA) < timeToMinutes(endB) && timeToMinutes(endA) > timeToMinutes(startB);
  }

  function isSlotBlocked(courtId: string, key: string) {
    if (plan[courtId] === key) return false;
    const [startTime, endTime] = parseSlotKey(key);
    const slots = [
      ...(availability[courtId]?.booked_slots ?? []),
      ...((availability[courtId]?.held_slots ?? []).filter((slot) => !slot.held_by_me)),
    ];
    return slots.some((slot) => overlaps(startTime, endTime, slot.start_time, slot.end_time));
  }

  async function chooseSlot(court: Court, key: string) {
    if (loading || holdLoading || availabilityLoading || isSlotBlocked(court.id, key)) return;
    const previous = plan;
    const next = { ...plan, [court.id]: key };
    setError('');
    setMessage('');
    setPlan(next);
    try {
      await replaceHold(next);
      setMessage('Slot is temporarily held while you review the booking summary.');
    } catch (err) {
      setPlan(previous);
      await loadAvailability(activeCourts);
      setError(formatBookingError(err, 'Could not hold this slot.'));
    }
  }

  async function removeCourt(courtId: string) {
    const next = { ...plan };
    delete next[courtId];
    setPlan(next);
    await replaceHold(next);
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (loading || holdLoading) return;
    setLoading(true);
    setError('');
    setMessage('');
    try {
      if (!selectedItems.length) throw new Error('Choose at least one slot.');
      if (!holdTokenRef.current) await replaceHold(plan);
      await confirmBooking(holdTokenRef.current, getToken());
      holdTokenRef.current = '';
      setHoldExpiresAt('');
      setPlan({});
      setMessage('Booking confirmed. You can pay from My bookings.');
      await loadAvailability(activeCourts);
    } catch (err) {
      if (err instanceof ApiError && err.status === 409) {
        holdTokenRef.current = '';
        setHoldExpiresAt('');
        setPlan({});
        await loadAvailability(activeCourts);
      }
      setError(formatBookingError(err, 'Could not confirm this booking.'));
    } finally {
      setLoading(false);
    }
  }

  function formatBookingError(err: unknown, fallback: string) {
    if (err instanceof ApiError && err.status === 409) {
      return 'Another customer just held or booked that slot. Availability has been refreshed.';
    }
    if (err instanceof Error && err.message.toLowerCase().includes('expired')) {
      return 'Your temporary hold expired. Please choose the slot again.';
    }
    return formatApiError(err, fallback);
  }

  return (
    <AppShell eyebrow="Customer booking" requiredRole="user" title="Book football courts">
      <Notice error={error} message={message} />

      <section className="booking-layout">
        <div className="booking-stack">
          <div className="surface">
            <div className="toolbar">
              <div>
                <p className="eyebrow">Live availability</p>
                <h2>Choose a court and match slot</h2>
                <p className="muted">Slots are held in Redis temporarily. Final confirmation is validated by PostgreSQL.</p>
              </div>
              <div className="filters">
                <label>
                  Date
                  <input min={todayISO()} type="date" value={date} onChange={(event) => setDate(event.target.value)} />
                </label>
                <button disabled={availabilityLoading} onClick={() => void loadAvailability(activeCourts)} type="button">
                  Refresh
                </button>
              </div>
            </div>
          </div>

          {selectedCourt && (
            <article className="surface detail-hero">
              <img alt={selectedCourt.name} src={courtImage(selectedCourt)} />
              <div className="detail-copy">
                <div>
                  <p className="eyebrow">{selectedCourt.location || 'Zen8 Arena'}</p>
                  <h2>{selectedCourt.name}</h2>
                  <p className="muted">{selectedCourt.description || 'Match-ready football court with lighting, parking, changing area, and staff support.'}</p>
                </div>
                <div className="amenities">
                  <span>Floodlights</span>
                  <span>Changing room</span>
                  <span>Parking</span>
                  <span>Online payment</span>
                </div>
              </div>
            </article>
          )}

          <div className="court-grid">
            {activeCourts.map((court) => (
              <article className="court-card" key={court.id}>
                <img alt={court.name} src={courtImage(court)} />
                <div className="court-card-body">
                  <div>
                    <h3>{court.name}</h3>
                    <div className="court-meta">
                      <span>{court.opening_time?.slice(0, 5) ?? '06:00'} - {court.closing_time?.slice(0, 5) ?? '22:30'}</span>
                      <span>{formatMoney(court.price_per_hour)} d</span>
                    </div>
                  </div>
                  <button className={selectedCourt?.id === court.id ? 'primary' : ''} onClick={() => setSelectedCourtId(court.id)} type="button">
                    View slots
                  </button>
                </div>
              </article>
            ))}
          </div>

          {selectedCourt && (
            <div className="surface">
              <div className="section-title">
                <div>
                  <p className="eyebrow">Slots for {selectedCourt.name}</p>
                  <h2>{date}</h2>
                </div>
                {availabilityLoading && <span className="pill">Refreshing</span>}
              </div>
              <div className="slot-grid">
                {bookingSlots.map((slot) => {
                  const key = slotKey(slot);
                  const blocked = isSlotBlocked(selectedCourt.id, key);
                  const selected = plan[selectedCourt.id] === key;
                  return (
                    <button
                      className={['slot-button', selected ? 'selected' : '', blocked ? 'blocked' : ''].join(' ')}
                      disabled={blocked || holdLoading || loading || availabilityLoading}
                      key={key}
                      onClick={() => void chooseSlot(selectedCourt, key)}
                      type="button"
                    >
                      <strong>{slot[0]} - {slot[1]}</strong>
                      <span>{blocked ? 'Unavailable' : selected ? 'Held for you' : `${formatMoney(calculateSlotPrice(selectedCourt.price_per_hour, slot[0]))} d`}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        <form className="surface summary-panel" onSubmit={submit}>
          <div>
            <p className="eyebrow">Booking summary</p>
            <h2>{selectedItems.length} selected slot{selectedItems.length === 1 ? '' : 's'}</h2>
            <p className="muted">
              {holdExpiresAt
                ? `Hold expires in ${Math.floor(remainingHoldSeconds / 60)}:${String(remainingHoldSeconds % 60).padStart(2, '0')}`
                : 'Choose a slot to start a temporary hold.'}
            </p>
          </div>

          {selectedItems.map((item) => {
            const court = activeCourts.find((entry) => entry.id === item.court_id);
            return (
              <div className="booking-line" key={`${item.court_id}-${item.start_time}`}>
                <strong>{court?.name ?? 'Court'}</strong>
                <span className="muted">{item.booking_date} | {item.start_time} - {item.end_time}</span>
                <div className="inline-meta">
                  <span>{formatMoney(calculateSlotPrice(court?.price_per_hour ?? 0, item.start_time))} d</span>
                  <button onClick={() => void removeCourt(item.court_id)} type="button">Remove</button>
                </div>
              </div>
            );
          })}
          {!selectedItems.length && <div className="empty-state">Your selected slots will appear here.</div>}

          <div className="receipt">
            <span>Date</span>
            <strong>{date}</strong>
            <span>Total</span>
            <strong>{formatMoney(total)} d</strong>
          </div>

          <SubmitButton
            className="primary full"
            disabled={!selectedItems.length || !holdTokenRef.current || holdLoading || availabilityLoading}
            loading={loading || holdLoading}
          >
            Confirm booking
          </SubmitButton>
        </form>
      </section>
    </AppShell>
  );
}
