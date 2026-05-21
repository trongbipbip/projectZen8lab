'use client';

import { FormEvent, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Notice } from '../../components/Notice';
import { SubmitButton } from '../../components/SubmitButton';
import { defaultPathForRole, login, register, saveSession } from '../../lib/api';

type Mode = 'login' | 'register';

export default function LoginPage() {
  const router = useRouter();
  const [mode, setMode] = useState<Mode>('login');
  const [name, setName] = useState('User Demo');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('user@example.com');
  const [password, setPassword] = useState('123456');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setLoading(true);
    setError('');
    try {
      const result =
        mode === 'login'
          ? await login(email, password)
          : await register(name, email, password, phone);
      saveSession(result.access_token, result.user);
      router.replace(defaultPathForRole(result.user.role));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Khong the dang nhap');
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="auth-screen">
      <section className="auth-visual">
        <p className="eyebrow">abc</p>
        <h1>Dat san nhanh, quan ly lich ro rang.</h1>
        <p>
          Mot he thong cho cum san bong 5 san con. Dat nhieu san trong mot don,
          moi san mot khung gio rieng.
        </p>
      </section>

      <form className="auth-panel" onSubmit={submit}>
        <div className="mode-switch">
          <button className={mode === 'login' ? 'active' : ''} onClick={() => setMode('login')} type="button">
            Dang nhap
          </button>
          <button className={mode === 'register' ? 'active' : ''} onClick={() => setMode('register')} type="button">
            Dang ky
          </button>
        </div>

        {mode === 'register' && (
          <label>
            Ho ten
            <input value={name} onChange={(event) => setName(event.target.value)} />
          </label>
        )}
        {mode === 'register' && (
          <label>
            So dien thoai
            <input value={phone} onChange={(event) => setPhone(event.target.value)} />
          </label>
        )}
        <label>
          Email
          <input value={email} onChange={(event) => setEmail(event.target.value)} />
        </label>
        <label>
          Mat khau
          <input type="password" value={password} onChange={(event) => setPassword(event.target.value)} />
        </label>

        <Notice error={error} />
        <SubmitButton className="primary full" loading={loading}>
          {mode === 'login' ? 'Vao he thong' : 'Tao tai khoan'}
        </SubmitButton>

        <div className="demo-users">
          <strong>Tai khoan mau</strong>
          <span>user@example.com / 123456</span>
          <span>admin@example.com / 123456</span>
        </div>
      </form>
    </main>
  );
}
