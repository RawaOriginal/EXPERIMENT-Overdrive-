import type { LapState } from './types';

export type ScreenPhase = 'menu' | 'driving' | 'paused' | 'results';

interface ScreenCallbacks {
  onPlay: () => void;
  onResume: () => void;
  onRestart: () => void;
  onQuitToMenu: () => void;
}

function formatTime(sec: number): string {
  const mins = Math.floor(sec / 60);
  const rem = sec - mins * 60;
  const whole = Math.floor(rem);
  const hundredths = Math.floor((rem - whole) * 100);
  return `${String(mins).padStart(2, '0')}:${String(whole).padStart(2, '0')}.${String(hundredths).padStart(2, '0')}`;
}

export class Screens {
  public readonly root: HTMLDivElement;
  private readonly menuPanel: HTMLDivElement;
  private readonly pausePanel: HTMLDivElement;
  private readonly resultsPanel: HTMLDivElement;
  private readonly resultsTimeEl: HTMLElement;
  private readonly resultsBestEl: HTMLElement;
  private readonly resultsNoteEl: HTMLElement;
  private readonly resultsTitleEl: HTMLElement;
  private phase: ScreenPhase = 'menu';
  private readonly callbacks: ScreenCallbacks;

  constructor(container: HTMLElement, callbacks: ScreenCallbacks) {
    this.callbacks = callbacks;

    this.root = document.createElement('div');
    this.root.className = 'screens';
    this.root.innerHTML = `
      <div class="screen-backdrop"></div>

      <div class="screen-panel" data-screen="menu">
        <div class="screen-card menu-card">
          <div class="menu-kicker">ARCADE CIRCUIT RACING</div>
          <h1 class="menu-title">
            <span class="menu-title-word">OVER</span><span class="menu-title-accent">DRIVE</span>
          </h1>
          <div class="menu-sub">CIRCUIT 01 &middot; HELIX RIDGE</div>
          <div class="menu-tagline">Flow the ridge. Hold the sweepers. Break your best.</div>
          <button class="btn btn-primary" data-action="play">PLAY</button>
          <div class="menu-controls-hint">
            <span class="hint-chip">W A S D</span> drive
            <span class="hint-chip">SPACE</span> drift
            <span class="hint-chip">R</span> reset
            <span class="hint-chip">ESC</span> pause
          </div>
        </div>
      </div>

      <div class="screen-panel" data-screen="pause">
        <div class="screen-card">
          <div class="screen-kicker">PAUSED</div>
          <h2 class="screen-title">TAKE A BREATH</h2>
          <div class="btn-col">
            <button class="btn btn-primary" data-action="resume">RESUME</button>
            <button class="btn btn-ghost" data-action="restart">RESTART</button>
            <button class="btn btn-ghost" data-action="quit">MAIN MENU</button>
          </div>
        </div>
      </div>

      <div class="screen-panel" data-screen="results">
        <div class="screen-card">
          <div class="screen-kicker">LAP COMPLETE</div>
          <h2 class="screen-title" data-results-title>NEW PERSONAL BEST</h2>
          <div class="results-time" data-results-time>00:00.00</div>
          <div class="results-best" data-results-best>BEST --:--.--</div>
          <div class="results-note" data-results-note></div>
          <div class="btn-col">
            <button class="btn btn-primary" data-action="restart">DRIVE AGAIN</button>
            <button class="btn btn-ghost" data-action="quit">MAIN MENU</button>
          </div>
        </div>
      </div>
    `;

    container.appendChild(this.root);

    this.menuPanel = this.root.querySelector('[data-screen="menu"]')!;
    this.pausePanel = this.root.querySelector('[data-screen="pause"]')!;
    this.resultsPanel = this.root.querySelector('[data-screen="results"]')!;
    this.resultsTimeEl = this.root.querySelector('[data-results-time]')!;
    this.resultsBestEl = this.root.querySelector('[data-results-best]')!;
    this.resultsNoteEl = this.root.querySelector('[data-results-note]')!;
    this.resultsTitleEl = this.root.querySelector('[data-results-title]')!;

    this.root.addEventListener('click', (e) => {
      const target = e.target as HTMLElement;
      const action = target.closest('[data-action]')?.getAttribute('data-action');
      if (!action) return;
      if (action === 'play') this.callbacks.onPlay();
      if (action === 'resume') this.callbacks.onResume();
      if (action === 'restart') this.callbacks.onRestart();
      if (action === 'quit') this.callbacks.onQuitToMenu();
    });
  }

  public get currentPhase(): ScreenPhase {
    return this.phase;
  }

  public show(phase: ScreenPhase): void {
    this.phase = phase;
    this.root.dataset.phase = phase;
    this.root.classList.toggle('hidden', phase === 'driving');
    this.menuPanel.classList.toggle('active', phase === 'menu');
    this.pausePanel.classList.toggle('active', phase === 'paused');
    this.resultsPanel.classList.toggle('active', phase === 'results');
  }

  public showResults(lap: LapState): void {
    const t = lap.lastLapSec;
    if (t === null) return;
    const isBest = t === lap.bestLapSec;
    this.resultsTitleEl.textContent = isBest ? 'NEW PERSONAL BEST' : 'LAP COMPLETE';
    this.resultsTitleEl.classList.toggle('pb', isBest);
    this.resultsTimeEl.textContent = formatTime(t);
    this.resultsBestEl.textContent = `BEST ${formatTime(lap.bestLapSec ?? t)}`;
    this.resultsNoteEl.textContent = isBest
      ? 'That is your fastest lap yet.'
      : `${formatTime((lap.bestLapSec ?? t) - t)} off your best`;
    this.show('results');
  }

  public dispose(): void {
    this.root.remove();
  }
}
