/**
 * SaudaPulse Tools — downloadable spreadsheet templates (warehouse stock, expenses), RU / KZ. Pure: returns sheet specs for
 * trade-sheet-io.writeXlsx and plain rows for CSV. Header names are chosen to be recognised by trade-table.js `autoMap`
 * (so a filled warehouse template can go straight into the Excel validator / duplicate remover).
 * Sample rows are examples only (valid GTINs, round numbers); the expense category list is generic bookkeeping, not tax advice.
 */
import { gtinCheckDigit } from './trade-barcode.js';

const gtin = (body) => body + gtinCheckDigit(body);
export const EXCEL_DATE = (y, m, d) => Math.round((Date.UTC(y, m - 1, d) - Date.UTC(1899, 11, 30)) / 86400000);
const ROWS = 200;   // formula rows pre-filled in the warehouse sheet
const EXP_ROWS = 1000;

const WH = {
  ru: {
    sheet: 'Склад', total: 'Итого', help: 'Как пользоваться',
    head: ['Артикул', 'Наименование', 'Штрихкод', 'Категория', 'Ед. изм.', 'Остаток', 'Мин. остаток', 'Закупочная цена, ₸', 'Стоимость остатка, ₸', 'Место хранения', 'Примечание'],
    unit: 'шт', samples: [['ПРИМЕР-001', 'Пример: футболка белая, M', gtin('487000000001'), 'Одежда', 'шт', 25, 5, 3500, 'A-1', ''], ['ПРИМЕР-002', 'Пример: чехол для телефона', gtin('487000000002'), 'Аксессуары', 'шт', 3, 10, 800, 'B-4', 'Пора заказать']],
    totals: ['Позиций с остатком', 'Единиц на складе', 'Стоимость остатков, ₸'],
    notes: ['Заполняйте лист «Склад», начиная со строки 2. Две строки с пометкой «ПРИМЕР» удалите.', 'Штрихкод и артикул храните как текст, чтобы Excel не обрезал нули в начале.', 'Столбец «Стоимость остатка» считается формулой: остаток × закупочная цена.', 'Файл можно загрузить в «Проверку Excel-файла с товарами» и «Удаление дублей» на saudapulse.kz — обработка идёт в вашем браузере.'],
  },
  kk: {
    sheet: 'Қойма', total: 'Жиынтығы', help: 'Қалай пайдалану',
    head: ['Артикул', 'Атауы', 'Штрихкод', 'Санат', 'Өлшем бірлігі', 'Қалдық', 'Ең аз қалдық', 'Сатып алу бағасы, ₸', 'Қалдық құны, ₸', 'Сақтау орны', 'Ескертпе'],
    unit: 'дана', samples: [['ҮЛГІ-001', 'Үлгі: ақ футболка, M', gtin('487000000001'), 'Киім', 'дана', 25, 5, 3500, 'A-1', ''], ['ҮЛГІ-002', 'Үлгі: телефон қабы', gtin('487000000002'), 'Аксессуарлар', 'дана', 3, 10, 800, 'B-4', 'Тапсырыс беру керек']],
    totals: ['Қалдығы бар позициялар', 'Қоймадағы бірлік саны', 'Қалдықтың құны, ₸'],
    notes: ['«Қойма» парағын 2-жолдан бастап толтырыңыз. «ҮЛГІ» деген екі жолды жойыңыз.', 'Штрихкод пен артикулді мәтін ретінде сақтаңыз, сонда Excel алдыңғы нөлдерді қиып тастамайды.', '«Қалдық құны» бағанасы формуламен есептеледі: қалдық × сатып алу бағасы.', 'Файлды saudapulse.kz сайтындағы «Тауар Excel файлын тексеру» және «Қайталануды жою» құралдарына жүктеуге болады — өңдеу браузеріңізде орындалады.'],
  },
  en: {
    sheet: 'Warehouse', total: 'Total', help: 'How to use',
    head: ['SKU', 'Name', 'Barcode', 'Category', 'Unit', 'In stock', 'Min. stock', 'Purchase price, ₸', 'Stock value, ₸', 'Storage location', 'Notes'],
    unit: 'pcs', samples: [['SAMPLE-001', 'Sample: white T-shirt, M', gtin('487000000001'), 'Clothing', 'pcs', 25, 5, 3500, 'A-1', ''], ['SAMPLE-002', 'Sample: phone case', gtin('487000000002'), 'Accessories', 'pcs', 3, 10, 800, 'B-4', 'Time to reorder']],
    totals: ['Items in stock', 'Units in warehouse', 'Stock value, ₸'],
    notes: ['Fill in the "Warehouse" sheet starting from row 2. Delete the two rows marked SAMPLE.', 'Keep barcode and SKU as text so Excel does not drop leading zeros.', 'The "Stock value" column is a formula: in stock × purchase price.', 'The file can be loaded into the product Excel check and duplicate remover tools on saudapulse.kz; processing happens in your browser.'],
  },
};
const EX = {
  ru: {
    sheet: 'Расходы', total: 'Итоги', help: 'Как пользоваться',
    head: ['Дата', 'Категория', 'Описание', 'Контрагент', 'Сумма, ₸', 'Способ оплаты', 'Документ №', 'Примечание'],
    cats: ['Закупка товара', 'Доставка и логистика', 'Реклама', 'Аренда', 'Зарплата', 'Налоги и взносы', 'Комиссии площадок и банков', 'Прочее'],
    pay: ['Карта', 'Наличные', 'Перевод'],
    samples: [[EXCEL_DATE(2026, 1, 15), 'Закупка товара', 'Пример: партия футболок', 'ТОО «Пример»', 350000, 'Перевод', '№ 12', ''], [EXCEL_DATE(2026, 1, 16), 'Реклама', 'Пример: продвижение карточек', 'Площадка', 25000, 'Карта', '', ''], [EXCEL_DATE(2026, 1, 20), 'Аренда', 'Пример: аренда склада', 'ИП «Пример»', 120000, 'Перевод', '№ 3', '']],
    totHead: ['Категория', 'Сумма, ₸', 'Доля, %'], totRow: 'Всего',
    notes: ['Записывайте каждый расход отдельной строкой на листе «Расходы», начиная со строки 2; примеры удалите.', 'Категория должна совпадать с названием на листе «Итоги» — тогда сумма попадёт в нужную строку. Свои категории добавляйте внизу списка на листе «Итоги».', 'Итоги и доли считаются формулами.', 'Список категорий — общий пример для учёта, а не налоговая или бухгалтерская рекомендация.'],
  },
  kk: {
    sheet: 'Шығыстар', total: 'Қорытынды', help: 'Қалай пайдалану',
    head: ['Күні', 'Санат', 'Сипаттама', 'Контрагент', 'Сомасы, ₸', 'Төлем тәсілі', 'Құжат №', 'Ескертпе'],
    cats: ['Тауар сатып алу', 'Жеткізу және логистика', 'Жарнама', 'Жалдау', 'Жалақы', 'Салықтар мен жарналар', 'Алаңдар мен банктердің комиссиялары', 'Басқа'],
    pay: ['Карта', 'Қолма-қол', 'Аударым'],
    samples: [[EXCEL_DATE(2026, 1, 15), 'Тауар сатып алу', 'Үлгі: футболка партиясы', '«Үлгі» ЖШС', 350000, 'Аударым', '№ 12', ''], [EXCEL_DATE(2026, 1, 16), 'Жарнама', 'Үлгі: карточкаларды жылжыту', 'Алаң', 25000, 'Карта', '', ''], [EXCEL_DATE(2026, 1, 20), 'Жалдау', 'Үлгі: қойманы жалдау', '«Үлгі» ЖК', 120000, 'Аударым', '№ 3', '']],
    totHead: ['Санат', 'Сомасы, ₸', 'Үлесі, %'], totRow: 'Барлығы',
    notes: ['Әр шығысты «Шығыстар» парағында жеке жолға 2-жолдан бастап жазыңыз; үлгілерді жойыңыз.', 'Санат «Қорытынды» парағындағы атаумен бірдей болуы керек — сонда сома дұрыс жолға түседі. Өз санаттарыңызды «Қорытынды» парағындағы тізімнің төменіне қосыңыз.', 'Қорытынды мен үлестер формуламен есептеледі.', 'Санаттар тізімі — есепке арналған жалпы үлгі, салықтық не бухгалтерлік ұсыныс емес.'],
  },
  en: {
    sheet: 'Expenses', total: 'Summary', help: 'How to use',
    head: ['Date', 'Category', 'Description', 'Counterparty', 'Amount, ₸', 'Payment method', 'Document No.', 'Notes'],
    cats: ['Goods purchase', 'Delivery and logistics', 'Advertising', 'Rent', 'Salaries', 'Taxes and contributions', 'Marketplace and bank fees', 'Other'],
    pay: ['Card', 'Cash', 'Transfer'],
    samples: [[EXCEL_DATE(2026, 1, 15), 'Goods purchase', 'Sample: batch of T-shirts', 'Sample LLC', 350000, 'Transfer', 'No. 12', ''], [EXCEL_DATE(2026, 1, 16), 'Advertising', 'Sample: listing promotion', 'Marketplace', 25000, 'Card', '', ''], [EXCEL_DATE(2026, 1, 20), 'Rent', 'Sample: warehouse rent', 'Sample sole trader', 120000, 'Transfer', 'No. 3', '']],
    totHead: ['Category', 'Amount, ₸', 'Share, %'], totRow: 'Total',
    notes: ['Record each expense on its own row of the "Expenses" sheet starting from row 2; delete the samples.', 'The category must match its name on the "Summary" sheet so the amount lands in the right row. Add your own categories at the bottom of the list on the "Summary" sheet.', 'Totals and shares are calculated by formulas.', 'The category list is a general bookkeeping example, not tax or accounting advice.'],
  },
};
const q = (name) => `'${name.replace(/'/g, "''")}'`;
const H = (arr) => arr.map((v) => ({ v, s: 'header' }));

/** @returns {{name:string, rows:any[][], widths?:number[], freezeHeader?:boolean}[]} for writeXlsx */
export function warehouseSheets(lang = 'ru') {
  const d = WH[lang] ?? WH.en, S = q(d.sheet);
  const rows = [H(d.head)];
  for (let r = 2; r <= ROWS + 1; r++) {
    const smp = d.samples[r - 2];
    const val = smp ? smp[5] * smp[7] : null;   // sample: stock × purchase price
    rows.push([smp?.[0] ?? '', smp?.[1] ?? '', smp ? { v: smp[2] } : '', smp?.[3] ?? '', smp?.[4] ?? '', smp ? smp[5] : null, smp ? smp[6] : null, smp ? { v: smp[7], s: 'money' } : null, { f: `IF(F${r}="","",F${r}*H${r})`, v: val ?? '', s: 'money' }, smp?.[8] ?? '', smp?.[9] ?? '']);
  }
  const f = (n) => `${S}!F2:F${ROWS + 1}`;
  const total = [[{ v: d.totals[0], s: 'bold' }, { f: `COUNTIF(${f()},">0")`, v: 2 }], [{ v: d.totals[1], s: 'bold' }, { f: `SUM(${f()})`, v: 28 }], [{ v: d.totals[2], s: 'bold' }, { f: `SUM(${S}!I2:I${ROWS + 1})`, v: 25 * 3500 + 3 * 800, s: 'money' }]];
  return [
    { name: d.sheet, rows, widths: [16, 34, 18, 16, 10, 10, 12, 18, 20, 16, 24], freezeHeader: true },
    { name: d.total, rows: total, widths: [30, 18] },
    { name: d.help, rows: d.notes.map((n) => [n]), widths: [110] },
  ];
}

export function expenseSheets(lang = 'ru') {
  const d = EX[lang] ?? EX.en, S = q(d.sheet);
  const rows = [H(d.head), ...d.samples.map((s) => [{ v: s[0], s: 'date' }, s[1], s[2], s[3], { v: s[4], s: 'money' }, s[5], s[6], s[7]])];
  const last = d.cats.length + 1;
  const sum = d.samples.reduce((a, s) => a + s[4], 0);
  const tot = [H(d.totHead), ...d.cats.map((c, i) => {
    const r = i + 2, v = d.samples.filter((s) => s[1] === c).reduce((a, s) => a + s[4], 0);
    return [c, { f: `SUMIF(${S}!$B$2:$B$${EXP_ROWS},A${r},${S}!$E$2:$E$${EXP_ROWS})`, v, s: 'money' }, { f: `IF(B${last + 1}=0,0,ROUND(B${r}/B${last + 1}*100,1))`, v: Math.round((v / sum) * 1000) / 10 }];
  }), [{ v: d.totRow, s: 'bold' }, { f: `SUM(B2:B${last})`, v: sum, s: 'money' }, { f: `SUM(C2:C${last})`, v: 100 }]];
  return [
    { name: d.sheet, rows, widths: [12, 28, 34, 24, 16, 16, 14, 24], freezeHeader: true },
    { name: d.total, rows: tot, widths: [36, 18, 12], freezeHeader: true },
    { name: d.help, rows: d.notes.map((n) => [n]), widths: [110] },
  ];
}

/** Plain rows for the CSV variant: header + sample rows (formula columns carry the computed sample values). */
export function warehouseCsvRows(lang = 'ru') {
  const d = WH[lang] ?? WH.en;
  return [d.head, ...d.samples.map((s) => [s[0], s[1], s[2], s[3], s[4], s[5], s[6], s[7], s[5] * s[7], s[8], s[9]])];
}
export function expenseCsvRows(lang = 'ru') {
  const d = EX[lang] ?? EX.en;
  return [d.head, ...d.samples.map((s) => { const dt = new Date(Date.UTC(1899, 11, 30) + s[0] * 86400000).toISOString().slice(0, 10); return [dt, s[1], s[2], s[3], s[4], s[5], s[6], s[7]]; })];
}
export const TEMPLATE_NAMES = Object.freeze({ warehouse: { ru: 'sklad-shablon', kk: 'qoima-ulgi', en: 'warehouse-template' }, expense: { ru: 'raskhody-shablon', kk: 'shygystar-ulgi', en: 'expense-template' } });
