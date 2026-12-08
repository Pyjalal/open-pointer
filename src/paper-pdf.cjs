const maxBytes = 25 * 1024 * 1024;
const maxPages = 160;

async function parsePdf(input) {
  if (!(input instanceof ArrayBuffer) || input.byteLength > maxBytes || input.byteLength < 20) {
    throw new Error('Choose a PDF under 25 MB.');
  }
  const data = new Uint8Array(input);
  if (!new TextDecoder().decode(data.subarray(0, 1024)).includes('%PDF-')) throw new Error('This file is not a PDF.');
  const { getDocument } = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const loading = getDocument({
    data, disableFontFace: true, useSystemFonts: false, useWorkerFetch: false, isEvalSupported: false,
  });
  try {
    const pdf = await loading.promise;
    if (pdf.numPages > maxPages) throw new Error('Choose a PDF with 160 pages or fewer, or paste an excerpt.');
    const metadata = await pdf.getMetadata().catch(() => null);
    const pages = [];
    for (let number = 1; number <= pdf.numPages; number++) {
      const page = await pdf.getPage(number);
      const contents = await page.getTextContent();
      let text = '';
      for (const item of contents.items) {
        if (typeof item.str !== 'string') continue;
        if (text && !/\s$/.test(text) && item.str && !/^\s/.test(item.str)) text += ' ';
        text += item.str + (item.hasEOL ? '\n' : '');
      }
      pages.push({ number, text });
      page.cleanup();
    }
    if (pages.every(page => page.text.trim().length < 30)) {
      throw new Error('This PDF has no readable text layer. Paste text or use a searchable PDF.');
    }
    const title = typeof metadata?.info?.Title === 'string' ? metadata.info.Title : undefined;
    return { pages, title, pageCount: pdf.numPages };
  } catch (error) {
    if (error.name === 'PasswordException') throw new Error('This PDF is password-protected. Use an unlocked copy or paste text.');
    if (error.name === 'InvalidPDFException') throw new Error('This PDF could not be read.');
    throw error;
  } finally {
    await loading.destroy();
  }
}

module.exports = { parsePdf, maxBytes };
