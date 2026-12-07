// A small .xlsx writer: shared strings, styles, formulas with their cached results, merged
// cells, frozen panes, filters, a conditional rule, links between sheets and print setup.
// Only what the take-off workbook uses, written in the element order ECMA-376 requires.
import { zipSync, strToU8 } from "fflate";

const esc = (s) =>
  String(s)
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
const XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const NS = 'xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';

/** Column letters for a 0-based index: 0 -> A, 26 -> AA. */
export function colName(c) {
  let s = "";
  for (let n = c + 1; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s;
  return s;
}
/** A1-style reference for 0-based row and column. */
export const ref = (r, c) => colName(c) + (r + 1);
const argb = (hex) => "FF" + hex.replace("#", "").toUpperCase();

// Styles are plain objects, deduplicated into the stylesheet's tables:
//   { font: { bold, italic, underline, size, color }, fill: "#hex", numFmt: "0.00",
//     align: { h, v, wrap }, border: { top|bottom|left|right|all: "#hex" } }
class Styles {
  constructor(font) {
    this.baseFont = font;
    this.fonts = [JSON.stringify({})];
    this.fills = ["none", "gray125"];
    this.borders = [JSON.stringify({})];
    this.numFmts = [];
    this.xfs = [JSON.stringify({ font: 0, fill: 0, border: 0, numFmt: 0, align: null })];
    this.dxfs = [];
  }
  index(list, key) {
    let i = list.indexOf(key);
    if (i < 0) i = list.push(key) - 1;
    return i;
  }
  xf(style) {
    if (!style) return 0;
    const font = this.index(this.fonts, JSON.stringify(style.font ?? {}));
    const fill = style.fill ? this.index(this.fills, style.fill) : 0;
    const border = this.index(this.borders, JSON.stringify(style.border ?? {}));
    const numFmt = style.numFmt ? 164 + this.index(this.numFmts, style.numFmt) : 0;
    return this.index(this.xfs, JSON.stringify({ font, fill, border, numFmt, align: style.align ?? null }));
  }
  dxf(style) {
    return this.index(this.dxfs, JSON.stringify(style));
  }
  fontXml(f) {
    const b = this.baseFont;
    return (
      "<font>" +
      (f.bold ? "<b/>" : "") +
      (f.italic ? "<i/>" : "") +
      (f.underline ? '<u/>' : "") +
      '<sz val="' + (f.size ?? b.size) + '"/>' +
      (f.color ? '<color rgb="' + argb(f.color) + '"/>' : "") +
      '<name val="' + esc(b.name) + '"/><family val="2"/></font>'
    );
  }
  borderXml(b) {
    const side = (name) => {
      const c = b[name] ?? b.all;
      return c ? "<" + name + ' style="thin"><color rgb="' + argb(c) + '"/></' + name + ">" : "<" + name + "/>";
    };
    return "<border>" + side("left") + side("right") + side("top") + side("bottom") + "<diagonal/></border>";
  }
  xml() {
    const fonts = this.fonts.map((f) => this.fontXml(JSON.parse(f)));
    const fills = this.fills.map((f) =>
      f === "none" || f === "gray125"
        ? '<fill><patternFill patternType="' + f + '"/></fill>'
        : '<fill><patternFill patternType="solid"><fgColor rgb="' + argb(f) + '"/><bgColor indexed="64"/></patternFill></fill>',
    );
    const borders = this.borders.map((b) => this.borderXml(JSON.parse(b)));
    const xfs = this.xfs.map((x) => {
      const v = JSON.parse(x);
      const a = v.align;
      const attrs =
        'numFmtId="' + v.numFmt + '" fontId="' + v.font + '" fillId="' + v.fill + '" borderId="' + v.border + '" xfId="0"' +
        (v.numFmt ? ' applyNumberFormat="1"' : "") +
        (v.font ? ' applyFont="1"' : "") +
        (v.fill ? ' applyFill="1"' : "") +
        (v.border ? ' applyBorder="1"' : "") +
        (a ? ' applyAlignment="1"' : "");
      if (!a) return "<xf " + attrs + "/>";
      const al = (a.h ? ' horizontal="' + a.h + '"' : "") + (a.v ? ' vertical="' + a.v + '"' : "") + (a.wrap ? ' wrapText="1"' : "");
      return "<xf " + attrs + "><alignment" + al + "/></xf>";
    });
    const dxfs = this.dxfs.map((d) => {
      const v = JSON.parse(d);
      return "<dxf>" + (v.border ? this.borderXml(v.border) : "") + "</dxf>";
    });
    return (
      XML +
      '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
      (this.numFmts.length
        ? '<numFmts count="' + this.numFmts.length + '">' + this.numFmts.map((f, i) => '<numFmt numFmtId="' + (164 + i) + '" formatCode="' + esc(f) + '"/>').join("") + "</numFmts>"
        : "") +
      '<fonts count="' + fonts.length + '">' + fonts.join("") + "</fonts>" +
      '<fills count="' + fills.length + '">' + fills.join("") + "</fills>" +
      '<borders count="' + borders.length + '">' + borders.join("") + "</borders>" +
      '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
      '<cellXfs count="' + xfs.length + '">' + xfs.join("") + "</cellXfs>" +
      '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>' +
      '<dxfs count="' + dxfs.length + '">' + dxfs.join("") + "</dxfs>" +
      "</styleSheet>"
    );
  }
}

class Sheet {
  constructor(book, name) {
    this.book = book;
    this.name = name;
    this.rows = new Map();
    this.heights = new Map();
    this.widths = new Map();
    this.merges = [];
    this.links = [];
    this.rules = [];
    this.freezeAt = null;
    this.filter = null;
    this.print = { landscape: false, repeatRows: null, footer: null, margins: { left: 0.5, right: 0.5, top: 0.6, bottom: 0.6 } };
  }
  /** Write a cell. value: string, number, null (styled blank) or { formula, result }. */
  set(r, c, value, style) {
    if (!this.rows.has(r)) this.rows.set(r, new Map());
    this.rows.get(r).set(c, { value, s: this.book.styles.xf(style) });
    return this;
  }
  width(c, w) {
    this.widths.set(c, w);
    return this;
  }
  height(r, h) {
    this.heights.set(r, h);
    return this;
  }
  /** Merge a range and write its first cell; the rest carry the same style. */
  merge(r0, c0, r1, c1, value, style) {
    this.merges.push(ref(r0, c0) + ":" + ref(r1, c1));
    for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) this.set(r, c, r === r0 && c === c0 ? value : null, style);
    return this;
  }
  /** A link to a place in this workbook, such as "'Sheet name'!A1". */
  link(r, c, location, text, style) {
    this.set(r, c, text, style);
    this.links.push({ ref: ref(r, c), location, display: text });
    return this;
  }
  freeze(rows, cols = 0) {
    this.freezeAt = { rows, cols };
    return this;
  }
  autoFilter(r0, c0, r1, c1) {
    this.filter = ref(r0, c0) + ":" + ref(r1, c1);
    return this;
  }
  /** Apply a dxf style where a formula (written for the range's first cell) is true. */
  when(r0, c0, r1, c1, formula, style) {
    this.rules.push({ sqref: ref(r0, c0) + ":" + ref(r1, c1), formula, dxf: this.book.styles.dxf(style) });
    return this;
  }
  cellXml(r, c, cell) {
    const at = ' r="' + ref(r, c) + '"' + (cell.s ? ' s="' + cell.s + '"' : "");
    const v = cell.value;
    if (v === null || v === undefined || v === "") return "<c" + at + "/>";
    if (typeof v === "number") return "<c" + at + "><v>" + v + "</v></c>";
    if (typeof v === "object") {
      const f = "<f>" + esc(v.formula.replace(/^=/, "")) + "</f>";
      if (typeof v.result === "number") return "<c" + at + ">" + f + "<v>" + v.result + "</v></c>";
      return "<c" + at + ' t="str">' + f + "<v>" + esc(v.result ?? "") + "</v></c>";
    }
    return "<c" + at + ' t="s"><v>' + this.book.string(v) + "</v></c>";
  }
  xml(index) {
    const rows = [...this.rows.keys()].sort((a, b) => a - b);
    let maxC = 0;
    for (const row of this.rows.values()) for (const c of row.keys()) maxC = Math.max(maxC, c);
    const lastR = rows.length ? rows[rows.length - 1] : 0;
    const fit = this.print.fitWidth;
    let out = XML + "<worksheet " + NS + ">";
    if (fit) out += '<sheetPr><pageSetUpPr fitToPage="1"/></sheetPr>';
    out += '<dimension ref="A1:' + ref(lastR, maxC) + '"/>';
    out += '<sheetViews><sheetView workbookViewId="0"' + (index === 0 ? ' tabSelected="1"' : "") + ">";
    if (this.freezeAt) {
      const { rows: fr, cols: fc } = this.freezeAt;
      const pane = fr && fc ? "bottomRight" : fr ? "bottomLeft" : "topRight";
      out += "<pane" + (fc ? ' xSplit="' + fc + '"' : "") + (fr ? ' ySplit="' + fr + '"' : "") + ' topLeftCell="' + ref(fr, fc) + '" activePane="' + pane + '" state="frozen"/>';
      out += '<selection pane="' + pane + '" activeCell="' + ref(fr, fc) + '" sqref="' + ref(fr, fc) + '"/>';
    }
    out += "</sheetView></sheetViews>";
    out += '<sheetFormatPr defaultRowHeight="13"/>';
    if (this.widths.size) {
      out += "<cols>";
      // Excel stores a column's width with the cell padding included: about 0.71 of a
      // character at the default font, so a width of 6 shows 6 characters.
      for (const c of [...this.widths.keys()].sort((a, b) => a - b)) out += '<col min="' + (c + 1) + '" max="' + (c + 1) + '" width="' + (this.widths.get(c) + 0.7109375) + '" customWidth="1"/>';
      out += "</cols>";
    }
    out += "<sheetData>";
    for (const r of rows) {
      const h = this.heights.get(r);
      out += '<row r="' + (r + 1) + '"' + (h ? ' ht="' + h + '" customHeight="1"' : "") + ">";
      const cells = this.rows.get(r);
      for (const c of [...cells.keys()].sort((a, b) => a - b)) out += this.cellXml(r, c, cells.get(c));
      out += "</row>";
    }
    out += "</sheetData>";
    if (this.filter) out += '<autoFilter ref="' + this.filter + '"/>';
    if (this.merges.length) out += '<mergeCells count="' + this.merges.length + '">' + this.merges.map((m) => '<mergeCell ref="' + m + '"/>').join("") + "</mergeCells>";
    this.rules.forEach((rule, i) => {
      out += '<conditionalFormatting sqref="' + rule.sqref + '"><cfRule type="expression" dxfId="' + rule.dxf + '" priority="' + (i + 1) + '"><formula>' + esc(rule.formula.replace(/^=/, "")) + "</formula></cfRule></conditionalFormatting>";
    });
    if (this.links.length) out += "<hyperlinks>" + this.links.map((l) => '<hyperlink ref="' + l.ref + '" location="' + esc(l.location) + '" display="' + esc(l.display) + '"/>').join("") + "</hyperlinks>";
    const m = this.print.margins;
    out += '<pageMargins left="' + m.left + '" right="' + m.right + '" top="' + m.top + '" bottom="' + m.bottom + '" header="0.3" footer="0.3"/>';
    out += '<pageSetup paperSize="9" orientation="' + (this.print.landscape ? "landscape" : "portrait") + '"' + (fit ? ' fitToWidth="1" fitToHeight="0"' : "") + "/>";
    if (this.print.footer) out += "<headerFooter><oddFooter>" + esc(this.print.footer) + "</oddFooter></headerFooter>";
    return out + "</worksheet>";
  }
}

export class Workbook {
  constructor({ font = { name: "Arial", size: 10 }, title = "", creator = "" } = {}) {
    this.styles = new Styles(font);
    this.sheets = [];
    this.strings = new Map();
    this.title = title;
    this.creator = creator;
  }
  addSheet(name) {
    const s = new Sheet(this, name);
    this.sheets.push(s);
    return s;
  }
  string(s) {
    if (!this.strings.has(s)) this.strings.set(s, this.strings.size);
    return this.strings.get(s);
  }
  /** The workbook as .xlsx bytes. */
  toBuffer() {
    const quoted = (n) => "'" + n.replace(/'/g, "''") + "'";
    const sheetXml = this.sheets.map((s, i) => s.xml(i));
    const names = [];
    this.sheets.forEach((s, i) => {
      if (s.filter) names.push('<definedName name="_xlnm._FilterDatabase" localSheetId="' + i + '" hidden="1">' + esc(quoted(s.name) + "!" + s.filter.replace(/([A-Z]+)(\d+)/g, "$$$1$$$2")) + "</definedName>");
      const rr = s.print.repeatRows;
      if (rr) names.push('<definedName name="_xlnm.Print_Titles" localSheetId="' + i + '">' + esc(quoted(s.name) + "!$" + (rr[0] + 1) + ":$" + (rr[1] + 1)) + "</definedName>");
    });
    const workbook =
      XML + "<workbook " + NS + '><bookViews><workbookView activeTab="0"/></bookViews><sheets>' +
      this.sheets.map((s, i) => '<sheet name="' + esc(s.name) + '" sheetId="' + (i + 1) + '" r:id="rId' + (i + 1) + '"/>').join("") +
      "</sheets>" + (names.length ? "<definedNames>" + names.join("") + "</definedNames>" : "") +
      '<calcPr calcId="0" fullCalcOnLoad="1"/></workbook>';
    const n = this.sheets.length;
    const rels =
      XML + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      this.sheets.map((s, i) => '<Relationship Id="rId' + (i + 1) + '" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet' + (i + 1) + '.xml"/>').join("") +
      '<Relationship Id="rId' + (n + 1) + '" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>' +
      '<Relationship Id="rId' + (n + 2) + '" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/sharedStrings" Target="sharedStrings.xml"/>' +
      "</Relationships>";
    const sst =
      XML + '<sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" count="' + this.strings.size + '" uniqueCount="' + this.strings.size + '">' +
      [...this.strings.keys()].map((s) => (/^\s|\s$/.test(s) ? '<si><t xml:space="preserve">' : "<si><t>") + esc(s) + "</t></si>").join("") +
      "</sst>";
    const types =
      XML + '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
      '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
      '<Default Extension="xml" ContentType="application/xml"/>' +
      '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' +
      this.sheets.map((s, i) => '<Override PartName="/xl/worksheets/sheet' + (i + 1) + '.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>').join("") +
      '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>' +
      '<Override PartName="/xl/sharedStrings.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sharedStrings+xml"/>' +
      '<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>' +
      "</Types>";
    const rootRels =
      XML + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>' +
      '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/>' +
      "</Relationships>";
    const core =
      XML + '<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/">' +
      "<dc:title>" + esc(this.title) + "</dc:title><dc:creator>" + esc(this.creator) + "</dc:creator></cp:coreProperties>";
    const files = {
      "[Content_Types].xml": types,
      "_rels/.rels": rootRels,
      "docProps/core.xml": core,
      "xl/workbook.xml": workbook,
      "xl/_rels/workbook.xml.rels": rels,
      "xl/styles.xml": this.styles.xml(),
      "xl/sharedStrings.xml": sst,
    };
    sheetXml.forEach((x, i) => (files["xl/worksheets/sheet" + (i + 1) + ".xml"] = x));
    // A fixed timestamp keeps the file the same for the same input.
    const mtime = new Date(Date.UTC(2020, 0, 1));
    return zipSync(Object.fromEntries(Object.entries(files).map(([k, v]) => [k, [strToU8(v), { mtime }]])), { level: 6 });
  }
}
