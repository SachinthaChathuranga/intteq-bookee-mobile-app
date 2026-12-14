import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import PDFDocument from 'pdfkit';
import type { CashierService } from './cashier.service.js';

type Report = Awaited<ReturnType<CashierService['reports']>>;
export type ReportLanguage = 'en' | 'si' | 'ta';

const phrases = {
  en: ['Transaction report', 'Date', 'Barber', 'Customer', 'Amount', 'Method', 'Total', 'No transactions in this period'],
  si: ['ගනුදෙනු වාර්තාව', 'දිනය', 'ශිල්පියා', 'පාරිභෝගිකයා', 'මුදල', 'ගෙවීම', 'එකතුව', 'මෙම කාලයේ ගනුදෙනු නැත'],
  ta: ['பரிவர்த்தனை அறிக்கை', 'தேதி', 'நிபுணர்', 'வாடிக்கையாளர்', 'தொகை', 'முறை', 'மொத்தம்', 'இந்தக் காலத்தில் பரிவர்த்தனைகள் இல்லை'],
} as const;
const sinhalaPath = fileURLToPath(new URL('../../../fonts/NotoSansSinhala.ttf', import.meta.url));
const tamilPath = fileURLToPath(new URL('../../../fonts/NotoSansTamil.ttf', import.meta.url));
let sinhalaBuffer: Buffer | undefined;
let tamilBuffer: Buffer | undefined;
const fontBuffer = (script: 'Sinhala' | 'Tamil') => {
  if (script === 'Sinhala') return (sinhalaBuffer ??= readFileSync(sinhalaPath));
  return (tamilBuffer ??= readFileSync(tamilPath));
};
const widths = [78, 140, 140, 100, 65];
const rupees = (amount: number) => 'Rs. ' + new Intl.NumberFormat('en-LK', { maximumFractionDigits: 2 }).format(amount);

export function renderTransactionPdf(appName: string, from: string, to: string, transactions: Report['transactions'],
  language: ReportLanguage) {
  const strings = phrases[language];
  const document = new PDFDocument({ size: 'A4', margin: 36, autoFirstPage: false,
    info: { Title: strings[0], Author: appName } });
  const registered = new Set<'Sinhala' | 'Tamil'>();
  const chunks: Buffer[] = [];
  const result = new Promise<Buffer>((resolve, reject) => {
    document.on('data', (chunk: Buffer) => chunks.push(chunk));
    document.on('end', () => resolve(Buffer.concat(chunks)));
    document.on('error', reject);
  });

  function write(text: string, x: number, y: number, width: number, size: number, align: 'left' | 'right' = 'left') {
    const font = /\p{Script=Sinhala}/u.test(text) ? 'Sinhala' : /\p{Script=Tamil}/u.test(text) ? 'Tamil' : 'Helvetica';
    if ((font === 'Sinhala' || font === 'Tamil') && !registered.has(font)) {
      document.registerFont(font, fontBuffer(font));
      registered.add(font);
    }
    document.font(font).fontSize(size).text(text, x, y, { width, align, lineBreak: false, ellipsis: true });
  }

  function row(values: readonly string[], y: number) {
    let x = 36;
    for (const [index, value] of values.entries()) {
      write(value, x, y, widths[index] - 8, 9, index === 3 ? 'right' : 'left');
      x += widths[index];
    }
  }

  function page() {
    document.addPage();
    document.fillColor('#17213b');
    write(appName, 36, 36, 523, 12);
    write(strings[0], 36, 57, 523, 22);
    write(from + ' - ' + to, 36, 89, 523, 10);
    document.rect(36, 115, 523, 24).fill('#e8eef8');
    document.fillColor('#17213b');
    row(strings.slice(1, 6), 123);
    return 147;
  }

  let y = page();
  let total = 0;
  if (!transactions.length) write(strings[7], 36, y, 523, 11);
  for (const [index, transaction] of transactions.entries()) {
    if (y > 772) y = page();
    if (index % 2 === 0) document.rect(36, y - 4, 523, 19).fill('#f5f7fa');
    document.fillColor('#17213b');
    const amount = Number(transaction.amountLkr);
    total += Math.round(amount * 100);
    row([String(transaction.date),String(transaction.barberName ?? ''),String(transaction.customerName ?? ''),
      rupees(amount),String(transaction.method ?? '')],y);
    y += 19;
  }
  if (y > 750) y = page();
  write(strings[6] + '  ' + rupees(total / 100), 36, y + 20, 523, 12, 'right');
  document.end();
  return result;
}
