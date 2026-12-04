import TemplateForm from "@/components/template-form";
import { serverRequest } from '@/utils/api.server';
import { getMe } from "@/utils/session";
import { redirect } from "next/navigation";

export default async function NewTemplatePage(){
    // Admins only. The backend enforces this too; this just avoids showing a form that would fail.
    if ((await getMe())?.role !== 'admin') redirect('/');
    const categories = await serverRequest<string[]>('/templates/categories');
    return <TemplateForm categories={categories}/>;
}
