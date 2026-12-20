import type { InputState } from './types';

export class InputManager {
  private readonly pressed = new Set<string>();
  private resetQueued = false;
  private pauseQueued = false;

  constructor() {
    window.addEventListener('keydown', this.handleKeyDown, { passive: false });
    window.addEventListener('keyup', this.handleKeyUp);
    window.addEventListener('blur', this.handleBlur);
  }

  private readonly handleKeyDown = (event: KeyboardEvent): void => {
    const code = event.code;
    if (
      code === 'ArrowUp' ||
      code === 'ArrowDown' ||
      code === 'ArrowLeft' ||
      code === 'ArrowRight' ||
      code === 'Space'
    ) {
      event.preventDefault();
    }

    if (code === 'KeyR' && !this.pressed.has('KeyR')) {
      this.resetQueued = true;
    }
    if (code === 'Escape' && !this.pressed.has('Escape')) {
      this.pauseQueued = true;
    }

    this.pressed.add(code);
  };

  private readonly handleKeyUp = (event: KeyboardEvent): void => {
    this.pressed.delete(event.code);
  };

  private readonly handleBlur = (): void => {
    this.pressed.clear();
  };

  public sample(): InputState {
    const up = this.pressed.has('KeyW') || this.pressed.has('ArrowUp');
    const down = this.pressed.has('KeyS') || this.pressed.has('ArrowDown');
    const left = this.pressed.has('KeyA') || this.pressed.has('ArrowLeft');
    const right = this.pressed.has('KeyD') || this.pressed.has('ArrowRight');
    const handbrake = this.pressed.has('Space');
    const reset = this.pressed.has('KeyR');

    const resetPressed = this.resetQueued;
    this.resetQueued = false;

    const pausePressed = this.pauseQueued;
    this.pauseQueued = false;

    const steer = (right ? 1 : 0) - (left ? 1 : 0);

    return {
      throttle: up ? 1 : 0,
      brake: down ? 1 : 0,
      steer,
      handbrake,
      resetPressed,
      pausePressed,
      activeKeys: {
        up,
        down,
        left,
        right,
        handbrake,
        reset,
      },
    };
  }

  public dispose(): void {
    window.removeEventListener('keydown', this.handleKeyDown);
    window.removeEventListener('keyup', this.handleKeyUp);
    window.removeEventListener('blur', this.handleBlur);
  }
}
