#!/usr/bin/env python3
"""
Zero-dependency Office document text extractor (.docx / .pptx / .xlsx).
Extracts paragraphs, tables, slide text/notes, and spreadsheet cells (with real sheet
names and column alignment) to UTF-8 text so new AI agent sessions can read Office
content directly via read_file.
"""
import argparse
import os
import re
import sys
import zipfile
import xml.etree.ElementTree as ET


def extract_docx(path: str) -> str:
    ns = {"w": "http://schemas.openxmlformats.org/wordprocessingml/2006/main"}
    parts = []
    with zipfile.ZipFile(path, "r") as z:
        if "word/document.xml" not in z.namelist():
            return ""
        root = ET.fromstring(z.read("word/document.xml"))
        body = root.find("w:body", ns)
        if body is None:
            return ""
        for child in body:
            tag = child.tag.split("}")[-1]
            if tag == "p":
                texts = [t.text for t in child.findall(".//w:t", ns) if t.text]
                line = "".join(texts).strip()
                if line:
                    parts.append(line)
            elif tag == "tbl":
                rows_out = []
                for tr in child.findall("./w:tr", ns):
                    cells = []
                    for tc in tr.findall("./w:tc", ns):
                        c_txt = "".join(
                            t.text for t in tc.findall(".//w:t", ns) if t.text
                        ).strip()
                        c_txt = " ".join(c_txt.split())
                        cells.append(c_txt)
                    if any(cells):
                        rows_out.append("| " + " | ".join(cells) + " |")
                if rows_out:
                    parts.append("\n".join(rows_out))
    return "\n\n".join(parts)


def extract_pptx(path: str) -> str:
    ns_a = "{http://schemas.openxmlformats.org/drawingml/2006/main}"
    slides_out = []
    with zipfile.ZipFile(path, "r") as z:
        names = z.namelist()
        slide_files = sorted(
            [n for n in names if n.startswith("ppt/slides/slide") and n.endswith(".xml")],
            key=lambda s: int("".join(ch for ch in os.path.basename(s) if ch.isdigit()) or 0),
        )
        for idx, sf in enumerate(slide_files, 1):
            root = ET.fromstring(z.read(sf))
            texts = [el.text.strip() for el in root.iter(f"{ns_a}t") if el.text and el.text.strip()]
            block = [f"--- Slide {idx} ---"]
            if texts:
                block.append("\n".join(texts))
            note_file = f"ppt/notesSlides/notesSlide{idx}.xml"
            if note_file in names:
                nroot = ET.fromstring(z.read(note_file))
                ntexts = [
                    el.text.strip()
                    for el in nroot.iter(f"{ns_a}t")
                    if el.text and el.text.strip()
                ]
                if ntexts:
                    block.append("[Notes] " + " ".join(ntexts))
            slides_out.append("\n".join(block))
    return "\n\n".join(slides_out)


def _col_ref_to_index(cell_ref: str) -> int:
    m = re.match(r"^([A-Za-z]+)", cell_ref or "")
    if not m:
        return -1
    idx = 0
    for ch in m.group(1).upper():
        idx = idx * 26 + (ord(ch) - ord("A") + 1)
    return idx - 1


def _load_xlsx_sheet_map(z: zipfile.ZipFile) -> list:
    """Return ordered list of (sheet_name, zip_member_path) from workbook.xml + rels."""
    names = set(z.namelist())
    if "xl/workbook.xml" not in names:
        return []

    rel_map = {}
    rels_path = "xl/_rels/workbook.xml.rels"
    if rels_path in names:
        rroot = ET.fromstring(z.read(rels_path))
        for rel in rroot:
            rid = rel.attrib.get("Id", "")
            target = rel.attrib.get("Target", "")
            if rid and target:
                norm = target.lstrip("/")
                if not norm.startswith("xl/"):
                    norm = "xl/" + norm
                rel_map[rid] = norm

    ns_s = "{http://schemas.openxmlformats.org/spreadsheetml/2006/main}"
    ns_r = "{http://schemas.openxmlformats.org/officeDocument/2006/relationships}"
    wroot = ET.fromstring(z.read("xl/workbook.xml"))
    sheets = []
    for sh in wroot.iter(f"{ns_s}sheet"):
        title = sh.attrib.get("name", "").strip()
        rid = sh.attrib.get(f"{ns_r}id", "")
        target = rel_map.get(rid, "")
        if target and target in names:
            sheets.append((title or os.path.basename(target), target))
    return sheets


def extract_xlsx(path: str, max_rows: int = 200) -> str:
    ns_s = "{http://schemas.openxmlformats.org/spreadsheetml/2006/main}"
    out = []
    with zipfile.ZipFile(path, "r") as z:
        names = z.namelist()
        shared = []
        if "xl/sharedStrings.xml" in names:
            sroot = ET.fromstring(z.read("xl/sharedStrings.xml"))
            for si in sroot.findall(f"{ns_s}si"):
                shared.append("".join(t.text for t in si.iter(f"{ns_s}t") if t.text))

        sheet_entries = _load_xlsx_sheet_map(z)
        if not sheet_entries:
            sheet_files = sorted(
                [n for n in names if n.startswith("xl/worksheets/sheet") and n.endswith(".xml")],
                key=lambda s: int("".join(ch for ch in os.path.basename(s) if ch.isdigit()) or 0),
            )
            sheet_entries = [(f"Sheet {i}", sf) for i, sf in enumerate(sheet_files, 1)]

        for sheet_name, sf in sheet_entries:
            root = ET.fromstring(z.read(sf))
            rows = []
            for row in root.iter(f"{ns_s}row"):
                cells_by_col = {}
                max_col = -1
                seq_col = 0
                for c in row.findall(f"{ns_s}c"):
                    col_idx = _col_ref_to_index(c.attrib.get("r", ""))
                    if col_idx < 0:
                        col_idx = seq_col
                    seq_col = col_idx + 1

                    t = c.attrib.get("t", "")
                    v = c.find(f"{ns_s}v")
                    is_el = c.find(f"{ns_s}is")
                    val = ""
                    if t == "s" and v is not None and v.text and v.text.isdigit():
                        si_idx = int(v.text)
                        val = shared[si_idx] if si_idx < len(shared) else ""
                    elif t == "inlineStr" and is_el is not None:
                        val = "".join(x.text for x in is_el.iter(f"{ns_s}t") if x.text)
                    elif t == "b" and v is not None and v.text:
                        val = "TRUE" if v.text == "1" else "FALSE"
                    elif v is not None and v.text:
                        val = v.text
                    cleaned = val.strip()
                    if cleaned:
                        cells_by_col[col_idx] = cleaned
                        if col_idx > max_col:
                            max_col = col_idx

                if max_col >= 0:
                    aligned = [cells_by_col.get(i, "") for i in range(max_col + 1)]
                    rows.append(" | ".join(aligned))
                if len(rows) >= max_rows:
                    rows.append(
                        f"... (truncated at {max_rows} rows; read original xlsx for full data)"
                    )
                    break
            if rows:
                out.append(f"--- {sheet_name} ---\n" + "\n".join(rows))
    return "\n\n".join(out)


def main():
    parser = argparse.ArgumentParser(description="Zero-dependency Office text extractor.")
    parser.add_argument("src", help="Source .docx / .pptx / .xlsx file")
    parser.add_argument("dst", help="Destination UTF-8 .txt file")
    parser.add_argument("--max-rows", type=int, default=200, help="Max rows per xlsx sheet")
    args = parser.parse_args()

    ext = os.path.splitext(args.src)[1].lower()
    try:
        if ext == ".docx":
            text = extract_docx(args.src)
        elif ext == ".pptx":
            text = extract_pptx(args.src)
        elif ext == ".xlsx":
            text = extract_xlsx(args.src, max_rows=args.max_rows)
        else:
            sys.exit(0)
        with open(args.dst, "w", encoding="utf-8") as f:
            f.write(text)
        print(f"OK:{len(text)}")
    except Exception as e:
        sys.stderr.write(f"ERR:{e}\n")
        sys.exit(1)


if __name__ == "__main__":
    main()
