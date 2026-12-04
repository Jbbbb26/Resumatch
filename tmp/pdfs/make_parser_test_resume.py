"""Build a small text-based PDF fixture without external dependencies."""

from pathlib import Path
import zlib


ROOT = Path(__file__).resolve().parents[2]
TARGET = ROOT / "output" / "pdf" / "parser-test-resume.pdf"
TARGET.parent.mkdir(parents=True, exist_ok=True)


def literal(value):
    return value.replace("\\", "\\\\").replace("(", "\\(").replace(")", "\\)")


ops = []


def color(rgb):
    ops.append("%.3f %.3f %.3f rg" % rgb)


def text(x, y, size, value, bold=False, rgb=(0.09, 0.14, 0.24)):
    color(rgb)
    font = "F2" if bold else "F1"
    ops.append(f"BT /{font} {size} Tf 1 0 0 1 {x} {y} Tm ({literal(value)}) Tj ET")


def rule(y):
    ops.append("0.80 0.86 0.90 RG 0.7 w 48 %s m 547 %s l S" % (y, y))


text(48, 785, 26, "Alex Rivera", True)
text(48, 764, 12, "Junior Full Stack Developer", rgb=(0.19, 0.34, 0.48))
rule(749)
text(48, 732, 10, "Quezon City, Metro Manila  |  +63 917 000 1234  |  alex.rivera@example.com")
rule(719)

text(48, 690, 11, "PROFESSIONAL SUMMARY", True, (0.07, 0.35, 0.53))
text(48, 672, 10, "Software developer with two years of experience building React interfaces and Node.js")
text(48, 658, 10, "services. Comfortable with REST APIs, PostgreSQL, automated tests, and Git workflows.")

text(48, 627, 11, "WORK EXPERIENCE", True, (0.07, 0.35, 0.53))
rule(620)
text(48, 602, 11, "Junior Software Developer", True)
text(48, 587, 10, "Northstar Digital Solutions  |  2024 - 2026", rgb=(0.30, 0.40, 0.50))
text(58, 568, 10, "- Built accessible React screens for an applicant tracking product used by hiring teams.")
text(58, 553, 10, "- Developed Node.js REST APIs and PostgreSQL queries for search and profiles.")
text(58, 538, 10, "- Added Jest tests and reviewed pull requests through Git.")

text(48, 507, 11, "Web Development Intern", True)
text(48, 492, 10, "Cedar Labs  |  2023 - 2023", rgb=(0.30, 0.40, 0.50))
text(58, 473, 10, "- Implemented responsive HTML, CSS, and JavaScript components.")
text(58, 458, 10, "- Documented API behavior and fixed interface bugs with the engineering team.")

text(48, 427, 11, "EDUCATION", True, (0.07, 0.35, 0.53))
rule(420)
text(48, 402, 11, "Bachelor of Science in Computer Science", True)
text(48, 387, 10, "Metro Manila Technical College  |  2020 - 2024", rgb=(0.30, 0.40, 0.50))

text(48, 356, 11, "TECHNICAL SKILLS", True, (0.07, 0.35, 0.53))
rule(349)
text(48, 331, 10, "JavaScript  |  React  |  Node.js  |  PostgreSQL  |  REST APIs")
text(48, 316, 10, "Git  |  Jest  |  HTML  |  CSS")

rule(72)
text(48, 56, 9, "Fictional test resume for ResuMatch parser verification.", rgb=(0.43, 0.49, 0.57))

content = "\n".join(ops).encode("ascii")
compressed = zlib.compress(content)
objects = [
    b"<< /Type /Catalog /Pages 2 0 R >>",
    b"<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    b"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R /F2 5 0 R >> >> /Contents 6 0 R >>",
    b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>",
    b"<< /Length " + str(len(compressed)).encode("ascii") + b" /Filter /FlateDecode >>\nstream\n" + compressed + b"\nendstream",
]

with TARGET.open("wb") as pdf:
    pdf.write(b"%PDF-1.4\n%\xe2\xe3\xcf\xd3\n")
    offsets = [0]
    for number, obj in enumerate(objects, 1):
        offsets.append(pdf.tell())
        pdf.write(f"{number} 0 obj\n".encode("ascii"))
        pdf.write(obj)
        pdf.write(b"\nendobj\n")
    xref = pdf.tell()
    pdf.write(f"xref\n0 {len(objects)+1}\n".encode("ascii"))
    pdf.write(b"0000000000 65535 f \n")
    for offset in offsets[1:]:
        pdf.write(f"{offset:010} 00000 n \n".encode("ascii"))
    pdf.write(f"trailer\n<< /Size {len(objects)+1} /Root 1 0 R >>\nstartxref\n{xref}\n%%EOF\n".encode("ascii"))

print(TARGET)
