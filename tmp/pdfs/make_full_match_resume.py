"""Create a fictional PDF test resume using the standard library."""

from pathlib import Path
import sys
import zlib

root = Path(__file__).resolve().parents[2]
uppercase = "--uppercase" in sys.argv
target = root / "output" / "pdf" / ("full-match-test-resume-uppercase.pdf" if uppercase else "full-match-test-resume.pdf")
target.parent.mkdir(parents=True, exist_ok=True)


def literal(value):
    return value.replace("\\", "\\\\").replace("(", "\\(").replace(")", "\\)")


ops = []


def text(x, y, size, value, bold=False, color=(0.09, 0.14, 0.24)):
    if uppercase:
        value = value.upper()
        size *= 0.92
    ops.append("%.3f %.3f %.3f rg" % color)
    ops.append(f"BT /{'F2' if bold else 'F1'} {size} Tf 1 0 0 1 {x} {y} Tm ({literal(value)}) Tj ET")


def rule(y):
    ops.append(f"0.80 0.86 0.90 RG 0.7 w 48 {y} m 547 {y} l S")


text(48, 785, 26, "Maya Torres", True)
text(48, 764, 12, "Customer Support Specialist - Full Match Test", color=(0.19, 0.34, 0.48))
rule(749)
text(48, 732, 10, "Quezon City, Metro Manila  |  +63 917 000 5678  |  maya.torres@example.com")
rule(719)

text(48, 688, 11, "PROFESSIONAL SUMMARY", True, (0.07, 0.35, 0.53))
text(48, 670, 10, "Customer support specialist experienced in Zendesk ticket management, email support,")
text(48, 655, 10, "live chat, knowledge base writing, service targets, and product issue escalation.")

text(48, 620, 11, "WORK EXPERIENCE", True, (0.07, 0.35, 0.53))
rule(613)
text(48, 595, 11, "Customer Support Specialist - Full Match Test", True)
text(48, 580, 10, "Example Support Lab  |  2023 - 2026", color=(0.30, 0.40, 0.50))
text(58, 558, 10, "- Resolve customer tickets with Zendesk and record each solution in a knowledge base.")
text(58, 540, 10, "- Answer customer questions by email and live chat with clear, polite responses.")
text(58, 522, 10, "- Track response-time targets and escalate complex product issues to the support lead.")

text(48, 480, 11, "TECHNICAL AND SERVICE SKILLS", True, (0.07, 0.35, 0.53))
rule(473)
text(48, 455, 10, "Zendesk  |  Customer support  |  Live chat  |  Email support")
text(48, 439, 10, "Ticket management  |  Knowledge base  |  Service targets  |  Issue escalation")

rule(72)
text(48, 56, 9, "Fictional controlled test resume for ResuMatch scoring verification.", color=(0.43, 0.49, 0.57))

content = zlib.compress("\n".join(ops).encode("ascii"))
objects = [
    b"<< /Type /Catalog /Pages 2 0 R >>",
    b"<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    b"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R /F2 5 0 R >> >> /Contents 6 0 R >>",
    b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>",
    b"<< /Length " + str(len(content)).encode("ascii") + b" /Filter /FlateDecode >>\nstream\n" + content + b"\nendstream",
]
with target.open("wb") as pdf:
    pdf.write(b"%PDF-1.4\n%\xe2\xe3\xcf\xd3\n")
    offsets = [0]
    for number, obj in enumerate(objects, 1):
        offsets.append(pdf.tell())
        pdf.write(f"{number} 0 obj\n".encode("ascii"))
        pdf.write(obj + b"\nendobj\n")
    xref = pdf.tell()
    pdf.write(f"xref\n0 {len(objects)+1}\n".encode("ascii"))
    pdf.write(b"0000000000 65535 f \n")
    for offset in offsets[1:]:
        pdf.write(f"{offset:010} 00000 n \n".encode("ascii"))
    pdf.write(f"trailer\n<< /Size {len(objects)+1} /Root 1 0 R >>\nstartxref\n{xref}\n%%EOF\n".encode("ascii"))

print(target)
