"""Create fictional PDFs for parser regression checks, without personal data."""

from pathlib import Path

from reportlab.lib.colors import HexColor
from reportlab.lib.pagesizes import letter
from reportlab.pdfgen import canvas


ROOT = Path(__file__).resolve().parents[1] / "tests" / "fixtures"


def two_column():
    path = ROOT / "synthetic-two-column-resume.pdf"
    page = canvas.Canvas(str(path), pagesize=letter, pageCompression=0)
    page.setTitle("Synthetic two-column resume")
    page.setFillColor(HexColor("#17324d"))
    page.setFont("Helvetica-Bold", 20)
    page.drawString(48, 742, "Elena Cruz")
    page.setFont("Helvetica", 11)
    page.drawString(48, 721, "Data Analyst")
    page.drawString(48, 698, "Cebu City, Cebu")
    page.drawString(48, 681, "+63 917 111 2345")

    page.setFont("Helvetica-Bold", 12)
    page.drawString(48, 635, "SKILLS")
    page.setFont("Helvetica", 10)
    for index, line in enumerate(("SQL", "Python", "Tableau", "Data visualization", "Dashboard design")):
        page.drawString(48, 613 - index * 18, line)

    page.setFont("Helvetica-Bold", 12)
    page.drawString(260, 635, "EXPERIENCE")
    page.setFont("Helvetica-Bold", 10)
    page.drawString(260, 613, "Data Analyst")
    page.setFont("Helvetica", 10)
    page.drawString(260, 595, "Northstar Analytics | 2022 - 2026")
    page.drawString(260, 574, "Built Tableau dashboards using SQL and Python.")

    page.setFont("Helvetica-Bold", 12)
    page.drawString(260, 526, "EDUCATION")
    page.setFont("Helvetica", 10)
    page.drawString(260, 504, "Bachelor of Science in Statistics")
    page.drawString(260, 486, "Fictional State College | 2022")
    page.showPage()
    page.save()
    return path


def corrupt():
    # Starts like a PDF but has no cross-reference table or trailer.
    path = ROOT / "synthetic-corrupt-resume.pdf"
    path.write_bytes(b"%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\n%%EOF\n")
    return path


if __name__ == "__main__":
    ROOT.mkdir(parents=True, exist_ok=True)
    print(two_column())
    print(corrupt())
