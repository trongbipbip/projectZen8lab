'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import type { ReactNode } from 'react';
import { useEffect, useState } from 'react';
import { clearSession, defaultPathForRole, getRole, getToken, getUserName } from '../lib/api';
import type { UserRole } from '../lib/types';

const nav = {
  user: [
    { href: '/dashboard', label: 'Courts' },
    { href: '/booking', label: 'Book a slot' },
    { href: '/my-bookings', label: 'My bookings' },
  ],
  admin: [
    { href: '/admin', label: 'Dashboard' },
    { href: '/admin?tab=bookings', label: 'Bookings' },
    { href: '/admin?tab=courts', label: 'Courts' },
    { href: '/admin?tab=users', label: 'Users' },
    { href: '/admin?tab=payments', label: 'Payments' },
  ],
};

export function AppShell({
  children,
  eyebrow,
  requiredRole,
  title,
}: {
  children: ReactNode;
  eyebrow: string;
  requiredRole: UserRole;
  title: string;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const [name, setName] = useState('');
  const [role, setRole] = useState<UserRole | ''>('');
  const [currentHref, setCurrentHref] = useState(pathname);

  useEffect(() => {
    const token = getToken();
    const currentRole = getRole();
    setCurrentHref(`${window.location.pathname}${window.location.search}`);
    setRole(currentRole);
    setName(getUserName());

    if (!token) {
      router.replace('/login');
      return;
    }

    if (currentRole !== requiredRole) {
      router.replace(defaultPathForRole(currentRole));
    }
  }, [requiredRole, router]);

  function logout() {
    clearSession();
    router.replace('/login');
  }

  return (
    <div className="app-shell">
      <aside className="side-nav">
        <Link className="brand" href={requiredRole === 'admin' ? '/admin' : '/dashboard'}>
          <span>Zen8 Arena</span>
          <small>{requiredRole === 'admin' ? 'Operations Console' : 'Football booking'}</small>
        </Link>
        <nav>
          {nav[requiredRole].map((item) => (
            <Link
              className={currentHref === item.href || (!item.href.includes('?') && pathname === item.href) ? 'active' : ''}
              href={item.href}
              key={item.href}
            >
              {item.label}
            </Link>
          ))}
        </nav>
      </aside>

      <main className="app-main">
        <header className="app-header">
          <div>
            <p className="eyebrow">{eyebrow}</p>
            <h1>{title}</h1>
          </div>
          <div className="account-box">
            <span>{name || role || 'Tai khoan'}</span>
            <button onClick={logout}>Log out</button>
          </div>
        </header>
        <div className="app-content">{children}</div>
      </main>
    </div>
  );
}
