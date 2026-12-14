'use client';

import { IScanDraft } from "@/types";
import { ApiError, fetchWithSession, sendRequest } from "@/utils/api";
import { FilePdfOutlined, InboxOutlined, PlusSquareOutlined, UploadOutlined } from "@ant-design/icons";
import { Alert, AutoComplete, Button, Col, Form, Image, Input, Modal, Progress, Row, Select, Space, Upload, UploadFile, message } from "antd";
import { EditorContent, useEditor } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import Underline from "@tiptap/extension-underline";
import { LayoutTable } from "./layout-table";
import TableRow from "@tiptap/extension-table-row";
import TableHeader from "@tiptap/extension-table-header";
import TableCell from "@tiptap/extension-table-cell";
import TextAlign from "@tiptap/extension-text-align";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import Toolbar from "./toolbar";
import { BlankHighlight, findBlanks } from "./blank-highlight";
import { LowConfidenceHighlight } from "./low-confidence-highlight";
import { useScanProgress } from "./scan-progress";

// Same limits as the backend (spec FR-02, FR-03); checked here only to fail fast
const MAX_BYTES = 20 * 1024 * 1024;
const ACCEPT = ".pdf,.jpg,.jpeg,.png";
const ACCEPT_RE = /\.(pdf|jpe?g|png)$/i;
const POLL_MS = 1500;
const MAX_POLL_FAILURES = 20;

interface IMetaValues {
    name: string;
    category: string;
    description?: string;
    tags?: string[];
    thumbnail?: UploadFile[];
}
const normFile = (e: { fileList: UploadFile[] } | UploadFile[]) => Array.isArray(e) ? e : e?.fileList;

// Best effort: deletes the draft when the admin leaves without saving. It must run during page unload,
// so it is a bare keepalive fetch, without fetchWithSession's refresh-and-retry: if the access token has
// expired, the DELETE gets 401 and the draft stays on disk until the server's 24 h expiry removes it.
const discardDraft = (id: string) =>
    fetch(`/api/templates/scan/${id}`, { method: 'DELETE', credentials: 'same-origin', keepalive: true }).catch(() => undefined);

export default function ScanTemplateForm({ categories }: { categories: string[] }) {
    const [file, setFile] = useState<File | null>(null);
    const [draft, setDraft] = useState<IScanDraft | null>(null);
    const [uploading, setUploading] = useState(false);
    // Set once the template is saved, so leaving the page no longer deletes anything
    const committed = useRef(false);
    const progress = useScanProgress(draft, uploading);

    const start = async (f: File) => {
        if (!ACCEPT_RE.test(f.name)) return message.error('Chỉ chấp nhận file PDF, JPG hoặc PNG');
        if (f.size > MAX_BYTES) return message.error('File vượt quá 20 MB');
        setFile(f);
        setDraft(null);
        setUploading(true);
        const fd = new FormData();
        fd.append('file', f);
        try {
            setDraft(await sendRequest<IScanDraft>('/templates/scan', { method: 'POST', body: fd }));
        } catch (e) {
            message.error(e instanceof Error ? e.message : 'Không tải lên được file');
        } finally {
            setUploading(false);
        }
    };

    const cancel = () => {
        setDraft(null); // the effect below deletes it on the server
        setFile(null);
    };

    // Poll while OCR runs in the background
    const draftId = draft?.draftId;
    const processing = draft?.status === 'processing';
    useEffect(() => {
        if (!draftId || !processing) return;
        let stop = false;
        let failures = 0;
        const timer = setInterval(async () => {
            try {
                const next = await sendRequest<IScanDraft>(`/templates/scan/${draftId}`);
                failures = 0;
                if (!stop) setDraft(next);
            } catch (e) {
                if (stop) return;
                failures++;
                if (!(e instanceof ApiError && e.status === 404) && failures < MAX_POLL_FAILURES) return;
                message.error(e instanceof Error ? e.message : 'Mất kết nối khi chờ nhận dạng');
                setDraft(null);
            }
        }, POLL_MS);
        return () => {
            stop = true;
            clearInterval(timer);
        };
    }, [draftId, processing]);

    // Delete the draft when it is replaced, cancelled or the page is left (FR-13); warn before unload
    useEffect(() => {
        if (!draftId) return;
        const warn = (e: BeforeUnloadEvent) => {
            if (committed.current) return;
            e.preventDefault();
            e.returnValue = '';
        };
        const leave = () => { if (!committed.current) void discardDraft(draftId); };
        window.addEventListener('beforeunload', warn);
        window.addEventListener('pagehide', leave);
        return () => {
            window.removeEventListener('beforeunload', warn);
            window.removeEventListener('pagehide', leave);
            leave();
        };
    }, [draftId]);

    if (draft?.status === 'ready' && draft.result) {
        return <ScanReview draft={draft} categories={categories} onCancel={cancel} onCommitted={() => { committed.current = true; }} />;
    }

    return (
        <div style={{ maxWidth: 600, margin: '24px auto' }}>
            {!draft && (
                <Upload.Dragger
                    accept={ACCEPT}
                    maxCount={1}
                    showUploadList={false}
                    disabled={uploading}
                    beforeUpload={(f) => { void start(f); return false; }}
                >
                    <p className="ant-upload-drag-icon"><InboxOutlined /></p>
                    <p className="ant-upload-text">{uploading ? 'Đang tải lên…' : 'Kéo thả hoặc bấm để chọn bản scan'}</p>
                    <p className="ant-upload-hint">PDF (tối đa 10 trang), JPG hoặc PNG, tối đa 20 MB. Bản scan rõ nét, đánh máy cho kết quả tốt nhất.</p>
                </Upload.Dragger>
            )}

            {!draft && uploading && progress && (
                <Space orientation="vertical" style={{ width: '100%', marginTop: 16 }}>
                    <div>{progress.label}</div>
                    <Progress percent={progress.percent} status="active" />
                </Space>
            )}

            {draft?.status === 'processing' && (
                <Space orientation="vertical" style={{ width: '100%' }} size="middle">
                    <div><strong>{draft.fileName}</strong>: {progress?.label}</div>
                    <Progress percent={progress?.percent ?? 0} status="active" />
                    <Button onClick={cancel}>Hủy</Button>
                </Space>
            )}

            {draft?.status === 'failed' && (
                <Alert
                    type="error"
                    showIcon
                    title="Không tạo được bản nháp"
                    description={draft.error}
                    action={
                        <Space orientation="vertical">
                            {file && <Button size="small" onClick={() => void start(file)}>Thử lại</Button>}
                            <Button size="small" onClick={cancel}>Chọn file khác</Button>
                        </Space>
                    }
                />
            )}
        </div>
    );
}

// The original scan next to the draft. Images are shown inline (with zoom); PDFs open in a new tab.
function ScanSource({ draft }: { draft: IScanDraft }) {
    const isImage = draft.mimeType.startsWith('image/');
    const [url, setUrl] = useState<string | null>(null);
    useEffect(() => {
        if (!isImage) return;
        let objectUrl: string | null = null;
        let stop = false;
        void fetchWithSession(`/templates/scan/${draft.draftId}/source`)
            .then((res) => (res.ok ? res.blob() : Promise.reject(new Error())))
            .then((blob) => {
                if (stop) return;
                objectUrl = URL.createObjectURL(blob);
                setUrl(objectUrl);
            })
            .catch(() => !stop && message.error('Không tải được ảnh gốc'));
        return () => {
            stop = true;
            if (objectUrl) URL.revokeObjectURL(objectUrl);
        };
    }, [draft.draftId, isImage]);

    if (!isImage) {
        return (
            <Space orientation="vertical">
                <Button icon={<FilePdfOutlined />} href={`/api/templates/scan/${draft.draftId}/source`} target="_blank" rel="noopener">
                    Mở bản scan gốc ({draft.pageCount} trang)
                </Button>
                <span style={{ color: 'var(--graphite)' }}>File PDF mở ở tab mới để đối chiếu.</span>
            </Space>
        );
    }
    return url ? <Image src={url} alt={`Bản scan ${draft.fileName}`} style={{ width: '100%', border: '1px solid var(--rule)' }} /> : null;
}

function ScanReview({ draft, categories, onCancel, onCommitted }: {
    draft: IScanDraft;
    categories: string[];
    onCancel: () => void;
    onCommitted: () => void;
}) {
    const router = useRouter();
    const [form] = Form.useForm<IMetaValues>();
    const [saving, setSaving] = useState(false);
    const result = draft.result!;

    const editor = useEditor({
        extensions: [
            StarterKit,
            Underline,
            LayoutTable,
            TableRow,
            TableHeader,
            TableCell,
            TextAlign.configure({ types: ["heading", "paragraph"], alignments: ["left", "center", "right", "justify"] }),
            BlankHighlight,
            LowConfidenceHighlight.configure({ words: result.lowConfidenceWords }),
        ],
        content: result.html,
        immediatelyRender: false,
    });

    // Inserts [Nhãn] at the cursor and selects "Nhãn" so the admin can type the label right away
    const insertBlank = () => {
        if (!editor) return;
        const { from } = editor.state.selection;
        editor.chain().focus().insertContent('[Nhãn]').setTextSelection({ from: from + 1, to: from + 5 }).run();
    };

    const commit = async (values: IMetaValues) => {
        if (!editor) return;
        const fd = new FormData();
        fd.append('name', values.name);
        fd.append('category', values.category);
        if (values.description) fd.append('description', values.description);
        if (values.tags?.length) fd.append('tags', values.tags.join(','));
        fd.append('html', editor.getHTML());
        if (values.thumbnail?.length) fd.append('thumbnail', values.thumbnail[0].originFileObj as File);
        setSaving(true);
        try {
            const { _id } = await sendRequest<{ _id: string }>(`/templates/scan/${draft.draftId}/commit`, { method: 'POST', body: fd });
            onCommitted();
            message.success('Đã tạo mẫu từ bản scan');
            router.push(`/templates/${_id}`);
        } catch (e) {
            message.error(e instanceof Error ? e.message : 'Không lưu được mẫu');
            setSaving(false);
        }
    };

    // FR-09: content is required; no blanks only warrants a warning
    const onFinish = (values: IMetaValues) => {
        if (!editor?.getText().trim()) return message.error('Bản nháp chưa có nội dung');
        if (findBlanks(editor.state.doc).length) return void commit(values);
        Modal.confirm({
            title: 'Mẫu chưa có chỗ trống nào',
            content: 'Người dùng sẽ không có ô nào để điền. Bạn có thể dùng nút "Chèn chỗ trống" để thêm [Nhãn]. Vẫn lưu?',
            okText: 'Vẫn lưu',
            cancelText: 'Quay lại sửa',
            onOk: () => commit(values),
        });
    };

    const confirmCancel = () =>
        Modal.confirm({
            title: 'Hủy bản nháp?',
            content: 'Mọi chỉnh sửa trên bản nháp sẽ mất.',
            okText: 'Hủy bản nháp',
            okButtonProps: { danger: true },
            cancelText: 'Tiếp tục sửa',
            onOk: onCancel,
        });

    return (
        <div className="scan-review" style={{ maxWidth: 1400, margin: '0 auto', padding: '16px 24px' }}>
            <Alert
                type="info"
                showIcon
                style={{ marginBottom: 16 }}
                title={`Đã nhận dạng ${draft.pageCount} trang từ ${draft.fileName}`}
                description={
                    <>
                        {result.lowConfidenceCount > 0 && <div><span className="ocr-low">Chữ gạch đỏ</span>: {result.lowConfidenceCount} từ OCR không chắc chắn, hãy kiểm tra trước.</div>}
                        <div>
                            {result.suggestedBlanks.length
                                ? <>Chỗ trống gợi ý: {result.suggestedBlanks.map((b) => `[${b}]`).join(', ')}. Sửa chữ trong ngoặc để đổi tên, ví dụ [Chỗ trống 1] → [Ngày sinh].</>
                                : 'Không tìm thấy chỗ trống nào. Dùng nút "Chèn chỗ trống" để thêm.'}
                        </div>
                        {!!result.droppedText?.length && (
                            <div>Đã bỏ qua chữ trong con dấu/chữ ký: {result.droppedText.join(', ')}. Nếu cần, hãy gõ lại vào bản nháp.</div>
                        )}
                    </>
                }
            />
            <Row gutter={[24, 16]}>
                <Col xs={24} xl={10}>
                    <h3 style={{ marginTop: 0 }}>Bản scan gốc</h3>
                    <ScanSource draft={draft} />
                </Col>
                <Col xs={24} xl={14}>
                    <h3 style={{ marginTop: 0 }}>Bản nháp</h3>
                    <Space wrap style={{ marginBottom: 8 }}>
                        <Toolbar editor={editor} />
                        <Button icon={<PlusSquareOutlined />} onClick={insertBlank}>Chèn chỗ trống</Button>
                    </Space>
                    <div className="paper">
                        <EditorContent editor={editor} />
                    </div>

                    <Form<IMetaValues> form={form} layout="vertical" onFinish={onFinish} style={{ marginTop: 24 }}>
                        <Form.Item name="name" label="Tên mẫu" rules={[{ required: true, message: 'Nhập tên mẫu' }]}>
                            <Input />
                        </Form.Item>
                        <Form.Item name="category" label="Danh mục" rules={[{ required: true, message: 'Nhập danh mục' }]}>
                            <AutoComplete options={categories.map((c) => ({ value: c }))} placeholder="Chọn có sẵn hoặc tạo mới" />
                        </Form.Item>
                        <Form.Item name="description" label="Mô tả">
                            <Input.TextArea rows={3} />
                        </Form.Item>
                        <Form.Item name="tags" label="Thẻ">
                            <Select mode="tags" placeholder="Gõ rồi nhấn Enter" />
                        </Form.Item>
                        <Form.Item
                            name="thumbnail"
                            label="Ảnh thumbnail"
                            extra={draft.mimeType.startsWith('image/') ? 'Bỏ trống để dùng ảnh scan làm thumbnail.' : undefined}
                            valuePropName="fileList"
                            getValueFromEvent={normFile}
                        >
                            <Upload beforeUpload={() => false} maxCount={1} accept="image/*" listType="picture">
                                <Button icon={<UploadOutlined />}>Chọn ảnh</Button>
                            </Upload>
                        </Form.Item>
                        <Space>
                            <Button type="primary" htmlType="submit" loading={saving}>Lưu mẫu</Button>
                            <Button onClick={confirmCancel} disabled={saving}>Hủy</Button>
                        </Space>
                    </Form>
                </Col>
            </Row>
        </div>
    );
}
