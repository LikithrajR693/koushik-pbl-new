import React, { useCallback, useEffect, useMemo, useState } from 'react';
import type {
  AppNotification,
  DailySalePoint,
  FestivalEvent,
  HeldBill,
  Invoice,
  MarketPriceObservation,
  NavSection,
  PaymentMethod,
  Product,
  ProductCategory,
  PurchaseOrder,
  Shop,
  SmartStockState,
  StockMovement,
  Supplier,
  UserRole,
} from './types/domain';
import {
  clearActiveSession,
  loadActiveSession,
  type AuthSession,
} from './lib/auth';
import type { SyncStatus } from './lib/workspace';
import { loadWorkspaceState, freshWorkspace, saveWorkspaceState } from './lib/storage';
import { analyzeFestivalsForShop, MARKET_STALE_DAYS_THRESHOLD } from './lib/engines';
import { addDays, daysBetween, uid, toIsoDate } from './lib/utils';
import { AppShell } from './components/layout/AppShell';
import { LoginView } from './components/views/LoginView';
import { Toast } from './components/ui/Primitives';
import { OverviewView } from './components/views/OverviewView';
import { FestivalsView } from './components/views/FestivalsView';
import { MarketsView } from './components/views/MarketsView';
import { CapiView } from './components/views/CapiView';
import { ForecastingView } from './components/views/ForecastingView';
import { InventoryView } from './components/views/InventoryView';
import { SuppliersView } from './components/views/SuppliersView';
import { PurchasesView } from './components/views/PurchasesView';
import { BillingView } from './components/views/BillingView';
import { ReportsView } from './components/views/ReportsView';
import { NotificationsView } from './components/views/NotificationsView';
import { SettingsAuditView } from './components/views/SettingsAuditView';

const hasCloud = () => {
  try { return !!sessionStorage.getItem('smartstock-cloud-until'); }
  catch { return false; }
};

export default function App() {
  const [session, setSession] = useState<AuthSession | null>(() => hasCloud() ? null : loadActiveSession());
  const [starting, setStarting] = useState(hasCloud);
  const [failed, setFailed] = useState(false);
  const [shops] = useState(() => freshWorkspace().shops);

  useEffect(() => {
    if (!starting) return;
    let cancelled = false;
    import('./lib/cloud').then(m => m.restoreCloud()).then(user => {
      if (!cancelled) setSession(user);
    }).catch(() => { if (!cancelled) setFailed(true); })
      .finally(() => { if (!cancelled) setStarting(false); });
    return () => {cancelled=true};
  },[starting]);

  const signOut = useCallback(() => {
    clearActiveSession();
    if (session?.cloud || hasCloud()) {
      try { sessionStorage.removeItem('smartstock-cloud-until'); } catch {}
      void import('./lib/cloud').then(m=>m.leaveCloud()).catch(()=>{});
    }
    setSession(null);
    setFailed(false);
  },[session]);

  if (starting) return <p role="status" className="p-8 text-teal-900">Opening your workspace…</p>;
  if (failed) return <main className="mx-auto max-w-md p-8 space-y-4">
    <p role="alert">Could not load your cloud data. Check your connection and try again.</p>
    <button className="mr-5 underline" onClick={()=>location.reload()}>Retry</button>
    <button className="underline" onClick={signOut}>Sign out</button>
  </main>;
  if (!session) return <LoginView shops={shops} onAuthenticated={setSession} />;
  return <Workspace key={session.userId} session={session} closeSession={signOut} />;
}

function Workspace({session,closeSession}:{session:AuthSession; closeSession:()=>void}) {
  const cloud = session.cloud;
  const [stored, setState] = useState<SmartStockState>(() => {
    if (cloud) return cloud.initial;
    const local = loadWorkspaceState();
    return {...local,activeRole:session.role,
      activeShopId:session.assignedShopId==='all' ? local.activeShopId : session.assignedShopId};
  });
  // Keep reporting dates current, without saving a new revision when a device merely opens the app.
  const [today, setToday] = useState(() => toIsoDate(new Date()));
  useEffect(() => {
    const refresh = () => setToday(toIsoDate(new Date()));
    const timer = window.setInterval(refresh, 60000);
    window.addEventListener('focus', refresh);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('focus',refresh);
    };
  },[]);
  const state = useMemo(()=>({...stored, referenceDate:today}),[stored,today]);
  const [activeSection, setActiveSection] = useState<NavSection>(session.role==='cashier'?'billing':'overview');
  const [toast, setToast] = useState<{ message: string; tone: 'info' | 'success' | 'error' } | null>(null);
  const [sync, setSync] = useState<SyncStatus>('saved');

  useEffect(() => cloud?.subscribe(setSync, remote => {
    setState(remote);
    setToast({message:'Workspace updated from another session.', tone:'info'});
  }),[cloud]);

  useEffect(() => {
    if (cloud) cloud.save(stored);
    else setSync(saveWorkspaceState(state) ? 'saved' : 'error');
  },[cloud,stored,state]);

  useEffect(() => {
    const unload = (event: BeforeUnloadEvent) => {
      if (cloud?.dirty() || (!cloud && sync === 'error')) {
        event.preventDefault();
        event.returnValue = true;
      }
    };
    window.addEventListener('beforeunload',unload);
    return () => window.removeEventListener('beforeunload',unload);
  },[cloud,sync]);

  useEffect(() => {
    const expiry = window.setTimeout(closeSession,Math.max(0,session.expiresAt-Date.now()));
    return () => clearTimeout(expiry);
  },[session,closeSession]);

  const handleSignOut = () => {
    if ((cloud?.dirty() || (!cloud && sync === 'error')) &&
      !window.confirm('Changes have not been saved. Sign out and discard them?')) return;
    closeSession();
  };
  const backup = () => {
    const link = document.createElement('a');
    link.href = URL.createObjectURL(new Blob([JSON.stringify(state)], {type:'application/json'}));
    link.download = 'smartstock-workspace.json';
    link.click();
    setTimeout(()=>URL.revokeObjectURL(link.href),1000);
  };

  const notify = useCallback((message: string, tone: 'info' | 'success' | 'error' = 'success') => {
    setToast({ message, tone });
  }, []);

  const activeShop = useMemo(() => {
    const preferredId =
      session && session.assignedShopId !== 'all'
        ? session.assignedShopId
        : state.activeShopId;
    return state.shops.find((s) => s.id === preferredId) || state.shops[0];
  }, [session, state.shops, state.activeShopId]);

  const effectiveRole: UserRole =
    session && session.role !== 'owner' ? session.role : state.activeRole;

  const nextDocNumber = (prefix: string, existingNumbers: string[]) => {
    const taken = new Set(existingNumbers);
    for (let attempt = 0; attempt < 20; attempt++) {
      const candidate = `${prefix}-${Math.floor(1000 + Math.random() * 8999)}`;
      if (!taken.has(candidate)) return candidate;
    }
    return `${prefix}-${Date.now().toString(36).toUpperCase().slice(-5)}`;
  };

  const selectedMarketId =
    state.comparisonMarketByShop[activeShop.id] || state.marketLocations[0]?.id || '';
  const shopBudget =
    state.budgetByShop[activeShop.id] ?? activeShop.defaultBudget;

  const unreadCount = useMemo(
    () =>
      state.notifications.filter((n) => n.shopId === activeShop.id && !n.read).length,
    [state.notifications, activeShop.id]
  );

  // ========================================================================
  // Handlers
  // ========================================================================

  const handleSelectShop = (shopId: string) => {
    const target = state.shops.find((s) => s.id === shopId);
    setState((prev) => ({ ...prev, activeShopId: shopId }));
    if (target) notify(`Switched to ${target.name} (${target.code})`, 'info');
  };

  const handleSelectRole = (role: UserRole) => {
    setState((prev) => ({ ...prev, activeRole: role }));
    notify(`Viewing workspace as ${role}`, 'info');
  };

  // Phase 1: Festival handlers
  const handleAddFestival = (event: FestivalEvent) => {
    setState((prev) => ({ ...prev, festivals: [...prev.festivals, event] }));
    notify(`Added event "${event.name}"`);
  };

  const handleAddEvidence = (
    festivalId: string,
    evidence: {
      year: number;
      shopId: string;
      category: ProductCategory;
      baselineAvgDailyQty: number;
      festivalAvgDailyQty: number;
      daysObserved: number;
    }
  ) => {
    setState((prev) => ({
      ...prev,
      festivals: prev.festivals.map((f) =>
        f.id === festivalId
          ? { ...f, historicalEvidence: [...f.historicalEvidence, evidence] }
          : f
      ),
    }));
    notify('Historical festival evidence recorded');
  };

  const handleDeleteFestival = (festivalId: string) => {
    setState((prev) => ({
      ...prev,
      festivals: prev.festivals.filter((f) => f.id !== festivalId),
    }));
    notify('Removed festival event', 'info');
  };

  // Phase 2: Market & Location handlers
  const handleSelectMarket = (marketId: string) => {
    setState((prev) => ({
      ...prev,
      comparisonMarketByShop: {
        ...prev.comparisonMarketByShop,
        [activeShop.id]: marketId,
      },
    }));
  };

  const handleUpdateShopLocation = (
    patch: Partial<Pick<Shop, 'address' | 'locality' | 'city' | 'state' | 'latitude' | 'longitude'>>
  ) => {
    setState((prev) => ({
      ...prev,
      shops: prev.shops.map((s) => (s.id === activeShop.id ? { ...s, ...patch } : s)),
    }));
    notify('Shop coordinates and locality updated');
  };

  const handleAddMarketObservation = (obs: MarketPriceObservation) => {
    setState((prev) => {
      // Replace existing quote for same market + SKU so comparisons stay deterministic
      const filtered = prev.marketPrices.filter(
        (m) => !(m.marketId === obs.marketId && m.sku === obs.sku)
      );
      return {
        ...prev,
        marketPrices: [obs, ...filtered],
      };
    });
    notify(`Logged quote for ${obs.sku}`);
  };

  // Phase 3: CAPI -> PO creation
  const handleBudgetChange = (budget: number) => {
    setState((prev) => ({
      ...prev,
      budgetByShop: {
        ...prev.budgetByShop,
        [activeShop.id]: budget,
      },
    }));
  };

  const handleCreatePOsFromCapi = (
    selections: {
      productId: string;
      sku: string;
      productName: string;
      unit: string;
      qty: number;
      unitCost: number;
      supplierId: string;
      supplierName: string;
      leadTimeDays: number;
    }[]
  ) => {
    const bySupplier = new Map<string, typeof selections>();
    for (const item of selections) {
      const list = bySupplier.get(item.supplierId) || [];
      list.push(item);
      bySupplier.set(item.supplierId, list);
    }

    const nowIso = new Date().toISOString();
    const newPOs: PurchaseOrder[] = [];
    const usedPONumbers = state.purchaseOrders.map((p) => p.poNumber);
    bySupplier.forEach((items, supplierId) => {
      const first = items[0];
      const totalAmount = items.reduce((s, i) => s + i.qty * i.unitCost, 0);
      const poNumber = nextDocNumber(
        `PO-${activeShop.code.split('-')[0]}`,
        usedPONumbers
      );
      usedPONumbers.push(poNumber);
      newPOs.push({
        id: uid('po'),
        poNumber,
        shopId: activeShop.id,
        supplierId,
        supplierName: first.supplierName,
        status: 'ordered',
        createdAt: nowIso,
        expectedDate: addDays(state.referenceDate, first.leadTimeDays),
        totalAmount: Math.round(totalAmount * 100) / 100,
        source: 'capi_recommendation',
        notes: 'Generated from budget-aware CAPI procurement plan.',
        lines: items.map((i) => ({
          productId: i.productId,
          sku: i.sku,
          productName: i.productName,
          unit: i.unit,
          orderedQty: i.qty,
          receivedQty: 0,
          unitCost: i.unitCost,
        })),
        receiptLogs: [],
      });
    });

    setState((prev) => ({
      ...prev,
      purchaseOrders: [...newPOs, ...prev.purchaseOrders],
    }));
    notify(`Created ${newPOs.length} purchase order(s) from CAPI plan`);
    setActiveSection('purchases');
  };

  // Phase 4: CSV Sales import
  const handleImportSalesCsv = (productId: string, points: DailySalePoint[]) => {
    const sorted = [...points].sort((a, b) => a.date.localeCompare(b.date));
    setState((prev) => ({
      ...prev,
      products: prev.products.map((p) =>
        p.id === productId
          ? { ...p, dailySales: sorted, historySource: 'user-csv', lastUpdated: state.referenceDate }
          : p
      ),
    }));
    notify(`Imported ${sorted.length} daily sales rows and ran chronological backtest`);
  };

  // Inventory CRUD & Adjustments
  const handleSaveProduct = (product: Product, isNew: boolean) => {
    setState((prev) => {
      const nextProducts = isNew
        ? [...prev.products, product]
        : prev.products.map((p) => (p.id === product.id ? product : p));
      const nextMovements = isNew && product.currentStock > 0
        ? [
            {
              id: uid('mov'),
              shopId: product.shopId,
              productId: product.id,
              productName: product.name,
              sku: product.sku,
              type: 'initial_seed' as const,
              quantityDelta: product.currentStock,
              balanceAfter: product.currentStock,
              referenceId: 'OPENING',
              note: 'Opening stock recorded on product creation',
              createdAt: new Date().toISOString(),
              actorRole: prev.activeRole,
            },
            ...prev.stockMovements,
          ]
        : prev.stockMovements;
      return { ...prev, products: nextProducts, stockMovements: nextMovements };
    });
    notify(isNew ? `Added ${product.name}` : `Updated ${product.name}`);
  };

  const handleAdjustStock = (productId: string, delta: number, note: string) => {
    setState((prev) => {
      const target = prev.products.find((p) => p.id === productId);
      if (!target) return prev;
      const nextBal = target.currentStock + delta;
      if (nextBal < 0) return prev;
      const mov: StockMovement = {
        id: uid('mov'),
        shopId: target.shopId,
        productId: target.id,
        productName: target.name,
        sku: target.sku,
        type: 'manual_adjustment',
        quantityDelta: delta,
        balanceAfter: nextBal,
        referenceId: 'MANUAL-ADJ',
        note,
        createdAt: new Date().toISOString(),
        actorRole: prev.activeRole,
      };
      return {
        ...prev,
        products: prev.products.map((p) =>
          p.id === productId ? { ...p, currentStock: nextBal, lastUpdated: state.referenceDate } : p
        ),
        stockMovements: [mov, ...prev.stockMovements],
      };
    });
    notify('Stock balance adjusted and logged');
  };

  // Suppliers
  const handleSaveSupplier = (supplier: Supplier, isNew: boolean) => {
    setState((prev) => ({
      ...prev,
      suppliers: isNew
        ? [...prev.suppliers, supplier]
        : prev.suppliers.map((s) => (s.id === supplier.id ? supplier : s)),
    }));
    notify(isNew ? `Added supplier ${supplier.name}` : `Updated ${supplier.name}`);
  };

  const handleToggleSupplierActive = (supplierId: string) => {
    setState((prev) => ({
      ...prev,
      suppliers: prev.suppliers.map((s) =>
        s.id === supplierId ? { ...s, active: !s.active } : s
      ),
    }));
    notify('Supplier active status updated', 'info');
  };

  // Purchase Orders: manual create & partial/repeated/final receiving
  const handleCreateManualPO = (payload: {
    supplierId: string;
    productId: string;
    qty: number;
    unitCost: number;
    notes: string;
  }) => {
    const sup = state.suppliers.find((s) => s.id === payload.supplierId);
    const prod = state.products.find((p) => p.id === payload.productId);
    if (!sup || !prod) return;
    const po: PurchaseOrder = {
      id: uid('po'),
      poNumber: nextDocNumber(
        `PO-${activeShop.code.split('-')[0]}`,
        state.purchaseOrders.map((p) => p.poNumber)
      ),
      shopId: activeShop.id,
      supplierId: sup.id,
      supplierName: sup.name,
      status: 'ordered',
      createdAt: new Date().toISOString(),
      expectedDate: addDays(state.referenceDate, sup.leadTimeDays),
      totalAmount: Math.round(payload.qty * payload.unitCost * 100) / 100,
      source: 'manual',
      notes: payload.notes,
      lines: [
        {
          productId: prod.id,
          sku: prod.sku,
          productName: prod.name,
          unit: prod.unit,
          orderedQty: payload.qty,
          receivedQty: 0,
          unitCost: payload.unitCost,
        },
      ],
      receiptLogs: [],
    };
    setState((prev) => ({
      ...prev,
      purchaseOrders: [po, ...prev.purchaseOrders],
    }));
    notify(`Created ${po.poNumber}`);
  };

  const handleReceivePO = (
    poId: string,
    receiptLines: { productId: string; qtyReceived: number }[],
    note: string
  ) => {
    const nowIso = new Date().toISOString();
    setState((prev) => {
      const po = prev.purchaseOrders.find((x) => x.id === poId);
      if (!po) return prev;

      const receiptMap = new Map(receiptLines.map((r) => [r.productId, r.qtyReceived]));
      const updatedLines = po.lines.map((l) => {
        const inc = receiptMap.get(l.productId) || 0;
        return {
          ...l,
          receivedQty: Math.min(l.orderedQty, l.receivedQty + inc),
        };
      });
      const allReceived = updatedLines.every((l) => l.receivedQty >= l.orderedQty);
      const anyReceived = updatedLines.some((l) => l.receivedQty > 0);
      const nextStatus: PurchaseOrder['status'] = allReceived
        ? 'received'
        : anyReceived
          ? 'partially_received'
          : po.status;

      const newMovements: StockMovement[] = [];
      const updatedProducts = prev.products.map((p) => {
        const inc = receiptMap.get(p.id) || 0;
        if (inc <= 0) return p;
        const nextBal = p.currentStock + inc;
        newMovements.push({
          id: uid('mov'),
          shopId: po.shopId,
          productId: p.id,
          productName: p.name,
          sku: p.sku,
          type: 'purchase_receive',
          quantityDelta: inc,
          balanceAfter: nextBal,
          referenceId: po.poNumber,
          note: `${allReceived ? 'Final' : 'Partial'} PO receipt — ${note}`,
          createdAt: nowIso,
          actorRole: prev.activeRole,
        });
        return { ...p, currentStock: nextBal, lastUpdated: state.referenceDate };
      });

      const updatedPO: PurchaseOrder = {
        ...po,
        status: nextStatus,
        lines: updatedLines,
        receiptLogs: [
          ...po.receiptLogs,
          {
            id: uid('rcpt'),
            receivedAt: nowIso,
            receivedByRole: prev.activeRole,
            note,
            lines: receiptLines.map((rl) => ({
              productId: rl.productId,
              sku: po.lines.find((l) => l.productId === rl.productId)?.sku || '',
              qtyReceived: rl.qtyReceived,
            })),
          },
        ],
      };

      return {
        ...prev,
        products: updatedProducts,
        purchaseOrders: prev.purchaseOrders.map((x) => (x.id === poId ? updatedPO : x)),
        stockMovements: [...newMovements, ...prev.stockMovements],
      };
    });
    notify('Shipment received and inventory updated');
  };

  // Billing & Invoices
  const handleCreateInvoice = (payload: {
    customerName: string;
    customerPhone: string;
    paymentMethod: PaymentMethod;
    taxRate: number;
    discountAmount: number;
    items: { productId: string; qty: number }[];
  }): Invoice | null => {
    const nowIso = new Date().toISOString();
    const today = toIsoDate(new Date());

    if (!payload.items.length || new Set(payload.items.map(i => i.productId)).size !== payload.items.length
      || payload.items.some(item => !Number.isFinite(item.qty) || item.qty <= 0)
      || !Number.isFinite(payload.discountAmount) || !Number.isFinite(payload.taxRate)) {
      notify('Check the items, quantities, discount and tax before billing.', 'error');
      return null;
    }
    // Validate stock availability before mutating
    for (const item of payload.items) {
      const p = state.products.find((x) => x.id === item.productId && x.shopId === activeShop.id);
      if (!p || p.currentStock < item.qty) {
        notify(`Insufficient stock for ${p?.name || 'selected item'}`, 'error');
        return null;
      }
    }

    const lines = payload.items.map((item) => {
      const p = state.products.find((x) => x.id === item.productId)!;
      return {
        productId: p.id,
        sku: p.sku,
        productName: p.name,
        qty: item.qty,
        unitPrice: p.sellingPrice,
        unitCostAtSale: p.unitCost,
        lineTotal: Math.round(p.sellingPrice * item.qty * 100) / 100,
      };
    });
    const subtotal = Math.round(lines.reduce((s, l) => s + l.lineTotal, 0) * 100) / 100;
    const discountAmount = Math.min(subtotal, Math.max(0, Math.round(payload.discountAmount * 100) / 100));
    const taxable = Math.max(0, subtotal - discountAmount);
    const taxRate = payload.taxRate;
    const taxAmount = Math.round(taxable * taxRate * 100) / 100;
    const totalAmount = Math.round((taxable + taxAmount) * 100) / 100;
    const cogsTotal = Math.round(lines.reduce((s, l) => s + l.unitCostAtSale * l.qty, 0) * 100) / 100;

    const invoice: Invoice = {
      id: uid('inv'),
      invoiceNumber: nextDocNumber(
        `INV-${activeShop.code.split('-')[0]}`,
        state.invoices.map((i) => i.invoiceNumber)
      ),
      shopId: activeShop.id,
      customerName: payload.customerName,
      customerPhone: payload.customerPhone,
      paymentMethod: payload.paymentMethod,
      issuedAt: nowIso,
      subtotal,
      discountAmount,
      taxRate,
      taxAmount,
      totalAmount,
      cogsTotal,
      lines,
      status: payload.paymentMethod === 'Credit' ? 'pending' : 'paid',
      billedBy: session?.name || 'Staff',
    };

    const qtyMap = new Map(payload.items.map((i) => [i.productId, i.qty]));
    setState((prev) => {
      const newMovements: StockMovement[] = [];
      const nextProducts = prev.products.map((p) => {
        const soldQty = qtyMap.get(p.id) || 0;
        if (soldQty <= 0) return p;
        const nextBal = p.currentStock - soldQty;
        newMovements.push({
          id: uid('mov'),
          shopId: activeShop.id,
          productId: p.id,
          productName: p.name,
          sku: p.sku,
          type: 'sale',
          quantityDelta: -soldQty,
          balanceAfter: nextBal,
          referenceId: invoice.invoiceNumber,
          note: `Sale to ${invoice.customerName} (${invoice.paymentMethod})`,
          createdAt: nowIso,
          actorRole: prev.activeRole,
        });
        // Append today's sale into dailySales so forecasts stay connected to real billing
        const hasToday = p.dailySales.some((d) => d.date === today);
        const nextSeries = hasToday
          ? p.dailySales.map((d) => (d.date === today ? { ...d, qty: d.qty + soldQty } : d))
          : [...p.dailySales, { date: today, qty: soldQty }];
        return {
          ...p,
          currentStock: nextBal,
          dailySales: nextSeries,
          lastUpdated: today,
        };
      });

      return {
        ...prev,
        products: nextProducts,
        invoices: [invoice, ...prev.invoices],
        stockMovements: [...newMovements, ...prev.stockMovements],
      };
    });

    notify(`Issued invoice ${invoice.invoiceNumber}`);
    return invoice;
  };

  const handleSettleInvoice = (invoiceId: string, paymentMethod: PaymentMethod) => {
    const nowIso = new Date().toISOString();
    setState((prev) => ({
      ...prev,
      invoices: prev.invoices.map((inv) =>
        inv.id === invoiceId
          ? { ...inv, status: 'paid', paymentMethod, settledAt: nowIso }
          : inv
      ),
    }));
    notify(`Invoice settled via ${paymentMethod}`);
  };

  const handleSaveHeldBill = (bill: HeldBill) => {
    setState((prev) => ({
      ...prev,
      heldBills: [bill, ...(prev.heldBills || [])],
    }));
    notify(`Held bill "${bill.label}"`, 'info');
  };

  const handleRemoveHeldBill = (billId: string) => {
    setState((prev) => ({
      ...prev,
      heldBills: (prev.heldBills || []).filter((h) => h.id !== billId),
    }));
  };

  // Notifications
  const handleMarkNotifRead = (id: string) => {
    setState((prev) => ({
      ...prev,
      notifications: prev.notifications.map((n) => (n.id === id ? { ...n, read: true } : n)),
    }));
  };

  const handleMarkAllRead = () => {
    setState((prev) => ({
      ...prev,
      notifications: prev.notifications.map((n) =>
        n.shopId === activeShop.id ? { ...n, read: true } : n
      ),
    }));
    notify('All notifications marked read', 'info');
  };

  const handleRefreshScan = () => {
    const nowIso = new Date().toISOString();
    const generated: AppNotification[] = [];

    const lowProducts = state.products.filter(
      (p) => p.shopId === activeShop.id && p.currentStock < p.reorderLevel
    );
    if (lowProducts.length > 0) {
      generated.push({
        id: uid('ntf'),
        shopId: activeShop.id,
        category: 'low_stock',
        severity: 'critical',
        title: `${lowProducts.length} SKU(s) currently below reorder threshold`,
        message: lowProducts.slice(0, 4).map((p) => p.name).join(', '),
        createdAt: nowIso,
        read: false,
        targetSection: 'capi',
      });
    }

    const upcomingFests = analyzeFestivalsForShop(
      state.festivals,
      activeShop,
      state.products,
      state.suppliers,
      state.purchaseOrders,
      state.referenceDate
    ).filter((fa) => fa.isApplicableToShop && fa.daysUntilStart >= 0 && fa.daysUntilStart <= 25);
    for (const fa of upcomingFests.slice(0, 1)) {
      generated.push({
        id: uid('ntf'),
        shopId: activeShop.id,
        category: 'festival_window',
        severity: 'warning',
        title: `Festival window approaching: ${fa.festival.name}`,
        message: `Starts in ${fa.daysUntilStart} day(s). Verify stock cover and supplier cutoff dates.`,
        createdAt: nowIso,
        read: false,
        targetSection: 'festivals',
      });
    }

    const staleObs = state.marketPrices.filter(
      (o) =>
        o.reliability !== 'reference_verified' ||
        daysBetween(o.observedDate, state.referenceDate) > MARKET_STALE_DAYS_THRESHOLD
    );
    if (staleObs.length > 0) {
      generated.push({
        id: uid('ntf'),
        shopId: activeShop.id,
        category: 'market_data',
        severity: 'info',
        title: `${staleObs.length} stale market quote(s) excluded from auto-savings`,
        message: 'Log fresh field quotes in Local Markets to refresh regional benchmarks.',
        createdAt: nowIso,
        read: false,
        targetSection: 'markets',
      });
    }

    setState((prev) => ({
      ...prev,
      notifications: [
        ...generated,
        ...prev.notifications.filter((n) => n.shopId !== activeShop.id),
      ],
    }));
    notify(`Alert scan complete (${generated.length} active alert(s))`, 'info');
  };

  // Shop settings & reset
  const handleUpdateShop = (patch: Partial<Shop>) => {
    setState((prev) => ({
      ...prev,
      shops: prev.shops.map((s) => (s.id === activeShop.id ? { ...s, ...patch } : s)),
    }));
    notify('Shop settings updated');
  };

  const handleCreateShop = (newShop: Shop) => {
    setState((prev) => ({
      ...prev,
      shops: [...prev.shops, newShop],
      activeShopId: newShop.id,
      budgetByShop: { ...prev.budgetByShop, [newShop.id]: newShop.defaultBudget },
    }));
    notify(`Created isolated shop "${newShop.name}"`);
  };

  const handleResetWorkspace = () => {
    if (cloud) return;
    const fresh = freshWorkspace();
    setState(fresh);
    setActiveSection('overview');
    notify('Demo workspace restored to initial baseline', 'info');
  };

  return (
    <>
      <AppShell
        activeSection={activeSection}
        onSelectSection={setActiveSection}
        shops={state.shops}
        activeShop={activeShop}
        onSelectShop={handleSelectShop}
        activeRole={effectiveRole}
        onSelectRole={handleSelectRole}
        unreadCount={unreadCount}
        currentUser={session}
        persistence={sync === 'saved' ? (cloud ? 'Cloud synced' : 'This browser only') :
          sync === 'saving' ? 'Saving…' : 'Check sync status'}
        onSignOut={handleSignOut}
      >
        {sync !== 'saved' && sync !== 'saving' && (
          <div role="alert" className="mb-4 bg-amber-50 border border-amber-300 rounded p-3 text-sm text-amber-950 space-y-2">
            <p>{sync === 'conflict' ? 'Another device changed this workspace. Your edits were not saved. Download your work before reloading.'
              : sync === 'offline' ? 'Disconnected. Keep this tab open to sync pending edits when you reconnect.'
              : sync === 'full' ? 'Workspace storage limit reached. Download a backup before continuing.'
              : 'Storage unavailable. Changes may be unsaved. Keep this tab open.'}</p>
            <button className="underline mr-4" onClick={backup}>Download backup</button>
            {sync === 'conflict' ? <button className="underline" onClick={()=>location.reload()}>Reload cloud data</button>
              : <button className="underline" onClick={()=>cloud ? cloud.retry() : setSync(saveWorkspaceState(state) ? 'saved':'error')}>Retry</button>}
          </div>
        )}
        <React.Fragment key={activeShop.id}>
        {activeSection === 'overview' && (
          <OverviewView
            shop={activeShop}
            products={state.products}
            suppliers={state.suppliers}
            purchaseOrders={state.purchaseOrders}
            invoices={state.invoices}
            festivals={state.festivals}
            referenceDate={state.referenceDate}
            onNavigate={setActiveSection}
          />
        )}
        {activeSection === 'festivals' && (
          <FestivalsView
            shop={activeShop}
            role={effectiveRole}
            festivals={state.festivals}
            products={state.products}
            suppliers={state.suppliers}
            purchaseOrders={state.purchaseOrders}
            referenceDate={state.referenceDate}
            onAddFestival={handleAddFestival}
            onAddEvidence={handleAddEvidence}
            onDeleteFestival={handleDeleteFestival}
            onNavigate={setActiveSection}
          />
        )}
        {activeSection === 'markets' && (
          <MarketsView
            shop={activeShop}
            role={effectiveRole}
            products={state.products}
            markets={state.marketLocations}
            observations={state.marketPrices}
            selectedMarketId={selectedMarketId}
            referenceDate={state.referenceDate}
            onSelectMarket={handleSelectMarket}
            onUpdateShopLocation={handleUpdateShopLocation}
            onAddObservation={handleAddMarketObservation}
            onNavigate={setActiveSection}
          />
        )}
        {activeSection === 'capi' && (
          <CapiView
            shop={activeShop}
            role={effectiveRole}
            products={state.products}
            suppliers={state.suppliers}
            purchaseOrders={state.purchaseOrders}
            festivals={state.festivals}
            markets={state.marketLocations}
            marketPrices={state.marketPrices}
            selectedMarketId={selectedMarketId}
            budget={shopBudget}
            referenceDate={state.referenceDate}
            onBudgetChange={handleBudgetChange}
            onCreatePurchaseOrdersFromPlan={handleCreatePOsFromCapi}
            onNavigate={setActiveSection}
          />
        )}
        {activeSection === 'forecasting' && (
          <ForecastingView
            shop={activeShop}
            role={effectiveRole}
            products={state.products}
            onImportSalesCsv={handleImportSalesCsv}
          />
        )}
        {activeSection === 'inventory' && (
          <InventoryView
            shop={activeShop}
            role={effectiveRole}
            products={state.products}
            suppliers={state.suppliers}
            purchaseOrders={state.purchaseOrders}
            stockMovements={state.stockMovements}
            referenceDate={state.referenceDate}
            onSaveProduct={handleSaveProduct}
            onAdjustStock={handleAdjustStock}
          />
        )}
        {activeSection === 'suppliers' && (
          <SuppliersView
            shop={activeShop}
            role={effectiveRole}
            suppliers={state.suppliers}
            purchaseOrders={state.purchaseOrders}
            onSaveSupplier={handleSaveSupplier}
            onToggleSupplierActive={handleToggleSupplierActive}
          />
        )}
        {activeSection === 'purchases' && (
          <PurchasesView
            shop={activeShop}
            role={effectiveRole}
            products={state.products}
            suppliers={state.suppliers}
            purchaseOrders={state.purchaseOrders}
            onCreateManualPO={handleCreateManualPO}
            onReceivePurchaseOrder={handleReceivePO}
          />
        )}
        {activeSection === 'billing' && (
          <BillingView
            shop={activeShop}
            products={state.products}
            invoices={state.invoices}
            heldBills={state.heldBills || []}
            currentUserName={session.name}
            onCreateInvoice={handleCreateInvoice}
            onSettleInvoice={handleSettleInvoice}
            onSaveHeldBill={handleSaveHeldBill}
            onRemoveHeldBill={handleRemoveHeldBill}
          />
        )}
        {activeSection === 'reports' && (
          <ReportsView
            shop={activeShop}
            products={state.products}
            invoices={state.invoices}
            purchaseOrders={state.purchaseOrders}
            referenceDate={state.referenceDate}
            onExportSuccess={(filename) => notify(`Exported ${filename}`)}
          />
        )}
        {activeSection === 'notifications' && (
          <NotificationsView
            shop={activeShop}
            notifications={state.notifications}
            onMarkRead={handleMarkNotifRead}
            onMarkAllRead={handleMarkAllRead}
            onRefreshScan={handleRefreshScan}
            onNavigate={setActiveSection}
          />
        )}
        {activeSection === 'settings' && (
          <SettingsAuditView
            shop={activeShop}
            shops={state.shops}
            role={effectiveRole}
            onUpdateShop={handleUpdateShop}
            onCreateShop={handleCreateShop}
            onResetWorkspace={cloud ? undefined : handleResetWorkspace}
          />
        )}
        </React.Fragment>
      </AppShell>

      <Toast
        message={toast?.message || null}
        tone={toast?.tone}
        onDismiss={() => setToast(null)}
      />
    </>
  );
}
