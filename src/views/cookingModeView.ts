import {
  type AppData,
  type Recipe,
  escapeHtml,
  formatQuantity,
  hapticTap,
  unitLabel
} from '../types';

interface WakeLockSentinelLike {
  release: () => Promise<void>;
}

function playDoneChime(): void {
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    [523.25, 659.25, 783.99].forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.value = freq;
      gain.gain.setValueAtTime(0.001, ctx.currentTime + idx * 0.16);
      gain.gain.exponentialRampToValueAtTime(0.18, ctx.currentTime + idx * 0.16 + 0.03);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + idx * 0.16 + 0.45);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(ctx.currentTime + idx * 0.16);
      osc.stop(ctx.currentTime + idx * 0.16 + 0.48);
    });
  } catch {
    // ignore audio errors
  }
}

export function openCookingMode(
  data: AppData,
  recipe: Recipe,
  scaleFactor: number,
  onClose: () => void,
  onToast: (msg: string) => void
): () => void {
  const checkedIng = new Set<string>();
  const checkedStep = new Set<string>();
  let viewMode: 'focus' | 'list' = recipe.steps.length > 0 ? 'focus' : 'list';
  let activeStepIdx = 0;
  let wakeLock: WakeLockSentinelLike | null = null;

  let timerRemaining = 0;
  let timerLabel = '';
  let timerId: number | null = null;

  const overlay = document.createElement('div');
  overlay.className = 'cooking-overlay';

  const requestWakeLock = async () => {
    try {
      const nav = navigator as Navigator & { wakeLock?: { request: (type: 'screen') => Promise<WakeLockSentinelLike> } };
      if (nav.wakeLock) wakeLock = await nav.wakeLock.request('screen');
    } catch {
      // wakeLock not available
    }
  };
  void requestWakeLock();

  const stopTimer = () => {
    if (timerId !== null) {
      window.clearInterval(timerId);
      timerId = null;
    }
    timerRemaining = 0;
    timerLabel = '';
  };

  const formatTimer = (sec: number) => {
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  };

  const startTimer = (minutes: number, label: string) => {
    stopTimer();
    timerRemaining = Math.max(1, Math.round(minutes * 60));
    timerLabel = label;
    render();
    timerId = window.setInterval(() => {
      timerRemaining -= 1;
      if (timerRemaining <= 0) {
        stopTimer();
        playDoneChime();
        onToast(`⏰ ¡Listo! Terminó el timer (${label})`);
      }
      render();
    }, 1000);
  };

  const ingName = (ing: Recipe['ingredients'][number]) => {
    if (ing.source.kind === 'pantry') {
      const pid = ing.source.item_id;
      return data.pantry.find((p) => p.id === pid)?.name ?? 'Ingrediente';
    }
    if (ing.source.kind === 'sub_recipe') {
      const rid = ing.source.recipe_id;
      return data.recipes.find((r) => r.id === rid)?.name ?? 'Base';
    }
    return ing.source.name;
  };

  const cleanup = () => {
    stopTimer();
    if (wakeLock) {
      void wakeLock.release();
      wakeLock = null;
    }
    overlay.remove();
    onClose();
  };

  const render = () => {
    const totalItems = recipe.ingredients.length + recipe.steps.length;
    const doneItems = checkedIng.size + checkedStep.size;
    const pct = totalItems > 0 ? Math.round((doneItems / totalItems) * 100) : 0;

    const ingHtml = recipe.ingredients
      .map((ing) => {
        const done = checkedIng.has(ing.id);
        return `
          <button type="button" class="check-row ${done ? 'done' : ''}" data-ck-ing="${escapeHtml(ing.id)}">
            <span class="check-box">${done ? '✓' : ''}</span>
            <span class="check-text" style="flex:1;font-size:16px;">
              <strong class="tabular">${formatQuantity(ing.quantity * scaleFactor)} ${unitLabel(ing.unit)}</strong>
              — ${escapeHtml(ingName(ing))}
              ${ing.note ? `<div class="row-sub">${escapeHtml(ing.note)}</div>` : ''}
            </span>
          </button>
        `;
      })
      .join('');

    let bodyContent = '';
    if (viewMode === 'focus' && recipe.steps.length > 0) {
      const st = recipe.steps[activeStepIdx];
      const isDone = checkedStep.has(st.id);
      bodyContent = `
        <div class="focus-step-card">
          <div>
            <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:12px;">
              <span class="tag-pill tag-pink" style="font-size:13px;padding:4px 12px;">Paso ${activeStepIdx + 1} de ${recipe.steps.length}</span>
              ${st.temperature_c ? `<span class="tag-pill tag-gold" style="font-size:13px;padding:4px 12px;">🔥 ${st.temperature_c}°C</span>` : ''}
            </div>
            <div class="focus-step-text">${escapeHtml(st.text)}</div>
          </div>

          <div style="display:flex;flex-direction:column;gap:10px;">
            ${
              st.minutes
                ? `<button type="button" class="btn btn-gold" data-start-timer="${st.minutes}" data-timer-label="Paso ${activeStepIdx + 1}">⏱ Iniciar timer de ${st.minutes} min</button>`
                : ''
            }
            <button type="button" class="btn ${isDone ? 'btn-soft' : 'btn-pink'}" data-ck-step="${escapeHtml(st.id)}">
              ${isDone ? '✓ Paso completado' : 'Marcar paso como listo'}
            </button>
          </div>
        </div>

        <div class="grid-2">
          <button type="button" class="btn btn-soft" id="ck-prev" ${activeStepIdx === 0 ? 'disabled' : ''}>← Anterior</button>
          <button type="button" class="btn btn-dark" id="ck-next" ${activeStepIdx >= recipe.steps.length - 1 ? 'disabled' : ''}>Siguiente →</button>
        </div>

        <details class="surface" style="padding:12px 14px;">
          <summary style="font-weight:800;font-size:15px;cursor:pointer;">
            Ver ingredientes para pesar (${checkedIng.size}/${recipe.ingredients.length}) ▾
          </summary>
          <div style="display:flex;flex-direction:column;gap:8px;margin-top:12px;">${ingHtml}</div>
        </details>
      `;
    } else {
      const stepsHtml =
        recipe.steps.length === 0
          ? `<div class="empty-state">Esta receta todavía no tiene pasos cargados.</div>`
          : recipe.steps
              .map((st, idx) => {
                const done = checkedStep.has(st.id);
                return `
                  <div class="check-row ${done ? 'done' : ''}" style="flex-direction:column;gap:8px;">
                    <button type="button" data-ck-step="${escapeHtml(st.id)}" style="display:flex;align-items:flex-start;gap:12px;width:100%;text-align:left;padding:0;">
                      <span class="check-box">${done ? '✓' : ''}</span>
                      <span class="check-text" style="flex:1;font-size:16px;">
                        <strong style="color:var(--pink-deep);">Paso ${idx + 1}.</strong> ${escapeHtml(st.text)}
                      </span>
                    </button>
                    ${
                      st.minutes || st.temperature_c
                        ? `<div style="display:flex;gap:6px;padding-left:38px;flex-wrap:wrap;">
                            ${st.temperature_c ? `<span class="tag-pill tag-gold">🔥 ${st.temperature_c}°C</span>` : ''}
                            ${st.minutes ? `<button type="button" class="btn btn-gold btn-sm" style="min-height:34px;" data-start-timer="${st.minutes}" data-timer-label="Paso ${idx + 1}">⏱ Timer ${st.minutes} min</button>` : ''}
                          </div>`
                        : ''
                    }
                  </div>
                `;
              })
              .join('');

      bodyContent = `
        <div class="section-head" style="margin-bottom:0;">
          <h3 class="section-title">Ingredientes para pesar</h3>
          <span class="tag-pill tag-mint tabular">${checkedIng.size}/${recipe.ingredients.length}</span>
        </div>
        <div style="display:flex;flex-direction:column;gap:8px;">${ingHtml}</div>

        <div class="section-head" style="margin-bottom:0;margin-top:6px;">
          <h3 class="section-title">Pasos</h3>
          <span class="tag-pill tag-gold tabular">${checkedStep.size}/${recipe.steps.length}</span>
        </div>
        <div style="display:flex;flex-direction:column;gap:8px;">${stepsHtml}</div>
      `;
    }

    overlay.innerHTML = `
      <header class="cooking-header">
        <div style="min-width:0;">
          <div style="font-size:12px;font-weight:800;color:var(--pink-deep);">
            👩‍🍳 ${formatQuantity(recipe.yield_amount * scaleFactor)} ${escapeHtml(recipe.yield_label)} · pantalla encendida
          </div>
          <h2 style="font-size:23px;line-height:1.15;">${escapeHtml(recipe.name)}</h2>
        </div>
        <button type="button" class="btn btn-dark btn-sm" id="ck-exit">Salir</button>
      </header>
      <div class="cooking-progress">
        <div class="cooking-progress-bar" style="width:${pct}%"></div>
      </div>

      <div class="cooking-body">
        ${
          recipe.steps.length > 0
            ? `<div class="subtabs subtabs-2">
                <button type="button" class="${viewMode === 'focus' ? 'active' : ''}" id="ck-mode-focus">Paso a paso</button>
                <button type="button" class="${viewMode === 'list' ? 'active' : ''}" id="ck-mode-list">Lista completa</button>
              </div>`
            : ''
        }

        ${bodyContent}

        <div style="display:flex;gap:8px;flex-wrap:wrap;justify-content:center;padding-top:4px;">
          ${[5, 10, 15, 30]
            .map((m) => `<button type="button" class="btn btn-soft btn-sm" data-start-timer="${m}" data-timer-label="${m} min">⏱ ${m} min</button>`)
            .join('')}
        </div>
      </div>

      ${
        timerRemaining > 0
          ? `<div class="timer-bar">
              <div>
                <div style="font-size:12px;opacity:0.85;">${escapeHtml(timerLabel)}</div>
                <div class="timer-clock tabular">${formatTimer(timerRemaining)}</div>
              </div>
              <button type="button" class="btn btn-pink btn-sm" id="ck-stop-timer">Detener</button>
            </div>`
          : ''
      }
    `;

    overlay.querySelector('#ck-exit')?.addEventListener('click', cleanup);
    overlay.querySelector('#ck-stop-timer')?.addEventListener('click', () => {
      stopTimer();
      render();
    });
    overlay.querySelector('#ck-mode-focus')?.addEventListener('click', () => {
      viewMode = 'focus';
      render();
    });
    overlay.querySelector('#ck-mode-list')?.addEventListener('click', () => {
      viewMode = 'list';
      render();
    });
    overlay.querySelector('#ck-prev')?.addEventListener('click', () => {
      hapticTap();
      if (activeStepIdx > 0) activeStepIdx -= 1;
      render();
    });
    overlay.querySelector('#ck-next')?.addEventListener('click', () => {
      hapticTap();
      if (activeStepIdx < recipe.steps.length - 1) activeStepIdx += 1;
      render();
    });

    overlay.querySelectorAll<HTMLButtonElement>('[data-ck-ing]').forEach((b) => {
      b.addEventListener('click', () => {
        hapticTap();
        const id = b.dataset.ckIng!;
        if (checkedIng.has(id)) checkedIng.delete(id);
        else checkedIng.add(id);
        render();
      });
    });

    overlay.querySelectorAll<HTMLButtonElement>('[data-ck-step]').forEach((b) => {
      b.addEventListener('click', () => {
        hapticTap();
        const id = b.dataset.ckStep!;
        if (checkedStep.has(id)) checkedStep.delete(id);
        else {
          checkedStep.add(id);
          if (viewMode === 'focus' && activeStepIdx < recipe.steps.length - 1) {
            activeStepIdx += 1;
          }
        }
        render();
      });
    });

    overlay.querySelectorAll<HTMLButtonElement>('[data-start-timer]').forEach((b) => {
      b.addEventListener('click', () => {
        hapticTap();
        startTimer(Number(b.dataset.startTimer), b.dataset.timerLabel || 'Timer');
      });
    });
  };

  render();
  document.body.appendChild(overlay);
  return cleanup;
}
