// Klavye ve fare girişi. Fare, imleç kilitliyken (pointer lock) kamerayı döndürür.

export class Input {
  constructor(dom) {
    this.dom = dom;
    this.keys = new Set();
    this.justPressed = new Set();
    this.mouseDX = 0;
    this.mouseDY = 0;
    this.wheel = 0;
    this.locked = false;
    this.onLockChange = null;

    addEventListener('keydown', (e) => {
      if (e.code === 'Space' || e.code === 'Tab' || e.code.startsWith('Arrow')) e.preventDefault();
      if (!e.repeat) this.justPressed.add(e.code);
      this.keys.add(e.code);
    });
    addEventListener('keyup', (e) => this.keys.delete(e.code));
    addEventListener('blur', () => this.keys.clear());

    this.buttons = new Set();
    document.addEventListener('mousedown', (e) => {
      if (this.locked) this.buttons.add(e.button);
    });
    document.addEventListener('mouseup', (e) => this.buttons.delete(e.button));

    document.addEventListener('pointerlockchange', () => {
      this.locked = document.pointerLockElement === this.dom;
      if (!this.locked) this.buttons.clear();
      if (this.onLockChange) this.onLockChange(this.locked);
    });
    document.addEventListener('mousemove', (e) => {
      if (!this.locked) return;
      this.mouseDX += e.movementX;
      this.mouseDY += e.movementY;
    });
    addEventListener(
      'wheel',
      (e) => {
        this.wheel += Math.sign(e.deltaY);
      },
      { passive: true },
    );
  }

  requestLock() {
    const p = this.dom.requestPointerLock();
    if (p && p.catch) p.catch(() => {});
  }

  down(code) {
    return this.keys.has(code);
  }

  /** Fare tuşu basılı mı? (0 = sol, 2 = sağ) */
  mouseHeld(button = 0) {
    return this.buttons.has(button);
  }

  pressed(code) {
    return this.justPressed.has(code);
  }

  consumeMouse() {
    const m = { dx: this.mouseDX, dy: this.mouseDY, wheel: this.wheel };
    this.mouseDX = this.mouseDY = this.wheel = 0;
    return m;
  }

  endFrame() {
    this.justPressed.clear();
  }
}
