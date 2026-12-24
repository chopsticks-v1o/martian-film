import sys, glob, os
from PIL import Image, ImageDraw
d = sys.argv[1]
files = sorted(glob.glob(os.path.join(d, 't*.png')))
cols = int(sys.argv[2]) if len(sys.argv) > 2 else 4
w, h = 480, 270
rows = (len(files) + cols - 1) // cols
img = Image.new('RGB', (cols * w, rows * h), 'black')
dr = ImageDraw.Draw(img)
for i, f in enumerate(files):
    im = Image.open(f).convert('RGB').resize((w, h))
    x, y = i % cols * w, i // cols * h
    img.paste(im, (x, y))
    t = int(os.path.basename(f)[1:4])
    dr.text((x + 6, y + 4), f'{t // 60}:{t % 60:02d}', fill='white')
img.save(os.path.join(d, sys.argv[3] if len(sys.argv) > 3 else 'strip.png'))
print(len(files))
