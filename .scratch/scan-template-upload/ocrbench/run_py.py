# Runs PaddleOCR (det+rec, lang=vi) and VietOCR (rec on Paddle's detected boxes) over img/*
import sys, os, glob, time
import numpy as np
from PIL import Image

root = sys.argv[1]
which = sys.argv[2:] or ['paddle', 'vietocr']
imgs = sorted(glob.glob(f'{root}/img/*.clean.png') + glob.glob(f'{root}/img/*.scan.jpg'))

def key_of(p):
    b = os.path.basename(p)
    tid, var = b.split('.')[0], b.split('.')[1]
    return tid, var

def reading_order(boxes):
    # boxes: list of (poly, text); group into lines by vertical centre, then left-to-right
    items = []
    for poly, txt in boxes:
        ys = [pt[1] for pt in poly]; xs = [pt[0] for pt in poly]
        items.append(((min(ys) + max(ys)) / 2, max(ys) - min(ys), min(xs), txt))
    items.sort()
    lines, cur, cy = [], [], None
    for yc, hgt, x, t in items:
        if cy is not None and abs(yc - cy) > 0.5 * hgt:
            lines.append(cur); cur = []
        cur.append((x, t)); cy = yc
    if cur: lines.append(cur)
    return '\n'.join(' '.join(t for _, t in sorted(l)) for l in lines)

def save(eng, p, text, secs):
    tid, var = key_of(p)
    d = f'{root}/out/{eng}'; os.makedirs(d, exist_ok=True)
    open(f'{d}/{tid}.{var}.txt', 'w', encoding='utf8').write(text)
    open(f'{d}/{tid}.{var}.time', 'w').write(f'{secs:.3f}')

from paddleocr import PaddleOCR
ocr = PaddleOCR(lang='vi', use_doc_orientation_classify=False, use_doc_unwarping=False, use_textline_orientation=False, enable_mkldnn=False)
print('paddle rec model:', getattr(ocr, 'text_recognition_model_name', '?'), flush=True)

vpred = None
if 'vietocr' in which:
    from vietocr.tool.predictor import Predictor
    from vietocr.tool.config import Cfg
    cfg = Cfg.load_config_from_name('vgg_transformer'); cfg['device'] = 'cpu'
    vpred = Predictor(cfg)

for p in imgs:
    t0 = time.time()
    r = ocr.predict(p)[0]
    t_paddle = time.time() - t0
    polys = [np.asarray(x).tolist() for x in r['rec_polys']]
    save('paddleocr_v5_vi', p, reading_order(list(zip(polys, r['rec_texts']))), t_paddle)
    if vpred:
        im = Image.open(p).convert('RGB')
        t1 = time.time()
        crops = []
        for poly in polys:
            xs = [q[0] for q in poly]; ys = [q[1] for q in poly]
            crops.append(im.crop((max(min(xs) - 3, 0), max(min(ys) - 3, 0), max(xs) + 3, max(ys) + 3)))
        texts = vpred.predict_batch(crops) if crops else []
        # VietOCR has no detector: time = Paddle detection share is approximated by the full Paddle time
        save('paddle_det+vietocr', p, reading_order(list(zip(polys, texts))), t_paddle + time.time() - t1)
    print('done', os.path.basename(p), flush=True)
