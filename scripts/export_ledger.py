#!/usr/bin/env python3
"""Turn a CSV application ledger into the public Pages data files.

Reads a ledger whose columns are matched by header name and writes:

- data/applications.json
- data/summary.json

Every column other than the public fields is ignored. Notes and text fields
are scrubbed of emails, phone numbers, street addresses, pay, visa or
immigration details, and recruiter mentions. Do not commit the raw CSV.
"""

import csv
import json
import re
import sys
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
DATA_DIR = ROOT / "data"

HEADER_MAP = {
    "job_id": "id",
    "company": "company",
    "role": "role",
    "track": "track",
    "ats": "source",
    "source": "source",
    "link": "job_url",
    "status": "status",
    "submitted_at": "applied_at",
    "last_update": "last_update",
    "notes": "notes_public",
}

STATUSES = {
    "reserved": "Reserved",
    "queued": "Queued",
    "queue": "Queued",
    "resume ready": "Resume ready",
    "resumeready": "Resume ready",
    "in progress": "In progress",
    "inprogress": "In progress",
    "submitted": "Submitted",
    "applied": "Submitted",
    "blocked": "Blocked",
    "skipped": "Skipped",
    "skip": "Skipped",
    "rejected": "Rejected",
    "rejection": "Rejected",
    "declined": "Rejected",
    "interview": "Interview",
    "assessment": "Assessment",
    "online assessment": "Assessment",
    "offer": "Offer",
}

SOURCES = ("greenhouse", "lever", "ashby", "dice", "workday", "linkedin")

EMAIL = re.compile(r"[A-Za-z0-9._%+\-]+@[A-Za-z0-9.\-]+\.[A-Za-z]{2,}")
PHONE = re.compile(r"(?:\+?\d{1,3}[\s.\-]?)?(?:\(?\d{3}\)?[\s.\-])\d{3}[\s.\-]\d{4}")
MONEY = re.compile(
    r"(?i)(?:\$\s?\d[\d,]*(?:\.\d+)?|\b\d+(?:\.\d+)?\s?k\b|\b\d{2,3}\s?(?:usd|lpa)\b|\b(?:salary|compensation|pay\s*range)\b)"
)
VISA = re.compile(
    r"(?i)\b(?:visa|h-?1b|opt|cpt|immigration|green\s*card|work\s*authorization|sponsorship|i-?140|ead)\b"
)
RECRUITER = re.compile(r"(?i)\brecruiter\b[^.\n]*")
ADDRESS = re.compile(
    r"\b\d{1,6}\s+(?:[A-Za-z0-9.'\-]+\s+){1,6}(?:Street|St|Avenue|Ave|Road|Rd|Boulevard|Blvd|Drive|Dr|Lane|Ln|Way|Court|Ct)\b\.?",
    re.I,
)


def norm_header(name):
    return re.sub(r"[\s\-]+", "_", name.strip().lstrip("\ufeff").lower())


def column_index(headers):
    found = {}
    for i, raw in enumerate(headers):
        name = norm_header(raw)
        key = HEADER_MAP.get(name)
        if not key:
            continue
        if key == "source":
            found["source" if name == "source" else "ats"] = i
            continue
        found[key] = i
    return found


def scrub(value):
    text = EMAIL.sub("", value or "")
    text = PHONE.sub("", text)
    text = MONEY.sub("", text)
    text = VISA.sub("", text)
    text = RECRUITER.sub("", text)
    text = ADDRESS.sub("", text)
    return re.sub(r"\s+", " ", text).strip(" -|,;/")


def parse_date(value):
    raw = (value or "").strip()
    if not raw:
        return ""
    iso = re.match(r"^(\d{4}-\d{2}-\d{2})", raw)
    if iso:
        try:
            datetime.strptime(iso.group(1), "%Y-%m-%d")
        except ValueError:
            return ""
        return iso.group(1)
    for fmt in ("%m/%d/%Y", "%m/%d/%y", "%Y/%m/%d"):
        try:
            return datetime.strptime(raw, fmt).date().isoformat()
        except ValueError:
            continue
    return ""


def norm_status(value):
    key = re.sub(r"[\s_\-]+", " ", (value or "").strip().lower())
    return STATUSES.get(key, "")


def norm_source(value):
    key = re.sub(r"[\s_\-]+", "", (value or "").strip().lower())
    if not key:
        return "other"
    for name in SOURCES:
        if name in key:
            return name
    return "other"


def norm_url(value):
    url = (value or "").strip()
    return url if url.startswith("https://") else ""


def cell(row, columns, key):
    index = columns.get(key)
    if index is None or index >= len(row):
        return ""
    return row[index]


def source_value(row, columns):
    source = cell(row, columns, "source").strip()
    return source or cell(row, columns, "ats")


def convert(text):
    reader = csv.reader(text.splitlines())
    try:
        headers = next(reader)
    except StopIteration:
        return []
    columns = column_index(headers)
    applications = []
    for raw in reader:
        if not any(part.strip() for part in raw):
            continue
        item = {
            "id": scrub(cell(raw, columns, "id")),
            "company": scrub(cell(raw, columns, "company")),
            "role": scrub(cell(raw, columns, "role")),
            "track": scrub(cell(raw, columns, "track")),
            "source": norm_source(source_value(raw, columns)),
            "job_url": norm_url(cell(raw, columns, "job_url")),
            "status": norm_status(cell(raw, columns, "status")),
            "applied_at": parse_date(cell(raw, columns, "applied_at")),
            "last_update": parse_date(cell(raw, columns, "last_update")),
            "notes_public": scrub(cell(raw, columns, "notes_public")),
        }
        if not any(item[key] for key in ("id", "company", "role", "status", "notes_public")):
            continue
        if not item["id"]:
            item["id"] = f"row-{len(applications) + 1}"
        applications.append(item)
    return applications


def main(argv):
    if len(argv) != 2:
        print("Usage: python3 scripts/export_ledger.py LEDGER.csv", file=sys.stderr)
        return 2
    path = Path(argv[1])
    applications = convert(path.read_text(encoding="utf-8-sig", errors="replace"))
    DATA_DIR.mkdir(exist_ok=True)
    (DATA_DIR / "applications.json").write_text(
        json.dumps(applications, indent=2) + "\n", encoding="utf-8"
    )
    generated_at = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    (DATA_DIR / "summary.json").write_text(
        json.dumps({"generated_at": generated_at}, indent=2) + "\n", encoding="utf-8"
    )
    print(f"Wrote {len(applications)} application(s) to data/applications.json")
    return 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv))
