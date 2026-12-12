import type { DefaultCategoryId } from '@/domain/category/default-categories';

/** One made-up receipt: its printed shop name and item lines, each with the category it belongs in. */
export interface LineReceipt {
  readonly shop: string;
  readonly lines: readonly { readonly name: string; readonly expected: DefaultCategoryId }[];
}

const g: DefaultCategoryId = 'cat_groceries';
const h: DefaultCategoryId = 'cat_household';
const p: DefaultCategoryId = 'cat_personal_care';
const m: DefaultCategoryId = 'cat_healthcare';
const e: DefaultCategoryId = 'cat_education';
const s: DefaultCategoryId = 'cat_shopping';

/**
 * Item names as a Latin text reader returns them: upper and mixed case, pack sizes, short forms.
 * The expected categories follow the app's own item kinds (`src/domain/lines/item-kinds.ts`):
 * snacks and drinks are groceries, baby goods are family.
 */
export const LINE_RECEIPTS: readonly LineReceipt[] = [
  {
    shop: 'Green Basket Super Shop',
    lines: [
      { name: 'Chinigura Rice 2kg', expected: g },
      { name: 'Full Cream Milk 1L', expected: g },
      { name: 'Sunflower Oil 5L', expected: g },
      { name: 'Masoor Dal 1kg', expected: g },
      { name: 'Brown Eggs 12pcs', expected: g },
      { name: 'Dish Soap 750ml', expected: h },
      { name: 'Hair Shampoo 400ml', expected: p },
      { name: 'Mint Toothpaste 150g', expected: p },
      { name: 'Kitchen Roll 4pcs', expected: h },
      { name: 'Ball Point Pen 10pcs', expected: e },
    ],
  },
  {
    shop: 'Nobanno Family Mart',
    lines: [
      { name: 'MINIKET CHAL 5KG', expected: g },
      { name: 'DESHI PEYAJ 1KG', expected: g },
      { name: 'RUI MACH 1.2KG', expected: g },
      { name: 'BROILER MURGI', expected: g },
      { name: 'ATTA LOOSE 2KG', expected: g },
      { name: 'TOILET CLEANER 500ML', expected: h },
      { name: 'MOSQUITO COIL 10PC', expected: h },
      { name: 'BABY DIAPER M 32', expected: 'cat_family' },
    ],
  },
  {
    shop: 'Daily Needs Store',
    lines: [
      { name: 'Instant Noodles Masala 8 Pack', expected: g },
      { name: 'Potato Chips Salted 52g', expected: g },
      { name: 'Chocolate Bar 40g', expected: g },
      { name: 'Cola 1.25L', expected: g },
      { name: 'Mineral Water 1.5L', expected: g },
      { name: 'Aluminium Foil 25ft', expected: h },
      { name: 'Hand Sanitizer 200ml', expected: p },
      { name: 'AA Battery 4pc', expected: h },
    ],
  },
  {
    shop: 'Fresh Choice Supermarket',
    lines: [
      { name: 'Frozen Paratha 20pcs', expected: g },
      { name: 'Chicken Sausage 340g', expected: g },
      { name: 'Mozzarella Cheese 200g', expected: g },
      { name: 'Greek Yogurt 400g', expected: g },
      { name: 'Olive Oil Extra Virgin 500ml', expected: g },
      { name: 'Oats Rolled 1kg', expected: g },
      { name: 'Body Lotion 400ml', expected: p },
      { name: 'Floor Cleaner Lemon 1L', expected: h },
      { name: 'Garbage Bag Large 30pcs', expected: h },
    ],
  },
  {
    shop: 'Rahima Store',
    lines: [
      { name: 'Tea Leaf 400g', expected: g },
      { name: 'Condensed Milk 397g', expected: g },
      { name: 'Turmeric Powder 200g', expected: g },
      { name: 'Chili Powder 200g', expected: g },
      { name: 'Semai Vermicelli 200g', expected: g },
      { name: 'Laundry Soap Bar', expected: h },
      { name: 'Matchbox 10pc', expected: h },
    ],
  },
  {
    shop: 'City Health Pharmacy',
    lines: [
      { name: 'Paracetamol 500mg 10 Tab', expected: m },
      { name: 'Omeprazole 20mg Cap', expected: m },
      { name: 'ORS Sachet 5pcs', expected: m },
      { name: 'Antiseptic Liquid 100ml', expected: m },
      { name: 'Bandage Roll', expected: m },
      { name: 'Vitamin C Chewable', expected: m },
      { name: 'Face Mask 50pcs', expected: m },
    ],
  },
  {
    shop: 'Bookmark Stationers',
    lines: [
      { name: 'A4 Paper Ream', expected: e },
      { name: 'Exercise Khata 200pg', expected: e },
      { name: 'Geometry Box', expected: e },
      { name: 'Highlighter Set', expected: e },
      { name: 'Physics Guide Class 9', expected: e },
    ],
  },
  {
    shop: 'Trendy Corner',
    lines: [
      { name: 'Cotton T-Shirt M', expected: s },
      { name: 'Denim Jeans 32', expected: s },
      { name: 'Ladies Sandal 37', expected: s },
      { name: 'Leather Belt', expected: s },
      { name: 'USB-C Cable 1m', expected: s },
    ],
  },
  {
    shop: 'Sunrise Super Shop',
    lines: [
      { name: 'Beef Bone In 1kg', expected: g },
      { name: 'Hilsa Fish 1pc', expected: g },
      { name: 'Green Chili 250g', expected: g },
      { name: 'Lemon 4pcs', expected: g },
      { name: 'Soybean Oil 2L', expected: g },
      { name: 'Detergent Powder 1kg', expected: h },
      { name: 'Shaving Foam 200ml', expected: p },
      { name: 'Sanitary Napkin Regular', expected: p },
      { name: 'Biscuit Family Pack', expected: g },
      { name: 'Mango Juice 1L', expected: g },
    ],
  },
  {
    shop: 'Kitchen Plus',
    lines: [
      { name: 'Non Stick Fry Pan 24cm', expected: h },
      { name: 'Plastic Bucket 20L', expected: h },
      { name: 'Steel Spoon Set', expected: h },
      { name: 'LED Bulb 12W', expected: h },
      { name: 'Broom Soft', expected: h },
    ],
  },
];
