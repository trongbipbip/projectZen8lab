import type { ButtonHTMLAttributes } from 'react';

type Props = ButtonHTMLAttributes<HTMLButtonElement> & {
  loading?: boolean;
};

export function SubmitButton({ children, disabled, loading, ...props }: Props) {
  return (
    <button disabled={disabled || loading} {...props}>
      {loading ? 'Dang xu ly...' : children}
    </button>
  );
}
