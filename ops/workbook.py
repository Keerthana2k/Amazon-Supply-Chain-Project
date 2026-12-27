"""Rebuild the Excel workbook and work out every formula, so that the values show in any viewer.

Needs LibreOffice. Keeps the old workbook if anything looks wrong. With --if-new, it stops early when the workbook
already holds the newest month, and installs LibreOffice on a Debian or Ubuntu computer that lacks it.
    python ops/workbook.py
"""
import json
import pathlib
import shutil
import subprocess
import sys
import tempfile

import openpyxl

HERE = pathlib.Path(__file__).parent
sys.path[:0] = [str(HERE.parent / "analysis")]
import excel

ERRORS = ("#REF!", "#NAME?", "#VALUE!", "#DIV/0!", "#N/A", "Err:")


def faults(path):
    """Problems in a finished workbook: formulas without a value, error values or a lost pivot table."""
    book, out = openpyxl.load_workbook(path, data_only=True), []
    full = openpyxl.load_workbook(path)
    for sheet in book:
        for row, formulas in zip(sheet.iter_rows(), full[sheet.title].iter_rows()):
            for value, formula in zip(row, formulas):
                if isinstance(formula.value, str) and formula.value.startswith("=") and value.value is None and '""' not in formula.value:
                    out.append(f"{sheet.title}!{value.coordinate} has no value")
                elif isinstance(value.value, str) and value.value.startswith(ERRORS):
                    out.append(f"{sheet.title}!{value.coordinate} shows {value.value}")
    if not isinstance(book["Start"]["B12"].value, (int, float)):
        out.append("The formulas were not worked out")
    if not full["Pivot"]._pivots:
        out.append("The pivot table is missing")
    return out


def current(path):
    """True if the workbook was made from the newest month of cargo data."""
    through = json.loads((path.parent / "data/network.json").read_text())["data_through"]
    note = openpyxl.load_workbook(path, read_only=True)["Start"]["A2"].value or ""
    return f"through {through}" in note


def main(if_new=False):
    keep = excel.OUT
    if if_new:
        if current(keep):
            return print("The workbook already holds the newest month.")
        if not shutil.which("soffice"):
            for command in (["sudo", "apt-get", "update", "-q"], ["sudo", "apt-get", "install", "-y", "-q", "--no-install-recommends", "libreoffice-calc", "python3-uno"]):
                subprocess.run(command, check=True, stdout=subprocess.DEVNULL)
    with tempfile.TemporaryDirectory() as folder:
        folder = pathlib.Path(folder)
        shutil.copy(keep, folder / "old.xlsx")
        try:
            excel.build()
            (folder / "out").mkdir()
            subprocess.run(["soffice", f"-env:UserInstallation=file://{folder}/profile", "--headless", "--convert-to", "xlsx:Calc MS Excel 2007 XML", "--outdir", str(folder / "out"), str(keep)],
                           check=True, capture_output=True, timeout=600)
            wrong = faults(folder / "out" / keep.name)
            if wrong:
                raise SystemExit(f"The new workbook has {len(wrong)} problems, such as: {wrong[:5]}")
            shutil.copy(folder / "out" / keep.name, keep)
        except BaseException:
            shutil.copy(folder / "old.xlsx", keep)
            raise
    print("workbook rebuilt and calculated")


if __name__ == "__main__":
    main("--if-new" in sys.argv)
