import {
  type AppData,
  type Recipe,
  type Unit,
  RECIPE_CATEGORIES,
  UNIT_OPTIONS,
  escapeHtml,
  todayIso,
  uid
} from '../types';

function compressImageToDataUrl(file: File, maxDim = 600, quality = 0.78): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('No se pudo leer la imagen.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Archivo de imagen inválido.'));
      img.onload = () => {
        let w = img.width;
        let h = img.height;
        if (w > maxDim || h > maxDim) {
          if (w >= h) {
            h = Math.round((h * maxDim) / w);
            w = maxDim;
          } else {
            w = Math.round((w * maxDim) / h);
            h = maxDim;
          }
        }
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) return reject(new Error('Canvas no disponible.'));
        ctx.drawImage(img, 0, 0, w, h);
        resolve(canvas.toDataURL('image/jpeg', quality));
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}

function unitOpts(selected: Unit): string {
  return UNIT_OPTIONS.map(
    (u) => `<option value="${u.value}" ${u.value === selected ? 'selected' : ''}>${escapeHtml(u.label)}</option>`
  ).join('');
}

export function createEmptyRecipe(data: AppData): Recipe {
  const today = todayIso();
  return {
    id: '',
    name: '',
    category: 'Tortas',
    is_sub_recipe: false,
    favorite: false,
    photo_data_url: null,
    yield_amount: 12,
    yield_unit: 'unit',
    yield_label: 'porciones',
    ingredients: [],
    packaging: [],
    steps: [{ id: uid('st'), text: '', minutes: null, temperature_c: null }],
    overhead_percent: data.settings.default_overhead_percent,
    labor_minutes: 30,
    use_labor: false,
    pricing_mode: data.settings.default_pricing_mode,
    pricing_value: data.settings.default_pricing_value,
    notes: '',
    created_at: today,
    updated_at: today
  };
}

export function openRecipeEditorSheet(
  data: AppData,
  initial: Recipe,
  onSave: (recipe: Recipe) => void,
  showSheet: (html: string, bind: (root: HTMLElement, close: () => void) => void) => void
): void {
  const draft: Recipe = structuredClone(initial);

  const renderInner = (root: HTMLElement, close: () => void) => {
    const catOpts = RECIPE_CATEGORIES.map(
      (c) => `<option value="${c}" ${draft.category === c ? 'selected' : ''}>${c}</option>`
    ).join('');

    const ingList = draft.ingredients
      .map((ing, i) => {
        const label =
          ing.source.kind === 'pantry'
            ? data.pantry.find((p) => p.id === (ing.source as { item_id: string }).item_id)?.name ?? 'Insumo'
            : ing.source.kind === 'sub_recipe'
              ? `🧈 ${data.recipes.find((r) => r.id === (ing.source as { recipe_id: string }).recipe_id)?.name ?? 'Sub-receta'}`
              : ing.source.name;
        return `
          <div class="editor-item-card">
            <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;">
              <strong style="font-size:13.5px;">${escapeHtml(label)}</strong>
              <button type="button" class="btn btn-danger btn-icon" style="min-width:32px;min-height:32px;" data-re-del-ing="${i}">✕</button>
            </div>
            <div class="grid-2">
              <input class="input tabular" type="number" step="any" min="0" data-re-ing-qty="${i}" value="${ing.quantity}" />
              <select class="select" data-re-ing-unit="${i}">${unitOpts(ing.unit)}</select>
            </div>
          </div>
        `;
      })
      .join('');

    const stepList = draft.steps
      .map(
        (st, i) => `
        <div class="editor-item-card">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;">
            <strong style="font-size:12.5px;color:var(--pink-deep);">Paso ${i + 1}</strong>
            <div style="display:flex;gap:4px;">
              <button type="button" class="btn btn-soft btn-icon" style="min-width:32px;min-height:32px;" data-re-step-up="${i}" ${i === 0 ? 'disabled' : ''}>↑</button>
              <button type="button" class="btn btn-soft btn-icon" style="min-width:32px;min-height:32px;" data-re-step-down="${i}" ${i === draft.steps.length - 1 ? 'disabled' : ''}>↓</button>
              <button type="button" class="btn btn-danger btn-icon" style="min-width:32px;min-height:32px;" data-re-step-del="${i}">✕</button>
            </div>
          </div>
          <textarea class="textarea" style="min-height:58px;" data-re-step-text="${i}" placeholder="Describí el paso...">${escapeHtml(st.text)}</textarea>
          <div class="grid-2">
            <input class="input tabular" type="number" min="0" data-re-step-min="${i}" placeholder="Minutos (opc.)" value="${st.minutes ?? ''}" />
            <input class="input tabular" type="number" min="0" max="350" data-re-step-temp="${i}" placeholder="°C horno (opc.)" value="${st.temperature_c ?? ''}" />
          </div>
        </div>
      `
      )
      .join('');

    const pantryAddOpts = data.pantry
      .filter((p) => p.category !== 'Packaging')
      .map((p) => `<option value="pantry:${escapeHtml(p.id)}">${escapeHtml(p.name)}</option>`)
      .join('');
    const subAddOpts = data.recipes
      .filter((r) => r.id !== draft.id)
      .map((r) => `<option value="sub:${escapeHtml(r.id)}">🧈 ${escapeHtml(r.name)}</option>`)
      .join('');

    root.innerHTML = `
      <div class="sheet-handle"></div>
      <div class="sheet-header">
        <h3>${draft.id ? 'Editar receta' : 'Nueva receta'}</h3>
        <button type="button" class="btn btn-soft btn-icon" data-close>✕</button>
      </div>

      <div class="field">
        <label>Nombre de la receta</label>
        <input class="input" id="re-name" value="${escapeHtml(draft.name)}" placeholder="Ej. Torta Matilda Vintage" />
      </div>

      <div class="grid-2">
        <div class="field"><label>Categoría</label><select class="select" id="re-cat">${catOpts}</select></div>
        <div class="field"><label>Etiqueta de porción</label><input class="input" id="re-ylabel" value="${escapeHtml(draft.yield_label)}" placeholder="porciones / g / u" /></div>
      </div>

      <div class="grid-2">
        <div class="field"><label>Rinde (cantidad)</label><input class="input tabular" id="re-yamt" type="number" step="any" min="0.1" value="${draft.yield_amount}" /></div>
        <div class="field"><label>Unidad rendimiento</label><select class="select" id="re-yunit">${unitOpts(draft.yield_unit)}</select></div>
      </div>

      <label class="switch-row">
        <div>
          <strong style="font-size:13.5px;">Marcar como Sub-receta / Base</strong>
          <div style="font-size:11.5px;color:var(--choco-light);">Te permite usarla como ingrediente en otras tortas.</div>
        </div>
        <input type="checkbox" id="re-sub" ${draft.is_sub_recipe ? 'checked' : ''} />
      </label>

      <label class="switch-row">
        <strong style="font-size:13.5px;">Favorita ♥</strong>
        <input type="checkbox" id="re-fav" ${draft.favorite ? 'checked' : ''} />
      </label>

      <div class="field">
        <label>Foto opcional</label>
        <input class="input" id="re-photo-file" type="file" accept="image/*" style="padding:7px;" />
        ${
          draft.photo_data_url
            ? `<img class="photo-preview" src="${escapeHtml(draft.photo_data_url)}" alt="Foto" />
               <button type="button" class="btn btn-soft btn-sm" id="re-photo-clear">Quitar foto</button>`
            : ''
        }
      </div>

      <div style="display:flex;justify-content:space-between;align-items:center;">
        <h4 style="font-size:20px;">Ingredientes (${draft.ingredients.length})</h4>
      </div>
      <div style="display:flex;gap:6px;">
        <select class="select" id="re-add-ing-sel">
          ${pantryAddOpts}
          ${subAddOpts}
        </select>
        <button type="button" class="btn btn-soft btn-sm" id="re-add-ing-btn" style="min-height:44px;">+ Sumar</button>
      </div>
      <div class="line-list">${ingList}</div>

      <div style="display:flex;justify-content:space-between;align-items:center;margin-top:4px;">
        <h4 style="font-size:20px;">Pasos (${draft.steps.length})</h4>
        <button type="button" class="btn btn-soft btn-sm" id="re-add-step">+ Paso</button>
      </div>
      <div class="line-list">${stepList}</div>

      <div class="field">
        <label>Notas y tips</label>
        <textarea class="textarea" id="re-notes" placeholder="Tips de horneado, conservación, decoración...">${escapeHtml(draft.notes)}</textarea>
      </div>

      <button type="button" class="btn btn-pink" id="re-save" style="width:100%;">💾 Guardar receta</button>
    `;

    const syncScalars = () => {
      draft.name = root.querySelector<HTMLInputElement>('#re-name')?.value ?? draft.name;
      draft.category = root.querySelector<HTMLSelectElement>('#re-cat')?.value ?? draft.category;
      draft.yield_label = root.querySelector<HTMLInputElement>('#re-ylabel')?.value.trim() || 'porciones';
      draft.yield_amount = Math.max(0.1, Number(root.querySelector<HTMLInputElement>('#re-yamt')?.value) || 1);
      draft.yield_unit = (root.querySelector<HTMLSelectElement>('#re-yunit')?.value as Unit) || 'unit';
      draft.is_sub_recipe = root.querySelector<HTMLInputElement>('#re-sub')?.checked ?? false;
      draft.favorite = root.querySelector<HTMLInputElement>('#re-fav')?.checked ?? false;
      draft.notes = root.querySelector<HTMLTextAreaElement>('#re-notes')?.value ?? '';
      root.querySelectorAll<HTMLInputElement>('[data-re-ing-qty]').forEach((el) => {
        const i = Number(el.dataset.reIngQty);
        if (draft.ingredients[i]) draft.ingredients[i].quantity = Math.max(0, Number(el.value) || 0);
      });
      root.querySelectorAll<HTMLSelectElement>('[data-re-ing-unit]').forEach((el) => {
        const i = Number(el.dataset.reIngUnit);
        if (draft.ingredients[i]) draft.ingredients[i].unit = el.value as Unit;
      });
      root.querySelectorAll<HTMLTextAreaElement>('[data-re-step-text]').forEach((el) => {
        const i = Number(el.dataset.reStepText);
        if (draft.steps[i]) draft.steps[i].text = el.value;
      });
      root.querySelectorAll<HTMLInputElement>('[data-re-step-min]').forEach((el) => {
        const i = Number(el.dataset.reStepMin);
        if (draft.steps[i]) draft.steps[i].minutes = el.value ? Math.max(0, Math.round(Number(el.value))) : null;
      });
      root.querySelectorAll<HTMLInputElement>('[data-re-step-temp]').forEach((el) => {
        const i = Number(el.dataset.reStepTemp);
        if (draft.steps[i]) draft.steps[i].temperature_c = el.value ? Math.max(0, Math.round(Number(el.value))) : null;
      });
    };

    root.querySelector('[data-close]')?.addEventListener('click', close);

    root.querySelector('#re-photo-file')?.addEventListener('change', async (e) => {
      syncScalars();
      const file = (e.target as HTMLInputElement).files?.[0];
      if (!file) return;
      try {
        draft.photo_data_url = await compressImageToDataUrl(file);
        renderInner(root, close);
      } catch {
        // ignore invalid image
      }
    });

    root.querySelector('#re-photo-clear')?.addEventListener('click', () => {
      syncScalars();
      draft.photo_data_url = null;
      renderInner(root, close);
    });

    root.querySelector('#re-add-ing-btn')?.addEventListener('click', () => {
      syncScalars();
      const val = root.querySelector<HTMLSelectElement>('#re-add-ing-sel')?.value || '';
      if (!val) return;
      if (val.startsWith('pantry:')) {
        const pid = val.slice(7);
        const item = data.pantry.find((p) => p.id === pid);
        draft.ingredients.push({
          id: uid('ing'),
          source: { kind: 'pantry', item_id: pid },
          quantity: item?.package_unit === 'kilogram' ? 100 : item?.package_unit === 'liter' ? 100 : 1,
          unit: item?.package_unit === 'kilogram' ? 'gram' : item?.package_unit === 'liter' ? 'milliliter' : 'unit',
          note: ''
        });
      } else if (val.startsWith('sub:')) {
        const rid = val.slice(4);
        const sub = data.recipes.find((r) => r.id === rid);
        draft.ingredients.push({
          id: uid('ing'),
          source: { kind: 'sub_recipe', recipe_id: rid },
          quantity: sub?.yield_amount ?? 1,
          unit: sub?.yield_unit ?? 'unit',
          note: ''
        });
      }
      renderInner(root, close);
    });

    root.querySelectorAll<HTMLButtonElement>('[data-re-del-ing]').forEach((b) => {
      b.addEventListener('click', () => {
        syncScalars();
        draft.ingredients.splice(Number(b.dataset.reDelIng), 1);
        renderInner(root, close);
      });
    });

    root.querySelector('#re-add-step')?.addEventListener('click', () => {
      syncScalars();
      draft.steps.push({ id: uid('st'), text: '', minutes: null, temperature_c: null });
      renderInner(root, close);
    });

    root.querySelectorAll<HTMLButtonElement>('[data-re-step-up]').forEach((b) => {
      b.addEventListener('click', () => {
        syncScalars();
        const i = Number(b.dataset.reStepUp);
        if (i > 0) {
          [draft.steps[i - 1], draft.steps[i]] = [draft.steps[i], draft.steps[i - 1]];
          renderInner(root, close);
        }
      });
    });
    root.querySelectorAll<HTMLButtonElement>('[data-re-step-down]').forEach((b) => {
      b.addEventListener('click', () => {
        syncScalars();
        const i = Number(b.dataset.reStepDown);
        if (i < draft.steps.length - 1) {
          [draft.steps[i + 1], draft.steps[i]] = [draft.steps[i], draft.steps[i + 1]];
          renderInner(root, close);
        }
      });
    });
    root.querySelectorAll<HTMLButtonElement>('[data-re-step-del]').forEach((b) => {
      b.addEventListener('click', () => {
        syncScalars();
        draft.steps.splice(Number(b.dataset.reStepDel), 1);
        renderInner(root, close);
      });
    });

    root.querySelector('#re-save')?.addEventListener('click', () => {
      syncScalars();
      if (!draft.name.trim()) {
        root.querySelector<HTMLInputElement>('#re-name')?.focus();
        return;
      }
      draft.steps = draft.steps.filter((s) => s.text.trim().length > 0);
      draft.updated_at = todayIso();
      onSave(draft);
      close();
    });
  };

  showSheet('', renderInner);
}
