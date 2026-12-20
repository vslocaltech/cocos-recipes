import {
  type AppData,
  type Recipe,
  escapeHtml,
  formatQuantity,
  hapticTap,
  uid,
  unitLabel
} from '../types';

interface WakeLockSentinelLike {
  release: () => Promise<void>;
}

interface ActiveTimer {
  id: string;
  label: string;
  totalSec: number;
  remainingSec: number;
  endsAt: number | null;
  paused: boolean;
}

const MAX_SIMULTANEOUS_TIMERS = 6;

const TIMER_PRESETS: Array<{ minutes: number; tag: string }> = [
  { minutes: 3, tag: 'Batido' },
  { minutes: 10, tag: 'Frío' },
  { minutes: 20, tag: 'Cookies' },
  { minutes: 35, tag: 'Budín' },
  { minutes: 45, tag: 'Torta' }
];

const QUICK_TIMER_LABELS = ['Horno', 'Heladera', 'Almíbar', 'Batido', 'Reposo'];

function playDoneChime(): void {
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    [523.25, 659.25, 783.99, 1046.5].forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.value = freq;
      gain.gain.setValueAtTime(0.001, ctx.currentTime + idx * 0.15);
      gain.gain.exponentialRampToValueAtTime(0.18, ctx.currentTime + idx * 0.15 + 0.03);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + idx * 0.15 + 0.48);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(ctx.currentTime + idx * 0.15);
      osc.stop(ctx.currentTime + idx * 0.15 + 0.52);
    });
  } catch {
    // ignore audio errors
  }
}

function formatDurationHuman(totalMinutes: number): { main: string; sub: string } {
  const mins = Math.max(1, Math.round(totalMinutes));
  if (mins < 60) {
    return { main: `${mins}`, sub: mins === 1 ? 'minuto' : 'minutos' };
  }
  const h = Math.floor(mins / 60);
  const rem = mins % 60;
  if (rem === 0) {
    return { main: `${h} h`, sub: `${mins} minutos` };
  }
  return { main: `${h}h ${String(rem).padStart(2, '0')}m`, sub: `${mins} minutos` };
}

function formatTimerClock(sec: number): string {
  const clamped = Math.max(0, Math.floor(sec));
  const h = Math.floor(clamped / 3600);
  const m = Math.floor((clamped % 3600) / 60);
  const s = clamped % 60;
  if (h > 0) {
    return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function openRadialTimerPicker(
  initialMinutes: number,
  activeCount: number,
  onStart: (minutes: number, label: string) => void
): void {
  let rangeMode: 'short' | 'long' = initialMinutes > 60 ? 'long' : 'short';
  let selectedMinutes = Math.max(1, Math.min(180, Math.round(initialMinutes || 15)));
  let customLabel = '';

  const backdrop = document.createElement('div');
  backdrop.className = 'sheet-backdrop radial-sheet-backdrop';
  const panel = document.createElement('div');
  panel.className = 'sheet-panel radial-sheet-panel';
  backdrop.appendChild(panel);
  document.body.classList.add('sheet-open');

  const close = () => {
    backdrop.remove();
    if (!document.querySelector('.sheet-backdrop')) {
      document.body.classList.remove('sheet-open');
    }
  };
  backdrop.addEventListener('click', (e) => {
    if (e.target === backdrop) close();
  });

  const cx = 130;
  const cy = 130;
  const ringR = 96;
  const circumference = 2 * Math.PI * ringR;

  const maxMinutes = () => (rangeMode === 'short' ? 60 : 180);
  const stepUnit = () => (rangeMode === 'short' ? 1 : 5);

  const buildTicksSvg = () => {
    const isShort = rangeMode === 'short';
    const totalTicks = isShort ? 60 : 36;
    const majorEvery = isShort ? 5 : 3;
    const maxVal = maxMinutes();
    let ticks = '';
    let labels = '';

    for (let i = 0; i < totalTicks; i++) {
      const frac = i / totalTicks;
      const angle = frac * Math.PI * 2 - Math.PI / 2;
      const isMajor = i % majorEvery === 0;
      const r1 = isMajor ? ringR - 17 : ringR - 12;
      const r2 = ringR - 7;
      const x1 = cx + Math.cos(angle) * r1;
      const y1 = cy + Math.sin(angle) * r1;
      const x2 = cx + Math.cos(angle) * r2;
      const y2 = cy + Math.sin(angle) * r2;
      ticks += `<line x1="${x1.toFixed(1)}" y1="${y1.toFixed(1)}" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}" class="${isMajor ? 'radial-tick-major' : 'radial-tick-minor'}" />`;

      if (isMajor) {
        const val = i === 0 ? maxVal : Math.round(frac * maxVal);
        const showLabel = isShort
          ? val % 10 === 0 || val === 5 || val === 15 || val === 25 || val === 35 || val === 45 || val === 55
          : true;
        if (showLabel) {
          const labelR = ringR - 29;
          const lx = cx + Math.cos(angle) * labelR;
          const ly = cy + Math.sin(angle) * labelR;
          const labelText = isShort ? String(val) : val % 60 === 0 ? `${val / 60}h` : `${val}`;
          labels += `<text x="${lx.toFixed(1)}" y="${ly.toFixed(1)}" class="radial-tick-label" text-anchor="middle" dominant-baseline="central">${labelText}</text>`;
        }
      }
    }
    return ticks + labels;
  };

  const renderDialShell = () => {
    const { main, sub } = formatDurationHuman(selectedMinutes);
    panel.innerHTML = `
      <div class="sheet-handle"></div>
      <div class="sheet-header">
        <div>
          <h3>⏱ ${activeCount > 0 ? 'Sumar otro cronómetro' : 'Cronómetro personalizado'}</h3>
          <p class="helper-text" style="margin-top:2px;">Girá el círculo dorado para elegir el tiempo</p>
        </div>
        <button type="button" class="btn btn-soft btn-icon" id="rad-close" aria-label="Cerrar">✕</button>
      </div>

      <div class="subtabs subtabs-2">
        <button type="button" class="${rangeMode === 'short' ? 'active' : ''}" id="rad-mode-short">Hasta 60 min</button>
        <button type="button" class="${rangeMode === 'long' ? 'active' : ''}" id="rad-mode-long">Horno largo (3 h)</button>
      </div>

      <div class="radial-dial-wrap">
        <svg class="radial-dial-svg" id="rad-svg" viewBox="0 0 260 260" role="slider" aria-label="Selector radial de tiempo" aria-valuemin="1" aria-valuemax="${maxMinutes()}" aria-valuenow="${selectedMinutes}">
          <defs>
            <linearGradient id="radial-pink-gold" x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stop-color="var(--gold-accent)" />
              <stop offset="55%" stop-color="var(--pink-accent)" />
              <stop offset="100%" stop-color="var(--pink-deep)" />
            </linearGradient>
            <filter id="knob-shadow" x="-40%" y="-40%" width="180%" height="180%">
              <feDropShadow dx="0" dy="3" stdDeviation="3.5" flood-color="#3D2319" flood-opacity="0.28" />
            </filter>
          </defs>

          <circle cx="${cx}" cy="${cy}" r="118" class="radial-face" />
          <circle cx="${cx}" cy="${cy}" r="${ringR}" class="radial-track" />

          ${buildTicksSvg()}

          <circle
            id="rad-arc"
            cx="${cx}"
            cy="${cy}"
            r="${ringR}"
            class="radial-progress"
            stroke="url(#radial-pink-gold)"
            stroke-dasharray="${circumference.toFixed(2)}"
            stroke-dashoffset="0"
            transform="rotate(-90 ${cx} ${cy})"
          />

          <circle cx="${cx}" cy="${cy}" r="50" class="radial-center-disc" />

          <g id="rad-knob" filter="url(#knob-shadow)" style="cursor:grab;">
            <circle cx="${cx}" cy="${cy - ringR}" r="16" fill="var(--cream-card)" stroke="var(--gold-accent)" stroke-width="3" />
            <circle cx="${cx}" cy="${cy - ringR}" r="6.5" fill="var(--pink-deep)" />
          </g>
        </svg>

        <div class="radial-center-readout" aria-live="polite">
          <div class="radial-time-main tabular" id="rad-main">${escapeHtml(main)}</div>
          <div class="radial-time-sub" id="rad-sub">${escapeHtml(sub)}</div>
        </div>
      </div>

      <div class="radial-nudge-row">
        <button type="button" class="btn btn-soft btn-sm radial-nudge" data-nudge="-5">−5 min</button>
        <button type="button" class="btn btn-soft btn-sm radial-nudge" data-nudge="-1">−1</button>
        <button type="button" class="btn btn-soft btn-sm radial-nudge" data-nudge="1">+1</button>
        <button type="button" class="btn btn-soft btn-sm radial-nudge" data-nudge="5">+5 min</button>
      </div>

      <div class="field" style="gap:6px;">
        <label style="font-size:12px;">Etiqueta (opcional, útil si corrés varios)</label>
        <div class="pill-row">
          ${QUICK_TIMER_LABELS.map(
            (lbl) =>
              `<button type="button" class="pill ${customLabel === lbl ? 'active' : ''}" style="min-height:34px;padding:4px 11px;font-size:12.5px;" data-rad-tag="${escapeHtml(lbl)}">${escapeHtml(lbl)}</button>`
          ).join('')}
        </div>
        <input class="input" id="rad-label" style="min-height:42px;font-size:14.5px;" placeholder="Ej. Bizcochuelo, Almíbar, Ganache..." value="${escapeHtml(customLabel)}" />
      </div>

      <div style="display:grid;grid-template-columns:auto 1fr;gap:10px;margin-top:2px;">
        <button type="button" class="btn btn-soft" id="rad-cancel">Cancelar</button>
        <button type="button" class="btn btn-pink" id="rad-start">⏱ ${activeCount > 0 ? 'Sumar' : 'Iniciar'} ${escapeHtml(selectedMinutes < 60 ? `${selectedMinutes} min` : main)}</button>
      </div>
    `;

    const svg = panel.querySelector<SVGSVGElement>('#rad-svg')!;
    const arc = panel.querySelector<SVGCircleElement>('#rad-arc')!;
    const knob = panel.querySelector<SVGGElement>('#rad-knob')!;
    const mainEl = panel.querySelector<HTMLElement>('#rad-main')!;
    const subEl = panel.querySelector<HTMLElement>('#rad-sub')!;
    const startBtn = panel.querySelector<HTMLButtonElement>('#rad-start')!;
    const labelInput = panel.querySelector<HTMLInputElement>('#rad-label')!;

    labelInput.addEventListener('input', () => {
      customLabel = labelInput.value;
    });

    panel.querySelectorAll<HTMLButtonElement>('[data-rad-tag]').forEach((b) => {
      b.addEventListener('click', () => {
        hapticTap();
        const tag = b.dataset.radTag || '';
        customLabel = customLabel === tag ? '' : tag;
        labelInput.value = customLabel;
        panel.querySelectorAll<HTMLButtonElement>('[data-rad-tag]').forEach((other) => {
          other.classList.toggle('active', other.dataset.radTag === customLabel);
        });
      });
    });

    const updateDialVisuals = () => {
      const maxM = maxMinutes();
      selectedMinutes = Math.max(1, Math.min(maxM, selectedMinutes));
      const frac = selectedMinutes / maxM;
      const offset = circumference * (1 - frac);
      arc.setAttribute('stroke-dashoffset', offset.toFixed(2));

      const angle = frac * Math.PI * 2 - Math.PI / 2;
      const kx = cx + Math.cos(angle) * ringR;
      const ky = cy + Math.sin(angle) * ringR;
      knob.querySelectorAll('circle').forEach((c) => {
        c.setAttribute('cx', kx.toFixed(2));
        c.setAttribute('cy', ky.toFixed(2));
      });

      const fmt = formatDurationHuman(selectedMinutes);
      mainEl.textContent = fmt.main;
      subEl.textContent = fmt.sub;
      svg.setAttribute('aria-valuenow', String(selectedMinutes));
      const verb = activeCount > 0 ? 'Sumar' : 'Iniciar';
      startBtn.textContent = `⏱ ${verb} ${selectedMinutes < 60 ? `${selectedMinutes} min` : fmt.main}`;
    };

    const setFromPointer = (clientX: number, clientY: number) => {
      const rect = svg.getBoundingClientRect();
      const scaleX = 260 / rect.width;
      const scaleY = 260 / rect.height;
      const x = (clientX - rect.left) * scaleX - cx;
      const y = (clientY - rect.top) * scaleY - cy;
      let deg = (Math.atan2(y, x) * 180) / Math.PI + 90;
      if (deg < 0) deg += 360;
      const maxM = maxMinutes();
      const step = stepUnit();
      const rawMin = (deg / 360) * maxM;
      let snapped = Math.round(rawMin / step) * step;
      if (snapped <= 0) snapped = deg > 345 ? maxM : step;
      snapped = Math.max(1, Math.min(maxM, snapped));
      if (snapped !== selectedMinutes) {
        selectedMinutes = snapped;
        updateDialVisuals();
      }
    };

    let dragging = false;
    svg.addEventListener('pointerdown', (e) => {
      dragging = true;
      svg.setPointerCapture(e.pointerId);
      setFromPointer(e.clientX, e.clientY);
      hapticTap();
    });
    svg.addEventListener('pointermove', (e) => {
      if (!dragging) return;
      setFromPointer(e.clientX, e.clientY);
    });
    const endDrag = (e: PointerEvent) => {
      if (!dragging) return;
      dragging = false;
      try {
        svg.releasePointerCapture(e.pointerId);
      } catch {
        // ignore
      }
    };
    svg.addEventListener('pointerup', endDrag);
    svg.addEventListener('pointercancel', endDrag);

    panel.querySelector('#rad-close')?.addEventListener('click', close);
    panel.querySelector('#rad-cancel')?.addEventListener('click', close);

    panel.querySelector('#rad-mode-short')?.addEventListener('click', () => {
      hapticTap();
      rangeMode = 'short';
      selectedMinutes = Math.min(60, selectedMinutes);
      renderDialShell();
    });
    panel.querySelector('#rad-mode-long')?.addEventListener('click', () => {
      hapticTap();
      rangeMode = 'long';
      if (selectedMinutes < 15) selectedMinutes = 60;
      renderDialShell();
    });

    panel.querySelectorAll<HTMLButtonElement>('[data-nudge]').forEach((btn) => {
      btn.addEventListener('click', () => {
        hapticTap();
        const delta = Number(btn.dataset.nudge);
        selectedMinutes = Math.max(1, Math.min(maxMinutes(), selectedMinutes + delta));
        updateDialVisuals();
      });
    });

    startBtn.addEventListener('click', () => {
      hapticTap();
      const fmt = formatDurationHuman(selectedMinutes);
      const timeStr = selectedMinutes < 60 ? `${selectedMinutes} min` : fmt.main;
      const cleanName = customLabel.trim();
      const label = cleanName ? `${cleanName} · ${timeStr}` : `Personalizado · ${timeStr}`;
      close();
      onStart(selectedMinutes, label);
    });

    updateDialVisuals();
  };

  renderDialShell();
  document.body.appendChild(backdrop);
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

  let timers: ActiveTimer[] = [];
  let trayExpanded = false;
  let timerId: number | null = null;
  let lastCustomMinutes = 25;

  const overlay = document.createElement('div');
  overlay.className = 'cooking-overlay';

  const requestWakeLock = async () => {
    try {
      const nav = navigator as Navigator & {
        wakeLock?: { request: (type: 'screen') => Promise<WakeLockSentinelLike> };
      };
      if (nav.wakeLock) wakeLock = await nav.wakeLock.request('screen');
    } catch {
      // wakeLock not available
    }
  };
  void requestWakeLock();

  const stopTicker = () => {
    if (timerId !== null) {
      window.clearInterval(timerId);
      timerId = null;
    }
  };

  const renderSingleTimerRow = (t: ActiveTimer, compact = false): string => {
    const r = compact ? 15 : 18;
    const size = compact ? 38 : 44;
    const half = size / 2;
    const c = 2 * Math.PI * r;
    const frac = t.totalSec > 0 ? Math.max(0, Math.min(1, t.remainingSec / t.totalSec)) : 0;
    const offset = c * (1 - frac);

    return `
      <div class="multi-timer-row ${t.paused ? 'timer-paused' : ''}">
        <div class="timer-bar-left">
          <div class="timer-mini-ring" style="width:${size}px;height:${size}px;" aria-hidden="true">
            <svg viewBox="0 0 ${size} ${size}" width="${size}" height="${size}">
              <circle cx="${half}" cy="${half}" r="${r}" fill="none" stroke="rgba(255,249,245,0.18)" stroke-width="3.2" />
              <circle
                cx="${half}" cy="${half}" r="${r}"
                fill="none"
                stroke="#F2D785"
                stroke-width="3.2"
                stroke-linecap="round"
                stroke-dasharray="${c.toFixed(1)}"
                stroke-dashoffset="${offset.toFixed(1)}"
                transform="rotate(-90 ${half} ${half})"
              />
            </svg>
            <span class="timer-mini-icon" style="font-size:${compact ? '12px' : '15px'};">${t.paused ? '⏸' : '⏱'}</span>
          </div>
          <div style="min-width:0;">
            <div class="timer-bar-label">${escapeHtml(t.label)}${t.paused ? ' · pausa' : ''}</div>
            <div class="timer-clock tabular" style="${compact ? 'font-size:23px;' : ''}">${formatTimerClock(t.remainingSec)}</div>
          </div>
        </div>
        <div class="timer-bar-controls">
          <button type="button" class="timer-ctrl-btn" data-t-plus="${escapeHtml(t.id)}" aria-label="Sumar 1 minuto">+1m</button>
          <button type="button" class="timer-ctrl-btn" data-t-pause="${escapeHtml(t.id)}" aria-label="${t.paused ? 'Reanudar' : 'Pausar'}">${t.paused ? '▶' : '⏸'}</button>
          <button type="button" class="timer-ctrl-btn timer-ctrl-stop" data-t-stop="${escapeHtml(t.id)}" aria-label="Detener">✕</button>
        </div>
      </div>
    `;
  };

  const renderTimerBarOnly = () => {
    const slot = overlay.querySelector<HTMLElement>('#ck-timer-slot');
    if (!slot) return;

    const badgeEl = overlay.querySelector<HTMLElement>('#ck-active-timers-badge');
    if (badgeEl) {
      badgeEl.textContent = timers.length > 0 ? `${timers.length} activo${timers.length === 1 ? '' : 's'}` : '';
      badgeEl.style.display = timers.length > 0 ? 'inline-flex' : 'none';
    }

    if (timers.length === 0) {
      trayExpanded = false;
      slot.innerHTML = '';
      return;
    }

    const sorted = [...timers].sort((a, b) => a.remainingSec - b.remainingSec);
    const primary = sorted[0];
    const extraCount = sorted.length - 1;

    const trayHtml =
      trayExpanded && sorted.length > 1
        ? `<div class="multi-timer-tray">
            <div class="multi-timer-tray-head">
              <span>⏱ ${sorted.length} cronómetros activos</span>
              <button type="button" class="timer-pill-btn" id="ck-tray-close">Ocultar ▾</button>
            </div>
            <div class="multi-timer-list">
              ${sorted.map((t) => renderSingleTimerRow(t, true)).join('')}
            </div>
          </div>`
        : '';

    slot.innerHTML = `
      <div class="timer-dock-fixed">
        ${trayHtml}
        <div class="timer-bar ${primary.paused ? 'timer-paused' : ''}">
          ${
            sorted.length > 1 && trayExpanded
              ? `<div style="display:flex;align-items:center;justify-content:space-between;width:100%;gap:8px;">
                  <button type="button" class="timer-pill-btn" id="ck-tray-toggle">⏱ ${sorted.length} activos · Ocultar ▾</button>
                  <button type="button" class="timer-pill-btn timer-pill-add" id="ck-add-another">+ Sumar timer</button>
                </div>`
              : `<div style="display:flex;flex-direction:column;gap:8px;width:100%;">
                  ${renderSingleTimerRow(primary, false)}
                  ${
                    extraCount > 0
                      ? `<div class="timer-bar-multi-footer">
                          <button type="button" class="timer-pill-btn" id="ck-tray-toggle">
                            +${extraCount} cronómetro${extraCount === 1 ? '' : 's'} más · Ver todos ▴
                          </button>
                          <button type="button" class="timer-pill-btn timer-pill-add" id="ck-add-another">+ Sumar</button>
                        </div>`
                      : ''
                  }
                </div>`
          }
        </div>
      </div>
    `;

    slot.querySelectorAll<HTMLButtonElement>('[data-t-plus]').forEach((b) => {
      b.addEventListener('click', () => {
        hapticTap();
        const found = timers.find((t) => t.id === b.dataset.tPlus);
        if (found) {
          found.remainingSec += 60;
          found.totalSec = Math.max(found.totalSec, found.remainingSec);
          if (!found.paused && found.endsAt !== null) {
            found.endsAt += 60_000;
          }
          renderTimerBarOnly();
        }
      });
    });

    slot.querySelectorAll<HTMLButtonElement>('[data-t-pause]').forEach((b) => {
      b.addEventListener('click', () => {
        hapticTap();
        const found = timers.find((t) => t.id === b.dataset.tPause);
        if (found) {
          if (!found.paused) {
            if (found.endsAt !== null) {
              found.remainingSec = Math.max(1, Math.ceil((found.endsAt - Date.now()) / 1000));
            }
            found.endsAt = null;
            found.paused = true;
          } else {
            found.paused = false;
            found.endsAt = Date.now() + found.remainingSec * 1000;
          }
          renderTimerBarOnly();
        }
      });
    });

    slot.querySelectorAll<HTMLButtonElement>('[data-t-stop]').forEach((b) => {
      b.addEventListener('click', () => {
        hapticTap();
        timers = timers.filter((t) => t.id !== b.dataset.tStop);
        if (timers.length === 0) stopTicker();
        renderTimerBarOnly();
      });
    });

    slot.querySelector('#ck-tray-toggle')?.addEventListener('click', () => {
      hapticTap();
      trayExpanded = !trayExpanded;
      renderTimerBarOnly();
    });

    slot.querySelector('#ck-tray-close')?.addEventListener('click', () => {
      hapticTap();
      trayExpanded = false;
      renderTimerBarOnly();
    });

    slot.querySelector('#ck-add-another')?.addEventListener('click', () => {
      hapticTap();
      openRadialTimerPicker(lastCustomMinutes, timers.length, (mins, label) => {
        lastCustomMinutes = mins;
        addTimer(mins, label);
      });
    });
  };

  const syncTimersFromWallClock = () => {
    if (timers.length === 0) {
      stopTicker();
      return;
    }
    const now = Date.now();
    const finishedLabels: string[] = [];
    timers.forEach((t) => {
      if (!t.paused && t.endsAt !== null) {
        t.remainingSec = Math.max(0, Math.ceil((t.endsAt - now) / 1000));
        if (t.remainingSec <= 0) {
          finishedLabels.push(t.label);
        }
      }
    });
    if (finishedLabels.length > 0) {
      timers = timers.filter((t) => t.remainingSec > 0);
      playDoneChime();
      hapticTap();
      onToast(`⏰ ¡Listo! Terminó: ${finishedLabels.join(' · ')}`);
    }
    if (timers.length === 0) {
      stopTicker();
    }
    renderTimerBarOnly();
  };

  const onVisibilityChange = () => {
    if (document.visibilityState === 'visible') {
      syncTimersFromWallClock();
    }
  };
  document.addEventListener('visibilitychange', onVisibilityChange);

  const ensureTicker = () => {
    if (timerId !== null) return;
    timerId = window.setInterval(syncTimersFromWallClock, 1000);
  };

  const addTimer = (minutes: number, label: string) => {
    if (timers.length >= MAX_SIMULTANEOUS_TIMERS) {
      onToast(`Ya tenés ${MAX_SIMULTANEOUS_TIMERS} cronómetros activos a la vez`);
      return;
    }
    const secs = Math.max(1, Math.round(minutes * 60));
    timers.push({
      id: uid('tmr'),
      label,
      totalSec: secs,
      remainingSec: secs,
      endsAt: Date.now() + secs * 1000,
      paused: false
    });
    ensureTicker();
    if (timers.length > 1) {
      trayExpanded = true;
      onToast(`⏱ Sumado: ${label} (${timers.length} activos)`);
    }
    renderTimerBarOnly();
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
    stopTicker();
    document.removeEventListener('visibilitychange', onVisibilityChange);
    timers = [];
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
        <div class="focus-step-card" id="ck-focus-card">
          <div>
            <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;">
              <span class="tag-pill tag-pink" style="font-size:13px;padding:4px 12px;">Paso ${activeStepIdx + 1} de ${recipe.steps.length}</span>
              ${st.temperature_c ? `<span class="tag-pill tag-gold" style="font-size:13px;padding:4px 12px;">🔥 ${st.temperature_c}°C</span>` : ''}
            </div>
            <div class="focus-step-text">${escapeHtml(st.text)}</div>
          </div>

          <div style="display:flex;flex-direction:column;gap:8px;">
            ${
              st.minutes
                ? `<button type="button" class="btn btn-gold" data-start-timer="${st.minutes}" data-timer-label="Paso ${activeStepIdx + 1} · ${st.minutes} min">⏱ Iniciar cronómetro de ${st.minutes} min</button>`
                : ''
            }
            <button type="button" class="btn ${isDone ? 'btn-soft' : 'btn-pink'}" data-ck-step="${escapeHtml(st.id)}">
              ${isDone ? '✓ Paso completado' : 'Marcar paso como listo'}
            </button>
            ${
              recipe.steps.length > 1
                ? `<div class="swipe-hint">← Deslizá para cambiar de paso →</div>`
                : ''
            }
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

        ${
          recipe.notes.trim()
            ? `<details class="surface" style="padding:11px 14px;">
                <summary style="font-weight:800;font-size:14.5px;cursor:pointer;color:var(--pink-deep);">
                  📝 Notas y tips de la receta ▾
                </summary>
                <p style="margin:8px 0 0;font-size:14px;color:var(--choco-soft);line-height:1.45;">${escapeHtml(recipe.notes)}</p>
              </details>`
            : ''
        }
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
                            ${st.minutes ? `<button type="button" class="btn btn-gold btn-sm" style="min-height:34px;" data-start-timer="${st.minutes}" data-timer-label="Paso ${idx + 1} · ${st.minutes} min">⏱ Timer ${st.minutes} min</button>` : ''}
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

    const timerPresetsHtml = TIMER_PRESETS.map(
      (p) => `
        <button type="button" class="timer-preset-tile" data-start-timer="${p.minutes}" data-timer-label="${p.tag} · ${p.minutes} min">
          <span class="timer-tile-num tabular">${p.minutes}</span>
          <span class="timer-tile-unit">min</span>
          <span class="timer-tile-tag">${escapeHtml(p.tag)}</span>
        </button>
      `
    ).join('');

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

        <section class="timer-dock-card" aria-label="Cronómetros de cocina">
          <div class="timer-dock-head">
            <div>
              <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
                <h4 class="timer-dock-title">⏱ Cronómetros</h4>
                <span class="tag-pill tag-mint" id="ck-active-timers-badge" style="display:${timers.length > 0 ? 'inline-flex' : 'none'};">
                  ${timers.length} activo${timers.length === 1 ? '' : 's'}
                </span>
              </div>
              <p class="helper-text" style="font-size:12px;">Podés correr varios a la vez</p>
            </div>
            <button type="button" class="btn-radial-trigger" id="ck-custom-timer">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <circle cx="12" cy="12" r="9"></circle>
                <path d="M12 7v5l3 2"></path>
              </svg>
              <span>Elegir tiempo</span>
            </button>
          </div>
          <div class="timer-preset-grid">
            ${timerPresetsHtml}
          </div>
        </section>
      </div>

      <div id="ck-timer-slot"></div>
    `;

    renderTimerBarOnly();

    overlay.querySelector('#ck-exit')?.addEventListener('click', cleanup);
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

    // Horizontal swipe on focus card for floury hands
    const focusCard = overlay.querySelector<HTMLElement>('#ck-focus-card');
    if (focusCard && recipe.steps.length > 1) {
      let startX = 0;
      let startY = 0;
      let tracking = false;
      focusCard.addEventListener('touchstart', (e) => {
        if (e.touches.length !== 1) return;
        startX = e.touches[0].clientX;
        startY = e.touches[0].clientY;
        tracking = true;
      }, { passive: true });
      focusCard.addEventListener('touchend', (e) => {
        if (!tracking || e.changedTouches.length === 0) return;
        tracking = false;
        const dx = e.changedTouches[0].clientX - startX;
        const dy = e.changedTouches[0].clientY - startY;
        if (Math.abs(dx) >= 55 && Math.abs(dx) > Math.abs(dy) * 1.4) {
          if (dx < 0 && activeStepIdx < recipe.steps.length - 1) {
            hapticTap();
            activeStepIdx += 1;
            render();
          } else if (dx > 0 && activeStepIdx > 0) {
            hapticTap();
            activeStepIdx -= 1;
            render();
          }
        }
      }, { passive: true });
    }

    overlay.querySelector('#ck-custom-timer')?.addEventListener('click', () => {
      hapticTap();
      openRadialTimerPicker(lastCustomMinutes, timers.length, (mins, label) => {
        lastCustomMinutes = mins;
        addTimer(mins, label);
      });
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
        addTimer(Number(b.dataset.startTimer), b.dataset.timerLabel || 'Cronómetro');
      });
    });
  };

  render();
  document.body.appendChild(overlay);
  return cleanup;
}
