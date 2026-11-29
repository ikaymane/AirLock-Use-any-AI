// Documents -> text, on this device. The extension says which reader; the reader then checks the file itself.
import { DocError, type DocRead } from './zip';

export type DocKind = 'pdf' | 'docx' | 'doc' | 'xlsx' | 'pptx' | 'odt' | 'ods' | 'odp' | 'rtf' | 'eml';
export const DOC_EXT: DocKind[] = ['pdf', 'docx', 'doc', 'xlsx', 'pptx', 'odt', 'ods', 'odp', 'rtf', 'eml'];

/** Same content under another name (macros and templates are never run: only the text is read). */
const SAME: Record<string, DocKind> = { docm: 'docx', dotx: 'docx', dotm: 'docx', dot: 'doc', xlsm: 'xlsx', xltx: 'xlsx', pptm: 'pptx', ppsx: 'pptx', ott: 'odt', ots: 'ods', otp: 'odp' };

export const DOC_ACCEPT = [...DOC_EXT, ...Object.keys(SAME)];

export function docKind(ext: string, type: string): DocKind | null {
  if (ext === 'pdf' || type === 'application/pdf') return 'pdf';
  return DOC_EXT.includes(ext as DocKind) ? (ext as DocKind) : Object.hasOwn(SAME, ext) ? SAME[ext] : null;
}

export interface ReadDocOptions {
  maxChars: number;
  onStep?: (step: string) => void;
  signal?: AbortSignal;
}

export async function readDocument(kind: DocKind, bytes: Uint8Array, o: ReadDocOptions): Promise<DocRead> {
  switch (kind) {
    case 'pdf':
      return (await import('./pdf')).readPdf(bytes, o);
    case 'docx':
      // an old .doc renamed .docx, or an encrypted .docx (both are OLE files)
      if (bytes[0] === 0xd0 && bytes[1] === 0xcf) return (await import('./doc')).readDoc(bytes, o.maxChars);
      return (await import('./docx')).readDocx(bytes, o.maxChars);
    case 'doc': {
      if (bytes[0] === 0x50 && bytes[1] === 0x4b) return (await import('./docx')).readDocx(bytes, o.maxChars);
      // Word itself saves RTF as .doc
      if (bytes[0] === 0x7b && bytes[1] === 0x5c) return (await import('./rtf')).readRtf(bytes, o.maxChars);
      return (await import('./doc')).readDoc(bytes, o.maxChars);
    }
    case 'xlsx':
      return (await import('./xlsx')).readXlsx(bytes, o.maxChars);
    case 'pptx':
      return (await import('./pptx')).readPptx(bytes, o.maxChars);
    case 'odt':
    case 'ods':
    case 'odp':
      return (await import('./odf')).readOdf(bytes, o.maxChars);
    case 'rtf':
      return (await import('./rtf')).readRtf(bytes, o.maxChars);
    case 'eml':
      return (await import('./eml')).readEml(bytes, o.maxChars);
    default:
      throw new DocError('This file cannot be read on this device.');
  }
}
