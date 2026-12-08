"""Generates the synthetic receipt photos in tests/fixtures/receipts.

A 42-item supershop receipt is drawn, then "photographed" as three overlapping,
slightly tilted, blurred and noisy parts plus one tall photo of the whole receipt.
The receipt is made up; no real shop, person or purchase is shown.

Needs Pillow and the DejaVu Sans Mono font. Usage: python3 scripts/make-test-receipt.py
"""
import pathlib
from PIL import Image, ImageDraw, ImageFont, ImageFilter
import random, json

OUT = str(pathlib.Path(__file__).resolve().parent.parent / 'tests' / 'fixtures' / 'receipts')
random.seed(7)
FONT = ImageFont.truetype('/usr/share/fonts/truetype/dejavu/DejaVuSansMono.ttf', 30)
BOLD = ImageFont.truetype('/usr/share/fonts/truetype/dejavu/DejaVuSansMono-Bold.ttf', 40)
W = 46
QTY_COL, RATE_END = 22, 35
names = ["Chinigura Rice 2kg","Full Cream Milk 1L","Sunflower Oil 5L","Masoor Dal 1kg","White Sugar 1kg","Sea Salt 500g","Atta Flour 2kg","Brown Eggs 12pcs","Table Butter 200g","Mozzarella 200g","Sweet Yogurt 500g","Black Tea 400g","Coffee Jar 200g","Mango Juice 1L","Drinking Water 5L","Cheese Puffs 80g","Cream Biscuit 300g","Tomato Sauce 1kg","Soy Sauce 500ml","Egg Noodles 4 Pack","Dish Soap 750ml","Detergent 2kg","Beauty Soap 125g","Hair Shampoo 400ml","Mint Toothpaste 150g","Facial Tissue 2 Box","Kitchen Roll 4pcs","Trash Bags 30pcs","Hand Wash 250ml","Glass Cleaner 500ml","Ball Point Pen 10pcs","Cashew Nuts 250g","Total Care Paste 100g","Red Onion Loose","Green Chili Loose","Local Potato Loose","Chicken Breast","Beef Bone-in","Rui Fish Cut","Coriander Bunch","Lemon 4pcs","Banana Dozen"]
items = []
for n in names:
    loose = n.endswith('Loose') or n in ("Chicken Breast","Beef Bone-in","Rui Fish Cut")
    qm = random.choice([750, 1250, 1500, 2250]) if loose else random.choice([1000,1000,1000,2000,3000])
    rate = random.randrange(2000, 85000, 250)
    items.append((n, qm, rate, round(qm * rate / 1000)))
def money(m):
    s = '-' if m < 0 else ''; m = abs(m)
    return f"{s}{m//100:,}.{m%100:02d}"
def qty(qm): return str(qm//1000) if qm % 1000 == 0 else f"{qm/1000:.3f}"
sub = sum(t for *_, t in items); disc = 12500; vat = round(sub * 5 / 105)
net_raw = sub - disc; net = round(net_raw / 100) * 100; rounding = net - net_raw
cash = ((net//100000)+1)*100000
lines = []
def c(t): lines.append(('c', t))
def lr(l, r, bold=False): lines.append(('b' if bold else 'lr', l, r))
c('GREEN BASKET SUPER SHOP'); c('Green Basket Retail Ltd.'); c('Banani Branch, Dhaka-1213'); c('BIN 004512789-0203  Mushak 6.3')
lr('Invoice No: 88213045', 'Date: 06/12/2026'); lr('Cashier: Nusrat', 'Time: 19:42'); lines.append(('rule',))
lines.append(('row', 'Item', 'Qty', 'Rate', 'Amount')); lines.append(('rule',))
for n, qm, rate, total in items: lines.append(('row', n, qty(qm), money(rate), money(total)))
lines.append(('rule',)); lr('Sub Total', money(sub)); lr('Discount', money(disc)); lr('VAT (Incl.)', money(vat))
if rounding: lr('Rounding', money(rounding))
lr('Net Payable', money(net), True); lr('Cash', money(cash)); lr('Change', money(cash - net))
lr(f'Total Items: {len(items)}', ''); c('Thank you. Please come again.')
PITCH = 46; CH = FONT.getlength('M'); PAD = 60; INK = (25, 25, 25)
width = int(PAD*2 + W*CH); height = PAD*2 + len(lines)*PITCH
img = Image.new('RGB', (width, height), (250, 249, 244)); d = ImageDraw.Draw(img)
y = PAD
for ln in lines:
    k = ln[0]
    if k == 'c': d.text(((width - FONT.getlength(ln[1]))/2, y), ln[1], font=FONT, fill=INK)
    elif k == 'rule': d.text((PAD, y), '-'*W, font=FONT, fill=INK)
    elif k in ('lr','b'):
        f = BOLD if k == 'b' else FONT; dy = 6 if k == 'b' else 0
        d.text((PAD, y - dy), ln[1], font=f, fill=INK); d.text((width - PAD - f.getlength(ln[2]), y - dy), ln[2], font=f, fill=INK)
    else:
        _, n, q, r, a = ln
        d.text((PAD, y), n, font=FONT, fill=INK); d.text((PAD + QTY_COL*CH, y), q, font=FONT, fill=INK)
        d.text((PAD + RATE_END*CH - FONT.getlength(r), y), r, font=FONT, fill=INK); d.text((width - PAD - FONT.getlength(a), y), a, font=FONT, fill=INK)
    y += PITCH
TABLE = (92, 74, 58)
def photo(top_line, bottom_line, angle, name, scale=1.0):
    top = max(0, PAD + top_line*PITCH - 20); bottom = min(height, PAD + bottom_line*PITCH + 14)
    crop = img.crop((0, top, width, bottom))
    crop = crop.resize((int(crop.width*scale), int(crop.height*scale)), Image.LANCZOS)
    table = Image.new('RGB', (crop.width + 260, crop.height + 200), TABLE)
    rot = crop.rotate(angle, expand=True, resample=Image.BICUBIC, fillcolor=TABLE)
    table.paste(rot, ((table.width - rot.width)//2, (table.height - rot.height)//2))
    table = table.filter(ImageFilter.GaussianBlur(0.7))
    px = table.load()
    for _ in range(table.width*table.height//40):
        x, yy = random.randrange(table.width), random.randrange(table.height); r,g,b = px[x,yy]; nz = random.randint(-18,18)
        px[x,yy] = (max(0,min(255,r+nz)),max(0,min(255,g+nz)),max(0,min(255,b+nz)))
    table.save(f'{OUT}/{name}.jpg', quality=88)
    return table.size
n = len(lines)
sizes = {'green-basket-1': photo(0, 22, 1.5, 'green-basket-1'), 'green-basket-2': photo(19, 41, -2.0, 'green-basket-2', 1.15), 'green-basket-3': photo(38, n, 1.0, 'green-basket-3', 0.9), 'green-basket-whole': photo(0, n, 0.5, 'green-basket-whole')}
json.dump({'merchant': 'GREEN BASKET SUPER SHOP', 'date': '2026-12-06', 'items': len(items), 'sub': money(sub), 'disc': money(disc), 'vat': money(vat), 'rounding': money(rounding), 'net': money(net), 'printed_lines': n, 'sizes': sizes, 'item_totals': [money(t) for *_, t in items]}, open(f'{OUT}/expected.json','w'), indent=1)
print({k: v for k, v in json.load(open(f'{OUT}/expected.json')).items() if k != 'item_totals'})
