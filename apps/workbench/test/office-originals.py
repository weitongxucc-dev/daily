"""Generate synthetic office originals for the optional Windows desktop smoke test.
Run with python-docx, python-pptx and openpyxl in a separate test environment.
"""
from pathlib import Path
from sys import argv
from docx import Document
from pptx import Presentation
from openpyxl import Workbook

folder = Path(argv[1])
folder.mkdir(exist_ok=True, parents=True)
doc = Document()
doc.add_heading("校园科技周 · 筹备备忘", level=1)
doc.add_paragraph("今年的小组代号为银杏灯塔。通知落款请用小组代号。")
doc.save(folder / "备忘.docx")

deck = Presentation()
for title, text in [("场地安排", "社团活动"), ("最终会场", "青竹楼405室")]:
    slide = deck.slides.add_slide(deck.slide_layouts[1])
    slide.shapes.title.text = title
    slide.placeholders[1].text = text
    slide.notes_slide.notes_text_frame.text = "备注不参与正文提取"
deck.save(folder / "说明.pptx")

book = Workbook()
sheet = book.active
sheet.title = "场次"
sheet.append(["日期", "最终名额"])
sheet.append(["周三", 137])
book.save(folder / "安排.xlsx")
