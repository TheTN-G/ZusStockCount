import { useMemo, useState, type FormEvent } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { CalendarClock, Check, Package, Pencil, Search, Trash2 } from 'lucide-react';
import {
  getGetDashboardSummaryQueryKey,
  getGetCurrentUserQueryKey,
  getListProductCategoriesQueryKey,
  getListProductsQueryKey,
  getListStockBatchesQueryKey,
  getListStockMovementsQueryKey,
  getListStockSectionsQueryKey,
  useCreateStockAdjustment,
  useGetCurrentUser,
  useListProductCategories,
  useListProducts,
  useListStockBatches,
  useListStockSections,
  useUpdateStockBatchExpiry,
} from '@workspace/api-client-react';
import type { Product, StockBatch } from '@workspace/api-client-react';
import { SearchableSelect } from './components/SearchableSelect';
import { classifyExpiryDate, type ExpiryStatus } from './lib/expiry-status';
import { toast } from 'sonner';

const statusLabels: Record<ExpiryStatus, string> = {
  expired: 'Expired · dispose',
  soon: 'Use first',
  no_date: 'Date not recorded',
  ok: 'In date',
};
const statusStyles: Record<ExpiryStatus, string> = {
  expired: 'bg-[#f6e4df] text-[#98483e]',
  soon: 'bg-[#f8eed6] text-[#875b15]',
  no_date: 'bg-[#e7ebf6] text-primary',
  ok: 'bg-[#e5f0e9] text-[#28644b]',
};
const disposalMethods = [
  ['food_waste', 'Food waste'],
  ['donated', 'Donated'],
  ['returned', 'Returned to supplier'],
  ['general_waste', 'General waste'],
] as const;
const dateText = (value?: string | null) => value
  ? new Intl.DateTimeFormat('en', { timeZone: 'Asia/Kuala_Lumpur', day: 'numeric', month: 'short', year: 'numeric' }).format(new Date(value))
  : 'Not recorded';

function BatchDialog({
  batch,
  product,
  mode,
  close,
}: {
  batch: StockBatch;
  product?: Product;
  mode: 'date' | 'dispose';
  close: () => void;
}) {
  const queryClient = useQueryClient();
  const updateExpiry = useUpdateStockBatchExpiry();
  const adjustStock = useCreateStockAdjustment();
  const [expiryDate, setExpiryDate] = useState(batch.expiryDate?.slice(0, 10) || '');
  const [quantity, setQuantity] = useState(String(batch.quantity));
  const [method, setMethod] = useState<(typeof disposalMethods)[number][0]>('food_waste');
  const [notes, setNotes] = useState('');
  const busy = updateExpiry.isPending || adjustStock.isPending;

  function refresh() {
    void queryClient.invalidateQueries({ queryKey: getListStockBatchesQueryKey({}) });
    void queryClient.invalidateQueries({ queryKey: getGetDashboardSummaryQueryKey() });
    void queryClient.invalidateQueries({ queryKey: getListStockMovementsQueryKey({}) });
    void queryClient.invalidateQueries({ queryKey: getListProductsQueryKey() });
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    if (mode === 'date') {
      if (!expiryDate) {
        toast.error('Choose an expiry date.');
        return;
      }
      updateExpiry.mutate(
        { batchId: batch.id, data: { expiryDate } },
        {
          onSuccess: () => {
            refresh();
            toast.success('Expiry date saved');
            close();
          },
          onError: (error) => toast.error(error.message || 'Could not save expiry date'),
        },
      );
      return;
    }

    const amount = Number(quantity);
    if (!product || !Number.isFinite(amount) || amount <= 0 || amount > batch.quantity) {
      toast.error(`Enter a quantity from 0.01 to ${batch.quantity} ${product?.unit || 'units'}.`);
      return;
    }
    const methodLabel = disposalMethods.find(([key]) => key === method)?.[1] || 'Food waste';
    const reason = `Expiry disposal · ${methodLabel}${notes.trim() ? ` · ${notes.trim()}` : ''}`;
    adjustStock.mutate(
      {
        data: {
          productId: batch.productId,
          batchId: batch.id,
          ...(batch.sectionId ? { sectionId: batch.sectionId } : {}),
          quantityDelta: -amount,
          reason,
        },
      },
      {
        onSuccess: () => {
          refresh();
          toast.success('Expired stock disposed and logged');
          close();
        },
        onError: (error) => toast.error(error.message || 'Could not dispose of this batch'),
      },
    );
  }

  return <div className="fixed inset-0 z-[70] flex items-end justify-center bg-[#10231f]/45 p-0 backdrop-blur-sm sm:items-center sm:p-5" onMouseDown={(event) => { if (event.target === event.currentTarget) close(); }}>
    <section role="dialog" aria-modal="true" aria-labelledby="expiry-dialog-title" className="max-h-[92dvh] w-full max-w-xl overflow-y-auto rounded-t-2xl border border-border bg-card p-5 shadow-2xl sm:rounded-2xl sm:p-7">
      <div className="mb-5 flex items-start justify-between gap-4">
        <div>
          <h2 id="expiry-dialog-title" className="zus-title text-xl font-bold">{mode === 'date' ? 'Record expiry date' : 'Dispose of expired stock'}</h2>
          <p className="mt-1 text-xs text-muted-foreground">{batch.productName} · {batch.sectionName || 'Unassigned section'} · {batch.quantity} {product?.unit || 'units'} in this batch</p>
        </div>
        <button type="button" aria-label="Close" className="btn btn-ghost p-2" onClick={close}>×</button>
      </div>
      <form onSubmit={submit} className="space-y-4">
        {mode === 'date' ? <label className="block text-xs font-bold">Expiry date<input autoFocus type="date" required className="field mt-1.5" value={expiryDate} onChange={(event) => setExpiryDate(event.target.value)}/></label> : <>
          <label className="block text-xs font-bold">Quantity to dispose ({product?.unit || 'base units'})<input autoFocus className="field mt-1.5" type="number" min="0.01" max={batch.quantity} step="0.01" required value={quantity} onChange={(event) => setQuantity(event.target.value)}/></label>
          <label className="block text-xs font-bold">Disposal method<SearchableSelect className="mt-1.5" value={method} onChange={(event) => setMethod(event.target.value as typeof method)}>{disposalMethods.map(([key, label]) => <option key={key} value={key}>{label}</option>)}</SearchableSelect></label>
          <label className="block text-xs font-bold">Notes <span className="font-normal text-muted-foreground">(optional)</span><textarea className="field mt-1.5 min-h-20" maxLength={500} value={notes} onChange={(event) => setNotes(event.target.value)} placeholder="Reason or witness details"/></label>
          <p className="rounded-xl bg-[#f6e4df] p-3 text-xs leading-5 text-[#98483e]">This removes the quantity from this specific batch and records the method in stock activity.</p>
        </>}
        <div className="flex justify-end gap-2"><button type="button" className="btn btn-soft" onClick={close}>Cancel</button><button type="submit" className="btn btn-primary" disabled={busy}>{busy ? 'Saving…' : mode === 'date' ? 'Save expiry date' : 'Record disposal'}</button></div>
      </form>
    </section>
  </div>;
}

export default function ExpiryPage() {
  const batchesQuery = useListStockBatches({}, { query: { queryKey: getListStockBatchesQueryKey({}) } });
  const productsQuery = useListProducts({}, { query: { queryKey: getListProductsQueryKey({}) } });
  const categoriesQuery = useListProductCategories({ query: { queryKey: getListProductCategoriesQueryKey() } });
  const sectionsQuery = useListStockSections({ query: { queryKey: getListStockSectionsQueryKey() } });
  const userQuery = useGetCurrentUser({ query: { queryKey: getGetCurrentUserQueryKey() } });
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [dialog, setDialog] = useState<{ batch: StockBatch; mode: 'date' | 'dispose' }>();
  const products = productsQuery.data || [];
  const productById = useMemo(() => new Map(products.map((product) => [product.id, product])), [products]);
  const categories = categoriesQuery.data || [];
  const manager = ['owner', 'admin', 'supervisor'].includes(userQuery.data?.role || '');
  const now = new Date();
  const rows = useMemo(() => {
    const term = search.trim().toLocaleLowerCase();
    return (batchesQuery.data || [])
      .filter((batch) => batch.quantity > 0)
      .map((batch) => {
        const product = productById.get(batch.productId);
        const category = categories.find((item) => item.key === product?.category)?.name || product?.category || '';
        const status = classifyExpiryDate(batch.expiryDate, now, product?.warnDays ?? 3);
        const searchable = `${batch.productName} ${product?.unit || ''} ${product?.bundleUnit || ''} ${category} ${batch.sectionName || ''}`;
        return { batch, product, status, searchable };
      })
      .filter((row) => !term || row.searchable.toLocaleLowerCase().includes(term))
      .filter((row) => statusFilter === 'all' || row.status === statusFilter)
      .sort((a, b) => {
        const order: Record<ExpiryStatus, number> = { expired: 0, soon: 1, no_date: 2, ok: 3 };
        return order[a.status] - order[b.status] ||
          (a.batch.expiryDate || '9999-12-31').localeCompare(b.batch.expiryDate || '9999-12-31') ||
          a.batch.receivedAt.localeCompare(b.batch.receivedAt);
      });
  }, [batchesQuery.data, categories, productById, search, statusFilter, now]);
  const counts = useMemo(() => {
    const out: Record<ExpiryStatus, number> = { expired: 0, soon: 0, no_date: 0, ok: 0 };
    for (const batch of batchesQuery.data || []) {
      const product = productById.get(batch.productId);
      if (batch.quantity > 0) {
        out[classifyExpiryDate(batch.expiryDate, now, product?.warnDays ?? 3)] += 1;
      }
    }
    return out;
  }, [batchesQuery.data, now, productById]);

  return <>
    <div className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
      <div><div className="mono mb-2 text-[10px] uppercase tracking-[.16em] text-primary">Stock · Expiry control</div><h1 className="zus-title text-[2rem] font-bold leading-none tracking-tight sm:text-[2.55rem]">Expiry dates</h1><p className="mt-2 text-sm text-muted-foreground">Oldest dates first. Use dated stock in expiry order and record disposals against the batch.</p></div>
    </div>
    {(counts.expired > 0 || counts.soon > 0) && <div className={`mb-5 flex items-start gap-3 rounded-2xl border p-4 ${counts.expired ? 'border-[#e6c3bf] bg-[#fff0ed] text-[#8d3939]' : 'border-[#ead9b7] bg-[#fff8e8] text-[#795713]'}`}>
      <CalendarClock className="mt-0.5 shrink-0" size={19}/><div className="text-sm font-bold">{counts.expired ? `${counts.expired} expired batch${counts.expired === 1 ? '' : 'es'}: dispose of it` : ''}{counts.expired && counts.soon ? ' · ' : ''}{counts.soon ? `${counts.soon} expiring soon: use first` : ''}</div>
    </div>}
    <div className="mb-5 grid grid-cols-2 gap-2 sm:grid-cols-4">
      {(['expired', 'soon', 'no_date', 'ok'] as const).map((status) => <button type="button" key={status} onClick={() => setStatusFilter(statusFilter === status ? 'all' : status)} className={`rounded-xl border p-3 text-left transition ${statusFilter === status ? 'border-primary bg-[#e8eee7]' : 'border-border bg-card'}`}><span className="block text-[10px] font-bold text-muted-foreground">{statusLabels[status]}</span><span className="mono mt-1 block text-xl font-bold">{counts[status]}</span></button>)}
    </div>
    <section className="panel p-4 sm:p-5">
      <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_220px]">
        <label className="relative"><span className="sr-only">Search expiry records</span><Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground"/><input type="search" className="field pl-9" placeholder="Search product, type, category or stock section" value={search} onChange={(event) => setSearch(event.target.value)}/></label>
        <SearchableSelect aria-label="Filter expiry status" value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)}><option value="all">All expiry statuses</option>{(['expired', 'soon', 'no_date', 'ok'] as const).map((status) => <option key={status} value={status}>{statusLabels[status]}</option>)}</SearchableSelect>
      </div>
      {batchesQuery.isLoading ? <div className="mt-4 space-y-3">{[0,1,2].map((n) => <div key={n} className="skeleton h-20 w-full"/> )}</div>
        : batchesQuery.isError ? <div className="mt-4 rounded-xl bg-[#f6e4df] p-4 text-sm text-[#98483e]">Expiry records could not be loaded. <button className="font-bold underline" onClick={() => void batchesQuery.refetch()}>Retry</button></div>
        : rows.length === 0 ? <div className="mt-4 rounded-xl border border-dashed border-border p-8 text-center"><Package className="mx-auto text-muted-foreground" size={22}/><p className="mt-2 text-sm font-bold">No matching stock batches</p><p className="mt-1 text-xs text-muted-foreground">Change the search or filter. Batches without an expiry date can be completed here.</p></div>
        : <div className="mt-4 space-y-2">{rows.map(({ batch, product, status }) => <article key={batch.id} className="rounded-xl border border-border p-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0"><div className="flex flex-wrap items-center gap-2"><h2 className="text-sm font-extrabold">{batch.productName}</h2><span className={`rounded-full px-2.5 py-1 text-[10px] font-bold ${statusStyles[status]}`}>{statusLabels[status]}</span></div>
              <p className="mt-1 text-xs text-muted-foreground">{batch.sectionName || 'Unassigned section'} · Batch #{batch.id} · {batch.quantity} {product?.unit || 'units'}</p>
              <p className="mt-1 text-[11px] text-muted-foreground">Received {dateText(batch.receivedAt)} · {batch.expiryDate ? `expires ${dateText(batch.expiryDate)}` : 'expiry date not recorded'}</p>
            </div>
            {manager && <div className="flex shrink-0 flex-wrap gap-2">
              <button type="button" className="btn btn-soft text-xs" onClick={() => setDialog({ batch, mode: 'date' })}><Pencil size={14}/>{batch.expiryDate ? 'Change date' : 'Add date'}</button>
              {status === 'expired' && <button type="button" className="btn btn-ghost text-xs text-[#98483e]" onClick={() => setDialog({ batch, mode: 'dispose' })}><Trash2 size={14}/>Dispose</button>}
            </div>}
          </div>
        </article>)}</div>}
    </section>
    {manager && dialog && <BatchDialog batch={dialog.batch} product={productById.get(dialog.batch.productId)} mode={dialog.mode} close={() => setDialog(undefined)}/>}
    {!manager && <p className="mt-3 text-xs text-muted-foreground">Only an owner or manager can edit expiry dates or record a disposal.</p>}
  </>;
}
