/** The top lines of a made-up receipt and the shop name a person would read off them. */
export interface ShopHeader {
  readonly lines: readonly string[];
  readonly expected: string;
}

/**
 * Header layouts seen on Bangladeshi till receipts: a greeting or slogan line, the trading name,
 * the company's legal name, branch and address lines, BIN, phone and invoice lines. Placeholder
 * numbers only.
 */
export const SHOP_HEADERS: readonly ShopHeader[] = [
  { lines: ['GREEN BASKET SUPER SHOP', 'Green Basket Retail Ltd.', 'Banani Branch, Dhaka-1213', 'BIN 000000000-0000'], expected: 'GREEN BASKET SUPER SHOP' },
  { lines: ['Welcome to', 'NOBANNO FAMILY MART', 'House 00, Road 0, Uttara', 'Mobile: 01700-000000'], expected: 'NOBANNO FAMILY MART' },
  { lines: ['Quality you can trust', 'FRESH CHOICE', 'Supermarket', 'Gulshan Avenue'], expected: 'FRESH CHOICE' },
  { lines: ['Nobel Trading Company Ltd.', 'SUNRISE SUPER SHOP', 'Mirpur 10 Outlet', 'VAT Reg 000000000'], expected: 'SUNRISE SUPER SHOP' },
  { lines: ['Bismillahir Rahmanir Rahim', 'Rahima Store', 'Proprietor: M. Rahman', 'Cell 01800-000000'], expected: 'Rahima Store' },
  { lines: ['CASH MEMO', 'City Health Pharmacy', 'Green Road, Dhaka', 'DGDA Lic 000000'], expected: 'City Health Pharmacy' },
  { lines: ['Thank you for shopping with', 'Bookmark Stationers', 'Nilkhet Book Market'], expected: 'Bookmark Stationers' },
  { lines: ['TRENDY CORNER', 'Fashion & Lifestyle', 'Level 3, Shop 000', 'Bashundhara City'], expected: 'TRENDY CORNER' },
  { lines: ['Retail Invoice', 'Kitchen Plus', 'Home & Kitchen Store', 'New Market'], expected: 'Kitchen Plus' },
  { lines: ['Shwapno', 'ACI Logistics Limited', 'Dhanmondi 27 Outlet', 'BIN 000000000'], expected: 'Shwapno' },
  { lines: ['Agora', 'Rahimafrooz Superstores Ltd', 'Gulshan 2', 'Tel 02-0000000'], expected: 'Agora' },
  { lines: ['Since 1998', 'MODERN MEDICINE CORNER', 'Opposite Medical College', 'Phone 01900-000000'], expected: 'MODERN MEDICINE CORNER' },
  { lines: ['Everyday low prices', 'Daily Bazar Express', 'Mohammadpur', 'BIN 000000000'], expected: 'Daily Bazar Express' },
  { lines: ['Jamuna Future Park', 'Level 2', 'Blue Sky Electronics', 'Hotline 09600-000000'], expected: 'Blue Sky Electronics' },
  { lines: ['M/S Hossain Enterprise', 'Wholesale & Retail', 'Chawkbazar'], expected: 'Hossain Enterprise' },
  { lines: ['Tax Invoice', 'Cafe Aroma', 'Coffee & Bakery', 'Road 00, Banani'], expected: 'Cafe Aroma' },
  { lines: ['Your neighbourhood shop', 'Lal Sobuj Store', 'Section 6, Mirpur'], expected: 'Lal Sobuj Store' },
  { lines: ['ORANGE TREE MART', 'A unit of Orange Tree Group', 'Bashundhara R/A'], expected: 'ORANGE TREE MART' },
  { lines: ['Shop No. 000', 'Karim Cloth Store', 'Gausia Market'], expected: 'Karim Cloth Store' },
  { lines: ['Fresh every day', 'Golden Crust Bakery', 'Dhanmondi'], expected: 'Golden Crust Bakery' },
  { lines: ['Customer Copy', 'Hello Mart', 'Shantinagar'], expected: 'Hello Mart' },
  { lines: ['Meena Bazar', 'Gemcon Group', 'Shyamoli Outlet'], expected: 'Meena Bazar' },
  { lines: ['Duplicate', 'Prime Diagnostic Centre', 'Mohakhali DOHS'], expected: 'Prime Diagnostic Centre' },
  { lines: ['Open 24 hours', 'Night Owl Pharmacy', 'Farmgate'], expected: 'Night Owl Pharmacy' },
];
