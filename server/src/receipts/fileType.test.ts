import { describe, it, expect } from "vitest";
import { detectReceiptType, receiptExtension } from "./fileType.js";
import { JPEG_BYTES, PDF_BYTES, PNG_BYTES } from "../test-utils/groupFixtures.js";

describe("detectReceiptType", () => {
  it("recognises JPEG, PNG, WebP and PDF from their first bytes", () => {
    expect(detectReceiptType(JPEG_BYTES)).toBe("image/jpeg");
    expect(detectReceiptType(PNG_BYTES)).toBe("image/png");
    expect(detectReceiptType(PDF_BYTES)).toBe("application/pdf");
    const webp = Buffer.concat([Buffer.from("RIFF"), Buffer.from([0, 0, 0, 0]), Buffer.from("WEBPVP8 ")]);
    expect(detectReceiptType(webp)).toBe("image/webp");
  });

  it("rejects anything else, whatever it claims to be", () => {
    expect(detectReceiptType(Buffer.from("<html><script>alert(1)</script></html>"))).toBeNull();
    expect(detectReceiptType(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>'))).toBeNull();
    expect(detectReceiptType(Buffer.from("RIFF0000AVI "))).toBeNull();
    expect(detectReceiptType(Buffer.alloc(0))).toBeNull();
  });
});

describe("receiptExtension", () => {
  it("maps each type to a file extension", () => {
    expect(receiptExtension("image/jpeg")).toBe("jpg");
    expect(receiptExtension("application/pdf")).toBe("pdf");
  });
});
