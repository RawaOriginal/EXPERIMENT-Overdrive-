import { VEHICLE_CONFIG } from './config';
import type { HudSnapshot } from './types';

function formatTime(sec: number): string {
  const mins = Math.floor(sec / 60);
  const rem = sec - mins * 60;
  const whole = Math.floor(rem);
  const hundredths = Math.floor((rem - whole) * 100);
  return `${String(mins).padStart(2, '0')}:${String(whole).padStart(2, '0')}.${String(hundredths).padStart(2, '0')}`;
}

export class Hud {
  private readonly root: HTMLDivElement;
  private readonly speedValueEl: HTMLElement;
  private readonly gearEl: HTMLElement;
  private readonly rpmFillEl: HTMLElement;
  private readonly arcProgressEl: SVGCircleElement;
  private readonly statusEl: HTMLElement;
  private readonly lapEl: HTMLElement;
  private readonly timerEl: HTMLElement;
  private readonly bestEl: HTMLElement;

  private readonly keyEls: Record<'up' | 'down' | 'left' | 'right' | 'handbrake' | 'reset', HTMLElement>;

  private readonly arcCircumference: number;
  private readonly arcSpanRatio = 0.72;

  constructor(container: HTMLElement) {
    this.root = document.createElement('div');
    this.root.className = 'hud';

    const radius = 58;
    this.arcCircumference = 2 * Math.PI * radius;
    const arcLen = this.arcCircumference * this.arcSpanRatio;

    this.root.innerHTML = `
      <div class="hud-top">
        <div class="brand-card">
          <div class="brand-mark">
            <span class="brand-slash"></span>
            <span class="brand-title">OVERDRIVE</span>
          </div>
          <div class="brand-sub">CIRCUIT 01 · HELIX RIDGE</div>
        </div>

        <div class="lap-card">
          <div class="lap-block">
            <span class="label">LAP</span>
            <span class="value" data-hud="lap">1</span>
          </div>
          <div class="lap-divider"></div>
          <div class="lap-block">
            <span class="label">TIME</span>
            <span class="value mono" data-hud="timer">00:00.00</span>
          </div>
          <div class="lap-divider"></div>
          <div class="lap-block">
            <span class="label">BEST</span>
            <span class="value mono best" data-hud="best">--:--.--</span>
          </div>
        </div>
      </div>

      <div class="hud-bottom">
        <div class="controls-card">
          <div class="key-cluster">
            <div class="key-row">
              <span class="key" data-key="up">W</span>
            </div>
            <div class="key-row">
              <span class="key" data-key="left">A</span>
              <span class="key" data-key="down">S</span>
              <span class="key" data-key="right">D</span>
            </div>
          </div>
          <div class="key-divider"></div>
          <div class="key-hints">
            <span class="key key-wide" data-key="handbrake">SPACE</span>
            <span class="hint-text">DRIFT</span>
            <span class="key" data-key="reset">R</span>
            <span class="hint-text">RESET</span>
          </div>
        </div>

        <div class="speed-card">
          <div class="status-pill" data-hud="status">DRIFT</div>
          <div class="gauge-wrap">
            <svg class="speed-gauge" viewBox="0 0 140 140" aria-hidden="true">
              <circle
                class="gauge-track"
                cx="70"
                cy="70"
                r="${radius}"
                stroke-dasharray="${arcLen} ${this.arcCircumference}"
              />
              <circle
                class="gauge-progress"
                data-hud="arc"
                cx="70"
                cy="70"
                r="${radius}"
                stroke-dasharray="0 ${this.arcCircumference}"
              />
            </svg>
            <div class="speed-center">
              <div class="speed-num" data-hud="speed">0</div>
              <div class="speed-unit">KM/H</div>
            </div>
          </div>
          <div class="gear-row">
            <div class="gear-badge" data-hud="gear">N</div>
            <div class="rpm-track">
              <div class="rpm-fill" data-hud="rpm"></div>
            </div>
          </div>
        </div>
      </div>
    `;

    container.appendChild(this.root);

    this.speedValueEl = this.root.querySelector('[data-hud="speed"]')!;
    this.gearEl = this.root.querySelector('[data-hud="gear"]')!;
    this.rpmFillEl = this.root.querySelector('[data-hud="rpm"]')!;
    this.arcProgressEl = this.root.querySelector('[data-hud="arc"]')!;
    this.statusEl = this.root.querySelector('[data-hud="status"]')!;
    this.lapEl = this.root.querySelector('[data-hud="lap"]')!;
    this.timerEl = this.root.querySelector('[data-hud="timer"]')!;
    this.bestEl = this.root.querySelector('[data-hud="best"]')!;

    this.keyEls = {
      up: this.root.querySelector('[data-key="up"]')!,
      down: this.root.querySelector('[data-key="down"]')!,
      left: this.root.querySelector('[data-key="left"]')!,
      right: this.root.querySelector('[data-key="right"]')!,
      handbrake: this.root.querySelector('[data-key="handbrake"]')!,
      reset: this.root.querySelector('[data-key="reset"]')!,
    };
  }

  public update(snapshot: HudSnapshot): void {
    const { telemetry, lap, input } = snapshot;

    const kmh = Math.round(telemetry.speedKmh);
    this.speedValueEl.textContent = String(kmh);
    this.gearEl.textContent = telemetry.gear;

    const maxKmh = VEHICLE_CONFIG.maxForwardSpeed * 3.6;
    const speedFrac = Math.min(1, telemetry.speedKmh / maxKmh);
    const arcLen = this.arcCircumference * this.arcSpanRatio * speedFrac;
    this.arcProgressEl.setAttribute('stroke-dasharray', `${arcLen.toFixed(1)} ${this.arcCircumference.toFixed(1)}`);

    const rpmPct = Math.round(telemetry.rpmRatio * 100);
    this.rpmFillEl.style.width = `${rpmPct}%`;
    this.rpmFillEl.classList.toggle('hot', telemetry.rpmRatio > 0.86);

    if (telemetry.isDrifting) {
      this.statusEl.textContent = 'DRIFT';
      this.statusEl.className = 'status-pill active drift';
    } else if (telemetry.isBraking && telemetry.speedKmh > 6) {
      this.statusEl.textContent = 'BRAKE';
      this.statusEl.className = 'status-pill active brake';
    } else if (telemetry.isAirborne) {
      this.statusEl.textContent = 'AIR';
      this.statusEl.className = 'status-pill active air';
    } else {
      this.statusEl.className = 'status-pill';
    }

    this.lapEl.textContent = String(lap.lap);
    this.timerEl.textContent = formatTime(lap.elapsedSec);
    this.bestEl.textContent = lap.bestLapSec !== null ? formatTime(lap.bestLapSec) : '--:--.--';

    this.keyEls.up.classList.toggle('active', input.activeKeys.up);
    this.keyEls.down.classList.toggle('active', input.activeKeys.down);
    this.keyEls.left.classList.toggle('active', input.activeKeys.left);
    this.keyEls.right.classList.toggle('active', input.activeKeys.right);
    this.keyEls.handbrake.classList.toggle('active', input.activeKeys.handbrake);
    this.keyEls.reset.classList.toggle('active', input.activeKeys.reset);
  }

  public setVisible(visible: boolean): void {
    this.root.classList.toggle('hidden', !visible);
  }

  public dispose(): void {
    this.root.remove();
  }
}
