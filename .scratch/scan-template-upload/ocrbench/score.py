# Score OCR outputs in out/<engine>/<id>.<variant>.txt against gt/<id>.txt
# CER/WER over whitespace-normalised NFC text; also "diacritic-insensitive" CER to isolate tone/mark errors
import sys, os, glob, json, unicodedata, re
from collections import defaultdict

def norm(s):
    s = unicodedata.normalize('NFC', s)
    s = s.replace('–', '-').replace('—', '-').replace('“', '"').replace('”', '"')
    return re.sub(r'\s+', ' ', s).strip()

def strip_marks(s):
    s = unicodedata.normalize('NFD', s)
    s = ''.join(c for c in s if unicodedata.category(c) != 'Mn')
    return s.replace('đ', 'd').replace('Đ', 'D')

def lev(a, b):
    prev = list(range(len(b) + 1))
    for i, x in enumerate(a, 1):
        cur = [i]
        for j, y in enumerate(b, 1):
            cur.append(min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (x != y)))
        prev = cur
    return prev[-1]

root = sys.argv[1]
gt = {os.path.basename(p)[:-4]: norm(open(p, encoding='utf8').read()) for p in glob.glob(f'{root}/gt/*.txt')}
agg = defaultdict(lambda: [0, 0, 0, 0, 0, 0.0, 0])  # charErr, chars, wordErr, words, baseErr, secs, pages
for p in glob.glob(f'{root}/out/*/*.txt'):
    eng = os.path.basename(os.path.dirname(p))
    tid, var = os.path.basename(p)[:-4].rsplit('.', 1)
    hyp = norm(open(p, encoding='utf8').read())
    ref = gt[tid]
    k = (eng, var); a = agg[k]
    a[0] += lev(ref, hyp); a[1] += len(ref)
    a[2] += lev(ref.split(), hyp.split()); a[3] += len(ref.split())
    a[4] += lev(strip_marks(ref), strip_marks(hyp))
    tf = p[:-4] + '.time'
    if os.path.exists(tf): a[5] += float(open(tf).read()); a[6] += 1

print(f"{'engine':<22}{'variant':<8}{'CER%':>7}{'WER%':>7}{'CER_khong_dau%':>16}{'s/trang':>9}")
for (eng, var), a in sorted(agg.items()):
    print(f"{eng:<22}{var:<8}{100*a[0]/a[1]:>7.1f}{100*a[2]/a[3]:>7.1f}{100*a[4]/a[1]:>16.1f}{(a[5]/a[6] if a[6] else 0):>9.1f}")
