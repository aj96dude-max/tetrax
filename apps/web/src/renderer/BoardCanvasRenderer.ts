import {
  BOARD_WIDTH,
  COLORBLIND_PALETTE,
  LOCK_DELAY_TICKS,
  OBSIDIAN_PALETTE,
  PIECE_SHAPES,
  THEME_TOKENS,
  VISIBLE_HEIGHT,
  getPieceCells,
  type ActivePiece,
  type CellValue,
  type PieceType,
  type Point,
} from '@tetrax/engine';

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  color: string;
  alpha: number;
  lifeMs: number;
  maxLifeMs: number;
}

interface LineSweep {
  rowY: number;
  progress: number;
  color: string;
}

interface DropTrail {
  cells: readonly Point[];
  color: string;
  alpha: number;
}

export interface RenderFrameInput {
  readonly board: readonly (readonly CellValue[])[];
  readonly activePiece: ActivePiece | null;
  readonly ghostY: number | null;
  readonly colorblindMode: boolean;
  readonly boardNudgeEnabled: boolean;
  readonly particlesEnabled: boolean;
}

/**
 * Pure imperative HTML5 Canvas 2D renderer driving board cells, ghost projection,
 * directional spring nudge, line-clear light sweeps, and particle bursts at 60-144Hz.
 */
export class BoardCanvasRenderer {
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private cssWidth = 300;
  private cssHeight = 600;
  private dpr = 1;

  private nudgeX = 0;
  private nudgeY = 0;
  private nudgeVx = 0;
  private nudgeVy = 0;

  private particles: Particle[] = [];
  private lineSweeps: LineSweep[] = [];
  private dropTrails: DropTrail[] = [];

  public constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    const context = canvas.getContext('2d', { alpha: false });
    if (!context) {
      throw new Error('Failed to acquire 2D rendering context');
    }
    this.ctx = context;
  }

  public resize(cssWidth: number, cssHeight: number, dpr: number): void {
    const safeWidth = Math.max(100, Math.floor(cssWidth));
    const safeHeight = Math.max(200, Math.floor(cssHeight));
    const safeDpr = Math.max(1, Math.min(3, dpr));

    if (
      this.cssWidth === safeWidth &&
      this.cssHeight === safeHeight &&
      this.dpr === safeDpr
    ) {
      return;
    }

    this.cssWidth = safeWidth;
    this.cssHeight = safeHeight;
    this.dpr = safeDpr;

    this.canvas.width = Math.round(safeWidth * safeDpr);
    this.canvas.height = Math.round(safeHeight * safeDpr);
    this.canvas.style.width = `${safeWidth}px`;
    this.canvas.style.height = `${safeHeight}px`;
  }

  public clearEffects(): void {
    this.nudgeX = 0;
    this.nudgeY = 0;
    this.nudgeVx = 0;
    this.nudgeVy = 0;
    this.particles = [];
    this.lineSweeps = [];
    this.dropTrails = [];
  }

  public triggerNudge(dx: number, dy: number): void {
    this.nudgeX = Math.max(-4, Math.min(4, this.nudgeX + dx));
    this.nudgeY = Math.max(-4, Math.min(4, this.nudgeY + dy));
  }

  public emitHardDropTrail(cells: readonly Point[], piece: PieceType, colorblind: boolean): void {
    const palette = colorblind ? COLORBLIND_PALETTE : OBSIDIAN_PALETTE;
    this.dropTrails.push({
      cells,
      color: palette[piece],
      alpha: 0.34,
    });
  }

  public emitLineClear(rows: readonly number[], colorblind: boolean, emitParticles: boolean): void {
    const palette = colorblind ? COLORBLIND_PALETTE : OBSIDIAN_PALETTE;
    const cellW = this.cssWidth / BOARD_WIDTH;
    const cellH = this.cssHeight / VISIBLE_HEIGHT;

    for (const row of rows) {
      if (row < 0 || row >= VISIBLE_HEIGHT) continue;
      this.lineSweeps.push({
        rowY: row,
        progress: 0,
        color: '#FFFFFF',
      });

      if (emitParticles) {
        for (let col = 0; col < BOARD_WIDTH; col++) {
          const px = (col + 0.5) * cellW;
          const py = (VISIBLE_HEIGHT - 1 - row + 0.5) * cellH;
          const colors = [palette.I, palette.T, palette.S, palette.O, '#F3F4F6'];
          for (let p = 0; p < 3; p++) {
            const angle = ((col * 3 + p) / 30) * Math.PI * 2;
            const speed = 0.08 + ((col + p) % 4) * 0.045;
            this.particles.push({
              x: px,
              y: py,
              vx: Math.cos(angle) * speed,
              vy: Math.sin(angle) * speed - 0.04,
              size: 2.2 + ((col + p) % 3),
              color: colors[(col + p) % colors.length]!,
              alpha: 1,
              lifeMs: 0,
              maxLifeMs: 360 + ((col * 17 + p * 31) % 160),
            });
          }
        }
      }
    }
  }

  public stepEffects(dtMs: number): void {
    const dt = Math.min(50, Math.max(0, dtMs)) / 16.6667;

    // Spring-damper physics returning nudge back to 0
    const stiffness = 0.35;
    const damping = 0.62;
    this.nudgeVx = (this.nudgeVx - this.nudgeX * stiffness) * damping;
    this.nudgeVy = (this.nudgeVy - this.nudgeY * stiffness) * damping;
    this.nudgeX += this.nudgeVx * dt;
    this.nudgeY += this.nudgeVy * dt;
    if (Math.abs(this.nudgeX) < 0.03 && Math.abs(this.nudgeVx) < 0.03) this.nudgeX = 0;
    if (Math.abs(this.nudgeY) < 0.03 && Math.abs(this.nudgeVy) < 0.03) this.nudgeY = 0;

    if (this.dropTrails.length > 0) {
      for (const trail of this.dropTrails) {
        trail.alpha -= 0.032 * dt;
      }
      this.dropTrails = this.dropTrails.filter((t) => t.alpha > 0.01);
    }

    if (this.lineSweeps.length > 0) {
      for (const sweep of this.lineSweeps) {
        sweep.progress += 0.09 * dt;
      }
      this.lineSweeps = this.lineSweeps.filter((s) => s.progress < 1);
    }

    if (this.particles.length > 0) {
      for (const p of this.particles) {
        p.lifeMs += dtMs;
        p.x += p.vx * dtMs;
        p.y += p.vy * dtMs;
        p.vy += 0.00035 * dtMs;
        p.alpha = Math.max(0, 1 - p.lifeMs / p.maxLifeMs);
      }
      this.particles = this.particles.filter((p) => p.lifeMs < p.maxLifeMs);
    }
  }

  public render(frame: RenderFrameInput): void {
    const ctx = this.ctx;
    const palette = frame.colorblindMode ? COLORBLIND_PALETTE : OBSIDIAN_PALETTE;
    const w = this.cssWidth;
    const h = this.cssHeight;
    const cellW = w / BOARD_WIDTH;
    const cellH = h / VISIBLE_HEIGHT;

    ctx.save();
    ctx.scale(this.dpr, this.dpr);

    // Outer backdrop
    ctx.fillStyle = THEME_TOKENS.backdrop;
    ctx.fillRect(0, 0, w, h);

    const ox = frame.boardNudgeEnabled ? this.nudgeX : 0;
    const oy = frame.boardNudgeEnabled ? this.nudgeY : 0;
    ctx.translate(ox, oy);

    // Well surface
    ctx.fillStyle = THEME_TOKENS.well;
    ctx.fillRect(0, 0, w, h);

    // 1px gridlines
    ctx.strokeStyle = THEME_TOKENS.grid;
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let col = 1; col < BOARD_WIDTH; col++) {
      const x = Math.round(col * cellW) + 0.5;
      ctx.moveTo(x, 0);
      ctx.lineTo(x, h);
    }
    for (let row = 1; row < VISIBLE_HEIGHT; row++) {
      const y = Math.round(row * cellH) + 0.5;
      ctx.moveTo(0, y);
      ctx.lineTo(w, y);
    }
    ctx.stroke();

    // Subtle skyline danger guide at row 16 (top 4 visible rows)
    ctx.strokeStyle = 'rgba(255, 61, 87, 0.14)';
    ctx.beginPath();
    const dangerY = Math.round(4 * cellH) + 0.5;
    ctx.moveTo(0, dangerY);
    ctx.lineTo(w, dangerY);
    ctx.stroke();

    // Hard-drop streak trails
    for (const trail of this.dropTrails) {
      ctx.fillStyle = trail.color;
      ctx.globalAlpha = trail.alpha;
      for (const cell of trail.cells) {
        if (cell.y < 0 || cell.y >= VISIBLE_HEIGHT) continue;
        const px = cell.x * cellW;
        const py = (VISIBLE_HEIGHT - 1 - cell.y) * cellH;
        ctx.fillRect(px + 2, Math.max(0, py - cellH * 2.5), cellW - 4, cellH * 3);
      }
      ctx.globalAlpha = 1;
    }

    // Locked matrix cells (visible rows 0..19 + slight peek of row 20)
    for (let y = 0; y < VISIBLE_HEIGHT; y++) {
      const row = frame.board[y];
      if (!row) continue;
      for (let x = 0; x < BOARD_WIDTH; x++) {
        const cell = row[x];
        if (!cell) continue;
        this.drawMino(
          ctx,
          x * cellW,
          (VISIBLE_HEIGHT - 1 - y) * cellH,
          cellW,
          cellH,
          palette[cell],
          1,
        );
      }
    }

    // Ghost piece
    if (frame.activePiece && frame.ghostY !== null) {
      const ghostCells = getPieceCells(
        frame.activePiece.type,
        frame.activePiece.x,
        frame.ghostY,
        frame.activePiece.rotation,
      );
      const color = palette[frame.activePiece.type];
      for (const cell of ghostCells) {
        if (cell.y < 0 || cell.y >= VISIBLE_HEIGHT) continue;
        const px = cell.x * cellW;
        const py = (VISIBLE_HEIGHT - 1 - cell.y) * cellH;
        ctx.save();
        ctx.globalAlpha = 0.22;
        ctx.fillStyle = color;
        ctx.fillRect(px + 1.5, py + 1.5, cellW - 3, cellH - 3);
        ctx.globalAlpha = 0.65;
        ctx.strokeStyle = color;
        ctx.lineWidth = 1.5;
        ctx.strokeRect(px + 1.75, py + 1.75, cellW - 3.5, cellH - 3.5);
        ctx.restore();
      }
    }

    // Active piece
    if (frame.activePiece) {
      const activeCells = getPieceCells(
        frame.activePiece.type,
        frame.activePiece.x,
        frame.activePiece.y,
        frame.activePiece.rotation,
      );
      const lockRatio = Math.min(
        1,
        frame.activePiece.lockTimerTicks / LOCK_DELAY_TICKS,
      );
      const brightnessAlpha = 1 - lockRatio * 0.22;
      for (const cell of activeCells) {
        if (cell.y < 0 || cell.y >= VISIBLE_HEIGHT) continue;
        this.drawMino(
          ctx,
          cell.x * cellW,
          (VISIBLE_HEIGHT - 1 - cell.y) * cellH,
          cellW,
          cellH,
          palette[frame.activePiece.type],
          brightnessAlpha,
        );
        if (lockRatio > 0.05) {
          ctx.fillStyle = `rgba(255,255,255,${(lockRatio * 0.28).toFixed(3)})`;
          ctx.fillRect(
            cell.x * cellW + 1,
            (VISIBLE_HEIGHT - 1 - cell.y) * cellH + 1,
            cellW - 2,
            cellH - 2,
          );
        }
      }
    }

    // Horizontal line-clear light sweeps
    for (const sweep of this.lineSweeps) {
      const py = (VISIBLE_HEIGHT - 1 - sweep.rowY) * cellH;
      const sweepX = sweep.progress * (w + cellW * 4) - cellW * 2;
      const grad = ctx.createLinearGradient(sweepX - cellW * 2, py, sweepX + cellW * 2, py);
      grad.addColorStop(0, 'rgba(255,255,255,0)');
      grad.addColorStop(0.5, 'rgba(243,244,246,0.92)');
      grad.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = grad;
      ctx.fillRect(0, py, w, cellH);
    }

    // Particle bursts
    if (frame.particlesEnabled && this.particles.length > 0) {
      for (const p of this.particles) {
        ctx.globalAlpha = p.alpha;
        ctx.fillStyle = p.color;
        ctx.fillRect(p.x - p.size / 2, p.y - p.size / 2, p.size, p.size);
      }
      ctx.globalAlpha = 1;
    }

    ctx.restore();
  }

  private drawMino(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    w: number,
    h: number,
    color: string,
    alpha: number,
  ): void {
    const pad = 1;
    const rx = x + pad;
    const ry = y + pad;
    const rw = w - pad * 2;
    const rh = h - pad * 2;

    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.fillStyle = color;
    ctx.fillRect(rx, ry, rw, rh);

    // Subtle Obsidian studio top bevel + inner shadow for crisp piece readability
    ctx.fillStyle = 'rgba(255, 255, 255, 0.22)';
    ctx.fillRect(rx, ry, rw, Math.max(2, rh * 0.14));
    ctx.fillStyle = 'rgba(0, 0, 0, 0.22)';
    ctx.fillRect(rx, ry + rh - Math.max(2, rh * 0.14), rw, Math.max(2, rh * 0.14));
    ctx.strokeStyle = 'rgba(9, 11, 14, 0.45)';
    ctx.lineWidth = 1;
    ctx.strokeRect(rx + 0.5, ry + 0.5, rw - 1, rh - 1);
    ctx.restore();
  }
}

export function drawMiniTetromino(
  canvas: HTMLCanvasElement,
  piece: PieceType | null,
  colorblindMode: boolean,
  dimmed = false,
): void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const dpr = typeof window !== 'undefined' ? Math.max(1, Math.min(3, window.devicePixelRatio || 1)) : 1;
  const cssW = canvas.clientWidth || 72;
  const cssH = canvas.clientHeight || 48;

  if (canvas.width !== Math.round(cssW * dpr) || canvas.height !== Math.round(cssH * dpr)) {
    canvas.width = Math.round(cssW * dpr);
    canvas.height = Math.round(cssH * dpr);
  }

  ctx.save();
  ctx.scale(dpr, dpr);
  ctx.clearRect(0, 0, cssW, cssH);

  if (!piece) {
    ctx.restore();
    return;
  }

  const offsets = PIECE_SHAPES[piece]['0'];
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const [dx, dy] of offsets) {
    if (dx < minX) minX = dx;
    if (dx > maxX) maxX = dx;
    if (dy < minY) minY = dy;
    if (dy > maxY) maxY = dy;
  }

  const cols = maxX - minX + 1;
  const rows = maxY - minY + 1;
  const cellSize = Math.min((cssW - 10) / 4, (cssH - 8) / 2.4, 18);
  const totalW = cols * cellSize;
  const totalH = rows * cellSize;
  const originX = (cssW - totalW) / 2;
  const originY = (cssH - totalH) / 2;

  const palette = colorblindMode ? COLORBLIND_PALETTE : OBSIDIAN_PALETTE;
  ctx.globalAlpha = dimmed ? 0.4 : 1;

  for (const [dx, dy] of offsets) {
    const px = originX + (dx - minX) * cellSize;
    const py = originY + (maxY - dy) * cellSize;
    ctx.fillStyle = palette[piece];
    ctx.fillRect(px + 0.75, py + 0.75, cellSize - 1.5, cellSize - 1.5);
    ctx.fillStyle = 'rgba(255,255,255,0.22)';
    ctx.fillRect(px + 0.75, py + 0.75, cellSize - 1.5, Math.max(1.5, cellSize * 0.16));
  }

  ctx.restore();
}
