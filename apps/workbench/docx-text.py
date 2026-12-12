"""Read only Word body text. Never unpack the archive or resolve relationships."""
import re
import sys
from xml.etree import ElementTree
from zipfile import ZipFile

LIMIT = 4 * 1024 * 1024
WORD = (
    "{http://schemas.openxmlformats.org/wordprocessingml/2006/main}",
    "{http://purl.oclc.org/ooxml/wordprocessingml/main}",
)


def body_text(path):
    with ZipFile(path) as archive:
        part = archive.getinfo("word/document.xml")
        if part.file_size > LIMIT:
            raise ValueError("large document")
        with archive.open(part) as stream:
            xml = stream.read(LIMIT + 1)
    if len(xml) > LIMIT or b"\x00" in xml or re.search(rb"<!\s*(?:DOCTYPE|ENTITY)", xml, re.I):
        raise ValueError("unsupported XML")
    root = ElementTree.fromstring(xml.decode("utf-8-sig"))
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
    sys.stdout.buffer.write(body_text(sys.argv[1]).encode("utf-8"))
