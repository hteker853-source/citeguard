import mammoth from 'mammoth';

/**
 * Extracts text locally inside the user's browser from PDF or DOCX files.
 * Zero bytes are uploaded to any backend server (Zero-Data-Leakage).
 */
export async function extractTextFromFile(file: File): Promise<string> {
  const name = file.name.toLowerCase();

  if (name.endsWith('.txt') || name.endsWith('.md') || name.endsWith('.bib')) {
    return file.text();
  }

  if (name.endsWith('.docx')) {
    const buf = await file.arrayBuffer();
    const res = await mammoth.extractRawText({ arrayBuffer: buf });
    return res.value || '';
  }

  if (name.endsWith('.pdf')) {
    const pdfjs = await import('pdfjs-dist');
    pdfjs.GlobalWorkerOptions.workerSrc = `https://cdnjs.cloudflare.com/ajax/libs/pdf.js/${pdfjs.version}/pdf.worker.min.mjs`;
    const buf = await file.arrayBuffer();
    const doc = await pdfjs.getDocument({ data: new Uint8Array(buf) }).promise;
    const pages: string[] = [];
    for (let i = 1; i <= Math.min(doc.numPages, 40); i++) {
      const page = await doc.getPage(i);
      const content = await page.getTextContent();
      const text = content.items.map((it: any) => it.str || '').join(' ');
      pages.push(text);
    }
    return pages.join('\n\n');
  }

  throw new Error('Unsupported file format. Please upload PDF, DOCX, TXT, or Markdown.');
}
