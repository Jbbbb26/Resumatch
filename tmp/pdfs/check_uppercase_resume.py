from pathlib import Path
import re
import zlib

base = Path("output/pdf")


def text_segments(name):
    pdf = (base / name).read_bytes()
    stream = re.search(rb"stream\n(.*?)\nendstream", pdf, re.S).group(1)
    return re.findall(rb"\((.*?)\) Tj", zlib.decompress(stream), re.S)


original = text_segments("full-match-test-resume.pdf")
uppercase = text_segments("full-match-test-resume-uppercase.pdf")
assert len(original) == len(uppercase)
assert all(before.upper() == after for before, after in zip(original, uppercase))
print(f"All {len(original)} visible text segments match the original after uppercase conversion.")
