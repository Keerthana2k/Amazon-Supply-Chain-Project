"""Post the daily brief to a team chat. Does nothing unless REPORT_WEBHOOK holds a webhook address.

Works with Slack and Microsoft Teams, which read "text", and with Amazon Chime, which reads "Content".
"""
import os
import pathlib
import urllib.parse

import requests


def main(note=pathlib.Path(__file__).parents[1] / "site/reports/daily-brief.txt"):
    url = os.environ.get("REPORT_WEBHOOK")
    if not url:
        return print("No REPORT_WEBHOOK set, so the brief was not sent.")
    field = "Content" if "chime" in urllib.parse.urlparse(url).netloc else "text"
    reply = requests.post(url, json={field: pathlib.Path(note).read_text(encoding="utf-8")}, timeout=30)
    if not reply.ok:
        raise SystemExit(f"The chat service refused the brief: {reply.status_code}")     # Never print the address. It works like a password.
    print("Daily brief sent.")


if __name__ == "__main__":
    main()
