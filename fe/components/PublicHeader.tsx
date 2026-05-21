'use client';

import Link from 'next/link';
import { defaultPathForRole, getRole, getToken } from '../lib/api';

export function PublicHeader() {
  const token = getToken();
  const role = getRole();
  const accountHref = token ? defaultPathForRole(role) : '/login';

  return (
    <header className="topbar">
      <Link className="brand-mark" href="/dashboard">
        <span>Zen8 Arena</span>
        <small>Football courts and match nights</small>
      </Link>
      <nav>
        <Link href="/dashboard">Courts</Link>
        <Link href="/booking">Book</Link>
        <Link href="/my-bookings">My bookings</Link>
      </nav>
      <div className="actions">
        <Link className="button" href={accountHref}>{token ? 'Open account' : 'Sign in'}</Link>
        <Link className="button primary" href="/booking">Book a slot</Link>
      </div>
    </header>
  );
}
