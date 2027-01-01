// The parts of a .docx: escaped text, paragraphs, tables and the ZIP around them.

const W = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";
const OFFICE = "http://schemas.openxmlformats.org/officeDocument/2006";
const PACKAGE = "http://schemas.openxmlformats.org/package/2006";
const WORD_TYPE = "application/vnd.openxmlformats-officedocument.wordprocessingml";
const XML = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>`;

/** Text safe inside XML: markup escaped, characters forbidden in XML 1.0 removed. */
export function xmlText(text: string): string {
  return text.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g, "")
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

export const textRun = (text: string) =>
  `<w:r>${text.split(/\r\n?|\n/).map(line => `<w:t xml:space="preserve">${xmlText(line)}</w:t>`).join("<w:br/>")}</w:r>`;

/** `content` is ready XML: text runs and formulas. */
export const paragraph = (content: string, style = "Normal", props = "") =>
  `<w:p><w:pPr><w:pStyle w:val="${style}"/>${props}</w:pPr>${content}</w:p>`;

/** Lines to write on. Word joins neighbours with equal borders into one box, so the colours alternate. */
export const writingLines = (count: number) => Array.from({ length: count }, (_, i) =>
  paragraph("", "WritingLine", `<w:pBdr><w:bottom w:val="single" w:sz="4" w:space="0" w:color="${i % 2 ? "555555" : "565656"}"/></w:pBdr>`)).join("");

/** `widths` in twentieths of a point; every cell holds ready paragraphs. */
export function table(widths: number[], rows: string[][], bordered: boolean): string {
  const borders = bordered ? `<w:tblBorders>${["top", "left", "bottom", "right", "insideH", "insideV"].map(side => `<w:${side} w:val="single" w:sz="4" w:space="0" w:color="555555"/>`).join("")}</w:tblBorders>` : "";
  const cell = (content: string, i: number) => `<w:tc><w:tcPr><w:tcW w:w="${widths[i]}" w:type="dxa"/></w:tcPr>${content}</w:tc>`;
  return `<w:tbl><w:tblPr><w:tblW w:w="${widths.reduce((sum, width) => sum + width, 0)}" w:type="dxa"/>${borders}<w:tblLayout w:type="fixed"/></w:tblPr>` +
    `<w:tblGrid>${widths.map(width => `<w:gridCol w:w="${width}"/>`).join("")}</w:tblGrid>` +
    `${rows.map(row => `<w:tr><w:trPr><w:cantSplit/></w:trPr>${row.map(cell).join("")}</w:tr>`).join("")}</w:tbl>`;
}

const style = (id: string, name: string, paragraphProps: string, runProps = "") =>
  `<w:style w:type="paragraph" w:styleId="${id}"${id === "Normal" ? ` w:default="1"` : ""}><w:name w:val="${name}"/>` +
  `${id === "Normal" ? "" : `<w:basedOn w:val="Normal"/>`}<w:qFormat/><w:pPr>${paragraphProps}</w:pPr><w:rPr>${runProps}</w:rPr></w:style>`;

const styles = (language: string) => `${XML}<w:styles xmlns:w="${W}"><w:docDefaults><w:rPrDefault><w:rPr>` +
  `<w:rFonts w:ascii="Times New Roman" w:hAnsi="Times New Roman" w:eastAsia="Times New Roman" w:cs="Times New Roman"/>` +
  `<w:sz w:val="24"/><w:szCs w:val="24"/><w:lang w:val="${language}"/></w:rPr></w:rPrDefault></w:docDefaults>${[
    style("Normal", "Normal", `<w:spacing w:after="80"/>`),
    style("Heading1", "heading 1", `<w:keepNext/><w:spacing w:after="160"/><w:outlineLvl w:val="0"/>`, `<w:b/><w:sz w:val="32"/>`),
    style("Heading2", "heading 2", `<w:keepNext/><w:spacing w:before="240"/><w:outlineLvl w:val="1"/>`, `<w:b/><w:sz w:val="26"/>`),
    style("Instructions", "Instructions", `<w:spacing w:before="160"/>`, "<w:i/>"),
    style("Question", "Question", `<w:keepNext/><w:keepLines/><w:spacing w:before="240"/>`, "<w:b/>"),
    style("Hint", "Hint", "<w:keepNext/>", `<w:color w:val="555555"/><w:sz w:val="22"/>`),
    style("TableHead", "Table head", "<w:keepNext/>", "<w:b/>"),
    style("WritingLine", "Writing line", `<w:spacing w:after="0" w:line="460" w:lineRule="exact"/>`),
  ].join("")}</w:styles>`;

/** The finished file: `body` is paragraphs and tables, `language` is for the spelling check. */
export function docx(body: string, language: string): Blob {
  const parts = ["document", "styles", "settings"];
  return zip({
    "[Content_Types].xml": `${XML}<Types xmlns="${PACKAGE}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>` +
      `${parts.map(part => `<Override PartName="/word/${part}.xml" ContentType="${WORD_TYPE}.${part === "document" ? "document.main" : part}+xml"/>`).join("")}</Types>`,
    "_rels/.rels": `${XML}<Relationships xmlns="${PACKAGE}/relationships"><Relationship Id="rId1" Type="${OFFICE}/relationships/officeDocument" Target="word/document.xml"/></Relationships>`,
    "word/_rels/document.xml.rels": `${XML}<Relationships xmlns="${PACKAGE}/relationships">` +
      `${parts.slice(1).map(part => `<Relationship Id="${part}" Type="${OFFICE}/relationships/${part}" Target="${part}.xml"/>`).join("")}</Relationships>`,
    // A4 with 2 cm margins.
    "word/document.xml": `${XML}<w:document xmlns:w="${W}" xmlns:m="${OFFICE}/math"><w:body>${body}<w:sectPr><w:pgSz w:w="11906" w:h="16838"/>` +
      `<w:pgMar w:top="1134" w:right="1134" w:bottom="1134" w:left="1134" w:header="567" w:footer="567" w:gutter="0"/></w:sectPr></w:body></w:document>`,
    "word/styles.xml": styles(language),
    // Without this Word opens the file in compatibility mode.
    "word/settings.xml": `${XML}<w:settings xmlns:w="${W}"><w:compat><w:compatSetting w:name="compatibilityMode" w:uri="http://schemas.microsoft.com/office/word" w:val="15"/></w:compat></w:settings>`,
  });
}

function crc32(bytes: Uint8Array): number {
  let crc = ~0;
  for (const byte of bytes) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit += 1) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
  }
  return ~crc >>> 0;
}

/** An uncompressed ZIP archive of text files with ASCII names. */
export function zip(files: Record<string, string>): Blob {
  const encoder = new TextEncoder();
  // Every ZIP record is a run of little-endian 2- and 4-byte numbers.
  const record = (...fields: [size: 2 | 4, value: number][]) => fields.flatMap(([size, value]) =>
    Array.from({ length: size }, (_, i) => (value >>> (8 * i)) & 255));
  const local: Uint8Array<ArrayBuffer>[] = [];
  const central: Uint8Array<ArrayBuffer>[] = [];
  const sizeOf = (chunks: Uint8Array[]) => chunks.reduce((sum, chunk) => sum + chunk.length, 0);
  for (const [path, text] of Object.entries(files)) {
    const name = encoder.encode(path);
    const data = encoder.encode(text);
    // Version, flags, method (stored), time, date (1 January 1980), CRC, both sizes, name length, extra length.
    const common = record([2, 20], [2, 0], [2, 0], [2, 0], [2, 33], [4, crc32(data)], [4, data.length], [4, data.length], [2, name.length], [2, 0]);
    central.push(new Uint8Array([...record([4, 0x02014b50], [2, 20]), ...common, ...record([2, 0], [2, 0], [2, 0], [4, 0], [4, sizeOf(local)]), ...name]));
    local.push(new Uint8Array([...record([4, 0x04034b50]), ...common, ...name]), data);
  }
  const end = record([4, 0x06054b50], [2, 0], [2, 0], [2, central.length], [2, central.length], [4, sizeOf(central)], [4, sizeOf(local)], [2, 0]);
  return new Blob([...local, ...central, new Uint8Array(end)], { type: `${WORD_TYPE}.document` });
}
