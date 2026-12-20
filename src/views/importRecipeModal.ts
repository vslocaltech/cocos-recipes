import { api } from '../api/bridge';
import {
  type AppData,
  type ImportedRecipePreview,
  type Recipe,
  escapeHtml,
  formatQuantity,
  hapticTap,
  todayIso,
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

  const render = (root: HTMLElement, close: () => void) => {
    if (preview) {
      const p = preview;
      const sym = data.settings.currency_symbol || '$';
      const ingPreviewHtml = p.ingredients_hints
        .map((h, i) => {
          const ing = p.recipe.ingredients[i];
          const isCustom = ing.source.kind === 'custom';
          const name = h.matched_pantry_name ?? (ing.source.kind === 'custom' ? ing.source.name : h.raw_line);
          return `
            <div class="editor-item-card" style="gap:6px;">
              <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;">
                <div>
                  <strong>${escapeHtml(name)}</strong>
                  <div class="row-sub tabular">${formatQuantity(ing.quantity)} ${unitLabel(ing.unit)}</div>
                </div>
                ${
                  h.matched_pantry_name
                    ? `<span class="tag-pill tag-mint">✓ Ya tiene precio</span>`
                    : `<span class="tag-pill tag-gold">Sin precio</span>`
                }
              </div>
              ${
                isCustom
                  ? `<div class="grid-2" style="margin-top:2px;">
                      <div class="field">
                        <label>Precio paquete (${sym})</label>
                        <input class="input tabular" style="min-height:42px;" type="number" min="0" step="any" data-imp-price="${i}" placeholder="Ej. 2500 (opc.)" value="${
                          ing.source.kind === 'custom' && ing.source.package_price > 0 ? ing.source.package_price : ''
                        }" />
                      </div>
                      <div class="field">
                        <label>Trae el paquete</label>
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

        <div style="display:flex;flex-direction:column;gap:8px;">
          <strong style="font-size:14px;">Ingredientes detectados</strong>
          ${ingPreviewHtml || '<p class="helper-text">No detectamos ingredientes, podés sumarlos después.</p>'}
        </div>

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
      root.querySelector('#imp-confirm')?.addEventListener('click', () => {
        const finalRecipe: Recipe = structuredClone(p.recipe);
        finalRecipe.name = root.querySelector<HTMLInputElement>('#imp-title')?.value.trim() || finalRecipe.name;
        finalRecipe.yield_amount = Math.max(0.1, Number(root.querySelector<HTMLInputElement>('#imp-yamt')?.value) || finalRecipe.yield_amount);
        finalRecipe.yield_label = root.querySelector<HTMLInputElement>('#imp-ylabel')?.value.trim() || 'porciones';
        finalRecipe.created_at = todayIso();
        finalRecipe.updated_at = todayIso();

        root.querySelectorAll<HTMLInputElement>('[data-imp-price]').forEach((el) => {
          const i = Number(el.dataset.impPrice);
          const ing = finalRecipe.ingredients[i];
          if (ing && ing.source.kind === 'custom') {
            ing.source.package_price = Math.max(0, Number(el.value) || 0);
          }
        });
        root.querySelectorAll<HTMLInputElement>('[data-imp-size]').forEach((el) => {
          const i = Number(el.dataset.impSize);
          const ing = finalRecipe.ingredients[i];
          if (ing && ing.source.kind === 'custom') {
            ing.source.package_size = Math.max(0.01, Number(el.value) || ing.source.package_size);
          }
        });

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
      try {
        const clip = await navigator.clipboard.readText();
        if (clip) {
          textVal = clip;
          render(root, close);
        }
      } catch {
        onToast('Mantené apretado en el cuadro y tocá Pegar');
      }
    });

    root.querySelector('#imp-paste-url')?.addEventListener('click', async () => {
      try {
        const clip = await navigator.clipboard.readText();
        if (clip) {
          urlVal = clip;
          render(root, close);
        }
      } catch {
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
        preview =
          mode === 'text'
            ? await api.importRecipeText(textVal, data)
            : await api.importRecipeUrl(urlVal);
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
