export type UserRole = 'owner' | 'manager' | 'cashier';

export type NavSection =
  | 'overview'
  | 'festivals'
  | 'markets'
  | 'capi'
  | 'forecasting'
  | 'inventory'
  | 'suppliers'
  | 'purchases'
  | 'billing'
  | 'reports'
  | 'notifications'
  | 'settings';

export type ProductCategory =
  | 'Grains & Staples'
  | 'Oils & Ghee'
  | 'Spices & Dry Fruits'
  | 'Beverages & Snacks'
  | 'Home & Festive Goods'
  | 'Personal Care';

export type RegionName = 'Karnataka' | 'South India' | 'Rajasthan' | 'North India' | 'Maharashtra' | 'Pan-India';

export interface Shop {
  id: string;
  name: string;
  code: string;
  address: string;
  locality: string;
  city: string;
  state: string;
  regions: RegionName[];
  latitude: number;
  longitude: number;
  currency: 'INR';
  defaultBudget: number;
  safetyStockDays: number;
  ownerName: string;
  phone: string;
  gstNumber: string;
  dataOriginNote: string;
}

export interface Product {
  id: string;
  shopId: string;
  sku: string;
  barcode?: string;
  name: string;
  category: ProductCategory;
  unit: string;
  currentStock: number;
  reorderLevel: number;
  unitCost: number;
  sellingPrice: number;
  preferredSupplierId: string;
  lastUpdated: string;
  /** Daily sales records sorted chronologically ascending (YYYY-MM-DD -> qty sold). */
  dailySales: DailySalePoint[];
  /** Indicates whether history was imported via CSV by user or seeded reference series. */
  historySource: 'reference-demo' | 'user-csv' | 'pos-transactions';
}

export interface DailySalePoint {
  date: string; // YYYY-MM-DD
  qty: number;
}

export interface StockMovement {
  id: string;
  shopId: string;
  productId: string;
  productName: string;
  sku: string;
  type: 'sale' | 'purchase_receive' | 'manual_adjustment' | 'initial_seed';
  quantityDelta: number;
  balanceAfter: number;
  referenceId: string;
  note: string;
  createdAt: string;
  actorRole: UserRole;
}

export interface Supplier {
  id: string;
  shopId: string;
  name: string;
  contactPerson: string;
  phone: string;
  email: string;
  locality: string;
  city: string;
  leadTimeDays: number;
  active: boolean;
  reliabilityNote: string;
  categories: ProductCategory[];
  /** Optional SKU-specific quoted unit prices */
  skuQuotes: Record<string, { unitPrice: number; available: boolean; updatedAt: string }>;
}

export type PurchaseStatus = 'ordered' | 'partially_received' | 'received' | 'cancelled';

export interface PurchaseOrderLine {
  productId: string;
  sku: string;
  productName: string;
  unit: string;
  orderedQty: number;
  receivedQty: number;
  unitCost: number;
}

export interface PurchaseReceiptLog {
  id: string;
  receivedAt: string;
  receivedByRole: UserRole;
  note: string;
  lines: { productId: string; sku: string; qtyReceived: number }[];
}

export interface PurchaseOrder {
  id: string;
  poNumber: string;
  shopId: string;
  supplierId: string;
  supplierName: string;
  status: PurchaseStatus;
  createdAt: string;
  expectedDate: string;
  totalAmount: number;
  source: 'manual' | 'capi_recommendation';
  notes: string;
  lines: PurchaseOrderLine[];
  receiptLogs: PurchaseReceiptLog[];
}

export type PaymentMethod = 'UPI' | 'Cash' | 'Card' | 'Credit';

export interface InvoiceLine {
  productId: string;
  sku: string;
  productName: string;
  qty: number;
  unitPrice: number;
  /** Captured at time of sale so historical COGS is not confused with current inventory valuation. */
  unitCostAtSale: number;
  lineTotal: number;
}

export interface Invoice {
  id: string;
  invoiceNumber: string;
  shopId: string;
  customerName: string;
  customerPhone: string;
  paymentMethod: PaymentMethod;
  issuedAt: string; // ISO string
  subtotal: number;
  taxRate: number;
  taxAmount: number;
  discountAmount?: number;
  totalAmount: number;
  cogsTotal: number;
  lines: InvoiceLine[];
  status: 'paid' | 'pending';
  settledAt?: string;
  billedBy?: string;
}

export interface HeldBill {
  id: string;
  shopId: string;
  label: string;
  customerName: string;
  customerPhone: string;
  paymentMethod: PaymentMethod;
  taxRate: number;
  discountType: 'percent' | 'flat';
  discountValue: number;
  items: { productId: string; qty: number }[];
  savedAt: string;
}

export interface FestivalEvidenceRecord {
  year: number;
  shopId: string;
  category: ProductCategory;
  baselineAvgDailyQty: number;
  festivalAvgDailyQty: number;
  daysObserved: number;
}

export interface FestivalEvent {
  id: string;
  name: string;
  region: RegionName;
  type: 'festival' | 'seasonal';
  startDate: string; // YYYY-MM-DD
  endDate: string; // YYYY-MM-DD
  relevantCategories: ProductCategory[];
  procurementLeadBufferDays: number;
  notes: string;
  historicalEvidence: FestivalEvidenceRecord[];
}

export interface MarketLocation {
  id: string;
  name: string;
  locality: string;
  city: string;
  state: string;
  latitude: number;
  longitude: number;
  marketType: 'APMC Wholesale' | 'Regional Mandi' | 'Commercial Hub' | 'Distributor Cluster';
  operatingDays: string;
  sourceNote: string;
}

export interface MarketPriceObservation {
  id: string;
  marketId: string;
  sku: string;
  productName: string;
  unit: string;
  wholesaleUnitPrice: number;
  observedDate: string; // YYYY-MM-DD
  sourceLabel: string;
  reliability: 'reference_verified' | 'reference_stale' | 'unverified';
}

export interface AppNotification {
  id: string;
  shopId: string;
  category: 'low_stock' | 'festival_window' | 'purchase_pending' | 'market_data' | 'system';
  severity: 'info' | 'warning' | 'critical';
  title: string;
  message: string;
  createdAt: string;
  read: boolean;
  targetSection?: NavSection;
}

export interface SmartStockState {
  activeShopId: string;
  activeRole: UserRole;
  shops: Shop[];
  products: Product[];
  suppliers: Supplier[];
  purchaseOrders: PurchaseOrder[];
  invoices: Invoice[];
  stockMovements: StockMovement[];
  festivals: FestivalEvent[];
  marketLocations: MarketLocation[];
  marketPrices: MarketPriceObservation[];
  notifications: AppNotification[];
  /** Selected comparison market ID per shop */
  comparisonMarketByShop: Record<string, string>;
  /** Last saved budget per shop for CAPI */
  budgetByShop: Record<string, number>;
  /** Reference "today" date for deterministic testing and display (initialized to current local date). */
  referenceDate: string;
  /** Draft/held POS bills persisted per shop */
  heldBills?: HeldBill[];
}
