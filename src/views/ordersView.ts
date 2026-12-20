import {
  buildShoppingListClient,
  calculateClientMirror,
  calculateOrderCostClient,
  summarizeOrdersForMonthClient
} from '../api/bridge';
import {
  type AppData,
  type Order,
  type OrderStatus,
  escapeHtml,
  formatCurrency,
  formatQuantity,
  hapticTap,
  pantryUnitCost,
  todayIso,
  uid
} from '../types';

export type OrdersSubTab = 'agenda' | 'shopping';
export type OrdersFilter = 'active' | 'all' | 'delivered';
export type ShoppingScope = 'active' | 'week' | 'custom';

export interface OrdersViewContext {
  data: AppData;
  subTab: OrdersSubTab;
  monthKey: string; // YYYY-MM
  filter: OrdersFilter;
  shoppingScope: ShoppingScope;
  selectedOrderIds: string[];
  onChangeSubTab: (t: OrdersSubTab) => void;
  onChangeMonth: (monthKey: string) => void;
  onChangeFilter: (f: OrdersFilter) => void;
  onChangeShoppingScope: (scope: ShoppingScope) => void;
  onToggleSelectedOrder: (orderId: string) => void;
  onSaveOrder: (order: Order) => Promise<void>;
  onDeleteOrder: (id: string) => Promise<void>;
  onChangeStatus: (id: string, status: OrderStatus) => Promise<void>;
  onToggleShoppingItem: (key: string) => Promise<void>;
  onClearShoppingChecks: () => Promise<void>;
  onAddManualShoppingItem: (name: string) => Promise<void>;
  onToggleManualShoppingItem: (id: string) => Promise<void>;
  onDeleteManualShoppingItem: (id: string) => Promise<void>;
  onCookOrderRecipe: (recipeId: string, scaleFactor: number) => void;
  onCopyShoppingList: (text: string) => void;
  onShowSheet: (html: string, bind: (root: HTMLElement, close: () => void) => void) => void;
  onToast: (msg: string) => void;
}

const MONTH_NAMES = [
  'Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio',
  'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'
];

const STATUS_META: Record<OrderStatus, { label: string; pillClass: string; emoji: string }> = {
  pending: { label: 'Pendiente', pillClass: 'tag-gold', emoji: '🕒' },
  deposit_paid: { label: 'Señado', pillClass: 'tag-pink', emoji: '💸' },
  baking: { label: 'En horno', pillClass: 'tag-gold', emoji: '👩‍🍳' },
  delivered: { label: 'Entregado', pillClass: 'tag-mint', emoji: '✓' },
  cancelled: { label: 'Cancelado', pillClass: 'tag-soft', emoji: '✕' }
};

function formatMonthLabel(monthKey: string): string {
  const [y, m] = monthKey.split('-').map(Number);
  if (!y || !m) return monthKey;
  return `${MONTH_NAMES[m - 1] ?? m} ${y}`;
}

function shiftMonth(monthKey: string, delta: number): string {
  const [y, m] = monthKey.split('-').map(Number);
  const d = new Date(y || 2026, (m || 1) - 1 + delta, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

function formatDeliveryBadge(dateIso: string, time: string): { text: string; urgent: boolean } {
  const today = todayIso();
  const [ty, tm, td] = today.split('-').map(Number);
  const tomorrowDate = new Date(ty, tm - 1, td + 1);
  const tomorrow = `${tomorrowDate.getFullYear()}-${String(tomorrowDate.getMonth() + 1).padStart(2, '0')}-${String(tomorrowDate.getDate()).padStart(2, '0')}`;

  const suffix = time ? ` · ${time}` : '';
  if (dateIso === today) return { text: `Hoy${suffix}`, urgent: true };
  if (dateIso === tomorrow) return { text: `Mañana${suffix}`, urgent: true };

  const [, m, d] = dateIso.split('-').map(Number);
  const shortMonth = (MONTH_NAMES[(m || 1) - 1] ?? '').slice(0, 3).toLowerCase();
  return { text: `${d || ''} ${shortMonth}${suffix}`.trim(), urgent: false };
}

function isWithinNext7Days(dateIso: string): boolean {
  const today = todayIso();
  const [ty, tm, td] = today.split('-').map(Number);
  const start = new Date(ty, tm - 1, td).getTime();
  const end = start + 7 * 24 * 60 * 60 * 1000;
  const [y, m, d] = dateIso.split('-').map(Number);
  if (!y || !m || !d) return false;
  const target = new Date(y, m - 1, d).getTime();
  return target >= start && target <= end;
}

export function resolveShoppingOrderIds(ctx: OrdersViewContext): string[] {
  const activeOrders = ctx.data.orders.filter(
    (o) => o.status !== 'delivered' && o.status !== 'cancelled'
  );
  if (ctx.shoppingScope === 'active') {
    return activeOrders.map((o) => o.id);
  }
  if (ctx.shoppingScope === 'week') {
    return activeOrders.filter((o) => isWithinNext7Days(o.delivery_date)).map((o) => o.id);
  }
  const existingIds = new Set(ctx.data.orders.map((o) => o.id));
  return ctx.selectedOrderIds.filter((id) => existingIds.has(id));
}

function renderAgendaTab(ctx: OrdersViewContext): string {
  const sym = ctx.data.settings.currency_symbol || '$';
  const summary = summarizeOrdersForMonthClient(ctx.monthKey, ctx.data);

  const filteredOrders = ctx.data.orders.filter((o) => {
    if (ctx.filter === 'active') {
      return o.status !== 'delivered' && o.status !== 'cancelled';
    }
    if (ctx.filter === 'delivered') {
      return o.status === 'delivered';
    }
    return true;
  });

  const ordersHtml =
    filteredOrders.length === 0
      ? `<div class="surface empty-state">
          <div style="font-size:34px;margin-bottom:6px;">📅</div>
          <strong>Todavía no tenés pedidos ${ctx.filter === 'active' ? 'activos' : ctx.filter === 'delivered' ? 'entregados' : ''}</strong>
          <p class="helper-text" style="margin-top:4px;">Cargá tus entregas con cliente, recetas, packaging y seña para llevar las cuentas y armar tu lista de compras sola.</p>
        </div>`
      : filteredOrders
          .map((o) => {
            const st = STATUS_META[o.status] ?? STATUS_META.pending;
            const badge = formatDeliveryBadge(o.delivery_date, o.delivery_time);
            const agreed = Math.max(0, o.agreed_price);
            const deposit = Math.min(agreed, Math.max(0, o.deposit_amount));
            const remaining = o.status === 'delivered' ? 0 : Math.max(0, agreed - deposit);
            const estCost = calculateOrderCostClient(o, ctx.data);
            const profit = agreed - estCost;

            const itemsSummary = o.items
              .map((it) => `${escapeHtml(it.recipe_name)} (${escapeHtml(it.portions_label || `×${formatQuantity(it.scale_factor)}`)})`)
              .join(' · ');

            const packCount = (o.packaging ?? []).reduce((s, p) => s + Math.max(0, p.quantity), 0);

            return `
              <article class="order-card">
                <div class="order-card-top">
                  <div style="min-width:0;flex:1;">
                    <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
                      <h3 style="font-size:20px;line-height:1.1;">${escapeHtml(o.customer_name)}</h3>
                      <span class="tag-pill ${badge.urgent ? 'tag-pink' : 'tag-gold'}">${escapeHtml(badge.text)}</span>
                      <span class="tag-pill ${st.pillClass}">${st.label}</span>
                    </div>
                  </div>
                  <button type="button" class="btn btn-soft btn-icon" style="min-width:34px;min-height:34px;font-size:14px;" data-ord-edit="${escapeHtml(o.id)}" aria-label="Editar pedido">✎</button>
                </div>

                ${
                  itemsSummary
                    ? `<div class="order-items-line">${itemsSummary}</div>`
                    : `<div class="row-sub">Sin recetas vinculadas</div>`
                }

                ${
                  packCount > 0
                    ? `<div class="order-pack-line">Packaging: ${o.packaging
                        .map((p) => `${formatQuantity(p.quantity)} ${escapeHtml(p.name)}`)
                        .join(' · ')}</div>`
                    : ''
                }

                ${o.notes ? `<div class="order-note-box">${escapeHtml(o.notes)}</div>` : ''}

                <div class="order-money-strip">
                  <div>
                    <small>Total</small>
                    <strong class="tabular">${formatCurrency(agreed, sym)}</strong>
                  </div>
                  <div>
                    <small>Seña</small>
                    <strong class="tabular">${formatCurrency(deposit, sym)}</strong>
                  </div>
                  <div>
                    <small>${remaining > 0 ? 'Falta' : 'Pago'}</small>
                    <strong class="tabular" style="color:${remaining > 0 ? 'var(--pink-deep)' : 'var(--mint-deep)'};">
                      ${remaining > 0 ? formatCurrency(remaining, sym) : '✓ Pago'}
                    </strong>
                  </div>
                </div>

                <div class="order-card-footer">
                  <span class="row-sub tabular" style="margin:0;">Ganancia: <strong style="color:var(--mint-deep);">${formatCurrency(profit, sym)}</strong></span>
                  <div style="display:flex;align-items:center;gap:6px;">
                    ${
                      o.items.length > 0
                        ? `<button type="button" class="btn btn-soft btn-sm" style="min-height:34px;padding:4px 10px;font-size:12px;" data-ord-cook="${escapeHtml(o.id)}">👩‍🍳 Cocinar</button>`
                        : ''
                    }
                    <select class="select order-status-select" data-ord-status="${escapeHtml(o.id)}" aria-label="Estado del pedido">
                      <option value="pending" ${o.status === 'pending' ? 'selected' : ''}>🕒 Pendiente</option>
                      <option value="deposit_paid" ${o.status === 'deposit_paid' ? 'selected' : ''}>💸 Señado</option>
                      <option value="baking" ${o.status === 'baking' ? 'selected' : ''}>👩‍🍳 En horno</option>
                      <option value="delivered" ${o.status === 'delivered' ? 'selected' : ''}>✓ Entregado</option>
                      <option value="cancelled" ${o.status === 'cancelled' ? 'selected' : ''}>✕ Cancelado</option>
                    </select>
                  </div>
                </div>
              </article>
            `;
          })
          .join('');

  return `
    <section class="sweet-hero" style="display:flex;flex-direction:column;gap:10px;">
      <div class="month-nav-row">
        <div class="month-nav-pill">
          <button type="button" class="month-nav-btn" id="ord-month-prev" aria-label="Mes anterior">‹</button>
          <span class="month-nav-label">${escapeHtml(formatMonthLabel(ctx.monthKey))}</span>
          <button type="button" class="month-nav-btn" id="ord-month-next" aria-label="Mes siguiente">›</button>
        </div>
        <button type="button" class="btn btn-pink btn-sm" id="ord-new">+ Pedido</button>
      </div>

      <div style="display:flex;align-items:baseline;justify-content:space-between;gap:8px;">
        <div>
          <div style="font-size:12px;font-weight:700;color:var(--choco-light);">Ganancia neta estimada</div>
          <div class="big-price-amount tabular" style="font-size:30px;text-align:left;">${formatCurrency(summary.estimated_net_profit, sym)}</div>
        </div>
        <span class="tag-pill tag-gold tabular">${summary.total_orders} ${summary.total_orders === 1 ? 'pedido' : 'pedidos'}</span>
      </div>

      <div class="orders-kpi-strip">
        <div class="orders-kpi-cell">
          <small>Cobrado</small>
          <strong class="tabular" style="color:var(--mint-deep);">${formatCurrency(summary.total_collected, sym)}</strong>
        </div>
        <div class="orders-kpi-cell">
          <small>Por cobrar</small>
          <strong class="tabular" style="color:var(--pink-deep);">${formatCurrency(summary.total_pending_balance, sym)}</strong>
        </div>
        <div class="orders-kpi-cell">
          <small>Costos</small>
          <strong class="tabular">${formatCurrency(summary.total_estimated_cost, sym)}</strong>
        </div>
      </div>
    </section>

    <div class="pill-row">
      <button type="button" class="pill ${ctx.filter === 'active' ? 'active' : ''}" data-ord-filter="active">Activos</button>
      <button type="button" class="pill ${ctx.filter === 'all' ? 'active' : ''}" data-ord-filter="all">Todos (${ctx.data.orders.length})</button>
      <button type="button" class="pill ${ctx.filter === 'delivered' ? 'active' : ''}" data-ord-filter="delivered">Entregados</button>
    </div>

    <div style="display:flex;flex-direction:column;gap:10px;">
      ${ordersHtml}
    </div>
  `;
}

function renderShoppingTab(ctx: OrdersViewContext): string {
  const sym = ctx.data.settings.currency_symbol || '$';
  const orderIds = resolveShoppingOrderIds(ctx);
  const summary = buildShoppingListClient(orderIds, ctx.data);
  const manualItems = ctx.data.manual_shopping ?? [];
  const totalCount = summary.items.length + manualItems.length;
  const checkedCount =
    summary.items.filter((i) => i.checked).length + manualItems.filter((m) => m.checked).length;

  const activeOrders = ctx.data.orders.filter(
    (o) => o.status !== 'delivered' && o.status !== 'cancelled'
  );

  const customPickerHtml =
    ctx.shoppingScope === 'custom'
      ? `<div class="surface" style="display:flex;flex-direction:column;gap:8px;padding:12px;">
          <strong style="font-size:13.5px;">Elegí qué pedidos sumar:</strong>
          ${
            ctx.data.orders.length === 0
              ? `<p class="helper-text">Todavía no tenés pedidos cargados.</p>`
              : ctx.data.orders
                  .filter((o) => o.status !== 'cancelled')
                  .map((o) => {
                    const checked = ctx.selectedOrderIds.includes(o.id);
                    const badge = formatDeliveryBadge(o.delivery_date, o.delivery_time);
                    return `
                      <label class="switch-row" style="min-height:44px;cursor:pointer;">
                        <span style="font-size:14px;font-weight:700;">
                          ${escapeHtml(o.customer_name)} <span class="row-sub">(${escapeHtml(badge.text)})</span>
                        </span>
                        <input type="checkbox" data-shop-order="${escapeHtml(o.id)}" ${checked ? 'checked' : ''} />
                      </label>
                    `;
                  })
                  .join('')
          }
        </div>`
      : '';

  // Group items by category
  const byCategory = new Map<string, typeof summary.items>();
  for (const item of summary.items) {
    const arr = byCategory.get(item.category) ?? [];
    arr.push(item);
    byCategory.set(item.category, arr);
  }

  const catIcons: Record<string, string> = {
    Lácteos: '🧈',
    Secos: '🌾',
    Chocolates: '🍫',
    Frutas: '🍓',
    Esencias: '✨',
    Packaging: '📦',
    Otros: '🧺'
  };

  const groupsHtml =
    summary.items.length === 0
      ? `<div class="surface empty-state">
          <div style="font-size:32px;margin-bottom:6px;">🛒</div>
          <strong>Tu lista de compras está vacía</strong>
          <p class="helper-text" style="margin-top:4px;">
            ${
              activeOrders.length === 0
                ? 'Cargá un pedido en Agenda y acá te sumamos todo lo que tenés que comprar.'
                : 'No hay pedidos en este filtro. Probá con "Activos" o elegí pedidos.'
            }
          </p>
        </div>`
      : Array.from(byCategory.entries())
          .map(([cat, items]) => {
            const rows = items
              .map((it) => {
                // Avoid duplicate hint like "2 u" when display_quantity is already "2 u"
                const showHint =
                  it.package_hint &&
                  it.package_hint.trim().toLowerCase() !== it.display_quantity.trim().toLowerCase();
                const subParts = [showHint ? it.package_hint! : '', it.sources.join(', ')].filter(Boolean);
                return `
                  <button type="button" class="shopping-row-item ${it.checked ? 'done' : ''}" data-shop-toggle="${escapeHtml(it.key)}">
                    <span class="shopping-check">${it.checked ? '✓' : ''}</span>
                    <div style="flex:1;min-width:0;">
                      <div class="shopping-item-name" style="font-weight:700;font-size:14.5px;color:var(--choco-rich);line-height:1.25;">${escapeHtml(it.name)}</div>
                      <div class="row-sub" style="margin-top:1px;font-size:12px;">${escapeHtml(subParts.join(' · '))}</div>
                    </div>
                    <div style="text-align:right;flex-shrink:0;">
                      <div class="tabular" style="font-weight:800;font-size:14px;color:var(--pink-deep);line-height:1.2;">${escapeHtml(it.display_quantity)}</div>
                      ${
                        it.estimated_purchase_cost > 0
                          ? `<div class="row-sub tabular" style="margin-top:1px;font-size:12px;">${formatCurrency(it.estimated_purchase_cost, sym)}</div>`
                          : ''
                      }
                    </div>
                  </button>
                `;
              })
              .join('');

            return `
              <section class="shopping-group-card">
                <div class="shopping-group-head">
                  <h3>${catIcons[cat] ?? '🧺'} ${escapeHtml(cat)}</h3>
                  <span class="tag-pill tag-gold tabular">${items.length}</span>
                </div>
                <div>${rows}</div>
              </section>
            `;
          })
          .join('');

  const manualGroupHtml =
    manualItems.length > 0
      ? `<section class="shopping-group-card">
          <div class="shopping-group-head">
            <h3>📝 Extras a mano</h3>
            <span class="tag-pill tag-pink tabular">${manualItems.length}</span>
          </div>
          <div>
            ${manualItems
              .map(
                (m) => `
                  <div class="shopping-row-item ${m.checked ? 'done' : ''}" style="padding-right:8px;">
                    <button type="button" data-manual-toggle="${escapeHtml(m.id)}" style="display:flex;align-items:center;gap:10px;flex:1;text-align:left;padding:0;min-width:0;">
                      <span class="shopping-check">${m.checked ? '✓' : ''}</span>
                      <span class="shopping-item-name" style="font-weight:700;font-size:14.5px;color:var(--choco-rich);">${escapeHtml(m.name)}</span>
                    </button>
                    <button type="button" class="btn-chip-mini btn-chip-danger" data-manual-del="${escapeHtml(m.id)}" aria-label="Quitar">✕</button>
                  </div>
                `
              )
              .join('')}
          </div>
        </section>`
      : '';

  return `
    <div class="subtabs" role="tablist">
      <button type="button" class="${ctx.shoppingScope === 'active' ? 'active' : ''}" data-shop-scope="active">Activos (${activeOrders.length})</button>
      <button type="button" class="${ctx.shoppingScope === 'week' ? 'active' : ''}" data-shop-scope="week">7 días</button>
      <button type="button" class="${ctx.shoppingScope === 'custom' ? 'active' : ''}" data-shop-scope="custom">Elegir</button>
    </div>

    ${customPickerHtml}

    <section class="sweet-hero" style="display:flex;flex-direction:column;gap:9px;">
      <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;">
        <div>
          <div style="font-size:12px;font-weight:700;color:var(--choco-light);">
            Compra estimada (${summary.orders_count} ${summary.orders_count === 1 ? 'pedido' : 'pedidos'})
          </div>
          <div class="big-price-amount tabular" style="font-size:29px;text-align:left;">${formatCurrency(summary.total_purchase_cost, sym)}</div>
          <div class="row-sub tabular" style="font-size:12px;">Usado en recetas: ${formatCurrency(summary.total_recipe_cost, sym)}</div>
        </div>
        <span class="tag-pill tag-mint tabular" style="font-size:12px;padding:5px 10px;">
          ${checkedCount}/${totalCount} ✓
        </span>
      </div>

      ${
        totalCount > 0
          ? `<div class="grid-2">
              <button type="button" class="btn btn-soft btn-sm" id="shop-copy">📋 Copiar lista</button>
              <button type="button" class="btn btn-soft btn-sm" id="shop-clear" ${checkedCount === 0 ? 'disabled' : ''}>↺ Limpiar tildes</button>
            </div>`
          : ''
      }
    </section>

    <div style="display:grid;grid-template-columns:1fr auto;gap:7px;align-items:center;">
      <input class="input" id="shop-manual-input" placeholder="+ Sumar algo suelto (ej. Papel manteca, Servilletas)..." />
      <button type="button" class="btn btn-pink btn-sm" style="min-height:43px;" id="shop-manual-add">+ Sumar</button>
    </div>

    <div style="display:flex;flex-direction:column;gap:11px;">
      ${manualGroupHtml}
      ${groupsHtml}
    </div>
  `;
}

export function renderOrdersView(ctx: OrdersViewContext): string {
  return `
    <div class="subtabs subtabs-2">
      <button type="button" class="${ctx.subTab === 'agenda' ? 'active' : ''}" data-ord-subtab="agenda">📅 Agenda</button>
      <button type="button" class="${ctx.subTab === 'shopping' ? 'active' : ''}" data-ord-subtab="shopping">🛒 Lista de compras</button>
    </div>

    ${ctx.subTab === 'agenda' ? renderAgendaTab(ctx) : renderShoppingTab(ctx)}
  `;
}

export function openOrderEditorSheet(
  data: AppData,
  existing: Order | null,
  onSave: (order: Order) => Promise<void>,
  onDelete: ((id: string) => Promise<void>) | null,
  showSheet: (html: string, bind: (root: HTMLElement, close: () => void) => void) => void,
  prefillRecipe?: { recipeId: string; scaleFactor: number }
): void {
  const sym = data.settings.currency_symbol || '$';
  const draft: Order = existing
    ? structuredClone(existing)
    : {
        id: '',
        customer_name: '',
        delivery_date: todayIso(),
        delivery_time: '',
        status: 'pending',
        items: [],
        packaging: [],
        agreed_price: 0,
        deposit_amount: 0,
        notes: '',
        created_at: todayIso(),
        updated_at: todayIso()
      };

  if (!existing && prefillRecipe) {
    const r = data.recipes.find((x) => x.id === prefillRecipe.recipeId);
    if (r) {
      const sc = Math.max(0.1, Number(prefillRecipe.scaleFactor.toFixed(2)) || 1);
      draft.items.push({
        id: uid('oi'),
        recipe_id: r.id,
        recipe_name: r.name,
        scale_factor: sc,
        portions_label: `${formatQuantity(r.yield_amount * sc)} ${r.yield_label}`,
        estimated_cost: 0,
        suggested_price: 0
      });
    }
  }

  let priceWasManuallyEdited = existing !== null && existing.agreed_price > 0;
  const availableRecipes = data.recipes.filter((r) => !r.is_sub_recipe);
  const allRecipes = availableRecipes.length > 0 ? availableRecipes : data.recipes;
  const packagingPantry = data.pantry.filter((p) => p.category === 'Packaging');

  const computeTotals = () => {
    let recipesCost = 0;
    let recipesSuggested = 0;
    draft.items.forEach((it) => {
      const r = data.recipes.find((x) => x.id === it.recipe_id);
      if (r) {
        const b = calculateClientMirror(r, Math.max(0.1, it.scale_factor), data);
        it.estimated_cost = b.total_batch_cost;
        it.suggested_price = b.suggested_batch_price;
        it.portions_label = `${formatQuantity(b.effective_yield)} ${r.yield_label}`;
        recipesCost += b.total_batch_cost;
        recipesSuggested += b.suggested_batch_price;
      } else {
        recipesCost += it.estimated_cost;
        recipesSuggested += it.suggested_price;
      }
    });

    let extraPackCost = 0;
    draft.packaging.forEach((p) => {
      let uCost = Math.max(0, p.unit_cost);
      if (p.pantry_item_id) {
        const item = data.pantry.find((x) => x.id === p.pantry_item_id);
        if (item) uCost = pantryUnitCost(item);
      }
      extraPackCost += uCost * Math.max(0, p.quantity);
    });

    const totalCost = recipesCost + extraPackCost;
    const totalSuggested = recipesSuggested + extraPackCost;
    if (!priceWasManuallyEdited && totalSuggested > 0) {
      const roundTo = Math.max(0, data.settings.round_to);
      draft.agreed_price =
        roundTo > 0 ? Math.ceil(totalSuggested / roundTo) * roundTo : Math.round(totalSuggested);
    }
    return { totalCost, totalSuggested, extraPackCost };
  };

  const render = (root: HTMLElement, close: () => void) => {
    const { totalCost, totalSuggested } = computeTotals();

    const syncInputs = () => {
      const c = root.querySelector<HTMLInputElement>('#oe-customer');
      const d = root.querySelector<HTMLInputElement>('#oe-date');
      const t = root.querySelector<HTMLInputElement>('#oe-time');
      const st = root.querySelector<HTMLSelectElement>('#oe-status');
      const pr = root.querySelector<HTMLInputElement>('#oe-price');
      const dep = root.querySelector<HTMLInputElement>('#oe-deposit');
      const nt = root.querySelector<HTMLTextAreaElement>('#oe-notes');
      if (c) draft.customer_name = c.value;
      if (d) draft.delivery_date = d.value;
      if (t) draft.delivery_time = t.value;
      if (st) draft.status = st.value as OrderStatus;
      if (pr) draft.agreed_price = Math.max(0, Number(pr.value) || 0);
      if (dep) draft.deposit_amount = Math.max(0, Number(dep.value) || 0);
      if (nt) draft.notes = nt.value;
    };

    const itemsHtml = draft.items
      .map(
        (it, idx) => `
          <div class="editor-item-card" style="gap:8px;">
            <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;">
              <div style="min-width:0;flex:1;">
                <strong>${escapeHtml(it.recipe_name)}</strong>
                <div class="row-sub tabular">${escapeHtml(it.portions_label)} · Sugerido ${formatCurrency(it.suggested_price, sym)}</div>
              </div>
              <button type="button" class="btn-chip-mini btn-chip-danger" data-oe-del-item="${idx}" aria-label="Quitar receta">✕</button>
            </div>
            <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;">
              <span style="font-size:13px;font-weight:700;color:var(--choco-soft);">Tandas:</span>
              <div style="display:flex;align-items:center;gap:6px;">
                <button type="button" class="btn btn-soft btn-sm" style="min-height:36px;padding:4px 12px;" data-oe-scale="${idx}" data-delta="-0.5">−</button>
                <input class="input tabular" style="width:74px;min-height:36px;text-align:center;padding:4px 6px;" type="number" min="0.1" step="0.5" data-oe-scale-input="${idx}" value="${it.scale_factor}" />
                <button type="button" class="btn btn-soft btn-sm" style="min-height:36px;padding:4px 12px;" data-oe-scale="${idx}" data-delta="0.5">+</button>
              </div>
            </div>
          </div>
        `
      )
      .join('');

    const packHtml = draft.packaging
      .map(
        (pk, idx) => `
          <div class="editor-item-card" style="gap:6px;">
            <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;">
              <div style="min-width:0;flex:1;">
                <strong>📦 ${escapeHtml(pk.name)}</strong>
                <div class="row-sub tabular">${formatCurrency(pk.unit_cost, sym)} c/u · Subtotal ${formatCurrency(pk.unit_cost * pk.quantity, sym)}</div>
              </div>
              <button type="button" class="btn-chip-mini btn-chip-danger" data-oe-del-pack="${idx}" aria-label="Quitar packaging">✕</button>
            </div>
            <div class="grid-2" style="gap:8px;">
              <div class="field" style="gap:3px;">
                <label style="font-size:11.5px;">Cantidad</label>
                <input class="input tabular" style="min-height:38px;" type="number" min="1" step="1" data-oe-pack-qty="${idx}" value="${pk.quantity}" />
              </div>
              <div class="field" style="gap:3px;">
                <label style="font-size:11.5px;">Precio c/u (${sym})</label>
                <input class="input tabular" style="min-height:38px;" type="number" min="0" step="any" data-oe-pack-cost="${idx}" value="${pk.unit_cost}" />
              </div>
            </div>
          </div>
        `
      )
      .join('');

    // Summarize packaging already included inside the chosen recipes so user avoids double-counting
    const recipePackMap = new Map<string, number>();
    draft.items.forEach((it) => {
      const r = data.recipes.find((x) => x.id === it.recipe_id);
      if (!r) return;
      r.packaging.forEach((pk) => {
        const qty = Math.max(0, pk.quantity_per_batch) * Math.max(0, it.scale_factor);
        if (qty > 0) {
          recipePackMap.set(pk.name, (recipePackMap.get(pk.name) ?? 0) + qty);
        }
      });
    });
    const includedPackText = Array.from(recipePackMap.entries())
      .map(([name, qty]) => `${formatQuantity(qty)} ${name}`)
      .join(' · ');

    root.innerHTML = `
      <div class="sheet-handle"></div>
      <div class="sheet-header">
        <h3>${existing ? '✎ Editar pedido' : '📅 Nuevo pedido'}</h3>
        <button type="button" class="btn btn-soft btn-icon" data-close>✕</button>
      </div>

      <div class="field">
        <label>Cliente</label>
        <input class="input" id="oe-customer" placeholder="Ej. Sofía Martínez" value="${escapeHtml(draft.customer_name)}" />
      </div>

      <div class="grid-2">
        <div class="field">
          <label>Fecha de entrega</label>
          <input class="input" id="oe-date" type="date" value="${escapeHtml(draft.delivery_date)}" />
        </div>
        <div class="field">
          <label>Hora (opcional)</label>
          <input class="input" id="oe-time" type="time" value="${escapeHtml(draft.delivery_time)}" />
        </div>
      </div>

      <div class="field">
        <label>Estado</label>
        <select class="select" id="oe-status">
          <option value="pending" ${draft.status === 'pending' ? 'selected' : ''}>🕒 Pendiente</option>
          <option value="deposit_paid" ${draft.status === 'deposit_paid' ? 'selected' : ''}>💸 Señado</option>
          <option value="baking" ${draft.status === 'baking' ? 'selected' : ''}>👩‍🍳 En horno</option>
          <option value="delivered" ${draft.status === 'delivered' ? 'selected' : ''}>✓ Entregado</option>
          <option value="cancelled" ${draft.status === 'cancelled' ? 'selected' : ''}>✕ Cancelado</option>
        </select>
      </div>

      <div class="sheet-section">
        <div class="sheet-section-title">Recetas del pedido</div>
        ${itemsHtml || '<p class="helper-text">Sumá al menos una receta para calcular costos.</p>'}
        <div style="display:grid;grid-template-columns:1fr auto;gap:8px;align-items:center;">
          <select class="select" id="oe-add-recipe-sel">
            <option value="">Elegir receta...</option>
            ${allRecipes
              .map(
                (r) =>
                  `<option value="${escapeHtml(r.id)}">${escapeHtml(r.name)} (${formatQuantity(r.yield_amount)} ${escapeHtml(r.yield_label)})</option>`
              )
              .join('')}
          </select>
          <button type="button" class="btn btn-gold btn-sm" style="min-height:43px;" id="oe-add-recipe">+ Sumar</button>
        </div>
      </div>

      <div class="sheet-section">
        <div class="sheet-section-title">Packaging extra del pedido</div>
        ${
          includedPackText
            ? `<div class="included-pack-hint">✓ Ya incluido en las recetas: <strong>${escapeHtml(includedPackText)}</strong></div>`
            : ''
        }
        ${packHtml}
        ${
          packagingPantry.length > 0
            ? `<div style="display:grid;grid-template-columns:1fr auto;gap:8px;align-items:center;">
                <select class="select" id="oe-add-pack-sel">
                  <option value="">Desde Mis Precios...</option>
                  ${packagingPantry
                    .map(
                      (p) =>
                        `<option value="${escapeHtml(p.id)}">${escapeHtml(p.name)} (${formatCurrency(pantryUnitCost(p), sym)})</option>`
                    )
                    .join('')}
                </select>
                <button type="button" class="btn btn-soft btn-sm" style="min-height:43px;" id="oe-add-pack-pantry">+ Sumar</button>
              </div>`
            : ''
        }
        <div style="display:grid;grid-template-columns:1fr 84px auto;gap:8px;align-items:center;">
          <input class="input" id="oe-custom-pack-name" placeholder="Otro (ej. Bolsa kraft)" />
          <input class="input tabular" id="oe-custom-pack-price" type="number" min="0" placeholder="$ c/u" />
          <button type="button" class="btn btn-soft btn-sm" style="min-height:43px;" id="oe-add-pack-custom">+ Sumar</button>
        </div>
      </div>

      <div class="sheet-section">
        <div class="sheet-section-title">Precio y seña</div>
        <div class="calc-preview-banner" style="padding:8px 10px;font-size:13px;">
          <span class="tabular">Costo: ${formatCurrency(totalCost, sym)} · Sugerido: ${formatCurrency(totalSuggested, sym)}</span>
        </div>

        <div class="grid-2">
          <div class="field">
            <label>Precio acordado (${sym})</label>
            <input class="input tabular" id="oe-price" type="number" min="0" step="100" value="${draft.agreed_price || ''}" placeholder="${Math.round(totalSuggested)}" />
          </div>
          <div class="field">
            <label>Seña recibida (${sym})</label>
            <input class="input tabular" id="oe-deposit" type="number" min="0" step="100" value="${draft.deposit_amount || ''}" placeholder="0" />
          </div>
        </div>

        <div class="quick-seg-3">
          <button type="button" class="btn btn-soft btn-sm" id="oe-use-suggested">Usar sugerido</button>
          <button type="button" class="btn btn-soft btn-sm" id="oe-dep-50">Seña 50%</button>
          <button type="button" class="btn btn-soft btn-sm" id="oe-dep-100">Pago 100%</button>
        </div>
      </div>

      <div class="field">
        <label>Notas (opcional)</label>
        <textarea class="textarea" id="oe-notes" style="min-height:62px;" placeholder="Ej. Sin nueces, cinta dorada, retira a las 17h...">${escapeHtml(draft.notes)}</textarea>
      </div>

      <div style="display:flex;gap:8px;">
        ${
          existing && onDelete
            ? `<button type="button" class="btn btn-danger" id="oe-delete">🗑</button>`
            : ''
        }
        <button type="button" class="btn btn-pink" id="oe-save" style="flex:1;">✓ Guardar pedido</button>
      </div>
    `;

    root.querySelector('[data-close]')?.addEventListener('click', close);

    root.querySelector('#oe-price')?.addEventListener('input', () => {
      priceWasManuallyEdited = true;
    });

    root.querySelector('#oe-add-recipe')?.addEventListener('click', () => {
      hapticTap();
      syncInputs();
      const sel = root.querySelector<HTMLSelectElement>('#oe-add-recipe-sel');
      const rid = sel?.value;
      if (!rid) return;
      const r = data.recipes.find((x) => x.id === rid);
      if (!r) return;
      const existingItem = draft.items.find((x) => x.recipe_id === r.id);
      if (existingItem) {
        existingItem.scale_factor += 1;
      } else {
        draft.items.push({
          id: uid('oi'),
          recipe_id: r.id,
          recipe_name: r.name,
          scale_factor: 1,
          portions_label: `${formatQuantity(r.yield_amount)} ${r.yield_label}`,
          estimated_cost: 0,
          suggested_price: 0
        });
      }
      render(root, close);
    });

    root.querySelectorAll<HTMLButtonElement>('[data-oe-del-item]').forEach((b) => {
      b.addEventListener('click', () => {
        hapticTap();
        syncInputs();
        draft.items.splice(Number(b.dataset.oeDelItem), 1);
        render(root, close);
      });
    });

    root.querySelectorAll<HTMLButtonElement>('[data-oe-scale]').forEach((b) => {
      b.addEventListener('click', () => {
        hapticTap();
        syncInputs();
        const i = Number(b.dataset.oeScale);
        const delta = Number(b.dataset.delta);
        if (draft.items[i]) {
          draft.items[i].scale_factor = Math.max(0.5, Number((draft.items[i].scale_factor + delta).toFixed(2)));
        }
        render(root, close);
      });
    });

    root.querySelectorAll<HTMLInputElement>('[data-oe-scale-input]').forEach((el) => {
      el.addEventListener('change', () => {
        syncInputs();
        const i = Number(el.dataset.oeScaleInput);
        if (draft.items[i]) {
          draft.items[i].scale_factor = Math.max(0.1, Number(el.value) || 1);
        }
        render(root, close);
      });
    });

    root.querySelector('#oe-add-pack-pantry')?.addEventListener('click', () => {
      hapticTap();
      syncInputs();
      const pid = root.querySelector<HTMLSelectElement>('#oe-add-pack-sel')?.value;
      if (!pid) return;
      const item = data.pantry.find((x) => x.id === pid);
      if (!item) return;
      const found = draft.packaging.find((p) => p.pantry_item_id === item.id);
      if (found) {
        found.quantity += 1;
      } else {
        draft.packaging.push({
          id: uid('op'),
          name: item.name,
          pantry_item_id: item.id,
          unit_cost: pantryUnitCost(item),
          quantity: 1
        });
      }
      render(root, close);
    });

    root.querySelector('#oe-add-pack-custom')?.addEventListener('click', () => {
      hapticTap();
      syncInputs();
      const nameEl = root.querySelector<HTMLInputElement>('#oe-custom-pack-name');
      const priceEl = root.querySelector<HTMLInputElement>('#oe-custom-pack-price');
      const name = nameEl?.value.trim() || '';
      if (!name) return;
      draft.packaging.push({
        id: uid('op'),
        name,
        pantry_item_id: null,
        unit_cost: Math.max(0, Number(priceEl?.value) || 0),
        quantity: 1
      });
      render(root, close);
    });

    root.querySelectorAll<HTMLButtonElement>('[data-oe-del-pack]').forEach((b) => {
      b.addEventListener('click', () => {
        hapticTap();
        syncInputs();
        draft.packaging.splice(Number(b.dataset.oeDelPack), 1);
        render(root, close);
      });
    });

    root.querySelectorAll<HTMLInputElement>('[data-oe-pack-qty]').forEach((el) => {
      el.addEventListener('change', () => {
        syncInputs();
        const i = Number(el.dataset.oePackQty);
        if (draft.packaging[i]) {
          draft.packaging[i].quantity = Math.max(1, Number(el.value) || 1);
        }
        render(root, close);
      });
    });

    root.querySelectorAll<HTMLInputElement>('[data-oe-pack-cost]').forEach((el) => {
      el.addEventListener('change', () => {
        syncInputs();
        const i = Number(el.dataset.oePackCost);
        if (draft.packaging[i]) {
          draft.packaging[i].unit_cost = Math.max(0, Number(el.value) || 0);
          draft.packaging[i].pantry_item_id = null;
        }
        render(root, close);
      });
    });

    root.querySelector('#oe-use-suggested')?.addEventListener('click', () => {
      hapticTap();
      syncInputs();
      const roundTo = Math.max(0, data.settings.round_to);
      draft.agreed_price =
        roundTo > 0 ? Math.ceil(totalSuggested / roundTo) * roundTo : Math.round(totalSuggested);
      priceWasManuallyEdited = true;
      render(root, close);
    });

    root.querySelector('#oe-dep-50')?.addEventListener('click', () => {
      hapticTap();
      syncInputs();
      draft.deposit_amount = Math.round(draft.agreed_price * 0.5);
      if (draft.status === 'pending' && draft.deposit_amount > 0) draft.status = 'deposit_paid';
      render(root, close);
    });

    root.querySelector('#oe-dep-100')?.addEventListener('click', () => {
      hapticTap();
      syncInputs();
      draft.deposit_amount = Math.round(draft.agreed_price);
      if (draft.status === 'pending' && draft.deposit_amount > 0) draft.status = 'deposit_paid';
      render(root, close);
    });

    root.querySelector('#oe-delete')?.addEventListener('click', () => {
      if (!existing || !onDelete) return;
      close();
      void onDelete(existing.id);
    });

    root.querySelector('#oe-save')?.addEventListener('click', async () => {
      syncInputs();
      if (!draft.customer_name.trim()) {
        root.querySelector<HTMLInputElement>('#oe-customer')?.focus();
        return;
      }
      if (!draft.delivery_date) {
        root.querySelector<HTMLInputElement>('#oe-date')?.focus();
        return;
      }
      draft.customer_name = draft.customer_name.trim();
      draft.updated_at = todayIso();
      hapticTap();
      await onSave(draft);
      close();
    });
  };

  showSheet('', render);
}

export function bindOrdersEvents(container: HTMLElement, ctx: OrdersViewContext): void {
  container.querySelectorAll<HTMLButtonElement>('[data-ord-subtab]').forEach((b) => {
    b.addEventListener('click', () => {
      hapticTap();
      ctx.onChangeSubTab(b.dataset.ordSubtab as OrdersSubTab);
    });
  });

  // Agenda events
  container.querySelector('#ord-month-prev')?.addEventListener('click', () => {
    hapticTap();
    ctx.onChangeMonth(shiftMonth(ctx.monthKey, -1));
  });
  container.querySelector('#ord-month-next')?.addEventListener('click', () => {
    hapticTap();
    ctx.onChangeMonth(shiftMonth(ctx.monthKey, 1));
  });
  container.querySelector('#ord-new')?.addEventListener('click', () => {
    hapticTap();
    openOrderEditorSheet(ctx.data, null, ctx.onSaveOrder, null, ctx.onShowSheet);
  });

  container.querySelectorAll<HTMLButtonElement>('[data-ord-filter]').forEach((b) => {
    b.addEventListener('click', () => {
      hapticTap();
      ctx.onChangeFilter(b.dataset.ordFilter as OrdersFilter);
    });
  });

  container.querySelectorAll<HTMLButtonElement>('[data-ord-edit]').forEach((b) => {
    b.addEventListener('click', () => {
      hapticTap();
      const ord = ctx.data.orders.find((o) => o.id === b.dataset.ordEdit);
      if (ord) {
        openOrderEditorSheet(ctx.data, ord, ctx.onSaveOrder, ctx.onDeleteOrder, ctx.onShowSheet);
      }
    });
  });

  container.querySelectorAll<HTMLSelectElement>('[data-ord-status]').forEach((sel) => {
    sel.addEventListener('change', () => {
      hapticTap();
      void ctx.onChangeStatus(sel.dataset.ordStatus!, sel.value as OrderStatus);
    });
  });

  container.querySelectorAll<HTMLButtonElement>('[data-ord-cook]').forEach((b) => {
    b.addEventListener('click', () => {
      hapticTap();
      const ord = ctx.data.orders.find((o) => o.id === b.dataset.ordCook);
      if (!ord || ord.items.length === 0) return;
      if (ord.items.length === 1) {
        ctx.onCookOrderRecipe(ord.items[0].recipe_id, ord.items[0].scale_factor);
        return;
      }
      ctx.onShowSheet(
        `
          <div class="sheet-header">
            <h3>👩‍🍳 ¿Qué receta cocinás?</h3>
            <button type="button" class="btn btn-soft btn-icon" data-close>✕</button>
          </div>
          <p class="helper-text">Elegí del pedido de <strong>${escapeHtml(ord.customer_name)}</strong> — se abre ya escalado.</p>
          <div style="display:flex;flex-direction:column;gap:8px;">
            ${ord.items
              .map(
                (it) => `
                  <button type="button" class="btn btn-soft" style="justify-content:space-between;" data-pick-cook-r="${escapeHtml(it.recipe_id)}" data-pick-cook-s="${it.scale_factor}">
                    <span>${escapeHtml(it.recipe_name)}</span>
                    <span class="tag-pill tag-pink">${escapeHtml(it.portions_label || `×${formatQuantity(it.scale_factor)}`)}</span>
                  </button>
                `
              )
              .join('')}
          </div>
        `,
        (sheetRoot, close) => {
          sheetRoot.querySelectorAll<HTMLButtonElement>('[data-pick-cook-r]').forEach((btn) => {
            btn.addEventListener('click', () => {
              close();
              ctx.onCookOrderRecipe(btn.dataset.pickCookR!, Number(btn.dataset.pickCookS) || 1);
            });
          });
        }
      );
    });
  });

  // Shopping events
  const manualInput = container.querySelector<HTMLInputElement>('#shop-manual-input');
  const submitManual = () => {
    const val = manualInput?.value.trim() || '';
    if (!val) return;
    hapticTap();
    void ctx.onAddManualShoppingItem(val);
  };
  container.querySelector('#shop-manual-add')?.addEventListener('click', submitManual);
  manualInput?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      submitManual();
    }
  });

  container.querySelectorAll<HTMLButtonElement>('[data-manual-toggle]').forEach((b) => {
    b.addEventListener('click', () => {
      hapticTap();
      void ctx.onToggleManualShoppingItem(b.dataset.manualToggle!);
    });
  });

  container.querySelectorAll<HTMLButtonElement>('[data-manual-del]').forEach((b) => {
    b.addEventListener('click', () => {
      hapticTap();
      void ctx.onDeleteManualShoppingItem(b.dataset.manualDel!);
    });
  });
  container.querySelectorAll<HTMLButtonElement>('[data-shop-scope]').forEach((b) => {
    b.addEventListener('click', () => {
      hapticTap();
      ctx.onChangeShoppingScope(b.dataset.shopScope as ShoppingScope);
    });
  });

  container.querySelectorAll<HTMLInputElement>('[data-shop-order]').forEach((cb) => {
    cb.addEventListener('change', () => {
      hapticTap();
      ctx.onToggleSelectedOrder(cb.dataset.shopOrder!);
    });
  });

  container.querySelectorAll<HTMLButtonElement>('[data-shop-toggle]').forEach((b) => {
    b.addEventListener('click', () => {
      hapticTap();
      void ctx.onToggleShoppingItem(b.dataset.shopToggle!);
    });
  });

  container.querySelector('#shop-clear')?.addEventListener('click', () => {
    hapticTap();
    void ctx.onClearShoppingChecks();
  });

  container.querySelector('#shop-copy')?.addEventListener('click', () => {
    hapticTap();
    const sym = ctx.data.settings.currency_symbol || '$';
    const orderIds = resolveShoppingOrderIds(ctx);
    const summary = buildShoppingListClient(orderIds, ctx.data);
    const manualItems = ctx.data.manual_shopping ?? [];
    const lines = [
      `🛒 Lista de compras (${summary.orders_count} ${summary.orders_count === 1 ? 'pedido' : 'pedidos'})`,
      '',
      ...summary.items.map(
        (it) =>
          `${it.checked ? '☑' : '☐'} ${it.name}: ${it.display_quantity}${it.package_hint ? ` (${it.package_hint})` : ''}`
      ),
      ...(manualItems.length > 0
        ? ['', 'Extras:', ...manualItems.map((m) => `${m.checked ? '☑' : '☐'} ${m.name}`)]
        : []),
      '',
      `Total estimado mayorista: ${formatCurrency(summary.total_purchase_cost, sym)}`
    ];
    ctx.onCopyShoppingList(lines.join('\n'));
  });
}
