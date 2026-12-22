declare module "pdf-parse/lib/pdf-parse.js" {
  export interface PdfPageData {
    pageIndex: number;
    getTextContent: (options?: {
      normalizeWhitespace?: boolean;
      disableCombineTextItems?: boolean;
    }) => Promise<{
      items: Array<{ str?: string; transform?: number[]; hasEOL?: boolean }>;
    }>;
  }

  export interface PdfParseOptions {
    pagerender?: (pageData: PdfPageData) => Promise<string> | string;
    max?: number;
    version?: string;
  }

  export interface PdfParseResult {
    numpages: number;
    numrender: number;
    info: Record<string, unknown>;
    metadata: Record<string, unknown> | null;
    text: string;
    version: string;
  }

  function pdfParse(
    dataBuffer: Buffer,
    options?: PdfParseOptions
  ): Promise<PdfParseResult>;

  export default pdfParse;
}
