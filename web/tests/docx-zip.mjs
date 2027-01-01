import { crc32, deflateRawSync } from "node:zlib";

const WORD = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";

/** A ZIP as Word and other programs write it. `descriptor`: the sizes are only after the data and in the central directory. */
export function zip(files, { stored = false, descriptor = false } = {}) {
  const local = [], central = [];
  let offset = 0;
  for (const [path, content] of Object.entries(files)) {
    const name = Buffer.from(path), raw = Buffer.from(content), data = stored ? raw : deflateRawSync(raw);
    const sizes = Buffer.alloc(12);
    [crc32(raw), data.length, raw.length].forEach((value, i) => sizes.writeUInt32LE(value, i * 4));
    const head = Buffer.alloc(30), entry = Buffer.alloc(46), extra = Buffer.from([0xfe, 0xca, 2, 0, 1, 2]);
    head.writeUInt32LE(0x04034b50, 0);
    head.writeUInt16LE(descriptor ? 0x808 : 0x800, 6);
    head.writeUInt16LE(stored ? 0 : 8, 8);
    if (!descriptor) sizes.copy(head, 14);
    head.writeUInt16LE(name.length, 26);
    head.writeUInt16LE(extra.length, 28);
    entry.writeUInt32LE(0x02014b50, 0);
    entry.writeUInt16LE(descriptor ? 0x808 : 0x800, 8);
    entry.writeUInt16LE(stored ? 0 : 8, 10);
    sizes.copy(entry, 16);
    entry.writeUInt16LE(name.length, 28);
    entry.writeUInt32LE(offset, 42);
    const parts = [head, name, extra, data, ...(descriptor ? [Buffer.from([0x50, 0x4b, 7, 8]), sizes] : [])];
    local.push(...parts);
    central.push(entry, name);
    offset += parts.reduce((sum, part) => sum + part.length, 0);
  }
  const end = Buffer.alloc(22), count = Object.keys(files).length;
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(count, 8);
  end.writeUInt16LE(count, 10);
  end.writeUInt32LE(central.reduce((sum, part) => sum + part.length, 0), 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...local, ...central, end]);
}

const root = (name, content) => `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<w:${name} xmlns:w="${WORD}" xmlns:m="urn:m" xmlns:mc="urn:mc" xmlns:o="urn:o" xmlns:v="urn:v">${content}</w:${name}>`;

/** The files of a .docx from the XML inside its body, styles and numbering. */
export const wordParts = (body, { styles, numbering } = {}) => ({
  "[Content_Types].xml": "<Types/>",
  "word/document.xml": root("document", `<w:body>${body}<w:sectPr/></w:body>`),
  ...(styles && { "word/styles.xml": root("styles", styles) }),
  ...(numbering && { "word/numbering.xml": root("numbering", numbering) }),
  "word/header1.xml": root("hdr", `<w:p><w:r><w:t>Колонтитул</w:t></w:r></w:p>`),
});

/** A run with its properties, and a paragraph of ready runs or of plain text. */
export const r = (text, props = "") => `<w:r><w:rPr>${props}</w:rPr><w:t xml:space="preserve">${text}</w:t></w:r>`;
export const p = (content, props = "") => `<w:p><w:pPr>${props}</w:pPr>${content.startsWith("<") ? content : r(content)}</w:p>`;
/** A paragraph in an automatic list. */
export const li = (content, list, level = 0) => p(content, `<w:numPr><w:ilvl w:val="${level}"/><w:numId w:val="${list}"/></w:numPr>`);
