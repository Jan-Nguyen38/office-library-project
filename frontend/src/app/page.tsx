export const dynamic= 'force-dynamic'
import { serverRequest } from '@/utils/api.server';
import { IPaginate, ITemplate } from "@/types";
import TemplateLibrary from "@/components/template-library";
import { getMe } from "@/utils/session";

const PAGE_SIZE = 12;

export default async function Home({searchParams} : { searchParams: {q?: string; category?: string; current?: string}; }) {
  const qs = new URLSearchParams({ current: searchParams.current ?? '1', pageSize: String(PAGE_SIZE)});
  if (searchParams.q) qs.set('q', searchParams.q);
  if (searchParams.category) qs.set('category', searchParams.category);

  const countQs = searchParams.q ? `?${new URLSearchParams({ q: searchParams.q })}` : '';
  const [ page, categories, counts, me] = await Promise.all([
    serverRequest<IPaginate<ITemplate>>(`/templates?${qs.toString()}`),
    serverRequest<string[]>(`/templates/categories`),
    serverRequest<Record<string, number>>(`/templates/categories/counts${countQs}`),
    getMe(),
  ]);
  return <TemplateLibrary page={page} pageSize={PAGE_SIZE} categories={categories} counts={counts} isAdmin={me?.role === 'admin'} />;
}
