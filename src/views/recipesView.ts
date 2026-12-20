import {
  type AppData,
  type Recipe,
  RECIPE_CATEGORIES,
  escapeHtml,
  formatCurrency,
  formatQuantity,
  hapticTap
} from '../types';
import { calculateClientMirror } from '../api/bridge';

export interface RecipesContext {
  data: AppData;
  search: string;
  filter: string;
  onSearch: (q: string) => void;
  onFilter: (f: string) => void;
  onNewRecipe: () => void;
  onImportRecipe: () => void;
  onQuickCalc: () => void;
  onOpenRecipe: (id: string) => void;
  onOpenCooking: (id: string) => void;
  onEditRecipe: (recipe: Recipe) => void;
  onDuplicateRecipe: (id: string) => void;
  onDeleteRecipe: (recipe: Recipe, usedByCount: number) => void;
  onToggleFavorite: (recipe: Recipe) => void;
  onShowSheet: (html: string, bind: (root: HTMLElement, close: () => void) => void) => void;
}

export function renderRecipesView(ctx: RecipesContext): string {
  const { data, search, filter } = ctx;
  const sym = data.settings.currency_symbol || '$';
  const filters = ['Todas', 'Favoritas', 'Bases', ...RECIPE_CATEGORIES.filter((c) => c !== 'Bases')];

  const q = search.trim().toLowerCase();
  const filtered = data.recipes.filter((r) => {
    if (filter === 'Favoritas' && !r.favorite) return false;
    if (filter === 'Bases' && !r.is_sub_recipe && r.category !== 'Bases') return false;
    if (filter !== 'Todas' && filter !== 'Favoritas' && filter !== 'Bases' && r.category !== filter) return false;
    if (q && !r.name.toLowerCase().includes(q) && !r.category.toLowerCase().includes(q)) return false;
    return true;
  });

  const pills = filters
    .map(
      (f) =>
        `<button type="button" class="pill ${filter === f ? 'active' : ''}" data-rf="${escapeHtml(f)}">${escapeHtml(f)}</button>`
    )
    .join('');

  const cards =
    filtered.length === 0
      ? `
        <div class="surface empty-state">
          <div style="font-size:32px;margin-bottom:6px;">🧁</div>
          <strong>Todavía no hay recetas acá</strong>
          <p class="helper-text" style="margin-top:4px;">Creá una nueva o importala pegando el texto de WhatsApp o Instagram.</p>
        </div>
      `
      : filtered
          .map((r) => {
            const b = calculateClientMirror(r, 1, data);
            const missingCount = b.ingredient_lines.filter((l) => l.cost <= 0).length;

            return `
              <article class="recipe-item-card">
                <button type="button" class="recipe-tap-area" data-open-r="${escapeHtml(r.id)}">
                  <div class="recipe-thumb">
                    ${r.photo_data_url ? `<img src="${escapeHtml(r.photo_data_url)}" alt="" />` : r.is_sub_recipe ? '🧈' : '🧁'}
                  </div>
                  <div class="row-main">
                    <div class="row-title" style="font-family:var(--font-serif);font-size:21px;line-height:1.15;">
                      ${escapeHtml(r.name)}
                    </div>
                    <div class="row-sub">
                      ${formatQuantity(r.yield_amount)} ${escapeHtml(r.yield_label)} · ${r.ingredients.length} ingredientes
                    </div>
                    <div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:5px;">
                      ${r.favorite ? `<span class="tag-pill tag-pink">♥ Favorita</span>` : ''}
                      ${r.is_sub_recipe ? `<span class="tag-pill tag-gold">Base / Relleno</span>` : ''}
                      ${missingCount > 0 ? `<span class="tag-pill" style="background:#FFF3D4;color:#7D5300;">Falta precio (${missingCount})</span>` : ''}
                    </div>
                  </div>
                  <span style="color:var(--choco-light);font-size:20px;">›</span>
                </button>

                <div class="recipe-item-footer">
                  <div class="recipe-numbers tabular">
                    <div><span>Costo</span><br /><strong>${formatCurrency(b.total_batch_cost, sym)}</strong></div>
                    <div><span>Vender c/u</span><br /><strong style="color:var(--pink-deep);">${formatCurrency(b.suggested_unit_price, sym)}</strong></div>
                  </div>
                  <div style="display:flex;gap:6px;">
                    <button type="button" class="btn btn-soft btn-sm" data-cook-r="${escapeHtml(r.id)}">👩‍🍳 Cocinar</button>
                    <button type="button" class="btn btn-soft btn-icon" style="min-width:40px;min-height:40px;" data-menu-r="${escapeHtml(r.id)}" aria-label="Más opciones">⋯</button>
                  </div>
                </div>
              </article>
            `;
          })
          .join('');

  return `
    <section class="home-actions" aria-label="Acciones rápidas">
      <button type="button" class="home-action-card home-action-primary" id="home-new-recipe">
        <span style="font-size:20px;">＋</span>
        <span>Nueva receta</span>
      </button>
      <button type="button" class="home-action-card home-action-import" id="home-import-recipe">
        <span style="font-size:19px;">✨</span>
        <span>Importar receta</span>
      </button>
      <button type="button" class="home-action-card home-action-calc" id="home-quick-calc">
        <span style="display:flex;align-items:center;gap:10px;">
          <span style="font-size:20px;">🧮</span>
          <span>
            <strong style="display:block;font-size:14.5px;">Calculadora rápida</strong>
            <small style="color:var(--choco-light);font-weight:600;">Sacá un costo al paso sin armar pasos</small>
          </span>
        </span>
        <span style="font-size:20px;color:var(--pink-deep);">›</span>
      </button>
    </section>

    <section style="display:flex;flex-direction:column;gap:10px;">
      <input type="search" class="input" id="rec-search" placeholder="🔍 Buscar receta..." value="${escapeHtml(search)}" />
      <div class="pill-row">${pills}</div>
    </section>

    <section style="display:flex;flex-direction:column;gap:12px;">
      ${cards}
    </section>
  `;
}

export function bindRecipesEvents(container: HTMLElement, ctx: RecipesContext): void {
  container.querySelector('#home-new-recipe')?.addEventListener('click', () => {
    hapticTap();
    ctx.onNewRecipe();
  });
  container.querySelector('#home-import-recipe')?.addEventListener('click', () => {
    hapticTap();
    ctx.onImportRecipe();
  });
  container.querySelector('#home-quick-calc')?.addEventListener('click', () => {
    hapticTap();
    ctx.onQuickCalc();
  });

  const searchEl = container.querySelector<HTMLInputElement>('#rec-search');
  searchEl?.addEventListener('input', () => ctx.onSearch(searchEl.value));

  container.querySelectorAll<HTMLButtonElement>('[data-rf]').forEach((b) => {
    b.addEventListener('click', () => {
      hapticTap();
      ctx.onFilter(b.dataset.rf!);
    });
  });

  container.querySelectorAll<HTMLButtonElement>('[data-open-r]').forEach((b) => {
    b.addEventListener('click', () => {
      hapticTap();
      ctx.onOpenRecipe(b.dataset.openR!);
    });
  });

  container.querySelectorAll<HTMLButtonElement>('[data-cook-r]').forEach((b) => {
    b.addEventListener('click', () => {
      hapticTap();
      ctx.onOpenCooking(b.dataset.cookR!);
    });
  });

  container.querySelectorAll<HTMLButtonElement>('[data-menu-r]').forEach((b) => {
    b.addEventListener('click', () => {
      const r = ctx.data.recipes.find((x) => x.id === b.dataset.menuR);
      if (!r) return;
      const usedBy = ctx.data.recipes.filter((other) =>
        other.ingredients.some((i) => i.source.kind === 'sub_recipe' && i.source.recipe_id === r.id)
      ).length;

      ctx.onShowSheet(
        `
          <div class="sheet-header">
            <h3>${escapeHtml(r.name)}</h3>
            <button type="button" class="btn btn-soft btn-icon" data-close>✕</button>
          </div>
          <div style="display:flex;flex-direction:column;gap:8px;">
            <button type="button" class="btn btn-pink" id="rm-open">🧮 Ver ingredientes y precio</button>
            <button type="button" class="btn btn-dark" id="rm-cook">👩‍🍳 Empezar a cocinar</button>
            <button type="button" class="btn btn-soft" id="rm-fav">${r.favorite ? '♡ Quitar de favoritas' : '♥ Marcar como favorita'}</button>
            <button type="button" class="btn btn-soft" id="rm-edit">✎ Editar foto, nombre y pasos</button>
            <button type="button" class="btn btn-soft" id="rm-dup">⧉ Duplicar receta</button>
            <button type="button" class="btn btn-danger" id="rm-del">🗑 Borrar receta</button>
          </div>
        `,
        (root, close) => {
          root.querySelector('#rm-open')?.addEventListener('click', () => { close(); ctx.onOpenRecipe(r.id); });
          root.querySelector('#rm-cook')?.addEventListener('click', () => { close(); ctx.onOpenCooking(r.id); });
          root.querySelector('#rm-fav')?.addEventListener('click', () => { close(); ctx.onToggleFavorite(r); });
          root.querySelector('#rm-edit')?.addEventListener('click', () => { close(); ctx.onEditRecipe(r); });
          root.querySelector('#rm-dup')?.addEventListener('click', () => { close(); ctx.onDuplicateRecipe(r.id); });
          root.querySelector('#rm-del')?.addEventListener('click', () => { close(); ctx.onDeleteRecipe(r, usedBy); });
        }
      );
    });
  });
}
