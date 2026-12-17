import mammoth from 'mammoth';
import { bibtexToReferences } from './citationParser';

export interface ParsedFileResult {
  filename: string;
  text: string;
  pageCount?: number;
  truncated?: boolean;
}

const MAX_PDF_PAGES = 250;

/**
 * Extracts text locally inside the user's browser from PDF, DOCX, TXT, or Markdown files.
 * Preserves line breaks in PDFs using PDF.js EOL markers and Y-coordinate deltas so
 * multi-entry Reference lists are parsed accurately without leaking body prose.
 */
export async function extractTextFromFile(file: File): Promise<ParsedFileResult> {
  const name = file.name.toLowerCase();

  if (name.endsWith('.bib')) {
    const text = bibtexToReferences(await file.text());
    if (!text) throw new Error(`No BibTeX entries with a title found in ${file.name}.`);
    return { filename: file.name, text };
  }

  if (name.endsWith('.txt') || name.endsWith('.md')) {
    return { filename: file.name, text: await file.text() };
  }

  if (name.endsWith('.docx')) {
    const buf = await file.arrayBuffer();
    const res = await mammoth.extractRawText({ arrayBuffer: buf });
    return { filename: file.name, text: res.value || '' };
  }

  if (name.endsWith('.pdf')) {
    const pdfjs = await import('pdfjs-dist');
    pdfjs.GlobalWorkerOptions.workerSrc = `https://cdnjs.cloudflare.com/ajax/libs/pdf.js/${pdfjs.version}/pdf.worker.min.mjs`;
    const buf = await file.arrayBuffer();
    const doc = await pdfjs.getDocument({ data: new Uint8Array(buf) }).promise;
    const totalPages = doc.numPages;
    const limit = Math.min(totalPages, MAX_PDF_PAGES);
    const pages: string[] = [];

    for (let i = 1; i <= limit; i++) {
      const page = await doc.getPage(i);
      const content = await page.getTextContent();
      const lines: string[] = [];
      let currentLine = '';
      let lastY: number | null = null;

      for (const rawItem of content.items as any[]) {
        const str = rawItem?.str ?? '';
        const y = Array.isArray(rawItem?.transform) ? rawItem.transform[5] : null;
        if (lastY !== null && y !== null && Math.abs(y - lastY) > 4.5) {
          if (currentLine.trim()) lines.push(currentLine.trim());
          currentLine = str;
        } else {
          currentLine += (currentLine && str && !currentLine.endsWith(' ') && !str.startsWith(' ') ? ' ' : '') + str;
        }
        if (rawItem?.hasEOL) {
          if (currentLine.trim()) lines.push(currentLine.trim());
          currentLine = '';
        }
        if (y !== null) lastY = y;
      }
      if (currentLine.trim()) lines.push(currentLine.trim());
      pages.push(lines.join('\n'));
    }

    return {
      filename: file.name,
      text: pages.join('\n\n'),
      pageCount: totalPages,
      truncated: totalPages > MAX_PDF_PAGES,
    };
  }

  throw new Error(`Unsupported file format (${file.name}). Upload PDF, DOCX, TXT, MD, or BIB.`);
}
