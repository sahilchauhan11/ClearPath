"""
ClearPath — PDF Enforcement Brief Generator
Generates a printable one-page brief for each high-PDI junction.
"""

from pathlib import Path
from datetime import datetime


def generate_brief_pdf(jxn: dict, output_dir: str = "data/processed") -> str:
    """
    Generate a one-page PDF enforcement brief for a junction.
    Returns the output file path.
    """
    try:
        from reportlab.lib.pagesizes import A4
        from reportlab.lib.units import cm
        from reportlab.lib.colors import HexColor, white, black
        from reportlab.pdfgen import canvas
        from reportlab.lib.styles import getSampleStyleSheet
        from reportlab.platypus import Table, TableStyle
    except ImportError:
        raise RuntimeError("reportlab not installed. Run: pip install reportlab")

    out_path = Path(output_dir) / f"brief_{jxn.get('btp_code', 'UNK')}.pdf"

    # Colors
    DARK = HexColor("#0F172A")
    ACCENT = HexColor("#4F46E5")
    DANGER = HexColor("#DC2626")
    WARNING = HexColor("#D97706")
    SUCCESS = HexColor("#059669")
    LIGHT_BG = HexColor("#F8FAFC")
    BORDER = HexColor("#E2E8F0")
    MID_GRAY = HexColor("#64748B")

    def tier_color(tier):
        return {
            "Critical": DANGER,
            "High": WARNING,
            "Medium": SUCCESS,
            "Low": MID_GRAY,
        }.get(str(tier), MID_GRAY)

    c = canvas.Canvas(str(out_path), pagesize=A4)
    W, H = A4  # 595 x 842 pt

    # ── Header strip ──────────────────────────────
    c.setFillColor(DARK)
    c.rect(0, H - 70, W, 70, fill=1, stroke=0)

    c.setFillColor(white)
    c.setFont("Helvetica-Bold", 14)
    c.drawString(30, H - 28, "ClearPath")
    c.setFont("Helvetica", 9)
    c.drawString(
        30, H - 44, "Bengaluru Traffic Police · Parking Disruption Intelligence"
    )
    c.setFont("Helvetica", 8)
    c.drawRightString(
        W - 30, H - 28, f"Generated: {datetime.now().strftime('%d %b %Y, %H:%M')}"
    )
    c.drawRightString(W - 30, H - 42, "ENFORCEMENT BRIEF — CONFIDENTIAL")

    # ── Title block ───────────────────────────────
    y = H - 100
    btp = jxn.get("btp_code", "")
    name = str(jxn.get("junction_short", jxn.get("junction_name", "")))

    c.setFillColor(DARK)
    c.setFont("Helvetica-Bold", 20)
    c.drawString(30, y, name)
    y -= 20

    c.setFillColor(MID_GRAY)
    c.setFont("Helvetica", 10)
    c.drawString(30, y, f"{btp}  ·  {jxn.get('police_station', '')} Police Station")
    y -= 30

    # PDI Score pill
    tier = str(jxn.get("pdi_tier", "Medium"))
    score = float(jxn.get("pdi_score", 0))
    tc = tier_color(tier)
    c.setFillColor(tc)
    c.roundRect(30, y - 6, 120, 26, 4, fill=1, stroke=0)
    c.setFillColor(white)
    c.setFont("Helvetica-Bold", 11)
    c.drawString(40, y + 5, f"PDI {score:.0f}/100 — {tier}")
    y -= 50

    # ── Key Metrics row ───────────────────────────
    c.setFillColor(LIGHT_BG)
    c.rect(30, y - 50, W - 60, 56, fill=1, stroke=0)
    c.setStrokeColor(BORDER)
    c.rect(30, y - 50, W - 60, 56, fill=0, stroke=1)

    metrics = [
        ("Total violations", f"{int(jxn.get('total_violations', 0)):,}"),
        ("Rank (city-wide)", f"#{int(jxn.get('rank', 0))}"),
        ("Peak-hour share", f"{float(jxn.get('peak_hour_rate', 0))*100:.0f}%"),
        ("Main-road rate", f"{float(jxn.get('main_road_rate', 0))*100:.0f}%"),
        ("Weeks active", f"{int(jxn.get('weeks_active', 0))}/23"),
        ("Hotspot prob.", f"{float(jxn.get('hotspot_prob', 0)):.0f}%"),
    ]
    col_w = (W - 60) / len(metrics)
    for i, (label, val) in enumerate(metrics):
        x = 30 + i * col_w
        c.setFillColor(MID_GRAY)
        c.setFont("Helvetica", 7)
        c.drawCentredString(x + col_w / 2, y - 14, label)
        c.setFillColor(DARK)
        c.setFont("Helvetica-Bold", 13)
        c.drawCentredString(x + col_w / 2, y - 36, val)

    y -= 80

    # ── Why deploy here? ──────────────────────────
    c.setFillColor(DARK)
    c.setFont("Helvetica-Bold", 11)
    c.drawString(30, y, "Why deploy here?")
    y -= 16

    reasons = _build_reasons(jxn)
    for reason in reasons:
        c.setFillColor(ACCENT)
        c.circle(38, y + 3, 3, fill=1, stroke=0)
        c.setFillColor(DARK)
        c.setFont("Helvetica", 9)
        c.drawString(48, y, reason)
        y -= 14
    y -= 10

    # ── Recommended deployment ────────────────────
    c.setFillColor(ACCENT)
    c.rect(30, y - 60, W - 60, 68, fill=1, stroke=0)

    c.setFillColor(white)
    c.setFont("Helvetica-Bold", 10)
    c.drawString(40, y - 14, "RECOMMENDED DEPLOYMENT")
    c.setFont("Helvetica", 9)
    c.drawString(
        40, y - 30, f"Station:  {jxn.get('police_station', 'N/A')} Police Station"
    )

    ph_rate = float(jxn.get("peak_hour_rate", 0))
    if ph_rate > 0.3:
        window = "17:00 – 21:00 (Evening peak — highest observed activity)"
    elif ph_rate > 0.1:
        window = "07:00 – 10:00 and 17:00 – 20:00 (Dual peaks)"
    else:
        window = "02:00 – 06:00 (Night patrol window — primary activity)"
    c.drawString(40, y - 44, f"Window:  {window}")

    exp_red = float(jxn.get("expected_reduction_pct", 0.25)) * 100
    c.setFont("Helvetica-Bold", 9)
    c.drawString(
        40, y - 58, f"Expected disruption reduction:  ~{exp_red:.0f}% at this junction"
    )
    y -= 88

    # ── Patrol notes ──────────────────────────────
    c.setFillColor(DARK)
    c.setFont("Helvetica-Bold", 11)
    c.drawString(30, y, "Field notes")
    y -= 14

    notes = _build_notes(jxn)
    for note in notes:
        c.setFillColor(MID_GRAY)
        c.setFont("Helvetica", 8.5)
        _draw_wrapped(c, note, 30, y, W - 60, 8.5)
        y -= 24
    y -= 6

    # ── Bias warning ──────────────────────────────
    c.setFillColor(HexColor("#FEF3C7"))
    c.rect(30, y - 34, W - 60, 40, fill=1, stroke=0)
    c.setStrokeColor(HexColor("#D97706"))
    c.rect(30, y - 34, W - 60, 40, fill=0, stroke=1)
    c.setFillColor(HexColor("#92400E"))
    c.setFont("Helvetica-Bold", 8)
    c.drawString(40, y - 6, "Enforcement bias note")
    c.setFont("Helvetica", 7.5)
    c.drawString(
        40,
        y - 18,
        "Violation counts reflect patrol-time coverage. "
        "PDI is bias-corrected; raw counts alone may over/understate actual risk.",
    )
    y -= 60

    # ── Footer ────────────────────────────────────
    c.setFillColor(LIGHT_BG)
    c.rect(0, 0, W, 40, fill=1, stroke=0)
    c.setFillColor(MID_GRAY)
    c.setFont("Helvetica", 7)
    c.drawString(30, 24, "ClearPath · Parking Disruption Intelligence System")
    c.drawString(
        30, 14, "Data: Bengaluru Traffic Police  |  Period: Nov 2023 – Apr 2024"
    )
    c.drawRightString(W - 30, 24, f"Rank #{int(jxn.get('rank', 0))} of {168} junctions")
    c.drawRightString(W - 30, 14, btp)

    c.save()
    return str(out_path)


def _build_reasons(jxn):
    reasons = []
    viol = int(jxn.get("total_violations", 0))
    reasons.append(
        f"{viol:,} violations recorded across {int(jxn.get('weeks_active', 0))} weeks — consistent chronic pattern."
    )
    mr = float(jxn.get("main_road_rate", 0))
    if mr > 0.1:
        reasons.append(
            f"{mr*100:.0f}% of violations involve main-road blockage — directly narrows carriageway."
        )
    ph = float(jxn.get("peak_hour_rate", 0))
    if ph > 0.1:
        reasons.append(
            f"{ph*100:.0f}% of incidents during peak commute hours (7-10h, 17-20h)."
        )
    mv = float(jxn.get("multi_viol_rate", 0))
    if mv > 0.1:
        reasons.append(
            f"{mv*100:.0f}% of records carry 2+ offences — compound violations signal higher severity."
        )
    hp = float(jxn.get("hotspot_prob", 0))
    if hp > 50:
        reasons.append(
            f"ML model assigns {hp:.0f}% chronic hotspot probability (trained on 168 junctions)."
        )
    return reasons[:5]


def _build_notes(jxn):
    notes = []
    rc = float(jxn.get("repeat_consistency", 0))
    notes.append(
        f"This junction was active in {rc*100:.0f}% of all dataset weeks, "
        "indicating a structural parking problem rather than a one-off event."
    )
    notes.append(
        "Coordinate with traffic signal operators at this junction if possible. "
        "Parking violations here reduce effective green-phase capacity."
    )
    notes.append(
        "Document vehicle registrations for repeat offenders. Cross-reference with "
        "SCITA data for outstanding challans."
    )
    return notes


def _draw_wrapped(c, text, x, y, max_w, font_size):
    words = text.split()
    line = ""
    for word in words:
        test = line + " " + word if line else word
        if c.stringWidth(test, "Helvetica", font_size) < max_w:
            line = test
        else:
            c.drawString(x, y, line)
            y -= font_size + 2
            line = word
    if line:
        c.drawString(x, y, line)
