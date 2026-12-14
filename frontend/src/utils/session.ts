import 'server-only';
import { cache } from 'react';
import { cookies } from 'next/headers';
import { serverRequest } from './api.server';
import type { IMe } from '@/types';

// The signed-in user for this request, or null. Deduplicated across layout and page.
export const getMe = cache(async (): Promise<IMe | null> => {
  if (!cookies().has('access_token')) return null;
  return serverRequest<IMe | null>('/auth/me', {}, { redirectOn401: false }).catch(() => null);
});
