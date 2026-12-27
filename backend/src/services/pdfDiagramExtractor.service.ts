import crypto from 'crypto';
import zlib from 'zlib';
import { PDFArray, PDFDict, PDFDocument, PDFName, PDFNumber, PDFRawStream } from 'pdf-lib';
import { PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { QuestionBank, IDiagramSyncMatchedItem } from '../models/QuestionBank.model';
import { BankQuestion } from '../models/BankQuestion.model';

export interface SyncDiagramsOptions {
  mode: 'missing_only' | 'overwrite';
  minConfidence: 'MEDIUM' | 'HIGH';
  allowUnflagged: boolean;
  includeTables?: boolean;
  targetQuestionNumbers?: number[];
}

export interface ExtractedOptionTable {
  optionIndex: number; // 0=A, 1=B, 2=C, 3=D
  headers: string[];
  rows: string[][];
}

export interface ExtractedTableMatch {
  pageNumber: number;
  questionNumber: number;
  caption?: string;
  headers: string[];
  rows: string[][];
  optionTables?: ExtractedOptionTable[];
  questionTextSnippet?: string;
  confidence: 'HIGH' | 'MEDIUM' | 'LOW';
  reason?: string;
}

const TABLE_CUE_REGEX =
  /\b(match the|match list|match column|column\s*[-–(]?\s*(?:i|ii|1|2|a|b)\b|list\s*[-–(]?\s*(?:i|ii|1|2|a|b)\b|table|truth table|following pairs|probability distribution|cumulative distribution|distribution function|probability mass function|p\.?\s*m\.?\s*f\.?|c\.?\s*d\.?\s*f\.?|random variable|frequency distribution|following data|given data)\b/i;

const OPTION_TABLE_PLACEHOLDER_REGEX = /^\s*(?:table|list|column)\s*[-–]?\s*[a-d1-4]\s*$/i;

const EXTRACTED_TABLE_BLOCK_REGEX =
  /\s*<div class="merit-table-wrap"[^>]*>[\s\S]*?<\/table><\/div>\s*/gi;

/**
 * Parses question number filter strings like "166", "12, 18, 25-30", or "Q166"
 * into sorted, deduplicated positive integers.
 */
export function parseQuestionIndexInput(raw: unknown): number[] {
  if (raw === undefined || raw === null) return [];
  const text = Array.isArray(raw) ? raw.join(',') : String(raw);
  if (!text.trim()) return [];

  const result = new Set<number>();
  const tokens = text
    .split(/[,\s;]+/)
    .map((t) => t.trim().replace(/^q/i, ''))
    .filter(Boolean);

  for (const token of tokens) {
    const rangeMatch = token.match(/^(\d+)\s*[-–:]\s*(\d+)$/);
    if (rangeMatch) {
      const start = parseInt(rangeMatch[1], 10);
      const end = parseInt(rangeMatch[2], 10);
      if (start > 0 && end >= start && end - start <= 250) {
        for (let n = start; n <= end; n++) result.add(n);
      }
      continue;
    }
    if (/^\d+$/.test(token)) {
      const n = parseInt(token, 10);
      if (n > 0) result.add(n);
    }
  }

  return Array.from(result).sort((a, b) => a - b).slice(0, 500);
}

function escapeHtmlCell(input: string): string {
  return (input || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
    .replace(/\r?\n/g, '<br/>');
}

/**
 * Builds an XSS-safe HTML table wrapper preserving KaTeX ($...$) expressions inside cells.
 */
export function buildExtractedTableHtml(table: {
  caption?: string;
  headers?: string[];
  rows: string[][];
}): string {
  const cleanHeaders = (table.headers || []).map((h) => String(h ?? '').trim());
  const cleanRows = (table.rows || []).map((r) =>
    (Array.isArray(r) ? r : []).map((c) => String(c ?? '').trim())
  );
  if (cleanRows.length === 0) return '';

  const captionHtml =
    table.caption && table.caption.trim()
      ? `<caption>${escapeHtmlCell(table.caption.trim())}</caption>`
      : '';
  const theadHtml =
    cleanHeaders.some((h) => h.length > 0)
      ? `<thead><tr>${cleanHeaders.map((h) => `<th>${escapeHtmlCell(h)}</th>`).join('')}</tr></thead>`
      : '';
  const tbodyHtml = `<tbody>${cleanRows
    .map((row) => `<tr>${row.map((cell) => `<td>${escapeHtmlCell(cell)}</td>`).join('')}</tr>`)
    .join('')}</tbody>`;

  return `<div class="merit-table-wrap"><table class="merit-extracted-table">${captionHtml}${theadHtml}${tbodyHtml}</table></div>`;
}

export function hasExtractedTable(questionText?: string): boolean {
  return typeof questionText === 'string' && questionText.includes('merit-table-wrap');
}

export function upsertExtractedTableInQuestionText(existingText: string, tableHtml: string): string {
  const cleaned = (existingText || '').replace(EXTRACTED_TABLE_BLOCK_REGEX, '\n').trim();
  if (!tableHtml) return cleaned;
  return cleaned ? `${cleaned}\n${tableHtml}` : tableHtml;
}

export function stripExtractedTableFromQuestionText(existingText: string): string {
  return (existingText || '').replace(EXTRACTED_TABLE_BLOCK_REGEX, '\n').trim();
}

export interface ExtractedDiagramImage {
  pageNumber: number; // 1-indexed
  indexOnPage: number; // 0-indexed top-to-bottom
  xobjName: string;
  x: number;
  y: number;
  drawOrder: number;
  width: number;
  height: number;
  mimeType: 'image/png' | 'image/jpeg';
  ext: 'png' | 'jpg';
  buffer: Buffer;
  hash: string;
}

interface RawPlacement {
  name: string;
  x: number;
  y: number;
  drawOrder: number;
}

interface GeminiDiagramMatch {
  pageNumber: number;
  diagramIndexOnPage: number;
  questionNumber: number;
  section?: 'QUESTION' | 'SOLUTION' | 'UNKNOWN';
  questionTextSnippet?: string;
  confidence: 'HIGH' | 'MEDIUM' | 'LOW';
  reason?: string;
}

// ─── PNG Encoder (Pure Node zlib + CRC32) ─────────────────────────────────────
const CRC_TABLE = new Uint32Array(256);
for (let n = 0; n < 256; n++) {
  let c = n;
  for (let k = 0; k < 8; k++) {
    c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  }
  CRC_TABLE[n] = c >>> 0;
}

function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type: string, data: Buffer): Buffer {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crc]);
}

function encodeRgbPng(width: number, height: number, rgb: Buffer): Buffer {
  const stride = width * 3;
  const raw = Buffer.alloc(height * (1 + stride));
  for (let y = 0; y < height; y++) {
    raw[y * (1 + stride)] = 0; // filter type None
    rgb.copy(raw, y * (1 + stride) + 1, y * stride, (y + 1) * stride);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // RGB
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', zlib.deflateSync(raw, { level: 6 })),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

function paethPredictor(a: number, b: number, c: number): number {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  if (pa <= pb && pa <= pc) return a;
  if (pb <= pc) return b;
  return c;
}

function unpredictPngRows(data: Buffer, width: number, height: number, channels: number): Buffer {
  const rowBytes = width * channels;
  const expectedWithFilter = height * (1 + rowBytes);
  if (data.length < expectedWithFilter) {
    return data;
  }
  const out = Buffer.alloc(height * rowBytes);
  for (let y = 0; y < height; y++) {
    const filter = data[y * (1 + rowBytes)];
    const srcStart = y * (1 + rowBytes) + 1;
    const dstStart = y * rowBytes;
    const prevStart = (y - 1) * rowBytes;

    for (let x = 0; x < rowBytes; x++) {
      const raw = data[srcStart + x];
      const left = x >= channels ? out[dstStart + x - channels] : 0;
      const up = y > 0 ? out[prevStart + x] : 0;
      const upLeft = y > 0 && x >= channels ? out[prevStart + x - channels] : 0;

      let val = raw;
      if (filter === 1) val = (raw + left) & 0xff;
      else if (filter === 2) val = (raw + up) & 0xff;
      else if (filter === 3) val = (raw + Math.floor((left + up) / 2)) & 0xff;
      else if (filter === 4) val = (raw + paethPredictor(left, up, upLeft)) & 0xff;

      out[dstStart + x] = val;
    }
  }
  return out;
}

// ─── PDF Stream / Image Helpers ───────────────────────────────────────────────
function inflateSafe(bytes: Uint8Array): Buffer | null {
  try {
    return zlib.inflateSync(bytes);
  } catch {
    try {
      return zlib.inflateRawSync(bytes);
    } catch {
      return null;
    }
  }
}

function getFilterNames(dict: PDFDict): string[] {
  const f = dict.get(PDFName.of('Filter'));
  if (!f) return [];
  if (f instanceof PDFArray) {
    const names: string[] = [];
    for (let i = 0; i < f.size(); i++) {
      names.push(f.get(i).toString());
    }
    return names;
  }
  return [f.toString()];
}

function getPredictor(doc: PDFDocument, dict: PDFDict): number {
  const dpRaw = dict.get(PDFName.of('DecodeParms'));
  if (!dpRaw) return 1;
  const dp = doc.context.lookup(dpRaw);
  const dpDict = dp instanceof PDFArray ? doc.context.lookup(dp.get(0)) : dp;
  if (dpDict instanceof PDFDict) {
    const pred = dpDict.get(PDFName.of('Predictor'));
    if (pred instanceof PDFNumber) return pred.asNumber();
    if (pred) return parseInt(pred.toString(), 10) || 1;
  }
  return 1;
}

function decodePdfColorSpaceChannels(doc: PDFDocument, csRaw: any): number {
  if (!csRaw) return 3;
  const cs = doc.context.lookup(csRaw);
  const str = cs?.toString() || '';
  if (str === '/DeviceGray' || str === '/CalGray') return 1;
  if (str === '/DeviceCMYK') return 4;
  if (str === '/DeviceRGB' || str === '/CalRGB') return 3;
  if (cs instanceof PDFArray && cs.size() > 0) {
    const first = cs.get(0).toString();
    if (first === '/ICCBased' && cs.size() > 1) {
      const profile = doc.context.lookup(cs.get(1));
      if (profile instanceof PDFRawStream) {
        const n = profile.dict.get(PDFName.of('N'));
        if (n instanceof PDFNumber) return n.asNumber();
      }
      return 3;
    }
    if (first === '/CalGray') return 1;
    if (first === '/CalRGB') return 3;
  }
  return 3;
}

function decodeImageXObject(
  doc: PDFDocument,
  stream: PDFRawStream
): { buffer: Buffer; mimeType: 'image/png' | 'image/jpeg'; ext: 'png' | 'jpg'; width: number; height: number } | null {
  const dict = stream.dict;
  const wRaw = dict.get(PDFName.of('Width'));
  const hRaw = dict.get(PDFName.of('Height'));
  const width = wRaw instanceof PDFNumber ? wRaw.asNumber() : parseInt(wRaw?.toString() || '0', 10);
  const height = hRaw instanceof PDFNumber ? hRaw.asNumber() : parseInt(hRaw?.toString() || '0', 10);
  if (!width || !height) return null;

  const filters = getFilterNames(dict);

  // Direct JPEG stream
  if (filters.length === 1 && filters[0] === '/DCTDecode') {
    return {
      buffer: Buffer.from(stream.contents),
      mimeType: 'image/jpeg',
      ext: 'jpg',
      width,
      height,
    };
  }

  // FlateDecode raster (unmodified pixels, alpha composited over pure white)
  if (filters.length === 0 || (filters.length === 1 && filters[0] === '/FlateDecode')) {
    const bpcRaw = dict.get(PDFName.of('BitsPerComponent'));
    const bpc = bpcRaw instanceof PDFNumber ? bpcRaw.asNumber() : parseInt(bpcRaw?.toString() || '8', 10);
    if (bpc !== 8) return null;

    const inflated =
      filters.length === 1 ? inflateSafe(stream.contents) : Buffer.from(stream.contents);
    if (!inflated) return null;

    const channels = decodePdfColorSpaceChannels(doc, dict.get(PDFName.of('ColorSpace')));
    const predictor = getPredictor(doc, dict);
    const pixels =
      predictor >= 10 ? unpredictPngRows(inflated, width, height, channels) : inflated;

    const pixelCount = width * height;
    if (pixels.length < pixelCount * channels) return null;

    // Optional SMask (alpha channel)
    let alpha: Buffer | null = null;
    const smaskRef = dict.get(PDFName.of('SMask'));
    if (smaskRef) {
      const smObj = doc.context.lookup(smaskRef);
      if (smObj instanceof PDFRawStream) {
        const smFilters = getFilterNames(smObj.dict);
        const smRaw =
          smFilters.length === 1 && smFilters[0] === '/FlateDecode'
            ? inflateSafe(smObj.contents)
            : smFilters.length === 0
            ? Buffer.from(smObj.contents)
            : null;
        if (smRaw) {
          const smPred = getPredictor(doc, smObj.dict);
          const smDecoded =
            smPred >= 10 ? unpredictPngRows(smRaw, width, height, 1) : smRaw;
          if (smDecoded.length >= pixelCount) alpha = smDecoded;
        }
      }
    }

    const rgb = Buffer.alloc(pixelCount * 3);
    for (let i = 0; i < pixelCount; i++) {
      let r = 255;
      let g = 255;
      let b = 255;

      if (channels === 3) {
        r = pixels[i * 3];
        g = pixels[i * 3 + 1];
        b = pixels[i * 3 + 2];
      } else if (channels === 1) {
        const v = pixels[i];
        r = v;
        g = v;
        b = v;
      } else if (channels === 4) {
        const c = pixels[i * 4] / 255;
        const m = pixels[i * 4 + 1] / 255;
        const y = pixels[i * 4 + 2] / 255;
        const k = pixels[i * 4 + 3] / 255;
        r = Math.round(255 * (1 - c) * (1 - k));
        g = Math.round(255 * (1 - m) * (1 - k));
        b = Math.round(255 * (1 - y) * (1 - k));
      }

      if (alpha) {
        const af = alpha[i] / 255;
        r = Math.round(r * af + 255 * (1 - af));
        g = Math.round(g * af + 255 * (1 - af));
        b = Math.round(b * af + 255 * (1 - af));
      }

      rgb[i * 3] = r;
      rgb[i * 3 + 1] = g;
      rgb[i * 3 + 2] = b;
    }

    return {
      buffer: encodeRgbPng(width, height, rgb),
      mimeType: 'image/png',
      ext: 'png',
      width,
      height,
    };
  }

  return null;
}

function decodeContentStream(doc: PDFDocument, contentsRaw: any): string {
  if (!contentsRaw) return '';
  const obj = doc.context.lookup(contentsRaw);
  const parts: string[] = [];

  const readSingle = (s: any) => {
    if (!(s instanceof PDFRawStream)) return;
    const filters = getFilterNames(s.dict);
    if (filters.length === 1 && filters[0] === '/FlateDecode') {
      const dec = inflateSafe(s.contents);
      if (dec) parts.push(dec.toString('latin1'));
    } else if (filters.length === 0) {
      parts.push(Buffer.from(s.contents).toString('latin1'));
    }
  };

  if (obj instanceof PDFArray) {
    for (let i = 0; i < obj.size(); i++) {
      readSingle(doc.context.lookup(obj.get(i)));
    }
  } else {
    readSingle(obj);
  }
  return parts.join('\n');
}

function multiplyMatrix(m1: number[], m2: number[]): number[] {
  return [
    m1[0] * m2[0] + m1[2] * m2[1],
    m1[1] * m2[0] + m1[3] * m2[1],
    m1[0] * m2[2] + m1[2] * m2[3],
    m1[1] * m2[2] + m1[3] * m2[3],
    m1[0] * m2[4] + m1[2] * m2[5] + m1[4],
    m1[1] * m2[4] + m1[3] * m2[5] + m1[5],
  ];
}

function parseDoPlacements(content: string): RawPlacement[] {
  const placements: RawPlacement[] = [];
  const stack: number[][] = [];
  let ctm = [1, 0, 0, 1, 0, 0];
  let drawOrder = 0;

  const tokenRegex =
    /(?:(-?\d*\.?\d+)\s+(-?\d*\.?\d+)\s+(-?\d*\.?\d+)\s+(-?\d*\.?\d+)\s+(-?\d*\.?\d+)\s+(-?\d*\.?\d+)\s+cm)|(?:\/([^\s/\[\]()<>]+)\s+Do)|(?:\bq\b)|(?:\bQ\b)/g;

  let m: RegExpExecArray | null;
  while ((m = tokenRegex.exec(content)) !== null) {
    if (m[0] === 'q') {
      stack.push([...ctm]);
    } else if (m[0] === 'Q') {
      if (stack.length > 0) ctm = stack.pop()!;
    } else if (m[1] !== undefined) {
      const mat = [
        parseFloat(m[1]),
        parseFloat(m[2]),
        parseFloat(m[3]),
        parseFloat(m[4]),
        parseFloat(m[5]),
        parseFloat(m[6]),
      ];
      ctm = multiplyMatrix(ctm, mat);
    } else if (m[7] !== undefined) {
      placements.push({
        name: `/${m[7]}`,
        x: ctm[4],
        y: ctm[5],
        drawOrder: drawOrder++,
      });
    }
  }
  return placements;
}

// ─── Text Similarity Helper ───────────────────────────────────────────────────
function tokenizeText(text: string): Set<string> {
  const cleaned = (text || '')
    .toLowerCase()
    .replace(/\$[^$]*\$/g, ' ')
    .replace(/\\[a-z]+/g, ' ')
    .replace(/[^a-z0-9\s]/g, ' ');
  const stop = new Set(['the', 'and', 'for', 'with', 'that', 'this', 'from', 'are', 'was', 'were', 'shown', 'figure', 'diagram', 'given', 'which', 'what', 'when', 'then']);
  const tokens = cleaned
    .split(/\s+/)
    .filter((w) => w.length >= 3 && !stop.has(w));
  return new Set(tokens);
}

function tokenOverlapScore(a: string, b: string): number {
  const ta = tokenizeText(a);
  const tb = tokenizeText(b);
  if (ta.size === 0 || tb.size === 0) return 0;
  let shared = 0;
  for (const t of ta) {
    if (tb.has(t)) shared++;
  }
  return shared / Math.min(ta.size, tb.size);
}

export class PdfDiagramExtractorService {
  private activeControllers = new Map<string, AbortController>();

  public isSyncRunning(directoryId: string): boolean {
    return this.activeControllers.has(directoryId);
  }

  public cancelSync(directoryId: string): boolean {
    const ctrl = this.activeControllers.get(directoryId);
    if (ctrl) {
      ctrl.abort();
      this.activeControllers.delete(directoryId);
      return true;
    }
    return false;
  }

  private createS3Client(): { client: S3Client; bucket: string; region: string } {
    const region = process.env.AWS_REGION || 'ap-south-1';
    const bucket = process.env.AWS_S3_BUCKET_NAME;
    const accessKeyId = process.env.AWS_ACCESS_KEY_ID;
    const secretAccessKey = process.env.AWS_SECRET_ACCESS_KEY;

    if (!bucket || !accessKeyId || !secretAccessKey) {
      throw new Error('AWS S3 credentials are missing on the server.');
    }

    const client = new S3Client({
      region,
      credentials: { accessKeyId, secretAccessKey },
    });

    return { client, bucket, region };
  }

  /**
   * Extracts all candidate embedded diagram images from a PDF Buffer in pure Node.js,
   * preserving exact page number and top-to-bottom order on each page.
   */
  public async extractCandidateDiagrams(pdfBuffer: Buffer): Promise<{
    totalPages: number;
    totalRawImages: number;
    filteredOutCount: number;
    images: ExtractedDiagramImage[];
    pdfDoc: PDFDocument;
  }> {
    const pdfDoc = await PDFDocument.load(pdfBuffer, { ignoreEncryption: true });
    const pages = pdfDoc.getPages();
    const totalPages = pages.length;

    let totalRawImages = 0;
    let filteredOutCount = 0;
    const rawCandidates: ExtractedDiagramImage[] = [];

    const resolveXObjectMap = (res: any): Map<string, any> => {
      const map = new Map<string, any>();
      if (!res) return map;
      const resDict = pdfDoc.context.lookup(res);
      if (!(resDict instanceof PDFDict)) return map;
      const xobj = pdfDoc.context.lookup(resDict.get(PDFName.of('XObject')));
      if (!(xobj instanceof PDFDict)) return map;
      for (const [k, v] of xobj.entries()) {
        map.set(k.toString(), pdfDoc.context.lookup(v));
      }
      return map;
    };

    for (let pageIdx = 0; pageIdx < pages.length; pageIdx++) {
      const page = pages[pageIdx];
      const pageNumber = pageIdx + 1;
      const xobjMap = resolveXObjectMap(page.node.Resources());
      if (xobjMap.size === 0) continue;

      const content = decodeContentStream(pdfDoc, page.node.Contents());
      const placements = parseDoPlacements(content);

      const pageImages: ExtractedDiagramImage[] = [];
      const seenPlacementOnPage = new Set<string>();

      const pushIfValid = (name: string, obj: any, x: number, y: number, drawOrder: number) => {
        if (!(obj instanceof PDFRawStream)) return;
        const subtype = obj.dict.get(PDFName.of('Subtype'))?.toString();
        if (subtype !== '/Image') return;

        totalRawImages++;
        const decoded = decodeImageXObject(pdfDoc, obj);
        if (!decoded) {
          filteredOutCount++;
          return;
        }

        // Skip tiny icons/bullets/QRs and full-page scans, while keeping wide short table strips
        if (decoded.width < 120 || decoded.height < 36 || (decoded.width < 150 && decoded.height < 60)) {
          filteredOutCount++;
          return;
        }
        if (decoded.width > 2000 && decoded.height > 1500) {
          filteredOutCount++;
          return;
        }

        const hash = crypto.createHash('sha256').update(decoded.buffer).digest('hex');
        pageImages.push({
          pageNumber,
          indexOnPage: 0,
          xobjName: name,
          x,
          y,
          drawOrder,
          width: decoded.width,
          height: decoded.height,
          mimeType: decoded.mimeType,
          ext: decoded.ext,
          buffer: decoded.buffer,
          hash,
        });
      };

      if (placements.length > 0) {
        let localOrder = 0;
        for (const p of placements) {
          const obj = xobjMap.get(p.name);
          if (!obj) continue;
          const subtype = obj.dict?.get(PDFName.of('Subtype'))?.toString();
          if (subtype === '/Image') {
            seenPlacementOnPage.add(p.name);
            pushIfValid(p.name, obj, p.x, p.y, localOrder++);
          } else if (subtype === '/Form' && obj instanceof PDFRawStream) {
            const nestedMap = resolveXObjectMap(obj.dict.get(PDFName.of('Resources')));
            for (const [nk, nobj] of nestedMap.entries()) {
              if (nobj instanceof PDFRawStream && nobj.dict.get(PDFName.of('Subtype'))?.toString() === '/Image') {
                pushIfValid(`${p.name}:${nk}`, nobj, p.x, p.y, localOrder++);
              }
            }
          }
        }
      }

      // Fallback for any image XObject defined on the page but not matched by Do regex
      let fallbackOrder = 10000;
      for (const [name, obj] of xobjMap.entries()) {
        if (seenPlacementOnPage.has(name)) continue;
        if (obj instanceof PDFRawStream && obj.dict.get(PDFName.of('Subtype'))?.toString() === '/Image') {
          pushIfValid(name, obj, 0, -fallbackOrder, fallbackOrder++);
        }
      }

      // Sort page images top-to-bottom (higher PDF y first), tie-break by drawOrder
      pageImages.sort((a, b) => {
        if (placements.length > 0 && Math.abs(b.y - a.y) > 12) {
          return b.y - a.y;
        }
        return a.drawOrder - b.drawOrder;
      });

      pageImages.forEach((img, idx) => {
        img.indexOnPage = idx;
        rawCandidates.push(img);
      });
    }

    // Filter out repeated logos/watermarks appearing on >= 3 pages and > 30% of pages
    const pageCountByHash = new Map<string, Set<number>>();
    for (const img of rawCandidates) {
      if (!pageCountByHash.has(img.hash)) pageCountByHash.set(img.hash, new Set());
      pageCountByHash.get(img.hash)!.add(img.pageNumber);
    }

    const images = rawCandidates.filter((img) => {
      const pagesCount = pageCountByHash.get(img.hash)?.size || 0;
      if (totalPages >= 4 && pagesCount >= 3 && pagesCount / totalPages > 0.3) {
        filteredOutCount++;
        return false;
      }
      return true;
    });

    // Re-index per page after duplicate removal
    const perPageIdx = new Map<number, number>();
    for (const img of images) {
      const next = perPageIdx.get(img.pageNumber) || 0;
      img.indexOnPage = next;
      perPageIdx.set(img.pageNumber, next + 1);
    }

    return { totalPages, totalRawImages, filteredOutCount, images, pdfDoc };
  }

  private async runGeminiBatchMatch(
    ai: any,
    candidateModels: string[],
    chunkPdfBase64: string,
    pageDescriptorText: string,
    responseSchema: any,
    abortSignal?: AbortSignal,
    targetQuestionNumbers?: number[],
    includeTables = true
  ): Promise<GeminiDiagramMatch[]> {
    const targetClause =
      targetQuestionNumbers && targetQuestionNumbers.length > 0
        ? `\nONLY match images belonging to these exact target question number(s): ${targetQuestionNumbers
            .map((n) => `Q${n}`)
            .join(', ')}. Ignore all other questions.`
        : '';
    const tableClause = includeTables
      ? ' Include BOTH diagrams/figures/circuits/graphs AND embedded table images (Match-the-Column, List-I/List-II, truth tables, data tables).'
      : '';

    const prompt = `You are an expert PDF diagram-to-MCQ mapper for MHT-CET question banks.
The attached PDF contains selected pages from a question bank.${tableClause}
Each page contains embedded images ordered top-to-bottom:

${pageDescriptorText}${targetClause}

For EVERY matching image listed above, identify:
1. pageNumber (the ORIGINAL page number shown in the list above, NOT the 1-based position inside this chunk PDF)
2. diagramIndexOnPage (0-based top-to-bottom index on that original page: 0 = topmost image, 1 = next below, etc.)
3. questionNumber (the exact MCQ question number printed right above/next to the image/table)
4. section: "QUESTION" if the image/table is part of the MCQ prompt/options, or "SOLUTION" if it appears inside the Answer/Explanation/Hint section
5. questionTextSnippet: first ~10-15 words of the MCQ question text this image/table belongs to
6. confidence: "HIGH" if clearly paired with its question number, "MEDIUM" if inferred across nearby text, "LOW" if uncertain
7. reason: brief 1-sentence reason (e.g. "Match-the-Column table sits inside Q166" or "Logic gate sits inside Q12")

Ignore decorative logos/watermarks if any appear. Return valid JSON matching the schema.`;

    const timeoutMs = 60000;
    let lastError: any = null;
    for (const model of candidateModels) {
      if (abortSignal?.aborted) throw new Error('SYNC_CANCELLED');
      for (let attempt = 1; attempt <= 2; attempt++) {
        let timer: NodeJS.Timeout | null = null;
        try {
          const call = ai.models.generateContent({
            model,
            contents: [
              {
                role: 'user',
                parts: [
                  { inlineData: { mimeType: 'application/pdf', data: chunkPdfBase64 } },
                  { text: prompt },
                ],
              },
            ],
            config: {
              temperature: 0.1,
              responseMimeType: 'application/json',
              responseSchema,
            },
          });

          const timeout = new Promise<never>((_, reject) => {
            timer = setTimeout(() => reject(new Error(`Timeout on ${model}`)), timeoutMs);
          });

          const res: any = await Promise.race([call, timeout]);
          if (timer) clearTimeout(timer);

          const rawText = (res?.text || '{}')
            .replace(/^```json\s*/i, '')
            .replace(/```\s*$/i, '')
            .trim();
          const parsed = JSON.parse(rawText);
          return Array.isArray(parsed.matches) ? parsed.matches : [];
        } catch (err: any) {
          if (timer) clearTimeout(timer);
          if (abortSignal?.aborted) throw new Error('SYNC_CANCELLED');
          const msg = err?.message || String(err);
          console.warn(`[PdfDiagramExtractor] Model "${model}" batch match failed (attempt ${attempt}):`, msg);
          if (msg.includes('404') || msg.includes('Timeout')) break;
          if ((msg.includes('503') || msg.includes('429')) && attempt < 2) {
            await new Promise((r) => setTimeout(r, 2500 * attempt));
            continue;
          }
          lastError = err;
          break;
        }
      }
    }
    throw lastError || new Error('All Gemini models failed to match diagrams.');
  }

  private async runGeminiTableExtractBatch(
    ai: any,
    candidateModels: string[],
    chunkPdfBase64: string,
    pageDescriptorText: string,
    targetQuestionNumbers: number[],
    responseSchema: any,
    abortSignal?: AbortSignal
  ): Promise<ExtractedTableMatch[]> {
    const prompt = `You are an expert PDF table extractor for MHT-CET question banks.
The attached PDF contains selected pages from a question bank:

${pageDescriptorText}

Look ONLY for these EXACT target question number(s): ${targetQuestionNumbers.map((n) => `Q${n}`).join(', ')}.
Match the printed question number EXACTLY (never map e.g. Q63 to 263 or strip/add leading digits).

If ANY of those target question(s) appear on these pages AND contain ANY table (probability distribution table like X=x / P(X=x), cumulative distribution table, frequency/data table, Match-the-Column, Column I / Column II, List I / List II, truth table — whether vector-drawn with lines/text OR embedded as an image), transcribe every table accurately into JSON:
1. pageNumber: the ORIGINAL page number listed above (NOT the 1-based chunk page index)
2. questionNumber: exact target MCQ question number
3. caption: short optional title if printed above the prompt table
4. headers: array of column header strings for the PROMPT table (empty array [] if no header row, e.g. horizontal X=x / P(X=x) tables belong in "rows" with headers: [])
5. rows: 2D array of cell strings for the PROMPT table (empty array [] if the tables are ONLY in the answer options). For horizontal tables like:
   Row 1: ["$X = x$", "1", "2", "3"]
   Row 2: ["$P(X = x)$", "0.15", "0.23", "0.10"]
   put ALL rows in "rows" with headers: []. Wrap math symbols, fractions ($\\frac{10}{28}$), equations ($X = x$), powers, chemical formulas, and Greek letters cleanly in single-dollar KaTeX math ($...$). Do NOT return HTML tags.
6. optionTables: array of tables inside answer options (A), (B), (C), (D) when the options themselves are tables (e.g. optionIndex: 0 for A, 1 for B, 2 for C, 3 for D), each with { optionIndex, headers, rows }. Return [] if options are normal text/numbers.
7. questionTextSnippet: first ~10-15 words of the MCQ question text this table belongs to
8. confidence: "HIGH" if unambiguously paired with the target question, "MEDIUM" if inferred, "LOW" if unsure
9. reason: brief 1-sentence note (e.g. "Extracted 2x9 probability table for Q77" or "Extracted 4 option tables (A-D) for Q263")

Do NOT extract tables from the Solution/Hint/Answer section unless the question itself asks for it. Return { "tables": [] } if none of the target questions' tables appear in this batch.`;

    const timeoutMs = 60000;
    let lastError: any = null;
    for (const model of candidateModels) {
      if (abortSignal?.aborted) throw new Error('SYNC_CANCELLED');
      for (let attempt = 1; attempt <= 2; attempt++) {
        let timer: NodeJS.Timeout | null = null;
        try {
          const call = ai.models.generateContent({
            model,
            contents: [
              {
                role: 'user',
                parts: [
                  { inlineData: { mimeType: 'application/pdf', data: chunkPdfBase64 } },
                  { text: prompt },
                ],
              },
            ],
            config: {
              temperature: 0.1,
              responseMimeType: 'application/json',
              responseSchema,
            },
          });

          const timeout = new Promise<never>((_, reject) => {
            timer = setTimeout(() => reject(new Error(`Timeout on ${model}`)), timeoutMs);
          });

          const res: any = await Promise.race([call, timeout]);
          if (timer) clearTimeout(timer);

          const rawText = (res?.text || '{}')
            .replace(/^```json\s*/i, '')
            .replace(/```\s*$/i, '')
            .trim();
          const parsed = JSON.parse(rawText);
          return Array.isArray(parsed.tables) ? parsed.tables : [];
        } catch (err: any) {
          if (timer) clearTimeout(timer);
          if (abortSignal?.aborted) throw new Error('SYNC_CANCELLED');
          const msg = err?.message || String(err);
          console.warn(`[PdfDiagramExtractor] Model "${model}" table extract failed (attempt ${attempt}):`, msg);
          if (msg.includes('404') || msg.includes('Timeout')) break;
          if ((msg.includes('503') || msg.includes('429')) && attempt < 2) {
            await new Promise((r) => setTimeout(r, 2500 * attempt));
            continue;
          }
          lastError = err;
          break;
        }
      }
    }
    throw lastError || new Error('All Gemini models failed to extract tables.');
  }

  /**
   * Main async job: extracts diagrams directly from the re-uploaded PDF buffer
   * (never reads from disk cache), matches them to MongoDB BankQuestions via Gemini
   * + fuzzy text verification, uploads unmodified diagrams to S3, and optionally extracts
   * vector-drawn PDF tables as structured KaTeX HTML tables (filtered to targetQuestionNumbers if given).
   */
  public async syncDiagramsAsync(
    directoryId: string,
    pdfBuffer: Buffer,
    options: SyncDiagramsOptions
  ): Promise<void> {
    const controller = new AbortController();
    this.activeControllers.set(directoryId, controller);
    const signal = controller.signal;

    const includeTables = options.includeTables !== false;
    const targetQuestionNumbers = Array.isArray(options.targetQuestionNumbers)
      ? Array.from(new Set(options.targetQuestionNumbers.filter((n) => Number.isInteger(n) && n > 0))).sort(
          (a, b) => a - b
        )
      : [];
    const targetSet = targetQuestionNumbers.length > 0 ? new Set<number>(targetQuestionNumbers) : null;

    try {
      const apiKey = (process.env.GEMINI_API_KEY || '').trim();
      if (!apiKey) {
        throw new Error('GEMINI_API_KEY is missing on the server.');
      }

      await QuestionBank.findByIdAndUpdate(directoryId, {
        $set: {
          diagramSyncStatus: 'PROCESSING',
          diagramSyncProgress: targetSet
            ? `Scanning uploaded PDF for ${targetQuestionNumbers.length} target question(s)…`
            : 'Scanning uploaded PDF for embedded diagrams & tables…',
        },
      });

      const allBankQuestions = await BankQuestion.find({ directoryId }).sort({ questionNumber: 1 });
      if (allBankQuestions.length === 0) {
        throw new Error('No extracted questions exist in this Question Bank yet.');
      }

      const bankQuestions = targetSet
        ? allBankQuestions.filter((q) => targetSet.has(q.questionNumber))
        : allBankQuestions;

      if (targetSet && bankQuestions.length === 0) {
        throw new Error(
          `None of the specified question number(s) (${targetQuestionNumbers
            .slice(0, 10)
            .map((n) => `Q${n}`)
            .join(', ')}) exist in this Question Bank.`
        );
      }

      // 1. Extract images directly from the re-uploaded PDF buffer
      const { totalPages, totalRawImages, filteredOutCount, images, pdfDoc } =
        await this.extractCandidateDiagrams(pdfBuffer);

      if (signal.aborted) throw new Error('SYNC_CANCELLED');

      const { GoogleGenAI, Type } = await import('@google/genai');
      const ai = new GoogleGenAI({ apiKey });
      const primaryModel = process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite';
      const candidateModels = Array.from(
        new Set([primaryModel, 'gemini-3.5-flash-lite', 'gemini-3.5-flash', 'gemini-3.1-flash-lite'])
      );

      const imagesByPage = new Map<number, ExtractedDiagramImage[]>();
      for (const img of images) {
        if (!imagesByPage.has(img.pageNumber)) imagesByPage.set(img.pageNumber, []);
        imagesByPage.get(img.pageNumber)!.push(img);
      }

      const byQuestionNumber = new Map<number, typeof bankQuestions>();
      for (const bq of bankQuestions) {
        if (!byQuestionNumber.has(bq.questionNumber)) {
          byQuestionNumber.set(bq.questionNumber, []);
        }
        byQuestionNumber.get(bq.questionNumber)!.push(bq);
      }

      const confWeight: Record<string, number> = { HIGH: 3, MEDIUM: 2, LOW: 1 };
      const minConfScore = options.minConfidence === 'HIGH' ? 3 : 2;

      const bestByQuestionId = new Map<
        string,
        {
          question: (typeof bankQuestions)[number];
          image: ExtractedDiagramImage;
          confidence: 'HIGH' | 'MEDIUM' | 'LOW';
          reason: string;
          rankScore: number;
        }
      >();
      let unmatchedCount = 0;

      // 2. Match embedded raster images/tables (skip only if PDF literally has zero candidate images)
      if (images.length > 0) {
        const diagramPageNumbers = Array.from(imagesByPage.keys()).sort((a, b) => a - b);
        const pagesPerBatch = 6;
        const totalBatches = Math.ceil(diagramPageNumbers.length / pagesPerBatch);

        const responseSchema = {
          type: Type.OBJECT,
          properties: {
            matches: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  pageNumber: { type: Type.INTEGER },
                  diagramIndexOnPage: { type: Type.INTEGER },
                  questionNumber: { type: Type.INTEGER },
                  section: { type: Type.STRING, enum: ['QUESTION', 'SOLUTION', 'UNKNOWN'] },
                  questionTextSnippet: { type: Type.STRING },
                  confidence: { type: Type.STRING, enum: ['HIGH', 'MEDIUM', 'LOW'] },
                  reason: { type: Type.STRING },
                },
                required: ['pageNumber', 'diagramIndexOnPage', 'questionNumber', 'confidence'],
              },
            },
          },
          required: ['matches'],
        };

        const allGeminiMatches: GeminiDiagramMatch[] = [];

        for (let batchIdx = 0; batchIdx < totalBatches; batchIdx++) {
          if (signal.aborted) throw new Error('SYNC_CANCELLED');

          const slicePages = diagramPageNumbers.slice(
            batchIdx * pagesPerBatch,
            (batchIdx + 1) * pagesPerBatch
          );

          await QuestionBank.findByIdAndUpdate(directoryId, {
            $set: {
              diagramSyncProgress: `Matching diagrams & image tables (batch ${batchIdx + 1}/${totalBatches}, ${images.length} images found)…`,
            },
          });

          const chunkPdf = await PDFDocument.create();
          const copiedPages = await chunkPdf.copyPages(
            pdfDoc,
            slicePages.map((p) => p - 1)
          );
          copiedPages.forEach((p) => chunkPdf.addPage(p));
          const chunkBytes = await chunkPdf.save();
          const chunkBase64 = Buffer.from(chunkBytes).toString('base64');

          const descriptorLines = slicePages.map((p, idx) => {
            const count = imagesByPage.get(p)?.length || 0;
            return `- Chunk PDF page ${idx + 1} = ORIGINAL pageNumber ${p}: contains ${count} embedded image(s) (diagramIndexOnPage 0..${count - 1}, top-to-bottom)`;
          });

          const matches = await this.runGeminiBatchMatch(
            ai,
            candidateModels,
            chunkBase64,
            descriptorLines.join('\n'),
            responseSchema,
            signal,
            targetQuestionNumbers.length > 0 ? targetQuestionNumbers : undefined,
            includeTables
          );

          allGeminiMatches.push(...matches);

          // Early exit when every targeted question already has a HIGH match
          if (targetSet) {
            const highMatchedQNums = new Set(
              allGeminiMatches
                .filter((m) => m.section !== 'SOLUTION' && m.confidence === 'HIGH' && targetSet.has(m.questionNumber))
                .map((m) => m.questionNumber)
            );
            if (highMatchedQNums.size >= targetQuestionNumbers.length) break;
          }

          if (batchIdx < totalBatches - 1) {
            await new Promise((r) => setTimeout(r, 1200));
          }
        }

        if (signal.aborted) throw new Error('SYNC_CANCELLED');

        for (const gm of allGeminiMatches) {
          const pageImgs = imagesByPage.get(gm.pageNumber);
          const img = pageImgs?.[gm.diagramIndexOnPage];
          if (!img) {
            unmatchedCount++;
            continue;
          }
          if (gm.section === 'SOLUTION') continue;
          if (targetSet && !targetSet.has(gm.questionNumber)) continue;

          const cScore = confWeight[gm.confidence] || 1;
          if (cScore < minConfScore) {
            unmatchedCount++;
            continue;
          }

          const candidates = byQuestionNumber.get(gm.questionNumber) || [];
          let matchedQ: (typeof bankQuestions)[number] | null = null;
          let matchBonus = 0;

          if (candidates.length === 1) {
            const cand = candidates[0];
            const overlap = gm.questionTextSnippet
              ? tokenOverlapScore(gm.questionTextSnippet, cand.questionText)
              : 1;
            if (overlap >= 0.25 || gm.confidence === 'HIGH' || targetSet !== null) {
              matchedQ = cand;
              matchBonus = overlap;
            }
          } else if (candidates.length > 1) {
            let bestOverlap = -1;
            for (const cand of candidates) {
              const overlap = gm.questionTextSnippet
                ? tokenOverlapScore(gm.questionTextSnippet, cand.questionText)
                : 0;
              const flagBoost = cand.hasDiagram ? 0.2 : 0;
              if (overlap + flagBoost > bestOverlap) {
                bestOverlap = overlap + flagBoost;
                matchedQ = cand;
                matchBonus = overlap;
              }
            }
          }

          if (!matchedQ && !targetSet && gm.questionTextSnippet && gm.questionTextSnippet.length >= 12) {
            const pool = options.allowUnflagged
              ? bankQuestions
              : bankQuestions.filter((q) => q.hasDiagram);
            let bestOverlap = 0.5;
            for (const cand of pool) {
              const overlap = tokenOverlapScore(gm.questionTextSnippet, cand.questionText);
              if (overlap > bestOverlap) {
                bestOverlap = overlap;
                matchedQ = cand;
                matchBonus = overlap;
              }
            }
          }

          if (!matchedQ) {
            unmatchedCount++;
            continue;
          }
          if (!targetSet && !options.allowUnflagged && !matchedQ.hasDiagram) {
            unmatchedCount++;
            continue;
          }

          const qId = matchedQ._id.toString();
          const totalScore = cScore * 10 + matchBonus + (matchedQ.hasDiagram ? 2 : 0);
          const existing = bestByQuestionId.get(qId);

          if (!existing || totalScore > existing.rankScore) {
            bestByQuestionId.set(qId, {
              question: matchedQ,
              image: img,
              confidence: gm.confidence,
              reason: gm.reason || `Matched on page ${img.pageNumber} for Q${matchedQ.questionNumber}`,
              rankScore: totalScore,
            });
          }
        }
      }

      // 3. Upload matched raster diagrams/tables to S3
      const matchesList = Array.from(bestByQuestionId.values());
      let uploadedCount = 0;
      let skippedExistingCount = 0;
      const matchedItems: IDiagramSyncMatchedItem[] = [];

      if (matchesList.length > 0) {
        const { client: s3Client, bucket, region } = this.createS3Client();

        for (let i = 0; i < matchesList.length; i++) {
          if (signal.aborted) throw new Error('SYNC_CANCELLED');

          const entry = matchesList[i];
          if (options.mode === 'missing_only' && entry.question.diagramUrl) {
            skippedExistingCount++;
            continue;
          }

          if (i % 5 === 0 || i === matchesList.length - 1) {
            await QuestionBank.findByIdAndUpdate(directoryId, {
              $set: {
                diagramSyncProgress: `Uploading matched diagrams to S3 (${i + 1}/${matchesList.length})…`,
              },
            });
          }

          const key = `diagrams/bank-${directoryId}/q-${entry.question.questionNumber}-${crypto
            .randomUUID()
            .slice(0, 8)}.${entry.image.ext}`;

          await s3Client.send(
            new PutObjectCommand({
              Bucket: bucket,
              Key: key,
              Body: entry.image.buffer,
              ContentType: entry.image.mimeType,
            })
          );

          const publicUrl = `https://${bucket}.s3.${region}.amazonaws.com/${key}`;
          entry.question.diagramUrl = publicUrl;
          entry.question.hasDiagram = true;
          await entry.question.save();

          uploadedCount++;
          matchedItems.push({
            questionId: entry.question._id.toString(),
            questionNumber: entry.question.questionNumber,
            pageNumber: entry.image.pageNumber,
            confidence: entry.confidence,
            diagramUrl: publicUrl,
            kind: 'IMAGE',
            reason: entry.reason,
          });
        }
      }

      // 4. Vector-drawn PDF Table Extraction (when includeTables is enabled)
      let tablesExtractedCount = 0;
      if (includeTables) {
        const missingFlaggedCount = allBankQuestions.filter((q) => q.hasDiagram && !q.diagramUrl).length;
        // When PDF has far fewer raster images than missing flagged items (e.g. Probability banks
        // whose tables are vector-drawn rather than image XObjects), inspect all missing flagged items too.
        const pdfLooksVectorTableHeavy = images.length < missingFlaggedCount;

        const hasTableInOptions = (opts: string[] = []) =>
          opts.some((o) => hasExtractedTable(o));
        const hasTablePlaceholderOptions = (opts: string[] = []) =>
          opts.some((o) => OPTION_TABLE_PLACEHOLDER_REGEX.test(o || ''));

        const tableTargets = bankQuestions.filter((q) => {
          const qId = q._id.toString();
          const alreadyHasPlaceholderOpts = hasTablePlaceholderOptions(q.options);
          // Skip questions that just received a matched raster diagram/table image,
          // UNLESS the options themselves are "Table A..D" placeholders still needing extraction.
          if (bestByQuestionId.has(qId) && !alreadyHasPlaceholderOpts) return false;
          if (
            options.mode === 'missing_only' &&
            !alreadyHasPlaceholderOpts &&
            (q.diagramUrl || hasExtractedTable(q.questionText) || hasTableInOptions(q.options))
          ) {
            return false;
          }
          if (
            options.mode === 'missing_only' &&
            alreadyHasPlaceholderOpts &&
            hasTableInOptions(q.options)
          ) {
            return false;
          }
          // When user explicitly specifies question index(es), inspect ALL of them for tables
          if (targetSet) return true;
          if (alreadyHasPlaceholderOpts) return true;
          if (TABLE_CUE_REGEX.test(q.questionText || '')) return true;
          if (pdfLooksVectorTableHeavy && q.hasDiagram && !q.diagramUrl) return true;
          return false;
        });

        const pendingQNums = Array.from(new Set(tableTargets.map((q) => q.questionNumber))).sort(
          (a, b) => a - b
        );

        if (pendingQNums.length > 0) {
          const tableSchema = {
            type: Type.OBJECT,
            properties: {
              tables: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    pageNumber: { type: Type.INTEGER },
                    questionNumber: { type: Type.INTEGER },
                    caption: { type: Type.STRING },
                    headers: { type: Type.ARRAY, items: { type: Type.STRING } },
                    rows: {
                      type: Type.ARRAY,
                      items: { type: Type.ARRAY, items: { type: Type.STRING } },
                    },
                    optionTables: {
                      type: Type.ARRAY,
                      items: {
                        type: Type.OBJECT,
                        properties: {
                          optionIndex: { type: Type.INTEGER },
                          headers: { type: Type.ARRAY, items: { type: Type.STRING } },
                          rows: {
                            type: Type.ARRAY,
                            items: { type: Type.ARRAY, items: { type: Type.STRING } },
                          },
                        },
                        required: ['optionIndex', 'headers', 'rows'],
                      },
                    },
                    questionTextSnippet: { type: Type.STRING },
                    confidence: { type: Type.STRING, enum: ['HIGH', 'MEDIUM', 'LOW'] },
                    reason: { type: Type.STRING },
                  },
                  required: ['pageNumber', 'questionNumber', 'headers', 'rows', 'confidence'],
                },
              },
            },
            required: ['tables'],
          };

          const remainingTargetSet = new Set<number>(pendingQNums);
          const allTableMatches: ExtractedTableMatch[] = [];
          const pagesPerTableBatch = 8;
          const totalTableBatches = Math.ceil(totalPages / pagesPerTableBatch);

          for (let batchIdx = 0; batchIdx < totalTableBatches; batchIdx++) {
            if (signal.aborted) throw new Error('SYNC_CANCELLED');
            if (remainingTargetSet.size === 0) break;

            const startPage = batchIdx * pagesPerTableBatch + 1;
            const endPage = Math.min(totalPages, startPage + pagesPerTableBatch - 1);
            const slicePages: number[] = [];
            for (let p = startPage; p <= endPage; p++) slicePages.push(p);

            await QuestionBank.findByIdAndUpdate(directoryId, {
              $set: {
                diagramSyncProgress: `Extracting tables for ${remainingTargetSet.size} question(s) (pages ${startPage}–${endPage}/${totalPages})…`,
              },
            });

            const chunkPdf = await PDFDocument.create();
            const copiedPages = await chunkPdf.copyPages(
              pdfDoc,
              slicePages.map((p) => p - 1)
            );
            copiedPages.forEach((p) => chunkPdf.addPage(p));
            const chunkBase64 = Buffer.from(await chunkPdf.save()).toString('base64');

            const descriptorLines = slicePages.map(
              (p, idx) => `- Chunk PDF page ${idx + 1} = ORIGINAL pageNumber ${p}`
            );

            const foundTables = await this.runGeminiTableExtractBatch(
              ai,
              candidateModels,
              chunkBase64,
              descriptorLines.join('\n'),
              Array.from(remainingTargetSet),
              tableSchema,
              signal
            );

            for (const tbl of foundTables) {
              if (!remainingTargetSet.has(tbl.questionNumber)) continue;
              const cScore = confWeight[tbl.confidence] || 1;
              if (cScore < minConfScore) continue;
              const hasPromptRows = Array.isArray(tbl.rows) && tbl.rows.length > 0;
              const hasOptionTbls =
                Array.isArray(tbl.optionTables) &&
                tbl.optionTables.some((ot) => Array.isArray(ot.rows) && ot.rows.length > 0);
              if (!hasPromptRows && !hasOptionTbls) continue;
              // Guard against false-positive suffix/prefix number confusions (e.g. Q63 -> 263)
              const qCands = tableTargets.filter((q) => q.questionNumber === tbl.questionNumber);
              const snippetMatchesAny =
                !tbl.questionTextSnippet ||
                tbl.questionTextSnippet.trim().length < 10 ||
                qCands.some((c) => tokenOverlapScore(tbl.questionTextSnippet!, c.questionText) >= 0.3);
              if (!snippetMatchesAny) continue;

              allTableMatches.push(tbl);
              if (tbl.confidence === 'HIGH') {
                remainingTargetSet.delete(tbl.questionNumber);
              }
            }

            if (batchIdx < totalTableBatches - 1 && remainingTargetSet.size > 0) {
              await new Promise((r) => setTimeout(r, 1000));
            }
          }

          const bestTableByQId = new Map<
            string,
            { question: (typeof tableTargets)[number]; table: ExtractedTableMatch; score: number }
          >();

          for (const tbl of allTableMatches) {
            const cands = tableTargets.filter((q) => q.questionNumber === tbl.questionNumber);
            let matchedQ: (typeof tableTargets)[number] | null = null;
            let overlapScore = 0;

            if (cands.length === 1) {
              const cand = cands[0];
              overlapScore = tbl.questionTextSnippet
                ? tokenOverlapScore(tbl.questionTextSnippet, cand.questionText)
                : 1;
              // Guard against Gemini confusing printed Q63 with target Q263, etc.
              if (tbl.questionTextSnippet && tbl.questionTextSnippet.trim().length >= 10 && overlapScore < 0.3) {
                continue;
              }
              matchedQ = cand;
            } else if (cands.length > 1) {
              let best = -1;
              for (const cand of cands) {
                const ov = tbl.questionTextSnippet
                  ? tokenOverlapScore(tbl.questionTextSnippet, cand.questionText)
                  : 0;
                if (ov > best) {
                  best = ov;
                  matchedQ = cand;
                  overlapScore = ov;
                }
              }
            }

            if (!matchedQ) continue;
            const qId = matchedQ._id.toString();
            const optCount = Array.isArray(tbl.optionTables) ? tbl.optionTables.length : 0;
            const score = (confWeight[tbl.confidence] || 1) * 10 + overlapScore + (optCount > 0 ? 1 : 0);
            const existing = bestTableByQId.get(qId);
            if (!existing || score > existing.score) {
              bestTableByQId.set(qId, { question: matchedQ, table: tbl, score });
            }
          }

          for (const entry of bestTableByQId.values()) {
            if (signal.aborted) throw new Error('SYNC_CANCELLED');

            const previewParts: string[] = [];
            let updatedSomething = false;

            // Prompt table
            const promptTableHtml =
              Array.isArray(entry.table.rows) && entry.table.rows.length > 0
                ? buildExtractedTableHtml({
                    caption: entry.table.caption,
                    headers: entry.table.headers,
                    rows: entry.table.rows,
                  })
                : '';

            if (promptTableHtml) {
              entry.question.questionText = upsertExtractedTableInQuestionText(
                entry.question.questionText,
                promptTableHtml
              );
              previewParts.push(promptTableHtml);
              updatedSomething = true;
            }

            // Option tables (A, B, C, D)
            const optTables = Array.isArray(entry.table.optionTables)
              ? entry.table.optionTables
              : [];
            if (optTables.length > 0 && Array.isArray(entry.question.options)) {
              const nextOptions = [...entry.question.options];
              const optLabels = ['A', 'B', 'C', 'D'];
              for (const ot of optTables) {
                if (
                  typeof ot.optionIndex !== 'number' ||
                  ot.optionIndex < 0 ||
                  ot.optionIndex > 3 ||
                  !Array.isArray(ot.rows) ||
                  ot.rows.length === 0
                ) {
                  continue;
                }
                const optHtml = buildExtractedTableHtml({
                  headers: ot.headers,
                  rows: ot.rows,
                });
                if (!optHtml) continue;
                nextOptions[ot.optionIndex] = optHtml;
                previewParts.push(
                  `<div class="text-[10.5px] font-bold uppercase tracking-wider mt-1.5 mb-0.5">Option ${optLabels[ot.optionIndex]}</div>${optHtml}`
                );
                updatedSomething = true;
              }
              if (updatedSomething) {
                entry.question.options = nextOptions;
              }
            }

            if (!updatedSomething) continue;
            await entry.question.save();

            tablesExtractedCount++;
            matchedItems.push({
              questionId: entry.question._id.toString(),
              questionNumber: entry.question.questionNumber,
              pageNumber: entry.table.pageNumber,
              confidence: entry.table.confidence,
              diagramUrl: '',
              kind: 'TABLE',
              tableHtml: previewParts.join(''),
              tableHeaders: entry.table.headers,
              tableRows: entry.table.rows,
              reason:
                entry.table.reason ||
                (optTables.length > 0
                  ? `Extracted ${optTables.length} option table(s) for Q${entry.question.questionNumber}`
                  : `Extracted ${entry.table.rows.length}-row table from page ${entry.table.pageNumber} for Q${entry.question.questionNumber}`),
            });
          }
        }
      }

      // Re-count remaining missing diagrams
      const missingAfterCount = await BankQuestion.countDocuments({
        directoryId,
        hasDiagram: true,
        $or: [{ diagramUrl: { $exists: false } }, { diagramUrl: null }, { diagramUrl: '' }],
      });

      const doneParts: string[] = [];
      if (uploadedCount > 0) doneParts.push(`${uploadedCount} diagram(s) uploaded to S3`);
      if (tablesExtractedCount > 0) doneParts.push(`${tablesExtractedCount} table(s) extracted`);
      const doneMsg =
        doneParts.length > 0
          ? `Done — ${doneParts.join(' & ')}.`
          : 'Done — no new diagrams or tables matched.';

      await QuestionBank.findByIdAndUpdate(directoryId, {
        $set: {
          diagramSyncStatus: 'COMPLETED',
          diagramSyncProgress: doneMsg,
          diagramSyncSummary: {
            totalImagesFound: totalRawImages,
            filteredOutCount,
            matchedCount: matchesList.length + tablesExtractedCount,
            uploadedCount,
            tablesExtractedCount,
            skippedExistingCount,
            unmatchedCount,
            missingAfterCount,
            targetQuestionNumbers: targetQuestionNumbers.length > 0 ? targetQuestionNumbers : undefined,
            lastSyncedAt: new Date(),
            matchedItems: matchedItems.slice(0, 150),
          },
        },
      });
    } catch (err: any) {
      if (err?.message === 'SYNC_CANCELLED' || signal.aborted) {
        await QuestionBank.findByIdAndUpdate(directoryId, {
          $set: {
            diagramSyncStatus: 'CANCELLED',
            diagramSyncProgress: 'Diagram sync cancelled by user.',
          },
        });
        return;
      }

      console.error(`[PdfDiagramExtractor] Sync failed for ${directoryId}:`, err);
      await QuestionBank.findByIdAndUpdate(directoryId, {
        $set: {
          diagramSyncStatus: 'FAILED',
          diagramSyncProgress: err?.message || 'Diagram extraction failed',
          diagramSyncSummary: {
            totalImagesFound: 0,
            filteredOutCount: 0,
            matchedCount: 0,
            uploadedCount: 0,
            tablesExtractedCount: 0,
            skippedExistingCount: 0,
            unmatchedCount: 0,
            missingAfterCount: 0,
            targetQuestionNumbers: targetQuestionNumbers.length > 0 ? targetQuestionNumbers : undefined,
            errorMessage: err?.message || 'Diagram extraction failed',
            lastSyncedAt: new Date(),
            matchedItems: [],
          },
        },
      });
    } finally {
      this.activeControllers.delete(directoryId);
    }
  }
}

export const pdfDiagramExtractorService = new PdfDiagramExtractorService();
