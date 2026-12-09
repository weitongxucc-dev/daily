import posixpath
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


def workbook_lines(book):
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
                        cells.append(f"{address}={value[:1000]}")
            if cells:
                yield f"[{title}] " + "\t".join(cells)
    if len(sheets) > 20:
        yield "[工作表超过 20 张，输出已截取]"


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    remaining = PRINT_LIMIT
    with ZipFile(sys.argv[1]) as book:
        for line in workbook_lines(book):
            if len(line) + 1 > remaining:
                print("[台账文本已截取，请查阅原始单元格]")
                break
            print(line)
            remaining -= len(line) + 1
