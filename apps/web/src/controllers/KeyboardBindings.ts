import type { InputController } from '@tetrax/engine';
import type { Keybinds } from '@/store/settingsStore';

export interface KeyboardAttachmentOptions {
  readonly getInputController: () => InputController;
  readonly getKeybinds: () => Keybinds;
  readonly isBlocked: () => boolean;
  readonly onRestart: () => void;
  readonly onUnlockAudio?: () => void;
}

function isEditableElement(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return (
    tag === 'INPUT' ||
    tag === 'TEXTAREA' ||
    tag === 'SELECT' ||
    target.isContentEditable
  );
}

/**
 * Attaches global window keyboard handlers for low-latency DAS/ARR/SDF/rotations
 * and instant <50ms R-key restart.
 */
export function attachGameplayKeyboard(options: KeyboardAttachmentOptions): () => void {
  const handleKeyDown = (event: KeyboardEvent): void => {
    if (options.isBlocked() || isEditableElement(event.target)) {
      return;
    }

    const binds = options.getKeybinds();
    const code = event.code;

    const handledCodes = [
      binds.moveLeft,
      binds.moveRight,
      binds.softDrop,
      binds.hardDrop,
      binds.rotateCW,
      binds.rotateCCW,
      binds.rotate180,
      binds.hold,
      binds.restart,
    ];
    if (handledCodes.includes(code)) {
      event.preventDefault();
    }

    if (event.repeat) {
      return;
    }

    options.onUnlockAudio?.();

    if (code === binds.restart) {
      options.onRestart();
      return;
    }

    const input = options.getInputController();
    if (code === binds.moveLeft) input.pressLeft();
    else if (code === binds.moveRight) input.pressRight();
    else if (code === binds.softDrop) input.pressSoftDrop();
    else if (code === binds.hardDrop) input.pressHardDrop();
    else if (code === binds.rotateCW) input.pressRotateCW();
    else if (code === binds.rotateCCW) input.pressRotateCCW();
    else if (code === binds.rotate180) input.pressRotate180();
    else if (code === binds.hold) input.pressHold();
  };

  const handleKeyUp = (event: KeyboardEvent): void => {
    const binds = options.getKeybinds();
    const input = options.getInputController();
    if (event.code === binds.moveLeft) input.releaseLeft();
    else if (event.code === binds.moveRight) input.releaseRight();
    else if (event.code === binds.softDrop) input.releaseSoftDrop();
  };

  const handleBlur = (): void => {
    options.getInputController().reset();
  };

  window.addEventListener('keydown', handleKeyDown, { passive: false });
  window.addEventListener('keyup', handleKeyUp);
  window.addEventListener('blur', handleBlur);

  return () => {
    window.removeEventListener('keydown', handleKeyDown);
    window.removeEventListener('keyup', handleKeyUp);
    window.removeEventListener('blur', handleBlur);
  };
}
