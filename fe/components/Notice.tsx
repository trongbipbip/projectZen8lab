export function Notice({ error, message }: { error?: string; message?: string }) {
  if (!error && !message) return null;

  return (
    <div className={error ? 'notice error' : 'notice'}>
      {error || message}
    </div>
  );
}
