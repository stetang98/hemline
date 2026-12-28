"""Count order patterns in local XLSX exports. Never emit statement values."""

import io
import json
import os
import re
import sys
import zipfile
from decimal import Decimal
from xml.etree import ElementTree as ET


HEADERS = (
    "Type",
    "Order/adjustment ID",
    "SKU ID",
    "Affiliate Commission",
    "Affiliate partner commission",
    "Affiliate Shop Ads commission",
    "Affiliate commission deposit",
    "Affiliate commission refund",
    "Refund subtotal after seller discounts",
)
SHEET = "{http://schemas.openxmlformats.org/spreadsheetml/2006/main}"
REL = "{http://schemas.openxmlformats.org/officeDocument/2006/relationships}"
PACKAGE = "{http://schemas.openxmlformats.org/package/2006/relationships}"
CELL = re.compile(r"([A-Z]{1,3})([1-9][0-9]{0,6})")
NUMBER = re.compile(r"[+-]?(?:[0-9]+(?:\.[0-9]*)?|\.[0-9]+)(?:[eE][+-]?[0-9]{1,3})?")
MIB = 1024 * 1024
MAX_ARCHIVE = 32 * MIB
MAX_PART = 64 * MIB
MAX_TOTAL = 256 * MIB
MAX_ENTRIES = 1024


def xml_part(archive, name):
    # Check before parsing, including for DTDs split across ZIP read buffers.
    data = archive.read(name)
    if b"\x00" in data or b"<!DOCTYPE" in data:
        raise ValueError
    return io.BytesIO(data)


def worksheet_path(archive):
    book = ET.parse(xml_part(archive, "xl/workbook.xml"))
    sheet, = [s for s in book.findall(f"{SHEET}sheets/{SHEET}sheet")
              if s.get("name") == "Order details"]
    link_id = sheet.attrib[REL + "id"]
    links = ET.parse(xml_part(archive, "xl/_rels/workbook.xml.rels"))
    link, = [r for r in links.findall(PACKAGE + "Relationship") if r.get("Id") == link_id]
    target = link.attrib["Target"]
    if link.get("TargetMode", "Internal") != "Internal":
        raise ValueError
    # Only read a member of this archive. Never extract or follow an external link.
    return target[1:] if target.startswith("/") else "xl/" + target


def elements(stream, parent_tag, child_tag):
    """Yield direct children and release processed XML rows or shared strings."""
    parent = None
    seen = False
    for event, node in ET.iterparse(stream, events=("start", "end")):
        if event == "start" and node.tag == SHEET + parent_tag:
            if seen:
                raise ValueError
            parent = node
            seen = True
        elif event == "end" and node.tag == SHEET + child_tag:
            if parent is None:
                raise ValueError
            yield node
            parent.remove(node)
        elif event == "end" and node is parent:
            parent = None
    if not seen:
        raise ValueError


def string_value(node):
    # Include rich text runs, excluding phonetic annotations.
    plain = node.findall(SHEET + "t")
    runs = node.findall(SHEET + "r")
    if plain:
        if runs or len(plain) != 1:
            raise ValueError
        return plain[0].text or ""
    return "".join(run.findtext(SHEET + "t", "") for run in runs)


def value(cell, shared):
    if cell is None or cell.find(SHEET + "f") is not None:
        raise ValueError
    kind = cell.get("t", "n")
    inline = cell.findall(SHEET + "is")
    values = cell.findall(SHEET + "v")
    if kind == "inlineStr":
        if len(inline) != 1 or values:
            raise ValueError
        return string_value(inline[0])
    if inline or len(values) > 1:
        raise ValueError
    raw = (values[0].text or "") if values else ""
    if kind == "s" and re.fullmatch("[0-9]{1,9}", raw):
        return shared[int(raw)]
    if kind in ("str", "n"):
        return raw
    raise ValueError


def rows(archive):
    path = worksheet_path(archive)
    shared = []
    if "xl/sharedStrings.xml" in archive.namelist():
        strings = xml_part(archive, "xl/sharedStrings.xml")
        shared = [string_value(si) for si in elements(strings, "sst", "si")]

    columns = None
    previous = 0
    for row in elements(xml_part(archive, path), "sheetData", "row"):
        cells = {}
        row_id = row.get("r")
        for cell in row.iterfind(SHEET + "c"):
            address = CELL.fullmatch(cell.attrib["r"])
            if not address:
                raise ValueError
            column, number = address.groups()
            if column in cells or (row_id is not None and number != row_id):
                raise ValueError
            row_id = number
            cells[column] = cell
        if not cells:
            continue
        if int(row_id) <= previous:
            raise ValueError
        previous = int(row_id)
        if columns is None:
            if previous != 1:
                raise ValueError
            headers = {col: value(cell, shared) for col, cell in cells.items()}
            columns = []
            for header in HEADERS:
                column, = [col for col, name in headers.items() if name == header]
                columns.append(column)
            continue
        if columns[0] in cells and value(cells[columns[0]], shared) == "Order":
            yield tuple(value(cells.get(col), shared) for col in columns[1:])
    if columns is None:
        raise ValueError


def statements(paths):
    remaining = MAX_TOTAL
    for path in paths:
        with open(path, "rb") as source:
            if os.fstat(source.fileno()).st_size > MAX_ARCHIVE:
                raise ValueError
            with zipfile.ZipFile(source) as archive:
                parts = archive.infolist()
                if len(parts) > MAX_ENTRIES or len(set(archive.namelist())) != len(parts):
                    raise ValueError
                for part in parts:
                    remaining -= part.file_size
                    if remaining < 0 or part.file_size > MAX_PART:
                        raise ValueError
                    if part.flag_bits & 1 or part.compress_type not in (
                        zipfile.ZIP_STORED, zipfile.ZIP_DEFLATED
                    ):
                        raise ValueError
                yield from rows(archive)


def amount(raw):
    if len(raw) > 64 or not NUMBER.fullmatch(raw):
        raise ValueError
    return Decimal(raw)


def count(observations):
    orders = {}
    for order, sku, *fields in observations:
        if not order.strip() or not sku.strip() or len(fields) != len(HEADERS) - 3:
            raise ValueError
        observed = tuple(map(amount, fields))
        # Compare all six values before reducing them to presence flags.
        lines = orders.setdefault(order, {})
        if lines.setdefault(sku, observed) != observed:
            raise ValueError

    totals = dict(orders=len(orders), singleSkuOrders=0, multiSkuOrders=0,
                  affiliateOrders=0, refundOrders=0, mixedRefundOrders=0,
                  mixedWithAffiliate=0)
    for lines in orders.values():
        affiliate = any(any(line[:-1]) for line in lines.values())
        refunded = sum(line[-1] != 0 for line in lines.values())
        mixed = 0 < refunded < len(lines)
        totals["singleSkuOrders" if len(lines) == 1 else "multiSkuOrders"] += 1
        totals["affiliateOrders"] += affiliate
        totals["refundOrders"] += refunded > 0
        totals["mixedRefundOrders"] += mixed
        totals["mixedWithAffiliate"] += mixed and affiliate
    return totals


def main(args):
    if args == ["--demo"]:
        observations = [
            ("fictional", "first", "0", "0", "0", "0", "0", "-2"),
            ("fictional", "second", "0", "-1", "0", "0", "0", "0"),
            ("another", "only", "0", "0", "0", "0", "0", "0"),
        ]
    elif args:
        observations = statements(args)
    else:
        print("Provide one or more XLSX statements or --demo.", file=sys.stderr)
        return 2
    try:
        result = count(observations)
    except Exception:
        # Exceptions from file, ZIP and XML readers can contain private input.
        print("Cannot verify statements. Check format, limits and overlaps.", file=sys.stderr)
        return 1
    print(json.dumps(result))
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
