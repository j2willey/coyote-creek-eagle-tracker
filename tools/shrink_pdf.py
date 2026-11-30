#!/usr/bin/env python3
"""
shrink_pdf.py: make oversized PDFs (phone photos pasted into proposals) a sensible size without touching anything else.

Only oversized photos are changed. Each image is resampled to TARGET dpi *at the size it is drawn on the page* and
re-saved as a JPEG in the same image object, so the page still draws it in the same place at the same size. Text,
form fields, signatures, page order and every other image stay byte-for-byte as they were.

Never touched (the things that turn black or blotchy under blanket compression):
  - images with transparency (/SMask, /Mask) or stencil masks: most signatures and stamps
  - black-and-white (1-bit), JBIG2/CCITT, indexed-color or spot-color images
  - images with a /Decode array, small images, and images already near the target resolution
A flattened or scanned page is usually one big image; it gets the same gentle resample (color or gray, never 1-bit).

Usage:
  python3 shrink_pdf.py IN.pdf [OUT.pdf] [--dpi 200] [--quality 80] [--min-kb 200]
  OUT defaults to IN-compressed.pdf next to the original; the original is never modified.
Needs: pip install pikepdf pillow
"""
import argparse, io, math, os, sys
import pikepdf
from pikepdf import Name, PdfImage
from PIL import Image

Image.MAX_IMAGE_PIXELS = None


def mat_mul(m, n):
    a, b, c, d, e, f = m
    A, B, C, D, E, F = n
    return [a * A + b * C, a * B + b * D, c * A + d * C, c * B + d * D, e * A + f * C + E, e * B + f * D + F]


def image_uses(pdf):
    """objgen -> largest drawn size (w_pt, h_pt) of each image XObject, following form XObjects."""
    sizes = {}

    def walk(content_owner, resources, ctm, depth=0):
        if depth > 8 or resources is None:
            return
        xobjs = resources.get('/XObject', {})
        stack, cur = [], list(ctm)
        try:
            ops = pikepdf.parse_content_stream(content_owner)
        except Exception:
            return
        for operands, op in ops:
            o = str(op)
            if o == 'q':
                stack.append(list(cur))
            elif o == 'Q':
                cur = stack.pop() if stack else list(ctm)
            elif o == 'cm' and len(operands) == 6:
                cur = mat_mul([float(x) for x in operands], cur)
            elif o == 'Do' and operands:
                x = xobjs.get(operands[0]) if hasattr(xobjs, 'get') else None
                if x is None:
                    continue
                sub = x.get('/Subtype')
                if sub == Name.Image:
                    w = math.hypot(cur[0], cur[1]); h = math.hypot(cur[2], cur[3])
                    k = x.objgen
                    pw, ph = sizes.get(k, (0, 0))
                    sizes[k] = (max(pw, w), max(ph, h))
                elif sub == Name.Form:
                    m = [float(v) for v in x.get('/Matrix', [1, 0, 0, 1, 0, 0])]
                    walk(x, x.get('/Resources', resources), mat_mul(m, cur), depth + 1)

    for page in pdf.pages:
        walk(page, page.obj.get('/Resources'), [1, 0, 0, 1, 0, 0])
    return sizes


def skip_reason(x, min_bytes):
    if x.get('/ImageMask', False):
        return 'stencil mask'
    if '/SMask' in x or '/Mask' in x:
        return 'transparency (signature/stamp)'
    if int(x.get('/BitsPerComponent', 8)) != 8:
        return '1-bit or unusual depth'
    if '/Decode' in x:
        return 'Decode array'
    f = x.get('/Filter')
    fl = [str(v) for v in f] if isinstance(f, pikepdf.Array) else [str(f)] if f is not None else []
    if any(v in ('/JBIG2Decode', '/CCITTFaxDecode') for v in fl):
        return 'black-and-white scan encoding'
    cs = x.get('/ColorSpace')
    csn = str(cs[0]) if isinstance(cs, pikepdf.Array) else str(cs)
    if csn in ('/Indexed', '/Separation', '/DeviceN', '/Pattern'):
        return 'indexed or spot color'
    if len(x.read_raw_bytes()) < min_bytes:
        return 'small'
    return ''


def shrink(src, dst, dpi=200, quality=80, min_kb=200, log=print):
    pdf = pikepdf.open(src)
    sizes = image_uses(pdf)
    seen, changed, report = set(), 0, []
    before_total = os.path.getsize(src)
    for pno, page in enumerate(pdf.pages, 1):
        for _, x in page.images.items():
            k = x.objgen
            if k in seen:
                continue
            seen.add(k)
            raw = len(x.read_raw_bytes())
            why = skip_reason(x, min_kb * 1024)
            if why:
                if raw > 500 * 1024:
                    report.append((pno, raw, raw, 'kept: ' + why))
                continue
            W, H = int(x.Width), int(x.Height)
            wpt, hpt = sizes.get(k, (0, 0))
            if wpt > 1 and hpt > 1:
                eff = max(W / (wpt / 72.0), H / (hpt / 72.0))         # dpi at the size it is drawn
            else:
                eff = max(W, H) / 10.0                                  # not found drawn: treat as 10 in long side
            if eff <= dpi * 1.15:
                report.append((pno, raw, raw, 'kept: already %d dpi' % eff)) if raw > 500 * 1024 else None
                continue
            scale = dpi / eff
            nw, nh = max(1, round(W * scale)), max(1, round(H * scale))
            try:
                im = PdfImage(x).as_pil_image()
            except Exception as e:
                report.append((pno, raw, raw, 'kept: cannot decode (%s)' % str(e)[:40]))
                continue
            if im.mode in ('CMYK', 'P', 'RGBA', 'LA', 'I;16', 'I', 'F', '1'):
                im = im.convert('RGB')
            if im.mode not in ('RGB', 'L'):
                im = im.convert('RGB')
            im = im.resize((nw, nh), Image.LANCZOS)
            buf = io.BytesIO()
            im.save(buf, 'JPEG', quality=quality, optimize=True, progressive=False, subsampling='4:2:0' if im.mode == 'RGB' else 0)
            data = buf.getvalue()
            if len(data) > raw * 0.8:
                report.append((pno, raw, raw, 'kept: no real saving'))
                continue
            x.write(data, filter=Name.DCTDecode)
            x.Width, x.Height, x.BitsPerComponent = nw, nh, 8
            x.ColorSpace = Name.DeviceRGB if im.mode == 'RGB' else Name.DeviceGray
            for key in ('/DecodeParms', '/Interpolate'):
                if key in x:
                    del x[key]
            changed += 1
            report.append((pno, raw, len(data), 'photo %dx%d -> %dx%d (%d -> %d dpi)' % (W, H, nw, nh, eff, dpi)))
    pdf.save(dst, compress_streams=True, object_stream_mode=pikepdf.ObjectStreamMode.generate)
    after_total = os.path.getsize(dst)
    log('%s: %.1f MB -> %.1f MB (%d images resampled)' % (os.path.basename(src), before_total / 1e6, after_total / 1e6, changed))
    for pno, a, b, what in report:
        log('  page %3d  %7.2f MB -> %6.2f MB  %s' % (pno, a / 1e6, b / 1e6, what))
    return before_total, after_total, changed, report


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('src'); ap.add_argument('dst', nargs='?')
    ap.add_argument('--dpi', type=int, default=200, help='target resolution at the drawn size (default 200)')
    ap.add_argument('--quality', type=int, default=80, help='JPEG quality 1-95 (default 80)')
    ap.add_argument('--min-kb', type=int, default=200, help='leave images smaller than this alone (default 200)')
    a = ap.parse_args()
    dst = a.dst or os.path.splitext(a.src)[0] + '-compressed.pdf'
    if os.path.abspath(dst) == os.path.abspath(a.src):
        sys.exit('Refusing to overwrite the original.')
    shrink(a.src, dst, a.dpi, a.quality, a.min_kb)


if __name__ == '__main__':
    main()
