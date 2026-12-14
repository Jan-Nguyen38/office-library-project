# Simulate a typical office scan: 300->~200dpi downsample, slight skew, blur, noise, JPEG artifacts
import sys, glob, os, random
import numpy as np
from PIL import Image, ImageFilter

random.seed(42); np.random.seed(42)
d = sys.argv[1]
for p in glob.glob(os.path.join(d, '*.clean.png')):
    im = Image.open(p).convert('L')
    w, h = im.size
    im = im.resize((int(w * 0.8), int(h * 0.8)), Image.BILINEAR)
    im = im.rotate(random.choice([-1.2, -0.8, 0.8, 1.2]), resample=Image.BICUBIC, expand=True, fillcolor=255)
    im = im.filter(ImageFilter.GaussianBlur(0.9))
    a = np.asarray(im).astype(np.float32)
    a = a * 0.85 + 25 + np.random.normal(0, 12, a.shape)  # greyish paper + sensor noise
    im = Image.fromarray(np.clip(a, 0, 255).astype(np.uint8))
    out = p.replace('.clean.png', '.scan.jpg')
    im.save(out, quality=60)
    print(out)
