'use client';

import type { PieceType } from '@tetrax/engine';
import { useEffect, useRef } from 'react';
import { drawMiniTetromino } from '@/renderer/BoardCanvasRenderer';
import { useSettingsStore } from '@/store/settingsStore';

interface PieceMiniCanvasProps {
  readonly piece: PieceType | null;
  readonly dimmed?: boolean;
  readonly className?: string;
}

export function PieceMiniCanvas({
  piece,
  dimmed = false,
  className = 'h-12 w-20',
}: PieceMiniCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const colorblindMode = useSettingsStore((s) => s.colorblindMode);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    drawMiniTetromino(canvas, piece, colorblindMode, dimmed);
  }, [piece, colorblindMode, dimmed]);

  return <canvas ref={canvasRef} className={className} />;
}
