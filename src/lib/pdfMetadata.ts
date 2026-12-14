import { PDFDocument } from "pdf-lib";

export interface PdfMetadata {
  title: string;
  author?: string;
}

/**
 * O Chromium define o título a partir de `<title>`, mas ignora autor.
 * Aqui gravamos os metadados de forma explícita sem re-renderizar o documento.
 */
export async function applyPdfMetadata(pdf: Uint8Array, { title, author }: PdfMetadata): Promise<Uint8Array> {
  try {
    const document = await PDFDocument.load(pdf, { updateMetadata: false });
    document.setTitle(title);
    document.setSubject(title);
    document.setCreator("MarkDocument");
    document.setProducer("MarkDocument (Puppeteer/Chromium)");
    if (author) document.setAuthor(author);
    document.setModificationDate(new Date());
    return await document.save();
  } catch (error) {
    // Nunca falha a conversão por causa de metadados.
    console.warn("[pdf] não foi possível aplicar metadados:", error);
    return pdf;
  }
}
