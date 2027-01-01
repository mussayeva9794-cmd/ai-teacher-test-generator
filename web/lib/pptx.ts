// The parts of a .pptx: one master, one layout, a theme in the colours of the site, and slides of plain editable text.
import { xmlText, zip } from "./docx";

const OFFICE = "http://schemas.openxmlformats.org/officeDocument/2006";
const PACKAGE = "http://schemas.openxmlformats.org/package/2006";
const TYPE = "application/vnd.openxmlformats-officedocument";
const DRAWING = "http://schemas.openxmlformats.org/drawingml/2006";
const XML = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>`;
const NAMESPACES = `xmlns:a="${DRAWING}/main" xmlns:r="${OFFICE}/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"`;

/** One paragraph, or two cells of a table row. */
export type Block = { cells: string[]; bold?: boolean; color?: "tx1" | "tx2" | "accent1" | "accent2" };
/** `size` is for the blocks, in points. Two-cell blocks make a table under the text, from `tableTop` down. A cover has a large title. */
export type Slide = { title: string; blocks: Block[]; size: number; tableTop?: number; coverSize?: number };

// In points; a slide is 960 by 540. LINE and GAP, the space above a paragraph, are parts of the letter size.
const MARGIN = 48;
export const WIDTH = 960 - 2 * MARGIN, TOP = 72, HEIGHT = 432, LINE = 1.2, GAP = 0.35;
const emu = (points: number) => Math.round(points * 12700);
const fill = (color: string) => `<a:solidFill><a:schemeClr val="${color}"/></a:solidFill>`;
const frame = (tag: string, top: number, height: number) => `<${tag}:xfrm><a:off x="${emu(MARGIN)}" y="${emu(top)}"/><a:ext cx="${emu(WIDTH)}" cy="${emu(height)}"/></${tag}:xfrm>`;

const paragraph = (text: string, size: number, language: string, { bold = false, color = "tx1" }: Omit<Block, "cells"> = {}, gap = 0) =>
  `<a:p><a:pPr><a:spcBef><a:spcPts val="${Math.round(size * gap * 100)}"/></a:spcBef></a:pPr>` +
  `<a:r><a:rPr lang="${language}" sz="${size * 100}" b="${Number(bold)}">${fill(color)}</a:rPr><a:t>${xmlText(text)}</a:t></a:r></a:p>`;
const textShape = (id: number, place: string, anchor: string, top: number, height: number, paragraphs: string) =>
  `<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="Text ${id}"/><p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr><p:nvPr><p:ph type=${place}/></p:nvPr></p:nvSpPr><p:spPr>${frame("a", top, height)}</p:spPr>` +
  `<p:txBody><a:bodyPr lIns="0" tIns="0" rIns="0" bIns="0" anchor="${anchor}"><a:normAutofit/></a:bodyPr><a:lstStyle/>${paragraphs}</p:txBody></p:sp>`;
const titleShape = (top: number, height: number, paragraphs: string) => textShape(2, `"title"`, "b", top, height, paragraphs);
const bodyShape = (top: number, height: number, paragraphs: string) => textShape(3, `"body" idx="1"`, "t", top, height, paragraphs || "<a:p/>");

function table(rows: Block[], top: number, size: number, language: string): string {
  const gap = emu(size * GAP / 2);
  const noLines = ["L", "R", "T", "B"].map(side => `<a:ln${side}><a:noFill/></a:ln${side}>`).join("");
  const cell = (text: string) => `<a:tc><a:txBody><a:bodyPr/><a:lstStyle/>${paragraph(text, size, language)}</a:txBody>` +
    `<a:tcPr marL="0" marR="${emu(12)}" marT="${gap}" marB="${gap}">${noLines}<a:noFill/></a:tcPr></a:tc>`;
  return `<p:graphicFrame><p:nvGraphicFramePr><p:cNvPr id="4" name="Table 4"/><p:cNvGraphicFramePr><a:graphicFrameLocks noGrp="1"/></p:cNvGraphicFramePr><p:nvPr/></p:nvGraphicFramePr>` +
    `${frame("p", top, rows.length * size * (LINE + GAP))}<a:graphic><a:graphicData uri="${DRAWING}/table"><a:tbl><a:tblPr/><a:tblGrid>${`<a:gridCol w="${emu(WIDTH / 2)}"/>`.repeat(2)}</a:tblGrid>` +
    `${rows.map(row => `<a:tr h="${emu(size * (LINE + GAP))}">${row.cells.map(cell).join("")}</a:tr>`).join("")}</a:tbl></a:graphicData></a:graphic></p:graphicFrame>`;
}

const tree = (shapes: string) => `<p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/>${shapes}</p:spTree></p:cSld>`;
const MASTER_COLORS = "<p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr>";
function slideXml({ title, blocks, size, tableTop = 0, coverSize }: Slide, language: string): string {
  const texts = blocks.filter(block => block.cells.length === 1).map(block => paragraph(block.cells[0], size, language, block, GAP)).join("");
  const rows = blocks.filter(block => block.cells.length === 2);
  const heading = paragraph(title, coverSize ?? 20, language, { bold: true, color: "accent1" });
  const shapes = coverSize ? titleShape(60, 220, heading) + bodyShape(300, 200, texts)
    : titleShape(30, 30, heading) + bodyShape(TOP, rows.length ? tableTop - TOP : HEIGHT, texts) + (rows.length ? table(rows, tableTop, size, language) : "");
  return `${XML}<p:sld ${NAMESPACES}><p:cSld>${tree(shapes)}${MASTER_COLORS}</p:sld>`;
}

// The empty places of a slide the teacher adds.
const places = titleShape(30, 30, "<a:p/>") + bodyShape(TOP, HEIGHT, "<a:p/>");
const firstLevel = (size: number, color: string, bold: number) => `<a:lvl1pPr marL="0" indent="0"><a:buNone/><a:defRPr sz="${size * 100}" b="${bold}">${fill(color)}<a:latin typeface="+mn-lt"/></a:defRPr></a:lvl1pPr>`;
const MASTER = `${XML}<p:sldMaster ${NAMESPACES}><p:cSld><p:bg><p:bgPr>${fill("bg1")}<a:effectLst/></p:bgPr></p:bg>${tree(places)}` +
  `<p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" ${[1, 2, 3, 4, 5, 6].map(n => `accent${n}="accent${n}"`).join(" ")} hlink="hlink" folHlink="folHlink"/><p:sldLayoutIdLst><p:sldLayoutId id="2147483649" r:id="rId1"/></p:sldLayoutIdLst>` +
  `<p:txStyles><p:titleStyle>${firstLevel(20, "accent1", 1)}</p:titleStyle><p:bodyStyle>${firstLevel(28, "tx1", 0)}</p:bodyStyle><p:otherStyle/></p:txStyles></p:sldMaster>`;
const LAYOUT = `${XML}<p:sldLayout ${NAMESPACES} type="tx" preserve="1"><p:cSld name="Mugalim AI">${tree(places)}${MASTER_COLORS}</p:sldLayout>`;
const COLORS = { dk1: "100C08", lt1: "F7F4EF", dk2: "756D68", lt2: "E8DFD6", accent1: "951122", accent2: "267257", accent3: "B63845", accent4: "756D68", accent5: "614F43", accent6: "205B42", hlink: "951122", folHlink: "756D68" };
const THEME = `${XML}<a:theme xmlns:a="${DRAWING}/main" name="Mugalim AI"><a:themeElements>` +
  `<a:clrScheme name="Mugalim AI">${Object.entries(COLORS).map(([name, value]) => `<a:${name}><a:srgbClr val="${value}"/></a:${name}>`).join("")}</a:clrScheme>` +
  `<a:fontScheme name="Mugalim AI">${["major", "minor"].map(kind => `<a:${kind}Font><a:latin typeface="Arial"/><a:ea typeface=""/><a:cs typeface=""/></a:${kind}Font>`).join("")}</a:fontScheme><a:fmtScheme name="Mugalim AI"><a:fillStyleLst>${fill("phClr").repeat(3)}</a:fillStyleLst>` +
  `<a:lnStyleLst>${[6350, 12700, 19050].map(width => `<a:ln w="${width}">${fill("phClr")}</a:ln>`).join("")}</a:lnStyleLst><a:effectStyleLst>` +
  `${"<a:effectStyle><a:effectLst/></a:effectStyle>".repeat(3)}</a:effectStyleLst><a:bgFillStyleLst>${fill("phClr").repeat(3)}</a:bgFillStyleLst></a:fmtScheme></a:themeElements></a:theme>`;

/** Relationships rId1, rId2... to the parts given as [type, target]. */
const links = (...parts: string[][]) => `${XML}<Relationships xmlns="${PACKAGE}/relationships">${parts.map(([type, target], i) =>
  `<Relationship Id="rId${i + 1}" Type="${type.startsWith("http") ? type : `${OFFICE}/relationships/${type}`}" Target="${target}"/>`).join("")}</Relationships>`;

/** The finished file; `language` is for the spelling check. */
export function pptx(title: string, slides: Slide[], language: string): Blob {
  const show = `${TYPE}.presentationml`;
  const parts: [name: string, type: string, xml: string][] = [
    ["ppt/presentation", `${show}.presentation.main`, `${XML}<p:presentation ${NAMESPACES}><p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="rId1"/></p:sldMasterIdLst>` +
      `<p:sldIdLst>${slides.map((_, i) => `<p:sldId id="${256 + i}" r:id="rId${i + 3}"/>`).join("")}</p:sldIdLst><p:sldSz cx="12192000" cy="6858000"/><p:notesSz cx="6858000" cy="9144000"/></p:presentation>`],
    ["ppt/slideMasters/slideMaster1", `${show}.slideMaster`, MASTER],
    ["ppt/slideLayouts/slideLayout1", `${show}.slideLayout`, LAYOUT],
    ["ppt/theme/theme1", `${TYPE}.theme`, THEME],
    ["docProps/core", "application/vnd.openxmlformats-package.core-properties", `${XML}<cp:coreProperties xmlns:cp="${PACKAGE}/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>${xmlText(title)}</dc:title><dc:creator>Mugalim AI</dc:creator></cp:coreProperties>`],
    ["docProps/app", `${TYPE}.extended-properties`, `${XML}<Properties xmlns="${OFFICE}/extended-properties"><Application>Mugalim AI</Application></Properties>`],
    ...slides.map((slide, i): [string, string, string] => [`ppt/slides/slide${i + 1}`, `${show}.slide`, slideXml(slide, language)]),
  ];
  return new Blob([zip({
    "[Content_Types].xml": `${XML}<Types xmlns="${PACKAGE}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>` +
      `${parts.map(([name, type]) => `<Override PartName="/${name}.xml" ContentType="${type}+xml"/>`).join("")}</Types>`,
    "_rels/.rels": links(["officeDocument", "ppt/presentation.xml"], [`${PACKAGE}/relationships/metadata/core-properties`, "docProps/core.xml"], ["extended-properties", "docProps/app.xml"]),
    "ppt/_rels/presentation.xml.rels": links(["slideMaster", "slideMasters/slideMaster1.xml"], ["theme", "theme/theme1.xml"], ...slides.map((_, i) => ["slide", `slides/slide${i + 1}.xml`])),
    "ppt/slideMasters/_rels/slideMaster1.xml.rels": links(["slideLayout", "../slideLayouts/slideLayout1.xml"], ["theme", "../theme/theme1.xml"]),
    "ppt/slideLayouts/_rels/slideLayout1.xml.rels": links(["slideMaster", "../slideMasters/slideMaster1.xml"]),
    ...Object.fromEntries(slides.map((_, i) => [`ppt/slides/_rels/slide${i + 1}.xml.rels`, links(["slideLayout", "../slideLayouts/slideLayout1.xml"])])),
    ...Object.fromEntries(parts.map(([name, , xml]) => [`${name}.xml`, xml])),
  })], { type: `${show}.presentation` });
}
