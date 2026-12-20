import { adaptQtyUnitForTargetFamily, api } from '../api/bridge';
import {
  type AppData,
  type ImportedRecipePreview,
  type Recipe,
  type Unit,
  UNIT_META,
  escapeHtml,
  formatCurrency,
  formatQuantity,
  hapticTap,
  todayIso,
  uid,
  unitLabel
} from '../types';

const EXAMPLE_TEXT = `Budín de Limón Glaseado
Rinde 10 porciones

Ingredientes:
- 200 g de manteca pomada
- 200 g de azúcar común
- 3 huevos
- 250 g de harina 0000
- 1 cdita de polvo de hornear
- 1 cdita de esencia de vainilla

Preparación:
1. Batir la manteca con el azúcar durante 5 minutos hasta que quede cremoso.
2. Agregar los huevos de a uno junto con la esencia de vainilla.
3. Incorporar la harina tamizada con el polvo de hornear sin batir de más.
4. Hornear a 180°C durante 40 minutos hasta que salga seco el palillo.`;

const ALL_UNITS: Unit[] = [
  'gram',
  'kilogram',
  'milliliter',
  'liter',
  'unit',
  'dozen',
  'maple30',
  'tablespoon',
  'teaspoon',
  'pinch'
];

export function openImportRecipeSheet(
  data: AppData,
  onImported: (recipe: Recipe) => void,
  showSheet: (html: string, bind: (root: HTMLElement, close: () => void) => void) => void,
  onToast: (msg: string) => void
): void {
  let mode: 'text' | 'url' = 'text';
  let textVal = '';
  let urlVal = '';
  let loading = false;
  let errorMsg = '';
  let preview: ImportedRecipePreview | null = null;
  // Store original parsed custom names so reverting back from pantry keeps the detected name
  const originalNames = new Map<string, string>();

  const pantryOptions = [...data.pantry]
    .filter((p) => p.category !== 'Packaging')
    .sort((a, b) => a.name.localeCompare(b.name, 'es'));

  const subRecipeOptions = [...data.recipes]
    .filter((r) => r.is_sub_recipe)
    .sort((a, b) => a.name.localeCompare(b.name, 'es'));

  const recomputePreviewCounts = (p: ImportedRecipePreview) => {
    let matched = 0;
    let missing = 0;
    p.ingredients_hints.forEach((h, i) => {
      const ing = p.recipe.ingredients[i];
      if (!ing) return;
      if (ing.source.kind === 'pantry') {
        const pid = ing.source.item_id;
        const item = data.pantry.find((x) => x.id === pid);
        h.matched_pantry_name = item?.name ?? h.matched_pantry_name;
        h.needs_price = !item || item.package_price <= 0;
        if (item) matched += 1;
        if (h.needs_price) missing += 1;
      } else if (ing.source.kind === 'sub_recipe') {
        const rid = ing.source.recipe_id;
        const sub = data.recipes.find((x) => x.id === rid);
        h.matched_pantry_name = sub?.name ?? 'Base';
        h.needs_price = false;
        matched += 1;
      } else {
        h.matched_pantry_name = null;
        h.needs_price = ing.source.package_price <= 0;
        if (h.needs_price) missing += 1;
      }
    });
    p.matched_count = matched;
    p.missing_price_count = missing;
  };

  const syncDomEditsIntoPreview = (root: HTMLElement, p: ImportedRecipePreview) => {
    const titleEl = root.querySelector<HTMLInputElement>('#imp-title');
    const yamtEl = root.querySelector<HTMLInputElement>('#imp-yamt');
    const ylabelEl = root.querySelector<HTMLInputElement>('#imp-ylabel');
    if (titleEl) p.recipe.name = titleEl.value.trim() || p.recipe.name;
    if (yamtEl) p.recipe.yield_amount = Math.max(0.1, Number(yamtEl.value) || p.recipe.yield_amount);
    if (ylabelEl) p.recipe.yield_label = ylabelEl.value.trim() || 'porciones';

    root.querySelectorAll<HTMLInputElement>('[data-imp-qty]').forEach((el) => {
      const i = Number(el.dataset.impQty);
      const ing = p.recipe.ingredients[i];
      if (ing) ing.quantity = Math.max(0.01, Number(el.value) || ing.quantity);
    });
    root.querySelectorAll<HTMLSelectElement>('[data-imp-unit]').forEach((el) => {
      const i = Number(el.dataset.impUnit);
      const ing = p.recipe.ingredients[i];
      if (ing) ing.unit = el.value as Unit;
    });
    root.querySelectorAll<HTMLInputElement>('[data-imp-price]').forEach((el) => {
      const i = Number(el.dataset.impPrice);
      const ing = p.recipe.ingredients[i];
      if (ing && ing.source.kind === 'custom') {
        ing.source.package_price = Math.max(0, Number(el.value) || 0);
      }
    });
    root.querySelectorAll<HTMLInputElement>('[data-imp-size]').forEach((el) => {
      const i = Number(el.dataset.impSize);
      const ing = p.recipe.ingredients[i];
      if (ing && ing.source.kind === 'custom') {
        ing.source.package_size = Math.max(0.01, Number(el.value) || ing.source.package_size);
      }
    });
  };

  const render = (root: HTMLElement, close: () => void) => {
    if (preview) {
      const p = preview;
      recomputePreviewCounts(p);
      const sym = data.settings.currency_symbol || '$';

      const ingPreviewHtml = p.ingredients_hints
        .map((h, i) => {
          const ing = p.recipe.ingredients[i];
          if (!ing) return '';
          const isCustom = ing.source.kind === 'custom';
          const isSub = ing.source.kind === 'sub_recipe';
          const currentSelectVal =
            ing.source.kind === 'pantry'
              ? `pantry:${ing.source.item_id}`
              : ing.source.kind === 'sub_recipe'
                ? `sub:${ing.source.recipe_id}`
                : 'custom';

          const detectedLabel = originalNames.get(ing.id) || (ing.source.kind === 'custom' ? ing.source.name : h.raw_line);
          const displayName =
            h.matched_pantry_name ?? (ing.source.kind === 'custom' ? ing.source.name : h.raw_line);

          const pantryOptsHtml = pantryOptions
            .map((item) => {
              const val = `pantry:${item.id}`;
              const priceInfo =
                item.package_price > 0
                  ? `${formatCurrency(item.package_price, sym)} / ${formatQuantity(item.package_size)} ${unitLabel(item.package_unit)}`
                  : 'sin precio';
              return `<option value="${escapeHtml(val)}" ${currentSelectVal === val ? 'selected' : ''}>${escapeHtml(item.name)} (${escapeHtml(priceInfo)})</option>`;
            })
            .join('');

          const subOptsHtml = subRecipeOptions.length
            ? `<optgroup label="🍰 Mis Bases / Sub-recetas">
                ${subRecipeOptions
                  .map((sub) => {
                    const val = `sub:${sub.id}`;
                    return `<option value="${escapeHtml(val)}" ${currentSelectVal === val ? 'selected' : ''}>${escapeHtml(sub.name)} (${formatQuantity(sub.yield_amount)} ${escapeHtml(sub.yield_label)})</option>`;
                  })
                  .join('')}
              </optgroup>`
            : '';

          const allowedUnits =
            ing.source.kind === 'pantry'
              ? (() => {
                  const pid = ing.source.item_id;
                  const item = data.pantry.find((x) => x.id === pid);
                  if (!item) return ALL_UNITS;
                  const fam = UNIT_META[item.package_unit].family;
                  return ALL_UNITS.filter((u) => UNIT_META[u].family === fam);
                })()
              : ALL_UNITS;

          const badgeHtml = isSub
            ? `<span class="tag-pill tag-pink">🍰 Base vinculada</span>`
            : h.matched_pantry_name && !h.needs_price
              ? `<span class="tag-pill tag-mint">✓ Ya tiene precio</span>`
              : h.matched_pantry_name
                ? `<span class="tag-pill tag-gold">Vinculado ($0)</span>`
                : `<span class="tag-pill tag-gold">Sin precio</span>`;

          return `
            <div class="editor-item-card import-ing-card ${!h.matched_pantry_name ? 'import-ing-unmatched' : ''}">
              <div class="import-ing-head">
                <div style="min-width:0;flex:1;">
                  <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
                    <strong>${escapeHtml(displayName)}</strong>
                    ${badgeHtml}
                  </div>
                  <div class="row-sub" style="margin-top:2px;">
                    Texto pegado: <em>"${escapeHtml(h.raw_line)}"</em>
                  </div>
                </div>
                <div class="import-ing-actions">
                  <button type="button" class="btn-chip-mini" data-imp-to-step="${i}" title="Mover a pasos">→ Paso</button>
                  <button type="button" class="btn-chip-mini btn-chip-danger" data-imp-remove="${i}" aria-label="Quitar ingrediente">✕</button>
                </div>
              </div>

              <div class="field" style="gap:4px;">
                <label style="font-size:12px;">Usar ingrediente de Mis Precios</label>
                <select class="select import-replace-select" data-imp-replace="${i}">
                  <option value="custom" ${currentSelectVal === 'custom' ? 'selected' : ''}>➕ Dejar como nuevo ("${escapeHtml(detectedLabel)}")</option>
                  <optgroup label="🧺 Mis Precios (ya guardados)">
                    ${pantryOptsHtml}
                  </optgroup>
                  ${subOptsHtml}
                </select>
              </div>

              <div class="grid-2" style="gap:8px;">
                <div class="field" style="gap:4px;">
                  <label style="font-size:12px;">Cantidad</label>
                  <input class="input tabular" style="min-height:42px;" type="number" min="0.01" step="any" data-imp-qty="${i}" value="${ing.quantity}" />
                </div>
                <div class="field" style="gap:4px;">
                  <label style="font-size:12px;">Unidad</label>
                  <select class="select" style="min-height:42px;" data-imp-unit="${i}">
                    ${allowedUnits
                      .map((u) => `<option value="${u}" ${ing.unit === u ? 'selected' : ''}>${UNIT_META[u].label}</option>`)
                      .join('')}
                  </select>
                </div>
              </div>

              ${
                isCustom
                  ? `<div class="grid-2" style="margin-top:2px;gap:8px;">
                      <div class="field" style="gap:4px;">
                        <label style="font-size:12px;">Precio paquete (${sym})</label>
                        <input class="input tabular" style="min-height:42px;" type="number" min="0" step="any" data-imp-price="${i}" placeholder="Ej. 2500 (opc.)" value="${
                          ing.source.kind === 'custom' && ing.source.package_price > 0 ? ing.source.package_price : ''
                        }" />
                      </div>
                      <div class="field" style="gap:4px;">
                        <label style="font-size:12px;">Trae el paquete</label>
                        <input class="input tabular" style="min-height:42px;" type="number" min="0.01" step="any" data-imp-size="${i}" value="${
                          ing.source.kind === 'custom' ? ing.source.package_size : 1
                        }" />
                      </div>
                    </div>`
                  : ''
              }
            </div>
          `;
        })
        .join('');

      const stepsPreviewHtml = p.recipe.steps
        .map(
          (st, idx) => `
            <div style="display:flex;gap:8px;align-items:flex-start;font-size:13.5px;padding:6px 0;border-bottom:1px solid rgba(61,35,25,0.06);">
              <strong style="color:var(--pink-deep);flex-shrink:0;">${idx + 1}.</strong>
              <span style="flex:1;">${escapeHtml(st.text)}</span>
            </div>
          `
        )
        .join('');

      root.innerHTML = `
        <div class="sheet-handle"></div>
        <div class="sheet-header">
          <h3>✨ Revisá tu receta</h3>
          <button type="button" class="btn btn-soft btn-icon" data-close>✕</button>
        </div>

        <div class="calc-preview-banner">
          Encontramos ${p.recipe.ingredients.length} ingredientes (${p.matched_count} ya tienen precio ✨) y ${p.recipe.steps.length} pasos
        </div>

        <div class="field">
          <label>Nombre</label>
          <input class="input" id="imp-title" value="${escapeHtml(p.recipe.name)}" />
        </div>

        <div class="grid-2">
          <div class="field">
            <label>¿Cuánto rinde?</label>
            <input class="input tabular" id="imp-yamt" type="number" min="0.1" step="any" value="${p.recipe.yield_amount}" />
          </div>
          <div class="field">
            <label>Tipo de porción</label>
            <input class="input" id="imp-ylabel" value="${escapeHtml(p.recipe.yield_label)}" />
          </div>
        </div>

        <div style="display:flex;flex-direction:column;gap:10px;">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;">
            <strong style="font-size:14.5px;">Ingredientes detectados (${p.recipe.ingredients.length})</strong>
            <span class="helper-text" style="font-size:12px;">Podés cambiar cualquiera acá</span>
          </div>
          ${ingPreviewHtml || '<p class="helper-text">No detectamos ingredientes, podés sumarlos después.</p>'}
        </div>

        ${
          p.recipe.steps.length > 0
            ? `<details class="surface" style="padding:10px 14px;">
                <summary style="font-weight:700;font-size:14px;cursor:pointer;list-style:none;">
                  👩‍🍳 Ver pasos detectados (${p.recipe.steps.length}) ▾
                </summary>
                <div style="margin-top:8px;">${stepsPreviewHtml}</div>
              </details>`
            : ''
        }

        <div style="display:grid;grid-template-columns:auto 1fr;gap:8px;margin-top:4px;">
          <button type="button" class="btn btn-soft" id="imp-back">← Volver</button>
          <button type="button" class="btn btn-pink" id="imp-confirm">✓ Guardar y ver costo</button>
        </div>
      `;

      root.querySelector('[data-close]')?.addEventListener('click', close);
      root.querySelector('#imp-back')?.addEventListener('click', () => {
        preview = null;
        render(root, close);
      });

      // Replace ingredient with saved pantry item, sub-recipe, or revert to custom
      root.querySelectorAll<HTMLSelectElement>('[data-imp-replace]').forEach((sel) => {
        sel.addEventListener('change', () => {
          hapticTap();
          syncDomEditsIntoPreview(root, p);
          const i = Number(sel.dataset.impReplace);
          const ing = p.recipe.ingredients[i];
          const hint = p.ingredients_hints[i];
          if (!ing || !hint) return;

          const val = sel.value;
          if (val.startsWith('pantry:')) {
            const itemId = val.slice('pantry:'.length);
            const item = data.pantry.find((x) => x.id === itemId);
            if (item) {
              const adapted = adaptQtyUnitForTargetFamily(
                ing.quantity,
                ing.unit,
                ing.note,
                UNIT_META[item.package_unit].family
              );
              ing.source = { kind: 'pantry', item_id: item.id };
              ing.quantity = adapted.quantity;
              ing.unit = adapted.unit;
              ing.note = adapted.note;
              hint.ingredient = ing;
              hint.matched_pantry_name = item.name;
              hint.needs_price = item.package_price <= 0;
            }
          } else if (val.startsWith('sub:')) {
            const subId = val.slice('sub:'.length);
            const sub = data.recipes.find((x) => x.id === subId);
            if (sub) {
              const adapted = adaptQtyUnitForTargetFamily(
                ing.quantity,
                ing.unit,
                ing.note,
                UNIT_META[sub.yield_unit].family
              );
              ing.source = { kind: 'sub_recipe', recipe_id: sub.id };
              ing.quantity = adapted.quantity;
              ing.unit = adapted.unit;
              ing.note = adapted.note;
              hint.ingredient = ing;
              hint.matched_pantry_name = sub.name;
              hint.needs_price = false;
            }
          } else {
            const fam = UNIT_META[ing.unit].family;
            const origName = originalNames.get(ing.id) || hint.raw_line;
            ing.source = {
              kind: 'custom',
              name: origName,
              package_size: 1,
              package_unit: fam === 'mass' ? 'kilogram' : fam === 'volume' ? 'liter' : 'unit',
              package_price: 0
            };
            hint.ingredient = ing;
            hint.matched_pantry_name = null;
            hint.needs_price = true;
          }

          render(root, close);
        });
      });

      // Move misclassified line to steps
      root.querySelectorAll<HTMLButtonElement>('[data-imp-to-step]').forEach((btn) => {
        btn.addEventListener('click', () => {
          hapticTap();
          syncDomEditsIntoPreview(root, p);
          const i = Number(btn.dataset.impToStep);
          const hint = p.ingredients_hints[i];
          if (!hint) return;
          const text = hint.raw_line.trim();
          if (text) {
            const tM = text.match(/(\d{3})\s*°/);
            const mM = text.match(/(\d{1,3})\s*min/i);
            p.recipe.steps.push({
              id: uid('st'),
              text,
              minutes: mM ? Number(mM[1]) : null,
              temperature_c: tM ? Number(tM[1]) : null
            });
          }
          p.recipe.ingredients.splice(i, 1);
          p.ingredients_hints.splice(i, 1);
          onToast('Movido a los pasos de preparación');
          render(root, close);
        });
      });

      // Remove line
      root.querySelectorAll<HTMLButtonElement>('[data-imp-remove]').forEach((btn) => {
        btn.addEventListener('click', () => {
          hapticTap();
          syncDomEditsIntoPreview(root, p);
          const i = Number(btn.dataset.impRemove);
          p.recipe.ingredients.splice(i, 1);
          p.ingredients_hints.splice(i, 1);
          render(root, close);
        });
      });

      root.querySelector('#imp-confirm')?.addEventListener('click', () => {
        syncDomEditsIntoPreview(root, p);
        const finalRecipe: Recipe = structuredClone(p.recipe);
        finalRecipe.created_at = todayIso();
        finalRecipe.updated_at = todayIso();

        hapticTap();
        onImported(finalRecipe);
        close();
      });
      return;
    }

    root.innerHTML = `
      <div class="sheet-handle"></div>
      <div class="sheet-header">
        <h3>✨ Importar receta</h3>
        <button type="button" class="btn btn-soft btn-icon" data-close>✕</button>
      </div>

      <div class="subtabs subtabs-2">
        <button type="button" class="${mode === 'text' ? 'active' : ''}" id="imp-tab-text">📝 Pegar texto</button>
        <button type="button" class="${mode === 'url' ? 'active' : ''}" id="imp-tab-url">🌐 Pegar link</button>
      </div>

      ${
        mode === 'text'
          ? `
            <p class="helper-text">
              Copiá una receta de <strong>WhatsApp, Instagram, TikTok o tus Notas</strong> y pegala acá abajo. Reconocemos ingredientes, pasos y tus precios solos.
            </p>
            <div style="display:flex;gap:8px;flex-wrap:wrap;">
              <button type="button" class="btn btn-soft btn-sm" id="imp-paste-clip">📋 Pegar del portapapeles</button>
              <button type="button" class="btn btn-soft btn-sm" id="imp-try-sample">🧁 Probar con ejemplo</button>
            </div>
            <textarea class="textarea" id="imp-raw-text" style="min-height:175px;" placeholder="Ej.&#10;Budín de Vainilla&#10;200 g manteca&#10;3 huevos...">${escapeHtml(textVal)}</textarea>
          `
          : `
            <p class="helper-text">
              Pegá el link de un blog de cocina (Paulina Cocina, Cookpad, RecetasGratis, etc.) y traemos la receta completa.
            </p>
            <div class="field">
              <label>Enlace de la receta</label>
              <input class="input" id="imp-raw-url" type="url" placeholder="https://..." value="${escapeHtml(urlVal)}" />
            </div>
            <button type="button" class="btn btn-soft btn-sm" id="imp-paste-url" style="align-self:flex-start;">📋 Pegar link copiado</button>
          `
      }

      ${errorMsg ? `<div class="warn-box">${escapeHtml(errorMsg)}</div>` : ''}

      <button type="button" class="btn btn-pink" id="imp-parse" ${loading ? 'disabled' : ''}>
        ${loading ? 'Leyendo receta...' : '✨ Leer receta'}
      </button>
    `;

    root.querySelector('[data-close]')?.addEventListener('click', close);
    root.querySelector('#imp-tab-text')?.addEventListener('click', () => {
      mode = 'text';
      errorMsg = '';
      render(root, close);
    });
    root.querySelector('#imp-tab-url')?.addEventListener('click', () => {
      mode = 'url';
      errorMsg = '';
      render(root, close);
    });

    root.querySelector('#imp-raw-text')?.addEventListener('input', (e) => {
      textVal = (e.target as HTMLTextAreaElement).value;
    });
    root.querySelector('#imp-raw-url')?.addEventListener('input', (e) => {
      urlVal = (e.target as HTMLInputElement).value;
    });

    root.querySelector('#imp-paste-clip')?.addEventListener('click', async () => {
      hapticTap();
      try {
        const clip = await api.readClipboardText();
        if (clip && clip.trim()) {
          textVal = clip;
          errorMsg = '';
          render(root, close);
          onToast('📋 Receta pegada del portapapeles');
        } else {
          onToast('El portapapeles está vacío');
        }
      } catch {
        root.querySelector<HTMLTextAreaElement>('#imp-raw-text')?.focus();
        onToast('Mantené apretado en el cuadro y tocá Pegar');
      }
    });

    root.querySelector('#imp-paste-url')?.addEventListener('click', async () => {
      hapticTap();
      try {
        const clip = await api.readClipboardText();
        if (clip && clip.trim()) {
          urlVal = clip.trim();
          errorMsg = '';
          render(root, close);
          onToast('📋 Enlace pegado');
        } else {
          onToast('El portapapeles está vacío');
        }
      } catch {
        root.querySelector<HTMLInputElement>('#imp-raw-url')?.focus();
        onToast('Mantené apretado en el cuadro y tocá Pegar');
      }
    });

    root.querySelector('#imp-try-sample')?.addEventListener('click', () => {
      textVal = EXAMPLE_TEXT;
      errorMsg = '';
      render(root, close);
    });

    root.querySelector('#imp-parse')?.addEventListener('click', async () => {
      errorMsg = '';
      loading = true;
      render(root, close);
      try {
        const parsed =
          mode === 'text'
            ? await api.importRecipeText(textVal, data)
            : await api.importRecipeUrl(urlVal);
        originalNames.clear();
        parsed.ingredients_hints.forEach((h, i) => {
          const ing = parsed.recipe.ingredients[i];
          if (!ing) return;
          const fallbackName =
            ing.source.kind === 'custom' ? ing.source.name : h.raw_line;
          originalNames.set(ing.id, fallbackName);
        });
        preview = parsed;
      } catch (err) {
        errorMsg = String(err instanceof Error ? err.message : err);
      } finally {
        loading = false;
        render(root, close);
      }
    });
  };

  showSheet('', render);
}
