import { strToU8, zipSync } from "fflate";
import type { InstagramRecord } from "./instagram-data.ts";
import { exportColumns as columns, exportValues, taggedPositionUrl, type TaggedExportSource } from "./export-data.ts";

const XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
const MAIN = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";
const PACKAGE_RELS = "http://schemas.openxmlformats.org/package/2006/relationships";
const DOCUMENT_RELS = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";

function escapeXml(value: string) {
  return value.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g, "")
    .replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");
}

function textCell(ref: string, value: string, style?: number) {
  return `<c r="${ref}" t="inlineStr"${style === undefined ? "" : ` s="${style}"`}><is><t xml:space="preserve">${escapeXml(value)}</t></is></c>`;
}

function numberCell(ref: string, value: number, style?: number) {
  return `<c r="${ref}"${style === undefined ? "" : ` s="${style}"`}><v>${value}</v></c>`;
}

function excelDate(value: string | null) {
  if (!value) return null;
  return Date.parse(value.length === 10 ? value : `${value.replace(/\s+/, "T")}Z`) / 86_400_000 + 25_569;
}

function relationship(id: string, type: string, target: string, external = false) {
  return `<Relationship Id="${id}" Type="${DOCUMENT_RELS}/${type}" Target="${escapeXml(target)}"${external ? ' TargetMode="External"' : ""}/>`;
}

function relationships(items: string[]) {
  return `${XML}<Relationships xmlns="${PACKAGE_RELS}">${items.join("")}</Relationships>`;
}

export function buildExcel(records: InstagramRecord[], taggedSource?: TaggedExportSource) {
  const links: string[] = [];
  const linkRels: string[] = [];
  const header = columns.map(([label], index) => textCell(`${String.fromCharCode(65 + index)}1`, label, 1)).join("");
  const rows = records.map((row, index) => {
    const rowNumber = index + 2;
    const values = exportValues(row, excelDate);
    const linkTargets: Record<number, string | null> = { 2: row.profileUrl, 3: row.url, 12: taggedPositionUrl(row, taggedSource) };
    const cells = values.map((value, column) => {
      const ref = `${String.fromCharCode(65 + column)}${rowNumber}`;
      if (value === null) return "";
      const target = linkTargets[column];
      if (target) {
        const id = `rId${links.length + 1}`;
        links.push(`<hyperlink ref="${ref}" r:id="${id}"/>`);
        linkRels.push(relationship(id, "hyperlink", target, true));
        return typeof value === "number" ? numberCell(ref, value, 3) : textCell(ref, value, 3);
      }
      if (typeof value === "number") {
        const style = column === 5 ? (row.postedAt?.length === 10 ? 4 : 2) : undefined;
        return numberCell(ref, value, style);
      }
      return textCell(ref, value);
    });
    return `<row r="${rowNumber}">${cells.join("")}</row>`;
  });

  const sheet = `${XML}<worksheet xmlns="${MAIN}" xmlns:r="${DOCUMENT_RELS}">
    <sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>
    <cols>${columns.map(([, width], index) => `<col min="${index + 1}" max="${index + 1}" width="${width}" customWidth="1"/>`).join("")}</cols>
    <sheetData><row r="1">${header}</row>${rows.join("")}</sheetData>
    <autoFilter ref="A1:N${records.length + 1}"/>${links.length ? `<hyperlinks>${links.join("")}</hyperlinks>` : ""}
    </worksheet>`;

  const parts: Record<string, string> = {
    "[Content_Types].xml": `${XML}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
      <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
      <Default Extension="xml" ContentType="application/xml"/>
      <Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
      <Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>
      <Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
      </Types>`,
    "_rels/.rels": relationships([relationship("rId1", "officeDocument", "xl/workbook.xml")]),
    "xl/workbook.xml": `${XML}<workbook xmlns="${MAIN}" xmlns:r="${DOCUMENT_RELS}"><bookViews><workbookView/></bookViews><sheets><sheet name="Instagram Tagged" sheetId="1" r:id="rId1"/></sheets></workbook>`,
    "xl/_rels/workbook.xml.rels": relationships([
      relationship("rId1", "worksheet", "worksheets/sheet1.xml"),
      relationship("rId2", "styles", "styles.xml"),
    ]),
    "xl/styles.xml": `${XML}<styleSheet xmlns="${MAIN}">
      <numFmts count="1"><numFmt numFmtId="164" formatCode="dd/mm/yyyy hh:mm"/></numFmts>
      <fonts count="3"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font><font><u/><color rgb="FF5635C4"/><sz val="11"/><name val="Calibri"/></font></fonts>
      <fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills>
      <borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>
      <cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
      <cellXfs count="5"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/><xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/><xf numFmtId="0" fontId="2" fillId="0" borderId="0" xfId="0" applyFont="1"/><xf numFmtId="14" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/></cellXfs>
      <cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>
      </styleSheet>`,
    "xl/worksheets/sheet1.xml": sheet,
  };
  if (linkRels.length) parts["xl/worksheets/_rels/sheet1.xml.rels"] = relationships(linkRels);
  return zipSync(Object.fromEntries(Object.entries(parts).map(([path, contents]) => [path, strToU8(contents)])));
}
