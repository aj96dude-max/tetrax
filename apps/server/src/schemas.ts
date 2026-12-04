import { z } from 'zod';

export const GameModeSchema = z.enum(['MARATHON', 'SPRINT', 'BLITZ', 'ZEN', 'VS']);
export const LeaderboardModeSchema = z.enum(['MARATHON', 'SPRINT', 'BLITZ']);

export const InputActionSchema = z.enum([
  'MOVE_LEFT',
  'MOVE_RIGHT',
  'DAS_LEFT',
  'DAS_RIGHT',
  'ROTATE_CW',
  'ROTATE_CCW',
  'ROTATE_180',
  'SOFT_DROP_STEP',
  'SONIC_DROP',
  'SOFT_DROP_START',
  'SOFT_DROP_END',
  'HARD_DROP',
  'HOLD',
]);

export const ReplayFrameEventSchema = z.discriminatedUnion('type', [
  z.object({
    tick: z.number().int().min(1).max(2_000_000),
    type: z.literal('ACTION'),
    action: InputActionSchema,
  }),
  z.object({
    tick: z.number().int().min(1).max(2_000_000),
    type: z.literal('GARBAGE'),
    lines: z.number().int().min(1).max(40),
  }),
]);

export const ReplayDataSchema = z.object({
  version: z.literal(1),
  config: z.object({
    mode: GameModeSchema,
    seed: z.number().int(),
    startLevel: z.number().int().min(1).max(20),
    allow180: z.boolean(),
    zenGravityLevel: z.number().int().min(1).max(20).optional(),
  }),
  events: z.array(ReplayFrameEventSchema).max(250_000),
  finalStats: z.object({
    ticks: z.number().int().min(0).max(2_000_000),
    score: z.number().int().min(0),
    lines: z.number().int().min(0),
    level: z.number().int().min(1),
    piecesPlaced: z.number().int().min(0),
    status: z.enum(['PLAYING', 'TOP_OUT', 'COMPLETED']),
    stateHash: z.number().int().min(0),
  }),
});

export const SubmitRunBodySchema = z.object({
  username: z
    .string()
    .trim()
    .min(2)
    .max(20)
    .regex(/^[a-zA-Z0-9_-]+$/, 'Username may contain letters, numbers, _ and -'),
  replay: ReplayDataSchema,
});

export const SyncUserBodySchema = z.object({
  username: z
    .string()
    .trim()
    .min(2)
    .max(20)
    .regex(/^[a-zA-Z0-9_-]+$/),
});

export const UpsertUserSettingsBodySchema = z.object({
  dasMs: z.number().int().min(30).max(300),
  arrMs: z.number().int().min(0).max(100),
  sdf: z.number().int().min(1).max(40),
  sonicDrop: z.boolean(),
  allow180: z.boolean(),
  colorblindMode: z.boolean(),
  boardNudge: z.boolean(),
  particles: z.boolean(),
  keybinds: z.record(z.string(), z.string()),
});

export type LeaderboardMode = z.infer<typeof LeaderboardModeSchema>;
export type SubmitRunBody = z.infer<typeof SubmitRunBodySchema>;
export type UpsertUserSettingsBody = z.infer<typeof UpsertUserSettingsBodySchema>;
