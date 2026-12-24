"""Renders report blocks to PDF with ReportLab. Charts and equations are vector graphics."""

from __future__ import annotations

import base64
import io
import math
from datetime import datetime
from functools import lru_cache
from xml.sax.saxutils import escape

import matplotlib

matplotlib.use("Agg")
from matplotlib.font_manager import FontProperties  # noqa: E402
from matplotlib.path import Path as MplPath  # noqa: E402
from matplotlib.textpath import TextPath  # noqa: E402
from reportlab.lib import colors  # noqa: E402
from reportlab.lib.enums import TA_LEFT  # noqa: E402
from reportlab.lib.pagesizes import A4  # noqa: E402
from reportlab.lib.styles import ParagraphStyle  # noqa: E402
from reportlab.lib.units import mm  # noqa: E402
from reportlab.lib.utils import ImageReader  # noqa: E402
from reportlab.platypus import (  # noqa: E402
    BaseDocTemplate,
    CondPageBreak,
    Flowable,
    Frame,
    Image,
    KeepTogether,
    PageTemplate,
    Paragraph,
    Spacer,
    Table,
    TableStyle,
)

from ..library import full  # noqa: E402

INK = colors.HexColor("#141B26")
MUTED = colors.HexColor("#5A6779")
RULE = colors.HexColor("#C9D1DC")
BAND = colors.HexColor("#F3F5F8")
# Print versions of the interface colours, darkened to hold contrast on white.
SERIES = {
    "chaser": "#1266CC",
    "target": "#12806D",
    "estimate": "#0B7F97",
    "reference": "#6A53CC",
    "limit": "#B3661A",
    "x": "#1266CC",
    "y": "#12806D",
    "z": "#B3661A",
}
WIDTH = A4[0] - 44 * mm


def style(name, **kw):
    base = dict(fontName="Helvetica", fontSize=9.5, leading=14, textColor=INK, alignment=TA_LEFT)
    return ParagraphStyle(name, **{**base, **kw})


BODY = style("body", spaceAfter=6)
H1 = style("h1", fontName="Helvetica-Bold", fontSize=14, leading=18, spaceBefore=4, spaceAfter=7)
H2 = style("h2", fontName="Helvetica-Bold", fontSize=10.5, leading=14, spaceBefore=8, spaceAfter=4)
CAPTION = style("caption", fontSize=8.2, leading=11, textColor=MUTED, spaceAfter=10)
CELL = style("cell", fontSize=8.4, leading=11)
HEAD = style("head", fontName="Helvetica-Bold", fontSize=8.4, leading=11)


def text(s: str) -> str:
    """Escape, and set powers of ten and exponents as superscripts."""
    import re

    s = escape(str(s))
    s = re.sub(r" x 10\^(-?\d+)", r" × 10<super>\1</super>", s)
    return re.sub(r"\b(m|s)\^(\d)", r"\1<super>\2</super>", s)


@lru_cache(maxsize=64)
def _glyphs(tex: str, size: float):
    return TextPath((0, 0), f"${tex}$", size=size, prop=FontProperties(math_fontfamily="stix"), usetex=False)


class Equation(Flowable):
    def __init__(self, tex: str, size: float = 11.5):
        super().__init__()
        tex = tex.replace(r"\ddot{\mathbf{r}}", r"\ddot{\mathbf{r}}").replace(r"\left(", "(").replace(r"\right)", ")")
        self.path = _glyphs(tex, size)
        self.box = self.path.get_extents()

    def wrap(self, aw, ah):
        self.scale = min(1.0, (aw - 24) / max(1, self.box.width))
        return aw, self.box.height * self.scale + 14

    def draw(self):
        c = self.canv
        c.saveState()
        c.translate(16 - self.box.x0 * self.scale, 7 - self.box.y0 * self.scale)
        c.scale(self.scale, self.scale)
        c.setFillColor(INK)
        p = c.beginPath()
        cur = (0.0, 0.0)
        for v, code in self.path.iter_segments():
            if code == MplPath.MOVETO:
                p.moveTo(*v)
            elif code == MplPath.LINETO:
                p.lineTo(*v)
            elif code == MplPath.CURVE3:  # quadratic to cubic
                (qx, qy), (x, y) = v[:2], v[2:]
                p.curveTo(
                    cur[0] + 2 / 3 * (qx - cur[0]), cur[1] + 2 / 3 * (qy - cur[1]), x + 2 / 3 * (qx - x), y + 2 / 3 * (qy - y), x, y
                )  # fmt: skip
            elif code == MplPath.CURVE4:
                p.curveTo(*v)
            elif code == MplPath.CLOSEPOLY:
                p.close()
                continue
            cur = (v[-2], v[-1])
        c.drawPath(p, stroke=0, fill=1, fillMode=1)
        c.restoreState()


def nice_ticks(lo: float, hi: float, n: int = 5) -> list[float]:
    span = hi - lo
    if span <= 0:
        return [lo]
    raw = span / n
    mag = 10 ** math.floor(math.log10(raw))
    step = next(s * mag for s in (1, 2, 2.5, 5, 10) if s * mag >= raw * 0.999)
    k = math.ceil(lo / step - 1e-9)
    out = []
    while k * step <= hi + 1e-9 * span:
        out.append(k * step)
        k += 1
    return out


def tick_label(v: float, step: float) -> str:
    if v == 0:
        return "0"
    d = max(0, -math.floor(math.log10(step) + 1e-9))
    if step not in (0, None) and round(step * 10**d, 6) != round(step * 10**d):
        d += 1
    return f"{v:,.{min(d, 6)}f}"


class Chart(Flowable):
    H = 150

    def __init__(self, b: dict):
        super().__init__()
        self.b = b

    def wrap(self, aw, ah):
        self.w = aw
        return aw, self.H + 14

    def draw(self):
        c, b = self.canv, self.b
        x0, y0, w, h = 50, 34, self.w - 58, self.H - 48
        pts = [
            (x, y)
            for s in b["series"]
            for x, y in zip(s["x"], s["y"], strict=True)
            if y is not None and (not b["log"] or y > 0)
        ]
        c.setFont("Helvetica", 7.5)
        if not pts:
            c.setFillColor(MUTED)
            c.drawString(x0, y0 + h / 2, "No data was recorded for this quantity.")
            return
        xs, ys = [p[0] for p in pts], [p[1] for p in pts]
        xlo, xhi = min(xs), max(xs) if max(xs) > min(xs) else min(xs) + 1
        if b["log"]:
            ylo, yhi = math.floor(math.log10(max(min(ys), max(ys) * 1e-7))), math.ceil(math.log10(max(ys)))
            yhi = max(yhi, ylo + 1)
            yt = [(float(k), f"{10.0**k:g}") for k in range(ylo, yhi + 1)]
        else:
            ylo, yhi = min(ys), max(ys)
            pad = (yhi - ylo) * 0.06 or abs(yhi) * 0.1 or 1
            ylo, yhi = (0 if ylo >= 0 and ylo < 0.3 * yhi else ylo - pad), yhi + pad
            tk = nice_ticks(ylo, yhi)
            step = tk[1] - tk[0] if len(tk) > 1 else 1
            yt = [(v, tick_label(v, step)) for v in tk]
        X = lambda v: x0 + (v - xlo) / (xhi - xlo) * w  # noqa: E731
        Y = lambda v: y0 + ((math.log10(v) if b["log"] else v) - ylo) / (yhi - ylo) * h  # noqa: E731
        c.setLineWidth(0.35)
        for v, lab in yt:
            yy = y0 + (v - ylo) / (yhi - ylo) * h
            c.setStrokeColor(RULE)
            c.line(x0, yy, x0 + w, yy)
            c.setFillColor(MUTED)
            c.drawRightString(x0 - 5, yy - 2.6, lab)
        xt = nice_ticks(xlo, xhi, 7)
        xs_ = xt[1] - xt[0] if len(xt) > 1 else 1
        for v in xt:
            c.setStrokeColor(RULE)
            c.line(X(v), y0, X(v), y0 - 3)
            c.setFillColor(MUTED)
            c.drawCentredString(X(v), y0 - 12, tick_label(v, xs_))
        c.setStrokeColor(MUTED)
        c.setLineWidth(0.6)
        c.line(x0, y0, x0 + w, y0)
        c.drawCentredString(x0 + w / 2, y0 - 25, b["xlabel"])
        c.saveState()
        c.translate(9, y0 + h / 2)
        c.rotate(90)
        c.drawCentredString(0, 0, b["ylabel"].replace("^2", "²"))
        c.restoreState()

        c.saveState()
        clip = c.beginPath()
        clip.rect(x0, y0, w, h + 1)
        c.clipPath(clip, stroke=0, fill=0)
        for s in b["series"]:
            c.setStrokeColor(colors.HexColor(SERIES.get(s["color"], "#444444")))
            c.setLineWidth(0.9)
            c.setLineJoin(1)
            c.setDash([3, 2] if s["dash"] else [])
            p, pen = c.beginPath(), False
            for x, y in zip(s["x"], s["y"], strict=True):
                if y is None or (b["log"] and y <= 0):
                    pen = False
                    continue
                (p.lineTo if pen else p.moveTo)(X(x), Y(y))
                pen = True
            c.drawPath(p, stroke=1, fill=0)
        c.restoreState()
        # legend above the plot, one entry per series
        lx = x0
        for s in b["series"]:
            c.setStrokeColor(colors.HexColor(SERIES.get(s["color"], "#444444")))
            c.setLineWidth(1.4)
            c.setDash([3, 2] if s["dash"] else [])
            c.line(lx, y0 + h + 9, lx + 14, y0 + h + 9)
            c.setDash([])
            c.setFillColor(INK)
            c.drawString(lx + 18, y0 + h + 6.4, s["label"])
            lx += 32 + c.stringWidth(s["label"], "Helvetica", 7.5)


def make_table(b: dict) -> list:
    n = len(b["header"])
    data = [[Paragraph(text(x), HEAD) for x in b["header"]]]
    data += [[Paragraph(text(x), CELL) for x in r] for r in b["rows"]]
    if n == 2:
        widths = [WIDTH * 0.42, WIDTH * 0.58]
    elif b["header"][0].startswith("Time") and n == 3:
        widths = [WIDTH * 0.12, WIDTH * 0.32, WIDTH * 0.56]
    else:
        widths = [WIDTH / n] * n
    t = Table(data, colWidths=widths, repeatRows=1)
    t.setStyle(
        TableStyle(
            [
                ("LINEABOVE", (0, 0), (-1, 0), 0.8, INK),
                ("LINEBELOW", (0, 0), (-1, 0), 0.5, INK),
                ("LINEBELOW", (0, -1), (-1, -1), 0.5, INK),
                ("LINEBELOW", (0, 1), (-1, -2), 0.25, RULE),
                ("VALIGN", (0, 0), (-1, -1), "TOP"),
                ("TOPPADDING", (0, 0), (-1, -1), 3),
                ("BOTTOMPADDING", (0, 0), (-1, -1), 3),
                ("LEFTPADDING", (0, 0), (-1, -1), 4),
            ]
        )
    )
    return [t]


def decode_image(src: str) -> bytes:
    head, _, data = src.partition(",")
    if head not in ("data:image/png;base64", "data:image/jpeg;base64"):
        raise ValueError("images must be PNG or JPEG data URLs")
    raw = base64.b64decode(data, validate=True)
    try:
        w, h = ImageReader(io.BytesIO(raw)).getSize()
    except Exception as e:  # the reader raises many types for damaged files
        raise ValueError("an image could not be read") from e
    if not 0 < w * h <= 40_000_000:
        raise ValueError("images may have at most 40 million pixels")
    return raw


class Doc(BaseDocTemplate):
    def __init__(self, buf, report):
        super().__init__(
            buf,
            pagesize=A4,
            title=f"{report['title']} - Project ODYSSEY",
            author="Project ODYSSEY",
            subject="Simulation report",
        )
        self.report = report
        frame = Frame(22 * mm, 22 * mm, WIDTH, A4[1] - 46 * mm, id="body", leftPadding=0, rightPadding=0)
        self.addPageTemplates([PageTemplate(id="page", frames=[frame], onPage=self.furniture)])

    def furniture(self, c, doc):
        c.saveState()
        c.setFont("Helvetica", 7.5)
        c.setFillColor(MUTED)
        top = A4[1] - 14 * mm
        if doc.page > 1:
            c.drawString(22 * mm, top, "PROJECT ODYSSEY")
            c.drawRightString(A4[0] - 22 * mm, top, self.report["title"][:80])
            c.setStrokeColor(RULE)
            c.setLineWidth(0.4)
            c.line(22 * mm, top - 4, A4[0] - 22 * mm, top - 4)
        c.drawString(22 * mm, 12 * mm, "Educational simulation. Not validated for operational use.")
        c.drawRightString(A4[0] - 22 * mm, 12 * mm, f"Page {doc.page}")
        c.restoreState()

    def afterFlowable(self, f):
        if getattr(f, "bookmark", None):
            self.canv.bookmarkPage(f.bookmark)
            self.canv.addOutlineEntry(f.getPlainText(), f.bookmark, 0)


def render(report: dict, author: str = "") -> bytes:
    story: list = [
        Paragraph(
            "PROJECT ODYSSEY",
            style("brand", fontName="Helvetica-Bold", fontSize=9, textColor=colors.HexColor("#1266CC")),
        ),
        Paragraph(
            "Orbital Rendezvous and Autonomous Docking Simulator",
            style("sub", fontSize=9, textColor=MUTED, spaceAfter=14),
        ),
        Paragraph(
            text(report["title"]), style("title", fontName="Helvetica-Bold", fontSize=21, leading=26, spaceAfter=3)
        ),
        Paragraph(
            text(f"Simulation report. Scenario: {report['subtitle']}"),
            style("st", fontSize=10.5, textColor=MUTED, spaceAfter=8),
        ),
    ]
    meta = [
        ["Run identifier", report["generated_for"]],
        ["Run created (UTC)", report["created"][:19].replace("T", " ")],
        ["Report generated", datetime.now().strftime("%Y-%m-%d %H:%M")],
        ["Model version", report["model_version"]],
    ]
    if author:
        meta.append(["Prepared by", author])
    story += make_table({"header": ["Document", ""], "rows": meta})
    story.append(Spacer(1, 14))

    fig = tab = 0
    for i, sec in enumerate(report["sections"], 1):
        h = Paragraph(f"{i}  {text(sec['title'])}", H1)
        h.bookmark = f"s{i}"
        # The heading travels with the block that follows it.
        pending: list = [CondPageBreak(60 * mm), h]
        for b in sec["blocks"]:
            k = b["type"]
            if k == "paragraph":
                item = [Paragraph(text(b["text"]), BODY)]
            elif k == "heading":
                item = [Paragraph(text(b["text"]), H2)]
            elif k == "equation":
                item = [KeepTogether([Equation(b["tex"]), Paragraph(text(b["note"]), CAPTION)])]
            elif k == "table":
                tab += 1
                item = [
                    Paragraph(
                        f"Table {tab}. {text(b['caption'])}",
                        style("tc", fontSize=8.2, textColor=MUTED, spaceBefore=5, spaceAfter=3),
                    ),
                    *make_table(b),
                    Spacer(1, 9),
                ]
                if len(b["rows"]) < 18:
                    item = [KeepTogether(item)]
            elif k == "chart":
                fig += 1
                item = [KeepTogether([Chart(b), Paragraph(f"Figure {fig}. {text(b['title'])}.", CAPTION)])]
            elif k == "image":
                fig += 1
                raw = decode_image(b["src"])
                iw, ih = ImageReader(io.BytesIO(raw)).getSize()
                item = [
                    KeepTogether(
                        [
                            Image(io.BytesIO(raw), WIDTH, WIDTH * ih / iw),
                            Spacer(1, 4),
                            Paragraph(f"Figure {fig}. {text(b['caption'])}", CAPTION),
                        ]
                    )
                ]
            elif k == "list":
                item = [
                    Paragraph(text(x), style("li", leftIndent=12, spaceAfter=4), bulletText="•") for x in b["items"]
                ]
            elif k == "references":
                item = [
                    Paragraph(
                        text(full(key)),
                        style("ref", fontSize=8.8, leading=12.5, leftIndent=12, firstLineIndent=-12, spaceAfter=4),
                    )
                    for key in b["keys"]
                ]
            else:
                continue
            if pending:
                story += pending
                pending = []
            story += item
        if i < len(report["sections"]):
            story.append(Spacer(1, 10))
    buf = io.BytesIO()
    Doc(buf, report).build(story)
    return buf.getvalue()
