"""生成测试版图标：在原图左上角加琥珀色圆形角标 + 白色 T。
与标题栏的「测试版」徽标同色（#f5a524），各尺寸可辨。原图标文件不动，产物写入 build/test/。

用法：/tmp/imgenv/bin/python scripts/dev/gen-test-icons.py
（依赖 Pillow，仅此脚本需要；生成的图片提交进仓库，Pillow 不进项目依赖）
"""
import os, sys
from PIL import Image, ImageDraw, ImageFont

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..')
SRC_PNG = os.path.join(ROOT, 'build', 'icon.png')
OUT_DIR = os.path.join(ROOT, 'build', 'test')
ICONSET = os.path.join(OUT_DIR, 'icon.iconset')

AMBER = (245, 165, 36, 255)      # 与 App.css 的 .channel-badge 同色
AMBER_DARK = (201, 132, 16, 255) # 描边，让角标在浅色背景上也有轮廓
WHITE = (255, 255, 255, 255)

def make(size: int) -> Image.Image:
    """在 size×size 的原图上叠加角标。角标直径随尺寸缩放；小于 24px 时只保留圆点、不画字母。"""
    base = Image.open(SRC_PNG).convert('RGBA').resize((size, size), Image.LANCZOS)
    # 按逻辑 512px 设计，再等比缩放
    k = size / 512
    cx, cy, r = 112 * k, 112 * k, 86 * k
    badge = Image.new('RGBA', (size, size), (0, 0, 0, 0))
    d = ImageDraw.Draw(badge)
    pad = 3 * k
    d.ellipse([cx - r - pad, cy - r - pad, cx + r + pad, cy + r + pad], fill=AMBER_DARK)
    d.ellipse([cx - r, cy - r, cx + r, cy + r], fill=AMBER)
    if size >= 24:
        target_h = int(r * 1.25)              # 字母高度约为直径的 62%
        font = None
        for path in ('/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf',
                     '/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf',
                     '/usr/share/fonts/opentype/noto/NotoSans-Bold.ttf'):
            if os.path.exists(path):
                font = ImageFont.truetype(path, target_h)
                break
        if font is None:
            sys.exit('找不到可用的粗体字体（DejaVu / Liberation / Noto 任一）')
        # 用字形的墨迹框居中，而不是用行框——否则 T 会偏上
        l, t, rgt, b = d.textbbox((0, 0), 'T', font=font)
        tw, th = rgt - l, b - t
        d.text((cx - tw / 2 - l, cy - th / 2 - t), 'T', font=font, fill=WHITE)
    return Image.alpha_composite(base, badge)

SIZES = [16, 32, 64, 128, 256, 512, 1024]
# Electron 的 icon.iconset 约定（与现有 build/icon.iconset 一致）
NAMES = {16: ['icon_16x16.png'], 32: ['icon_32x32.png', 'icon_16x16@2x.png'], 64: ['icon_64x64.png', 'icon_32x32@2x.png'],
         128: ['icon_128x128.png'], 256: ['icon_256x256.png', 'icon_128x128@2x.png'],
         512: ['icon_512x512.png', 'icon_256x256@2x.png'], 1024: ['icon_512x512@2x.png', 'icon_1024x1024.png']}

def main():
    os.makedirs(ICONSET, exist_ok=True)
    images = {}
    for s in SIZES:
        img = make(s)
        images[s] = img
        for name in NAMES[s]:
            img.save(os.path.join(ICONSET, name), optimize=True)
    images[512].save(os.path.join(OUT_DIR, 'icon.png'), optimize=True)
    # 托盘图标单独一份（不与 icon.iconset 共用源文件，见 electron-builder.test.config.cjs 的 extraResources 说明）
    images[32].save(os.path.join(OUT_DIR, 'tray-icon.png'), optimize=True)
    # Windows ICO：与原 icon.ico 相同的多尺寸组合
    images[256].save(os.path.join(OUT_DIR, 'icon.ico'), format='ICO',
                     sizes=[(s, s) for s in (16, 24, 32, 48, 64, 128, 256)])
    for s in (256, 512):
        p = os.path.join(OUT_DIR, f'preview-{s}.png')
        images[s].save(p)
    for name in sorted(os.listdir(OUT_DIR)):
        p = os.path.join(OUT_DIR, name)
        if os.path.isfile(p):
            print(f'{os.path.getsize(p):>8}  build/test/{name}')
    print(f'{len(os.listdir(ICONSET)):>8}  files in build/test/icon.iconset')

if __name__ == '__main__':
    main()
