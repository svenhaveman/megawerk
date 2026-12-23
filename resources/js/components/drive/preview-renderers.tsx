import { SlideView } from '@/components/slides/slide-view';
import { createExtensions } from '@/lib/docs/editor';
import { pageStyle, paperMm, readSetup } from '@/lib/docs/page-setup';
import { type SheetPreview } from '@/lib/sheets/preview';
import { type SlideJSON } from '@/lib/slides/model';
import { themeByKey } from '@/lib/slides/themes';
import { generateHTML, type JSONContent } from '@tiptap/core';
import { type CSSProperties, useMemo } from 'react';

/**
 * Drawing the previews on Drive's cards (see file-preview.tsx), loaded only where there are some: the
 * Docs editor's extensions and the slide renderer are large.
 */

export type DocumentPreview = JSONContent & { type: 'doc'; page?: unknown };
export interface PresentationPreview {
    type: 'presentation';
    theme: string;
    slide: SlideJSON;
    number: number | null;
}
export type Preview = DocumentPreview | SheetPreview | PresentationPreview;

const extensions = createExtensions();
const MM = 96 / 25.4;

/** The top of the first page, on white paper in light and dark mode alike, as in the editor. */
function DocumentPage({ preview, width }: { preview: DocumentPreview; width: number }) {
    const html = useMemo(() => {
        try {
            // The schema's own rendering, so only known nodes, marks and attributes get through (as in slide-view.tsx).
            return generateHTML({ type: 'doc', content: preview.content }, extensions);
        } catch {
            return '';
        }
    }, [preview]);
    const setup = readSetup(preview.page);
    const pageWidth = paperMm(setup)[0] * MM;

    return (
        <div
            className="doc-page"
            style={{
                ...(pageStyle(setup) as CSSProperties),
                margin: 0,
                boxShadow: 'none',
                transform: `scale(${width / pageWidth})`,
                transformOrigin: '0 0',
            }}
        >
            <div className="doc-content" dangerouslySetInnerHTML={{ __html: html }} />
        </div>
    );
}

/** How much of the sheet's width a card shows. */
const SHEET_VIEW_WIDTH = 640;

const COLUMN = /^([A-Z]+)(\d+):([A-Z]+)(\d+)$/;
const columnIndex = (letters: string) => [...letters].reduce((index, letter) => index * 26 + letter.charCodeAt(0) - 64, 0) - 1;

/** The top-left of the first sheet, with gridlines, in the app's light or dark colours. */
function SheetGrid({ preview, width }: { preview: SheetPreview; width: number }) {
    // Merged ranges: the top-left cell spans them, the others are left out.
    const { spans, covered } = useMemo(() => {
        const spans = new Map<string, { rows: number; cols: number }>();
        const covered = new Set<string>();
        for (const merge of preview.merges ?? []) {
            const match = COLUMN.exec(merge);
            if (!match) continue;
            const [top, left, bottom, right] = [Number(match[2]) - 1, columnIndex(match[1]), Number(match[4]) - 1, columnIndex(match[3])];
            spans.set(`${top}:${left}`, { rows: bottom - top + 1, cols: right - left + 1 });
            for (let row = top; row <= bottom; row++)
                for (let col = left; col <= right; col++) if (row !== top || col !== left) covered.add(`${row}:${col}`);
        }
        return { spans, covered };
    }, [preview.merges]);
    const cells = preview.cells ?? {};

    return (
        <table
            className="bg-background text-foreground table-fixed border-collapse"
            style={{
                width: preview.cols.reduce((total, size) => total + size, 0),
                font: '13px Arial, sans-serif',
                transform: `scale(${width / SHEET_VIEW_WIDTH})`,
                transformOrigin: '0 0',
            }}
        >
            <colgroup>
                {preview.cols.map((size, col) => (
                    <col key={col} style={{ width: size }} />
                ))}
            </colgroup>
            <tbody>
                {preview.rows.map((height, row) => (
                    <tr key={row} style={{ height }}>
                        {preview.cols.map((_size, col) => {
                            const key = `${row}:${col}`;
                            if (covered.has(key)) return null;
                            const cell = cells[key];
                            const st = cell?.st;
                            return (
                                <td
                                    key={col}
                                    rowSpan={spans.get(key)?.rows}
                                    colSpan={spans.get(key)?.cols}
                                    className="border-border overflow-hidden border px-1 align-bottom whitespace-nowrap"
                                    style={{
                                        background: st?.bg,
                                        color: cell?.e ? '#dc2626' : (cell?.c ?? st?.color),
                                        textAlign: st?.align ?? cell?.a ?? 'left',
                                        fontWeight: st?.b ? 700 : undefined,
                                        fontStyle: st?.i ? 'italic' : undefined,
                                        textDecoration: [st?.u && 'underline', st?.s && 'line-through'].filter(Boolean).join(' ') || undefined,
                                        fontFamily: st?.font,
                                        fontSize: st?.size ? `${st.size}pt` : undefined,
                                        maxWidth: preview.cols[col],
                                    }}
                                >
                                    {cell?.t}
                                </td>
                            );
                        })}
                    </tr>
                ))}
            </tbody>
        </table>
    );
}

/** The first slide, letterboxed in the card. */
function Slide({ preview, width }: { preview: PresentationPreview; width: number }) {
    return (
        <div className="flex size-full items-center justify-center">
            <SlideView slide={preview.slide} theme={themeByKey(preview.theme)} width={width} number={preview.number} className="shadow-sm" />
        </div>
    );
}

export default function PreviewRenderer({ preview, width }: { preview: Preview; width: number }) {
    if (preview.type === 'doc') return <DocumentPage preview={preview as DocumentPreview} width={width} />;
    if (preview.type === 'spreadsheet') return <SheetGrid preview={preview as SheetPreview} width={width} />;
    if (preview.type === 'presentation') return <Slide preview={preview as PresentationPreview} width={width} />;
    return null;
}
