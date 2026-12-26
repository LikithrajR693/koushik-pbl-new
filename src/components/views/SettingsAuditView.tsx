import React, { useState } from 'react';
import { Plus, RotateCcw } from 'lucide-react';
import type { RegionName, Shop, UserRole } from '../../types/domain';
import { isValidCoordinates, uid } from '../../lib/utils';
import {
  Button,
  FieldLabel,
  Input,
  Modal,
  PageIntro,
  Select,
  StatusText,
  Surface,
} from '../ui/Primitives';

const REGIONS: RegionName[] = [
  'Pan-India',
  'Karnataka',
  'South India',
  'Rajasthan',
  'North India',
  'Maharashtra',
];

const AUDIT_ITEMS: { area: string; status: 'Implemented Locally' | 'Reference Data Only' | 'External Runtime N/A'; note: string }[] = [
  {
    area: 'Phase 1 — Festival & Seasonal Intelligence',
    status: 'Implemented Locally',
    note: 'Full event CRUD, region matching, comparable-period uplift calculation, procurement timing, and insufficient-evidence fallback.',
  },
  {
    area: 'Phase 2 — Location-Based Market Intelligence',
    status: 'Implemented Locally',
    note: 'Includes live internet-grounded daily market price updates via server-side Gemini Search grounding with clickable source citations, alongside shop coordinates, Haversine proximity plot, stale-price exclusion, and offline reference sheets.',
  },
  {
    area: 'Phase 3 — CAPI Intelligent Procurement',
    status: 'Implemented Locally',
    note: 'Combines stock, open PO deduction (no double-counting), forecasts, festival signals, active supplier quotes, fresh market benchmarks, hard budget cap, and PO creation.',
  },
  {
    area: 'Phase 4 — Forecasting & Accuracy Lab',
    status: 'Implemented Locally',
    note: 'Chronological train/test split (no leakage), MAE/RMSE/MAPE, Naive baseline comparison, sparse-history fallback, and CSV history import. Demo series accuracy is explicitly marked unvalidated.',
  },
  {
    area: 'Phase 5 — Reports & Formula-Safe CSV',
    status: 'Implemented Locally',
    note: 'Daily/Weekly/Monthly/Custom range reports, payment breakdown, supplier aggregates, historical COGS vs inventory valuation separation, print CSS, and formula-injection-sanitized CSV download.',
  },
  {
    area: 'Phases 6–8 — JavaFX / Spring Boot / MySQL / FastAPI',
    status: 'External Runtime N/A',
    note: 'This web workspace runs standalone in React with localStorage persistence. Desktop JavaFX, Spring Boot Flyway migrations, MySQL, and Python FastAPI require your local Git repository runtime.',
  },
];

export function SettingsAuditView({
  shop,
  shops,
  role,
  onUpdateShop,
  onCreateShop,
  onResetWorkspace,
}: {
  shop: Shop;
  shops: Shop[];
  role: UserRole;
  onUpdateShop: (patch: Partial<Shop>) => void;
  onCreateShop: (newShop: Shop) => void;
  onResetWorkspace: () => void;
}) {
  const [name, setName] = useState(shop.name);
  const [ownerName, setOwnerName] = useState(shop.ownerName);
  const [phone, setPhone] = useState(shop.phone);
  const [gstNumber, setGstNumber] = useState(shop.gstNumber);
  const [safetyDays, setSafetyDays] = useState(String(shop.safetyStockDays));
  const [defaultBudget, setDefaultBudget] = useState(String(shop.defaultBudget));
  const [newShopOpen, setNewShopOpen] = useState(false);
  const [resetConfirmOpen, setResetConfirmOpen] = useState(false);

  // Create shop state
  const [nsName, setNsName] = useState('');
  const [nsCode, setNsCode] = useState('');
  const [nsCity, setNsCity] = useState('');
  const [nsState, setNsState] = useState('');
  const [nsRegion, setNsRegion] = useState<RegionName>('Maharashtra');
  const [nsLat, setNsLat] = useState('19.0760');
  const [nsLon, setNsLon] = useState('72.8777');
  const [nsErr, setNsErr] = useState('');

  // Keep form synced when user switches active shop
  React.useEffect(() => {
    setName(shop.name);
    setOwnerName(shop.ownerName);
    setPhone(shop.phone);
    setGstNumber(shop.gstNumber);
    setSafetyDays(String(shop.safetyStockDays));
    setDefaultBudget(String(shop.defaultBudget));
  }, [shop.id, shop.name, shop.ownerName, shop.phone, shop.gstNumber, shop.safetyStockDays, shop.defaultBudget]);

  const canEdit = role === 'owner';

  const handleSaveShop = (e: React.FormEvent) => {
    e.preventDefault();
    if (!canEdit) return;
    onUpdateShop({
      name: name.trim() || shop.name,
      ownerName: ownerName.trim(),
      phone: phone.trim(),
      gstNumber: gstNumber.trim(),
      safetyStockDays: Math.max(1, Math.min(45, Math.floor(Number(safetyDays) || 7))),
      defaultBudget: Math.max(0, Number(defaultBudget) || 0),
    });
  };

  const handleCreateShop = (e: React.FormEvent) => {
    e.preventDefault();
    const la = Number(nsLat);
    const lo = Number(nsLon);
    if (!nsName.trim() || !nsCity.trim()) {
      setNsErr('Shop name and city are required.');
      return;
    }
    if (!isValidCoordinates(la, lo)) {
      setNsErr('Enter valid latitude and longitude values.');
      return;
    }
    const created: Shop = {
      id: uid('shop'),
      name: nsName.trim(),
      code: (nsCode.trim() || nsCity.slice(0, 3) + '-' + (shops.length + 1)).toUpperCase(),
      address: `${nsCity.trim()} Main Market`,
      locality: 'Central',
      city: nsCity.trim(),
      state: nsState.trim() || nsRegion,
      regions: [nsRegion, 'Pan-India'],
      latitude: la,
      longitude: lo,
      currency: 'INR',
      defaultBudget: 50000,
      safetyStockDays: 7,
      ownerName: 'Store Owner',
      phone: '',
      gstNumber: 'UNREGISTERED',
      dataOriginNote: 'User-created isolated shop stored locally in browser.',
    };
    onCreateShop(created);
    setNewShopOpen(false);
    setNsName('');
    setNsCode('');
    setNsCity('');
    setNsState('');
    setNsErr('');
  };

  return (
    <div className="space-y-6">
      <PageIntro
        meta={`Phases 6, 7 & 9 · ${shops.length} isolated shop(s) · Active role: ${role}`}
        title="Shop Settings & Release Audit"
        subtitle="Manage shop profile settings persisted in local browser storage, create additional isolated shops for multi-tenant testing, and review implementation status honestly."
        actions={
          <>
            <Button variant="secondary" size="sm" onClick={() => setResetConfirmOpen(true)}>
              <RotateCcw className="w-3.5 h-3.5" /> Reset Demo Data
            </Button>
            {canEdit && (
              <Button variant="primary" size="sm" onClick={() => setNewShopOpen(true)}>
                <Plus className="w-3.5 h-3.5" /> Create Shop
              </Button>
            )}
          </>
        }
      />

      {/* Shop Settings Form */}
      <Surface className="p-5">
        <div className="flex items-center justify-between gap-4 pb-4 border-b border-slate-200 mb-4">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Active Shop Configuration ({shop.code})
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Changes persist across page reloads. Only the Owner role can edit shop profile settings.
            </p>
          </div>
          {!canEdit && <StatusText tone="warning">Owner role required to save</StatusText>}
        </div>

        <form onSubmit={handleSaveShop} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          <div>
            <FieldLabel htmlFor="st-name">Shop Name</FieldLabel>
            <Input id="st-name" value={name} onChange={(e) => setName(e.target.value)} disabled={!canEdit} />
          </div>
          <div>
            <FieldLabel htmlFor="st-owner">Owner Name</FieldLabel>
            <Input id="st-owner" value={ownerName} onChange={(e) => setOwnerName(e.target.value)} disabled={!canEdit} />
          </div>
          <div>
            <FieldLabel htmlFor="st-phone">Contact Phone</FieldLabel>
            <Input id="st-phone" value={phone} onChange={(e) => setPhone(e.target.value)} disabled={!canEdit} />
          </div>
          <div>
            <FieldLabel htmlFor="st-gst">GST Number</FieldLabel>
            <Input id="st-gst" value={gstNumber} onChange={(e) => setGstNumber(e.target.value)} disabled={!canEdit} className="font-mono" />
          </div>
          <div>
            <FieldLabel htmlFor="st-safety">Safety Stock Days</FieldLabel>
            <Input id="st-safety" type="number" min={1} max={45} value={safetyDays} onChange={(e) => setSafetyDays(e.target.value)} disabled={!canEdit} className="font-mono tabular-nums" />
          </div>
          <div>
            <FieldLabel htmlFor="st-budget">Default CAPI Budget (₹)</FieldLabel>
            <Input id="st-budget" type="number" min={0} step={1000} value={defaultBudget} onChange={(e) => setDefaultBudget(e.target.value)} disabled={!canEdit} className="font-mono tabular-nums" />
          </div>
          <div className="sm:col-span-2 lg:col-span-3 flex justify-end pt-2">
            <Button type="submit" variant="primary" disabled={!canEdit}>
              Save Shop Settings
            </Button>
          </div>
        </form>
      </Surface>

      {/* Honest Release Readiness & Coverage Audit */}
      <Surface className="overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200">
          <h2 className="text-base font-semibold text-slate-900">
            Implementation Scope & Known Limitations
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Transparent separation between verified browser-side modules and external repository services not hosted inside this workspace.
          </p>
        </div>
        <div className="divide-y divide-slate-100">
          {AUDIT_ITEMS.map((item) => (
            <div key={item.area} className="px-5 py-3.5 flex flex-col sm:flex-row sm:items-start sm:justify-between gap-2">
              <div className="max-w-3xl">
                <p className="text-sm font-medium text-slate-900">{item.area}</p>
                <p className="text-xs text-slate-600 mt-0.5 leading-relaxed">{item.note}</p>
              </div>
              <StatusText
                tone={
                  item.status === 'Implemented Locally'
                    ? 'positive'
                    : item.status === 'Reference Data Only'
                      ? 'warning'
                      : 'neutral'
                }
              >
                {item.status}
              </StatusText>
            </div>
          ))}
        </div>
      </Surface>

      <Modal
        open={newShopOpen}
        title="Create Isolated Retail Shop"
        subtitle="Creates a separate tenant with empty inventory, POs, invoices, and notifications."
        onClose={() => setNewShopOpen(false)}
      >
        <form onSubmit={handleCreateShop} className="space-y-4">
          {nsErr && (
            <p className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-md px-3 py-2">
              {nsErr}
            </p>
          )}
          <div className="grid grid-cols-3 gap-3">
            <div className="col-span-2">
              <FieldLabel htmlFor="ns-name">Shop Name</FieldLabel>
              <Input id="ns-name" value={nsName} onChange={(e) => setNsName(e.target.value)} placeholder="e.g., Sahyadri Mart" />
            </div>
            <div>
              <FieldLabel htmlFor="ns-code">Code</FieldLabel>
              <Input id="ns-code" value={nsCode} onChange={(e) => setNsCode(e.target.value)} placeholder="PUN-03" />
            </div>
          </div>
          <div className="grid grid-cols-3 gap-3">
            <div>
              <FieldLabel htmlFor="ns-city">City</FieldLabel>
              <Input id="ns-city" value={nsCity} onChange={(e) => setNsCity(e.target.value)} placeholder="Pune" />
            </div>
            <div>
              <FieldLabel htmlFor="ns-state">State</FieldLabel>
              <Input id="ns-state" value={nsState} onChange={(e) => setNsState(e.target.value)} placeholder="Maharashtra" />
            </div>
            <div>
              <FieldLabel htmlFor="ns-reg">Region</FieldLabel>
              <Select id="ns-reg" value={nsRegion} onChange={(e) => setNsRegion(e.target.value as RegionName)}>
                {REGIONS.map((r) => (
                  <option key={r} value={r}>{r}</option>
                ))}
              </Select>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <FieldLabel htmlFor="ns-lat">Latitude</FieldLabel>
              <Input id="ns-lat" type="number" step="0.0001" value={nsLat} onChange={(e) => setNsLat(e.target.value)} />
            </div>
            <div>
              <FieldLabel htmlFor="ns-lon">Longitude</FieldLabel>
              <Input id="ns-lon" type="number" step="0.0001" value={nsLon} onChange={(e) => setNsLon(e.target.value)} />
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" onClick={() => setNewShopOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary">
              Create Shop
            </Button>
          </div>
        </form>
      </Modal>

      <Modal
        open={resetConfirmOpen}
        title="Reset Demo Workspace?"
        subtitle="This permanently clears local changes."
        onClose={() => setResetConfirmOpen(false)}
        maxWidth="max-w-md"
      >
        <div className="space-y-4">
          <p className="text-sm text-slate-600 leading-relaxed">
            All custom products, invoices, held bills, purchase orders, suppliers, and newly created shops stored in this browser will be replaced with the original sample workspace.
          </p>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setResetConfirmOpen(false)}>
              Cancel
            </Button>
            <Button
              type="button"
              variant="danger"
              onClick={() => {
                setResetConfirmOpen(false);
                onResetWorkspace();
              }}
            >
              Reset Everything
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
