import type { ReceiptMimeType } from "../types/domain.js";

/** Receipts are capped at 2 MB: plenty for a phone photo or a PDF bill. */
export const MAX_RECEIPT_BYTES = 2 * 1024 * 1024;

export const RECEIPT_MIME_TYPES: readonly ReceiptMimeType[] = [
  "image/jpeg",
  "image/png",
  "image/webp",
  "application/pdf",
];

function startsWith(data: Buffer, bytes: number[], offset = 0): boolean {
  if (data.length < offset + bytes.length) return false;
  return bytes.every((b, i) => data[offset + i] === b);
}

/**
 * Works out what a file really is from its first bytes ("magic
 * numbers"), instead of trusting the Content-Type the browser sent.
 * Anything that isn't a JPEG, PNG, WebP or PDF returns null, so an
 * HTML or SVG file renamed to .jpg can never be served back as one.
 */
export function detectReceiptType(data: Buffer): ReceiptMimeType | null {
  if (startsWith(data, [0xff, 0xd8, 0xff])) return "image/jpeg";
  if (startsWith(data, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return "image/png";
  // "RIFF" <4-byte size> "WEBP"
  if (startsWith(data, [0x52, 0x49, 0x46, 0x46]) && startsWith(data, [0x57, 0x45, 0x42, 0x50], 8)) {
    return "image/webp";
  }
  if (startsWith(data, [0x25, 0x50, 0x44, 0x46, 0x2d])) return "application/pdf"; // "%PDF-"
  return null;
}

export function receiptExtension(mimeType: ReceiptMimeType): string {
  switch (mimeType) {
    case "image/jpeg":
      return "jpg";
    case "image/png":
      return "png";
    case "image/webp":
      return "webp";
    case "application/pdf":
      return "pdf";
  }
}
