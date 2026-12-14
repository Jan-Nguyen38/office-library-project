import { redirect } from 'next/navigation';
import LoginPanel from './login-panel';
import { getMe } from '@/utils/session';
import { safeNext } from '@/utils/safe-next';

export const dynamic = 'force-dynamic';

export const metadata = { title: 'Đăng nhập · Template Library' };

export default async function LoginPage({ searchParams }: { searchParams: { next?: string; error?: string } }) {
  const next = safeNext(searchParams.next);
  // Already signed in: nothing to do here
  if (!searchParams.error && (await getMe())) redirect(next);
  return <LoginPanel next={next} error={searchParams.error} />;
}
