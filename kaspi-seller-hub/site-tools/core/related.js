/**
 * SaudaPulse Tools — internal cross-linking map (pure data, no imports, no side effects).
 *
 * Every tool lists 4 related tools (same job first, then the next step of a seller's workflow).
 * The shell renders them at run time and the build renders the same HTML into the static page,
 * so crawlers and visitors see identical links. tests/unit/seo-trust.test.mjs asserts: every
 * slug is a registered tool, no self-links, no duplicates, no orphan (every tool has inbound links).
 */
export const RELATED = Object.freeze({
  'kaspi-profit': ['commission', 'min-price', 'marketplace-compare', 'margin'],
  'wb-profit': ['ozon-profit', 'commission', 'marketplace-compare', 'delivery'],
  'ozon-profit': ['wb-profit', 'commission', 'marketplace-compare', 'delivery'],
  'commission': ['kaspi-profit', 'min-price', 'delivery', 'discount'],
  'delivery': ['commission', 'kaspi-profit', 'min-price', 'preorder'],
  'min-price': ['kaspi-profit', 'break-even', 'discount', 'margin'],
  'discount': ['min-price', 'kaspi-profit', 'markup', 'margin'],
  'pdf-merger': ['barcode-generator', 'price-tag-generator', 'warehouse-template', 'excel-validator'],
  'ad-roas-acos': ['roi', 'break-even', 'kaspi-profit', 'revenue-forecast'],
  'break-even': ['min-price', 'profit-planning', 'margin', 'ad-roas-acos'],
  'marketplace-compare': ['kaspi-profit', 'wb-profit', 'ozon-profit', 'commission'],
  'preorder': ['working-capital', 'procurement-calculator', 'delivery', 'kaspi-profit'],
  'margin': ['markup', 'roi', 'min-price', 'profit-planning'],
  'markup': ['margin', 'discount', 'min-price', 'roi'],
  'roi': ['margin', 'ad-roas-acos', 'profit-planning', 'working-capital'],
  'kz-tax-load': ['profit-planning', 'kaspi-profit', 'revenue-forecast', 'expense-template'],
  'working-capital': ['inventory-turnover', 'preorder', 'procurement-calculator', 'revenue-forecast'],
  'inventory-turnover': ['working-capital', 'assortment-abc', 'procurement-calculator', 'warehouse-template'],
  'revenue-forecast': ['profit-planning', 'working-capital', 'break-even', 'kz-tax-load'],
  'profit-planning': ['revenue-forecast', 'break-even', 'kz-tax-load', 'margin'],
  'barcode-generator': ['price-tag-generator', 'nkt-helper', 'qr-generator', 'excel-validator'],
  'price-tag-generator': ['barcode-generator', 'qr-generator', 'pdf-merger', 'excel-validator'],
  'qr-generator': ['barcode-generator', 'price-tag-generator', 'pdf-merger', 'nkt-helper'],
  'nkt-helper': ['barcode-generator', 'excel-validator', 'duplicate-remover', 'price-tag-generator'],
  'excel-validator': ['duplicate-remover', 'nkt-helper', 'assortment-abc', 'price-tag-generator'],
  'duplicate-remover': ['excel-validator', 'assortment-abc', 'nkt-helper', 'warehouse-template'],
  'procurement-calculator': ['working-capital', 'inventory-turnover', 'preorder', 'warehouse-template'],
  'warehouse-template': ['expense-template', 'procurement-calculator', 'pdf-merger', 'assortment-abc'],
  'expense-template': ['warehouse-template', 'kz-tax-load', 'profit-planning', 'break-even'],
  'assortment-abc': ['inventory-turnover', 'excel-validator', 'duplicate-remover', 'procurement-calculator'],
});

export const relatedSlugs = (slug) => RELATED[slug] || [];
