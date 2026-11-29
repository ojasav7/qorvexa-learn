/**
 * A tiny, dependency-free PDF writer for certificates. It emits a single
 * landscape A4 page using the standard Helvetica fonts (no embedding, no
 * external service), with a correct xref table so every PDF reader opens it.
 */
export type CertificatePdfInput = {
  learnerName: string;
  courseTitle: string;
  orgName: string;
  issuedAt: Date;
  code: string;
  verifyUrl: string;
  expiresAt?: Date | null;
};

function ascii(value: string): string {
  return value
    .normalize("NFKD")
    .replace(/[^\x20-\x7e]/g, "?")
    .replace(/\\/g, "\\\\")
    .replace(/\(/g, "\\(")
    .replace(/\)/g, "\\)");
}

function textLine(font: "F1" | "F2", size: number, x: number, y: number, value: string): string {
  return `BT /${font} ${size} Tf ${x} ${y} Td (${ascii(value)}) Tj ET`;
}

export function certificatePdf(input: CertificatePdfInput): ArrayBuffer {
  const issued = input.issuedAt.toISOString().slice(0, 10);
  const lines = [
    textLine("F1", 26, 60, 470, "CERTIFICATE OF COMPLETION"),
    textLine("F2", 14, 60, 435, input.orgName),
    textLine("F2", 12, 60, 390, "This certifies that"),
    textLine("F1", 30, 60, 335, input.learnerName),
    textLine("F2", 12, 60, 295, "has completed"),
    textLine("F1", 20, 60, 250, input.courseTitle),
    textLine("F2", 11, 60, 200, `Issued ${issued}`),
    textLine("F2", 9, 60, 165, `Verification code: ${input.code}`),
    textLine("F2", 9, 60, 148, `Verify at: ${input.verifyUrl}`),
  ];
  if (input.expiresAt) lines.push(textLine("F2", 9, 60, 131, `Expires ${input.expiresAt.toISOString().slice(0, 10)}`));

  const content = lines.join("\n");
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 842 595] /Resources << /Font << /F1 5 0 R /F2 6 0 R >> >> /Contents 4 0 R >>",
    `<< /Length ${Buffer.byteLength(content, "latin1")} >>\nstream\n${content}\nendstream`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
  ];

  let body = "%PDF-1.4\n";
  const offsets: number[] = [];
  objects.forEach((object, index) => {
    offsets.push(Buffer.byteLength(body, "latin1"));
    body += `${index + 1} 0 obj\n${object}\nendobj\n`;
  });
  const xrefOffset = Buffer.byteLength(body, "latin1");
  body += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const offset of offsets) body += `${String(offset).padStart(10, "0")} 00000 n \n`;
  body += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;
  const out = Buffer.from(body, "latin1");
  return out.buffer.slice(out.byteOffset, out.byteOffset + out.byteLength) as ArrayBuffer;
}
