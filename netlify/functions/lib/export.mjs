// Excel download of one diary, laid out like the paper form (QUA-CG-TMP-125) and built from config/diary.yaml.
import ExcelJS from "exceljs";
import { getForm, getSections } from "./config.mjs";

const XLSX = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
const GREY = { type: "pattern", pattern: "solid", fgColor: { argb: "FFE5E7EB" } };
const thin = { style: "thin", color: { argb: "FF6B7280" } };
const BOX = { top: thin, left: thin, bottom: thin, right: thin };
const fmtDay = (iso) => new Date(iso.slice(0, 10) + "T00:00:00Z")
  .toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
const COLS = 8; // the sheet is 8 columns wide (A–H)

const show = (col, v) => (v == null || v === "" ? null : col.unit && typeof v === "number" ? `${v} ${col.unit}` : v);

export async function exportDiary(d, userName) {
  const f = getForm(), data = d.data || {};
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet(d.date, { pageSetup: { orientation: "landscape", paperSize: 9, fitToPage: true, fitToWidth: 1, fitToHeight: 0 } });
  ws.columns = Array.from({ length: COLS }, () => ({ width: 18 }));

  // Title block
  const title = ws.addRow([(f.title || "Daily Diary").toUpperCase(), null, null, null, null, null, "Doc. No:", f.doc_no || ""]);
  ws.mergeCells(title.number, 1, title.number, 6);
  title.getCell(1).font = { bold: true, size: 16 };
  ws.addRow([`${userName} · ${fmtDay(d.date)}`, null, null, null, null, null, "Rev. No:", f.rev_no || ""]).getCell(1).font = { color: { argb: "FF4B5563" } };
  ws.addRow([d.status === "submitted" ? "Submitted" : "Draft (not yet submitted)", null, null, null, null, null, "Date:", f.rev_date || ""]);
  for (let r = 1; r <= 3; r++) ws.getRow(r).getCell(7).font = { bold: true };
  ws.addRow([]);

  const heading = (text) => {
    const row = ws.addRow([text.toUpperCase()]);
    row.getCell(1).font = { bold: true, size: 12, color: { argb: "FF047857" } };
  };
  // A table: header row + rows, spreading the columns across the 8 sheet columns by their width
  const table = (cols, rows, { numbered = false, totals = [] } = {}) => {
    const all = numbered ? [{ label: "#", width: 0.5 }, ...cols] : cols;
    const weights = all.map((c) => c.width || 2), sum = weights.reduce((a, b) => a + b, 0);
    const spans = weights.map((w) => Math.max(1, Math.round((w / sum) * COLS)));
    while (spans.reduce((a, b) => a + b, 0) > COLS) spans[spans.indexOf(Math.max(...spans))]--;
    while (spans.reduce((a, b) => a + b, 0) < COLS) spans[spans.indexOf(Math.max(...spans))]++;
    const put = (values, style) => {
      const row = ws.addRow([]);
      let c = 1;
      values.forEach((v, i) => {
        row.getCell(c).value = v;
        if (spans[i] > 1) ws.mergeCells(row.number, c, row.number, c + spans[i] - 1);
        for (let k = c; k < c + spans[i]; k++) { row.getCell(k).border = BOX; if (style) Object.assign(row.getCell(k), style); }
        row.getCell(c).alignment = { vertical: "top", wrapText: true };
        c += spans[i];
      });
      return row;
    };
    put(all.map((c) => c.label), { fill: GREY, font: { bold: true } });
    rows.forEach((r, i) => put([...(numbered ? [`${i + 1}.`] : []), ...cols.map((c) => r[c.key] ?? null)]));
    if (!rows.length) put(all.map((_, i) => (i === 0 ? "None recorded" : null)));
    if (totals.length && rows.length) {
      put([...(numbered ? [null] : []), ...cols.map((c, i) => (totals.includes(c.key)
        ? rows.reduce((n, r) => n + (typeof r[c.key] === "number" ? r[c.key] : 0), 0) : i === 0 ? "Total" : null))], { font: { bold: true } });
    }
  };

  for (const s of getSections()) {
    heading(s.title);
    if (s.type === "fields") {
      const pairs = s.fields.map((x) => [x.label, show(x, data[s.key]?.[x.key])]);
      if (s.fields.some((x) => x.type === "comment")) { // remarks: one wide wrapped box
        const text = pairs.map(([, v]) => v).filter(Boolean).join("\n") || "—";
        const row = ws.addRow([text]);
        ws.mergeCells(row.number, 1, row.number, COLS);
        row.getCell(1).alignment = { wrapText: true, vertical: "top" };
        row.height = Math.min(300, 16 * (String(text).split("\n").length + 1));
      } else { // label / value pairs, four per row
        for (let i = 0; i < pairs.length; i += 4) {
          const row = ws.addRow(pairs.slice(i, i + 4).flatMap(([k, v]) => [k, v ?? "—"]));
          for (let c = 1; c <= 8; c += 2) row.getCell(c).font = { bold: true, color: { argb: "FF4B5563" } };
        }
      }
    } else if (s.type === "table") {
      table(s.columns, data[s.key] || [], { numbered: !!s.numbered, totals: s.columns.filter((c) => c.total).map((c) => c.key) });
    } else if (s.type === "fixed_table") {
      table([{ key: "__label", label: s.title, width: 2 }, ...s.columns],
        s.rows.map((r) => ({ __label: r.label, ...(data[s.key]?.[r.key] || {}) })));
    }
    ws.addRow([]);
  }

  // Sign-off (the user's; client signatures are done outside the app)
  const note = ws.addRow(["The above is accepted as an accurate record of the events on site for this day:"]);
  ws.mergeCells(note.number, 1, note.number, COLS);
  note.getCell(1).font = { bold: true, color: { argb: "FFC00000" } };
  const sign = ws.addRow(["Construction Manager", d.submitted_at ? userName : "", null, "Date", d.submitted_at ? fmtDay(d.submitted_at) : ""]);
  [1, 4].forEach((c) => { sign.getCell(c).font = { bold: true }; });
  ws.mergeCells(sign.number, 2, sign.number, 3);
  [2, 3, 5].forEach((c) => { sign.getCell(c).border = { bottom: thin }; });

  const safe = (t) => String(t).replace(/[^A-Za-z0-9 _.-]+/g, "").trim() || "diary";
  return new Response(await wb.xlsx.writeBuffer(), {
    headers: { "Content-Type": XLSX, "Content-Disposition": `attachment; filename="Daily Diary - ${safe(userName)} - ${d.date}.xlsx"` },
  });
}
