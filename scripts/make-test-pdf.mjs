import fs from "node:fs";

const lines = [
  "Bismillah al-Rahman al-Rahim",
  "Al-hamdu lillahi rabbil alamin",
  "Ar-Rahman ar-Rahim",
  "Maliki yawmid-din",
  "Iyyaka nabudu wa iyyaka nastain",
];

const content = lines
  .map((text, index) => `BT /F1 16 Tf 72 ${760 - index * 34} Td (${text}) Tj ET`)
  .join("\n");

const objects = [
  "<< /Type /Catalog /Pages 2 0 R >>",
  "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
  "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >>",
  `<< /Length ${Buffer.byteLength(content)} >>\nstream\n${content}\nendstream`,
  "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
];

let pdf = "%PDF-1.4\n";
const offsets = [];
objects.forEach((object, index) => {
  offsets.push(Buffer.byteLength(pdf));
  pdf += `${index + 1} 0 obj\n${object}\nendobj\n`;
});
const xrefStart = Buffer.byteLength(pdf);
pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
for (const offset of offsets) pdf += `${String(offset).padStart(10, "0")} 00000 n \n`;
pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefStart}\n%%EOF\n`;

const out = process.argv[2] || "scripts/tmp-quran-page.pdf";
fs.writeFileSync(out, pdf, "binary");
console.log("Wrote", out, fs.statSync(out).size, "bytes");
