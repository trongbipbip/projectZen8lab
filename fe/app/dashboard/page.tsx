'use client';

import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import { PublicHeader } from '../../components/PublicHeader';
import { getCourts } from '../../lib/api';
import { formatMoney, todayISO } from '../../lib/booking';
import { courtImage } from '../../lib/ui';
import type { Court, CourtList } from '../../lib/types';

export default function DashboardPage() {
  const [courts, setCourts] = useState<CourtList>({
    data: [],
    meta: { page: 1, limit: 9, total: 0, total_pages: 1 },
  });
  const [search, setSearch] = useState('');
  const [location, setLocation] = useState('');
  const [sort, setSort] = useState('recommended');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setLoading(true);
      void getCourts({ page: 1, limit: 20, search, location })
        .then(setCourts)
        .finally(() => setLoading(false));
    }, 250);
    return () => window.clearTimeout(timer);
  }, [search, location]);

  const activeCourts = useMemo(() => {
    const data = courts.data.filter((court) => court.status === 'active');
    if (sort === 'price-low') {
      return [...data].sort((a, b) => Number(a.price_per_hour) - Number(b.price_per_hour));
    }
    if (sort === 'price-high') {
      return [...data].sort((a, b) => Number(b.price_per_hour) - Number(a.price_per_hour));
    }
    return data;
  }, [courts.data, sort]);

  return (
    <main className="public-page">
      <PublicHeader />

      <section className="hero">
        <div className="hero-grid">
          <div>
            <p className="eyebrow">Premium football booking</p>
            <h1>Reserve match-ready pitches without the phone calls.</h1>
            <p>
              Live slot availability, temporary holds while you decide, safe
              booking confirmation, and PayOS payment tracking built for busy
              football nights.
            </p>
            <div className="hero-actions">
              <Link className="button primary" href="/booking">Find a slot</Link>
              <Link className="button" href="#courts">Browse courts</Link>
            </div>
          </div>

          <div className="search-panel">
            <p className="eyebrow">Quick search</p>
            <label>
              Match date
              <input min={todayISO()} type="date" defaultValue={todayISO()} />
            </label>
            <label>
              Location
              <input value={location} onChange={(event) => setLocation(event.target.value)} placeholder="District, venue, city" />
            </label>
            <label>
              Court name
              <input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search Zen8 Arena" />
            </label>
            <Link className="button primary" href="/booking">Check live slots</Link>
          </div>
        </div>
      </section>

      <section className="section">
        <div className="promo-strip">
          <article className="promo primary-promo">
            <span className="pill">Tonight</span>
            <strong>Prime-time football under lights</strong>
            <p>Peak slots are protected by temporary holds so checkout stays fair.</p>
          </article>
          <article className="promo">
            <span className="pill">PayOS</span>
            <strong>Fast QR payment</strong>
            <p className="muted">Payment status refreshes while webhook confirmation arrives.</p>
          </article>
          <article className="promo">
            <span className="pill">Live</span>
            <strong>Conflict-safe bookings</strong>
            <p className="muted">PostgreSQL enforces final slot ownership.</p>
          </article>
        </div>
      </section>

      <section className="section" id="courts">
        <div className="section-title">
          <div>
            <p className="eyebrow">Courts</p>
            <h2>Choose your pitch</h2>
          </div>
          <div className="filters">
            <select value={sort} onChange={(event) => setSort(event.target.value)}>
              <option value="recommended">Recommended</option>
              <option value="price-low">Lowest price</option>
              <option value="price-high">Highest price</option>
            </select>
          </div>
        </div>

        {loading && <div className="court-grid">{Array.from({ length: 6 }).map((_, index) => <div className="skeleton" key={index} />)}</div>}
        {!loading && (
          <div className="court-grid">
            {activeCourts.map((court) => (
              <article className="court-card" key={court.id}>
                <img alt={court.name} src={courtImage(court)} />
                <div className="court-card-body">
                  <div>
                    <p className="eyebrow">{court.location || 'Zen8 Arena'}</p>
                    <h3>{court.name}</h3>
                    <p className="muted">{court.description || 'Professional 5-a-side football court with evening lighting and changing facilities.'}</p>
                  </div>
                  <div className="court-meta">
                    <span className="pill">{court.opening_time?.slice(0, 5) ?? '06:00'} - {court.closing_time?.slice(0, 5) ?? '22:30'}</span>
                    <span>{formatMoney(court.price_per_hour)} d / slot</span>
                  </div>
                  <Link className="button primary" href={`/booking?court=${court.id}`}>Book this court</Link>
                </div>
              </article>
            ))}
          </div>
        )}
        {!loading && !activeCourts.length && <div className="empty-state">No courts match your filters.</div>}
      </section>
    </main>
  );
}
