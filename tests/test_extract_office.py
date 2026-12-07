import os
import subprocess
import sys
import tempfile
import unittest
import zipfile


SCRIPT = os.path.abspath(
    os.path.join(os.path.dirname(__file__), "..", "scripts", "extract_office.py")
)


class TestExtractOffice(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()

    def tearDown(self):
        self.tmp.cleanup()

    def _run(self, src, dst):
        return subprocess.run(
            [sys.executable, SCRIPT, src, dst],
            capture_output=True,
            text=True,
            check=True,
        )

    def test_docx(self):
        src = os.path.join(self.tmp.name, "sample.docx")
        dst = os.path.join(self.tmp.name, "sample.txt")
        doc_xml = (
            '<?xml version="1.0" encoding="UTF-8"?>'
            '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">'
            "<w:body>"
            "<w:p><w:r><w:t>Hello Context Saver 中文测试</w:t></w:r></w:p>"
            "<w:tbl><w:tr>"
            "<w:tc><w:p><w:r><w:t>ColA</w:t></w:r></w:p></w:tc>"
            "<w:tc><w:p><w:r><w:t>ColB</w:t></w:r></w:p></w:tc>"
            "</w:tr></w:tbl>"
            "</w:body></w:document>"
        )
        with zipfile.ZipFile(src, "w") as z:
            z.writestr("word/document.xml", doc_xml)

        res = self._run(src, dst)
        self.assertTrue(res.stdout.startswith("OK:"))
        with open(dst, "r", encoding="utf-8") as f:
            content = f.read()
        self.assertIn("Hello Context Saver 中文测试", content)
        self.assertIn("| ColA | ColB |", content)

    def test_pptx(self):
        src = os.path.join(self.tmp.name, "deck.pptx")
        dst = os.path.join(self.tmp.name, "deck.txt")
        slide_xml = (
            '<?xml version="1.0" encoding="UTF-8"?>'
            '<p:sld xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" '
            'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">'
            "<p:cSld><p:spTree><p:sp><p:txBody><a:p><a:r><a:t>Architecture Slide</a:t></a:r></a:p></p:txBody></p:sp></p:spTree></p:cSld>"
            "</p:sld>"
        )
        notes_xml = (
            '<?xml version="1.0" encoding="UTF-8"?>'
            '<p:notes xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" '
            'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">'
            "<p:cSld><p:spTree><p:sp><p:txBody><a:p><a:r><a:t>Speaker note here</a:t></a:r></a:p></p:txBody></p:sp></p:spTree></p:cSld>"
            "</p:notes>"
        )
        with zipfile.ZipFile(src, "w") as z:
            z.writestr("ppt/slides/slide1.xml", slide_xml)
            z.writestr("ppt/notesSlides/notesSlide1.xml", notes_xml)

        self._run(src, dst)
        with open(dst, "r", encoding="utf-8") as f:
            content = f.read()
        self.assertIn("--- Slide 1 ---", content)
        self.assertIn("Architecture Slide", content)
        self.assertIn("[Notes] Speaker note here", content)

    def test_xlsx_sheet_name_and_sparse_columns(self):
        src = os.path.join(self.tmp.name, "budget.xlsx")
        dst = os.path.join(self.tmp.name, "budget.txt")
        workbook_xml = (
            '<?xml version="1.0" encoding="UTF-8"?>'
            '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" '
            'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">'
            '<sheets><sheet name="Q4_Budget" sheetId="1" r:id="rId1"/></sheets>'
            "</workbook>"
        )
        rels_xml = (
            '<?xml version="1.0" encoding="UTF-8"?>'
            '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
            '<Relationship Id="rId1" Target="worksheets/sheet1.xml"/>'
            "</Relationships>"
        )
        shared_xml = (
            '<?xml version="1.0" encoding="UTF-8"?>'
            '<sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">'
            "<si><t>Item</t></si><si><t>Total</t></si>"
            "</sst>"
        )
        sheet_xml = (
            '<?xml version="1.0" encoding="UTF-8"?>'
            '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">'
            "<sheetData>"
            '<row r="1"><c r="A1" t="s"><v>0</v></c><c r="C1" t="s"><v>1</v></c></row>'
            '<row r="2"><c r="A2" t="inlineStr"><is><t>GPU</t></is></c><c r="C2"><v>4200</v></c></row>'
            "</sheetData></worksheet>"
        )
        with zipfile.ZipFile(src, "w") as z:
            z.writestr("xl/workbook.xml", workbook_xml)
            z.writestr("xl/_rels/workbook.xml.rels", rels_xml)
            z.writestr("xl/sharedStrings.xml", shared_xml)
            z.writestr("xl/worksheets/sheet1.xml", sheet_xml)

        self._run(src, dst)
        with open(dst, "r", encoding="utf-8") as f:
            content = f.read()
        self.assertIn("--- Q4_Budget ---", content)
        self.assertIn("Item |  | Total", content)
        self.assertIn("GPU |  | 4200", content)


if __name__ == "__main__":
    unittest.main()
