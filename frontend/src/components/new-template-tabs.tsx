'use client';

import { Tabs } from "antd";
import TemplateForm from "./template-form";
import ScanTemplateForm from "./scan-template-form";

// "From Word" is the original upload; "From scan" appears only when the backend has an OCR engine configured
export default function NewTemplateTabs({ categories, scanEnabled }: { categories: string[]; scanEnabled: boolean }) {
    if (!scanEnabled) return <TemplateForm categories={categories} />;
    return (
        <Tabs
            centered
            items={[
                { key: 'docx', label: 'Từ file Word', children: <TemplateForm categories={categories} /> },
                { key: 'scan', label: 'Từ bản scan', children: <ScanTemplateForm categories={categories} /> },
            ]}
        />
    );
}
