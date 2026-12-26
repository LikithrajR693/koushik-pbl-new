import type { SmartStockState } from '../types/domain';
import { createInitialSeedState } from './seedData';

const STORAGE_KEY = 'smartstock_2_0_workspace_v1';

const DEMO_BARCODES_BY_SKU: Record<string, string> = {
  'RICE-SM-25': '8901234560012',
  'OIL-SF-1L': '8901234560029',
  'GHEE-PW-500': '8901234560036',
  'JAG-ORG-1K': '8901234560043',
  'ALM-CA-500': '8901234560050',
  'CARD-GR-100': '8901234560067',
  'COF-FL-500': '8901234560074',
  'DIYA-CL-12': '8901234560081',
  'TEA-AS-500': '8901234560098',
  'SOAP-SW-4P': '8901234560104',
  'CAS-W320-500': '8901234560111',
  'ATTA-SH-10': '8901234560128',
  'RICE-BS-5K': '8901234560135',
  'BOX-GFT-10': '8901234560142',
  'SAF-KS-1G': '8901234560159',
};

function attachMissingBarcodes(state: SmartStockState): SmartStockState {
  return {
    ...state,
    products: state.products.map((p) =>
      p.barcode ? p : { ...p, barcode: DEMO_BARCODES_BY_SKU[p.sku] }
    ),
  };
}

export function loadWorkspaceState(): SmartStockState {
  const seed = attachMissingBarcodes(createInitialSeedState());
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      return seed;
    }
    const parsed = JSON.parse(raw) as Partial<SmartStockState>;
    if (!parsed || !Array.isArray(parsed.shops) || parsed.shops.length === 0) {
      return seed;
    }
    return attachMissingBarcodes({
      ...seed,
      ...parsed,
      products: Array.isArray(parsed.products) ? parsed.products : seed.products,
      suppliers: Array.isArray(parsed.suppliers) ? parsed.suppliers : seed.suppliers,
      purchaseOrders: Array.isArray(parsed.purchaseOrders) ? parsed.purchaseOrders : seed.purchaseOrders,
      invoices: Array.isArray(parsed.invoices) ? parsed.invoices : seed.invoices,
      heldBills: Array.isArray(parsed.heldBills) ? parsed.heldBills : seed.heldBills,
      stockMovements: Array.isArray(parsed.stockMovements) ? parsed.stockMovements : seed.stockMovements,
      festivals: Array.isArray(parsed.festivals) ? parsed.festivals : seed.festivals,
      marketLocations: Array.isArray(parsed.marketLocations) ? parsed.marketLocations : seed.marketLocations,
      marketPrices: Array.isArray(parsed.marketPrices) ? parsed.marketPrices : seed.marketPrices,
      notifications: Array.isArray(parsed.notifications) ? parsed.notifications : seed.notifications,
    });
  } catch {
    return seed;
  }
}

export function saveWorkspaceState(state: SmartStockState): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Ignore storage quota errors gracefully in restricted sandboxes
  }
}

export function resetWorkspaceState(): SmartStockState {
  const fresh = attachMissingBarcodes(createInitialSeedState());
  saveWorkspaceState(fresh);
  return fresh;
}
