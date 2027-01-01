import assert from "node:assert/strict";
import { crc32 } from "node:zlib";

/** The files of an uncompressed ZIP by name, read through its central directory; every field and CRC is checked. */
export function readZip(bytes) {
  const buffer = Buffer.from(bytes);
  const end = buffer.length - 22;
  assert.equal(buffer.readUInt32LE(end), 0x06054b50, "end record");
  const count = buffer.readUInt16LE(end + 10);
  assert.equal(buffer.readUInt16LE(end + 8), count);
  let at = buffer.readUInt32LE(end + 16);
  assert.equal(at + buffer.readUInt32LE(end + 12), end, "central directory ends where the end record starts");
  const files = {};
  for (let i = 0; i < count; i += 1) {
    assert.equal(buffer.readUInt32LE(at), 0x02014b50, "central record");
    const nameLength = buffer.readUInt16LE(at + 28);
    const name = buffer.toString("utf8", at + 46, at + 46 + nameLength);
    const local = buffer.readUInt32LE(at + 42);
    assert.equal(buffer.readUInt32LE(local), 0x04034b50, "local record");
    // Version to extra length are the same in both records.
    assert.deepEqual(buffer.subarray(local + 4, local + 30), buffer.subarray(at + 6, at + 32));
    assert.equal(buffer.readUInt16LE(at + 10), 0, "stored, not compressed");
    const size = buffer.readUInt32LE(at + 24);
    const data = buffer.subarray(local + 30 + nameLength, local + 30 + nameLength + size);
    assert.equal(buffer.toString("utf8", local + 30, local + 30 + nameLength), name);
    assert.equal(crc32(data), buffer.readUInt32LE(at + 16), `CRC of ${name}`);
    files[name] = data.toString("utf8");
    at += 46 + nameLength;
  }
  assert.equal(at, end);
  return files;
}

const ENTITIES = { apos: "'", amp: "&", lt: "<", gt: ">", quot: '"', "#x27": "'" };
const decode = text => text.replace(/&([^;]*);?/g, (all, name) => {
  assert.ok(all.endsWith(";") && name in ENTITIES, `entity ${all}`);
  return ENTITIES[name];
});

class XmlElement {
  constructor(localName, attributes) { this.localName = this.tagName = localName; this.attributes = attributes; this.nodes = []; this.nextElementSibling = null; }
  get children() { return this.nodes.filter(node => typeof node !== "string"); }
  get textContent() { return this.nodes.map(node => typeof node === "string" ? node : node.textContent).join(""); }
  getAttribute(name) { return this.attributes[name] ?? null; }
  all(name) { return this.children.flatMap(node => [...(node.localName === name ? [node] : []), ...node.all(name)]); }
  querySelector(name) { return this.all(name)[0] ?? null; }
}

/** A strict XML reader: throws on anything not well formed. Enough of the DOM for lib/docx-math.ts. */
export function parseXml(xml) {
  assert.ok(!/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF\uFFFD]/.test(xml), "characters XML forbids");
  const root = new XmlElement("#document", {});
  const open = [root];
  let at = 0;
  for (const match of xml.replace(/^<\?xml [^>]*\?>/, "").matchAll(/<(\/?)([\w:]+)((?:\s+[\w:]+="[^"<]*")*)\s*(\/?)>|([^<>]+)/g)) {
    assert.equal(match.index, at, `broken markup near ${xml.slice(at, at + 80)}`);
    at += match[0].length;
    const [, close, name, attributes, empty, text] = match;
    if (text !== undefined) open[0].nodes.push(decode(text));
    else if (close) assert.equal(open.shift().localName, name, "closing tag");
    else {
      const pairs = [...attributes.matchAll(/([\w:]+)="([^"]*)"/g)].map(([, key, value]) => [key, decode(value)]);
      assert.equal(new Set(pairs.map(([key]) => key)).size, pairs.length, "attribute given twice");
      const element = new XmlElement(name, Object.fromEntries(pairs));
      const previous = open[0].lastElementChild;
      if (previous) previous.nextElementSibling = element;
      open[0].nodes.push(element);
      open[0].lastElementChild = element;
      if (!empty) open.unshift(element);
    }
  }
  assert.equal(at, xml.replace(/^<\?xml [^>]*\?>/, "").length);
  assert.equal(open.length, 1, "unclosed tag");
  return root;
}

/** The text of every paragraph, in order. */
export const paragraphs = documentXml => parseXml(documentXml).all("w:p").map(p => p.textContent);
