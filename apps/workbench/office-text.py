"""Read only visible Office body text. Never extract files or open linked resources."""
import json
import re
import sys
from xml.etree import ElementTree
from zipfile import ZipFile

LIMIT = 4 * 1024 * 1024
WORD = (
    "{http://schemas.openxmlformats.org/wordprocessingml/2006/main}",
    "{http://purl.oclc.org/ooxml/wordprocessingml/main}",
)


def part_xml(archive, name, budget):
    part = archive.getinfo(name)
    if part.file_size > budget[0]:
        raise ValueError("large document")
    with archive.open(part) as stream:
        xml = stream.read(budget[0] + 1)
    budget[0] -= len(xml)
    if budget[0] < 0 or b"\x00" in xml or re.search(rb"<!\s*(?:DOCTYPE|ENTITY)", xml, re.I):
        raise ValueError("unsupported XML")
    return ElementTree.fromstring(xml.decode("utf-8-sig"))


def slides(path):
    # Slide filenames do not indicate presentation order after a reorder.
    with ZipFile(path) as archive:
        budget = [LIMIT]
        deck = part_xml(archive, "ppt/presentation.xml", budget)
        rels = part_xml(archive, "ppt/_rels/presentation.xml.rels", budget)
        targets = {link.get("Id"): link.get("Target", "") for link in rels
                   if link.get("Type", "").endswith("/slide") and link.get("TargetMode", "Internal") == "Internal"}
        pages = []
        seen = set()
        for slide in deck.findall("{*}sldIdLst/{*}sldId"):
            rid = next(value for key, value in slide.items() if key.endswith("}id"))
            target = targets[rid].removeprefix("/ppt/")
            if not re.fullmatch(r"slides/slide[0-9]+\.xml", target) or target in seen or len(pages) >= 300:
                raise ValueError("invalid slide")
            seen.add(target)
            page = part_xml(archive, "ppt/" + target, budget)
            if page.get("show") in ("0", "false", "off"):
                pages.append("")
                continue
            lines = []
            for para in page.findall("{*}cSld/{*}spTree//{*}p"):
                lines.append("".join(t.text or "" for t in para.iterfind(".//{*}t")))
            pages.append("\n".join(lines).strip())
        return pages


def body_text(path):
    with ZipFile(path) as archive:
        root = part_xml(archive, "word/document.xml", [LIMIT])
    word = next(ns for ns in WORD if root.tag == ns + "document")
    body = root.find(word + "body")
    tokens = {word + "tab": "\t", word + "br": "\n", word + "cr": "\n", word + "p": "\n"}
    parts = []
    for node in body.iter():
        if node.tag == word + "t":
            parts.append(node.text or "")
        elif node.tag in tokens:
            parts.append(tokens[node.tag])
    return "".join(parts).removeprefix("\n")


if __name__ == "__main__":
    result = (json.dumps(slides(sys.argv[1]), ensure_ascii=False)
              if sys.argv[2:] == ["pptx"] else body_text(sys.argv[1]))
    sys.stdout.buffer.write(result.encode("utf-8"))
