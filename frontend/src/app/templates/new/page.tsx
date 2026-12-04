import NewTemplateTabs from "@/components/new-template-tabs";
import { serverRequest } from '@/utils/api.server';
import { getMe } from "@/utils/session";
import { redirect } from "next/navigation";

export default async function NewTemplatePage(){
    // Admins only. The backend enforces this too; this just avoids showing a form that would fail.
    if ((await getMe())?.role !== 'admin') redirect('/');
    const [categories, scan] = await Promise.all([
        serverRequest<string[]>('/templates/categories'),
        // Upload from scan is optional: an older backend or a missing OCR key just hides the tab
        serverRequest<{ enabled: boolean }>('/templates/scan/enabled').catch(() => ({ enabled: false })),
    ]);
    return <NewTemplateTabs categories={categories} scanEnabled={scan?.enabled ?? false}/>;
}
