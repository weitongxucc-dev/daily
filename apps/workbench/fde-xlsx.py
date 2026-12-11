import posixpath
import json
import re
import sys
from zipfile import ZipFile
from xml.etree import ElementTree

SHEET = "{http://schemas.openxmlformats.org/spreadsheetml/2006/main}"
REL_ATTR = "{http://schemas.openxmlformats.org/officeDocument/2006/relationships}id"
REL = "{http://schemas.openxmlformats.org/package/2006/relationships}"
XML_LIMIT = 2_000_000
PRINT_LIMIT = 60_000


def read_xml(book, name):
    entry = book.getinfo(name)
    if entry.file_size > XML_LIMIT:
        raise ValueError("worksheet exceeds XML limit")
    data = book.read(entry)
    if b"<\x00" in data or b"\x00<" in data or re.search(rb"<!\s*(?:DOCTYPE|ENTITY)", data, re.I):
        raise ValueError("unsupported XML declaration")
    return ElementTree.fromstring(data)


def cell_text(cell, shared):
    cell_type = cell.get("t")
    if cell_type == "inlineStr":
        return "".join(text.text or "" for text in cell.iter(SHEET + "t"))
    value = cell.findtext(SHEET + "v", default="")
    if cell_type == "s":
        return shared[int(value)] if value.isdecimal() else ""
    if not value and cell.find(SHEET + "f") is not None:
        return "[公式无缓存值]"
    return value


def workbook_rows(book):
    mapping = {}
    for relation in read_xml(book, "xl/_rels/workbook.xml.rels").iter(REL + "Relationship"):
        if relation.get("TargetMode") == "External" or not relation.get("Type", "").endswith("/worksheet"):
            continue
        target = relation.get("Target", "")
        path = posixpath.normpath(target.lstrip("/") if target.startswith("/") else "xl/" + target)
        if path.startswith("xl/worksheets/") and path.endswith(".xml"):
            mapping[relation.get("Id")] = path
    shared = []
    if "xl/sharedStrings.xml" in book.namelist():
        shared = [
            "".join(text.text or "" for text in item.iter(SHEET + "t"))
            for item in read_xml(book, "xl/sharedStrings.xml").iter(SHEET + "si")
        ]
    sheets = list(read_xml(book, "xl/workbook.xml").iter(SHEET + "sheet"))
    for sheet in sheets[:20]:
        path = mapping.get(sheet.get(REL_ATTR))
        if not path:
            continue
        title = sheet.get("name", "")
        for row in read_xml(book, path).iter(SHEET + "row"):
            cells = []
            for cell in row.findall(SHEET + "c"):
                address = cell.get("r", "")
                if re.fullmatch(r"[A-Z]{1,3}[1-9][0-9]{0,6}", address):
                    value = cell_text(cell, shared)
                    if value:
                        cells.append((address, value))
            if cells:
                yield title, cells


def indexed_cells(book):
    budget = PRINT_LIMIT
    cells = []
    for sheet, row in workbook_rows(book):
        for address, value in row:
            budget -= len(sheet) + len(address) + len(value) + 8
            if budget < 0:
                return cells, True
            cells.append({"sheet": sheet, "cell": address, "quote": value})
    return cells, False


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    remaining = PRINT_LIMIT
    with ZipFile(sys.argv[1]) as book:
        extra_sheets = len(list(read_xml(book, "xl/workbook.xml").iter(SHEET + "sheet"))) > 20
        if sys.argv[2:] == ["--cells"]:
            cells, truncated = indexed_cells(book)
            print(json.dumps({"entries": cells, "truncated": truncated or extra_sheets}, ensure_ascii=False))
            sys.exit()
        for title, cells in workbook_rows(book):
            line = f"[{title}] " + "\t".join(f"{address}={value[:1000]}" for address, value in cells)
            if len(line) + 1 > remaining:
                print("[台账文本已截取，请查阅原始单元格]")
                break
            print(line)
            remaining -= len(line) + 1
        if extra_sheets:
            print("[工作表超过 20 张，输出已截取]")
