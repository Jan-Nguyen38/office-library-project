// Progress bar of a scan in progress. The backend only reports milestones (a batch of pages starts, a rate-limit
// wait, building the draft); within a milestone the bar is estimated from the time spent, so a 1-2 page file
// does not sit at 0% for the whole OCR. The bar never reaches 100% here: the review screen replaces it.
import { useEffect, useRef, useState } from "react";
import { IScanDraft, ScanPhase } from "@/types";

const UPLOAD = { from: 0, to: 5 };
const OCR = { from: 5, to: 90 };
const BUILD = { from: 92, to: 98 };
// Time constants of the easing curve 1 - e^(-t/tau): about 63% of the range after tau, never the end.
// An OCR request takes about 8 s (measured on 1-2 page files), so the bar is near the end of a batch by then.
const TAU_MS = { uploading: 1500, ocr: 6000, building: 1000 };
const TICK_MS = 200;

const ease = (elapsedMs: number, tauMs: number) => 1 - Math.exp(-Math.max(0, elapsedMs) / tauMs);
// Moves within [from, to - 1]: the last point of a range belongs to the next milestone
const within = (r: { from: number; to: number }, f: number) => r.from + (r.to - 1 - r.from) * f;

export interface ProgressInput {
    phase?: ScanPhase;
    pageCount?: number;
    processedPages?: number;
    currentBatch?: { from: number; to: number };
    retryAfterSec?: number;
    // Time spent in the current phase (or batch)
    elapsedMs: number;
}

export interface ProgressView {
    percent: number;
    label: string;
}

// Pure: percent and status line for one moment. Robust to missing fields (pageCount 0 in the first
// milliseconds, drafts from a backend without phases).
export function scanProgress(i: ProgressInput): ProgressView {
    const pages = i.pageCount && i.pageCount > 0 ? i.pageCount : 1;
    const clampPage = (n: number) => Math.min(Math.max(1, Math.round(n)), pages);
    const batch = i.currentBatch
        ? { from: clampPage(i.currentBatch.from), to: clampPage(i.currentBatch.to) }
        : { from: clampPage((i.processedPages ?? 0) + 1), to: clampPage((i.processedPages ?? 0) + 1) };
    // The OCR range is split by pages, which is the same as by batches when batches are equal
    const range = { from: OCR.from + ((OCR.to - OCR.from) * (batch.from - 1)) / pages, to: OCR.from + ((OCR.to - OCR.from) * batch.to) / pages };
    const pagesText = batch.from === batch.to ? `${batch.from}/${pages}` : `${batch.from}–${batch.to}/${pages}`;

    switch (i.phase) {
        case 'uploading':
            return { percent: within(UPLOAD, ease(i.elapsedMs, TAU_MS.uploading)), label: 'Đang tải tài liệu lên…' };
        case 'rate_limited': {
            // Holds where it is (the caller never moves the bar back) and counts the wait down
            const left = Math.max(0, Math.ceil((i.retryAfterSec ?? 0) - i.elapsedMs / 1000));
            return {
                percent: range.from,
                label: left > 0 ? `Hệ thống OCR đang quá tải, tự động thử lại sau ${left} giây…` : 'Hệ thống OCR đang quá tải, đang thử lại…',
            };
        }
        case 'building':
            return { percent: within(BUILD, ease(i.elapsedMs, TAU_MS.building)), label: 'Đang dựng cấu trúc bản nháp…' };
        default: // 'ocr', or no phase from an older backend
            return { percent: within(range, ease(i.elapsedMs, TAU_MS.ocr)), label: `Đang nhận dạng trang ${pagesText}…` };
    }
}

// Time in the current phase. The server's phaseStartedAt is used when it is plausible; with a clock skew
// (negative, or far beyond what this page has seen) the time this page first saw the phase is used instead.
export function phaseElapsed(now: number, serverStartedAt: string | undefined, firstSeenAt: number): number {
    const local = now - firstSeenAt;
    const server = serverStartedAt ? now - Date.parse(serverStartedAt) : NaN;
    return Number.isFinite(server) && server >= 0 && server <= local + 10_000 ? server : local;
}

// Live progress for the scan form: ticks every 200 ms while uploading or processing, never moves backwards,
// and stops its timer as soon as there is nothing to show.
export function useScanProgress(draft: IScanDraft | null, uploading: boolean): ProgressView | null {
    const active = uploading || draft?.status === 'processing';
    const [now, setNow] = useState(() => Date.now());
    useEffect(() => {
        if (!active) return;
        const timer = setInterval(() => setNow(Date.now()), TICK_MS);
        return () => clearInterval(timer);
    }, [active]);

    const phase: ScanPhase | undefined = draft?.status === 'processing' ? draft.phase : uploading ? 'uploading' : undefined;
    const key = `${draft?.draftId ?? 'new'}|${phase ?? ''}|${draft?.currentBatch?.from ?? ''}-${draft?.currentBatch?.to ?? ''}`;
    const seen = useRef({ key: '', at: 0 });
    if (seen.current.key !== key) seen.current = { key, at: Date.now() };
    // Highest percent shown for this file; a new upload starts again from 0
    const best = useRef({ id: '', percent: 0 });
    const id = draft?.draftId ?? (uploading ? 'upload' : '');
    if (best.current.id !== id && !(best.current.id === 'upload' && draft)) best.current = { id, percent: 0 };
    if (draft) best.current.id = draft.draftId;

    if (!active) return null;
    const view = scanProgress({
        phase,
        pageCount: draft?.pageCount,
        processedPages: draft?.processedPages,
        currentBatch: draft?.currentBatch,
        retryAfterSec: draft?.retryAfterSec,
        elapsedMs: phaseElapsed(now, uploading && !draft ? undefined : draft?.phaseStartedAt, seen.current.at),
    });
    best.current.percent = Math.max(best.current.percent, view.percent);
    return { percent: Math.floor(best.current.percent), label: view.label };
}
