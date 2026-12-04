import { z } from 'zod';

const UsernameSchema = z
  .string()
  .trim()
  .min(2)
  .max(20)
  .regex(/^[a-zA-Z0-9_-]+$/);

export const QueueJoinPayloadSchema = z.object({
  username: UsernameSchema,
});

export const RoomCreatePayloadSchema = z.object({
  username: UsernameSchema,
});

export const RoomJoinPayloadSchema = z.object({
  username: UsernameSchema,
  code: z.string().trim().length(6).toUpperCase(),
});

const PieceTypeSchema = z.enum(['I', 'O', 'T', 'S', 'Z', 'J', 'L']);
const CellValueSchema = z.union([z.literal(0), PieceTypeSchema, z.literal('G')]);
const RotationStateSchema = z.enum(['0', 'R', '2', 'L']);

export const OpponentBoardSnapshotSchema = z.object({
  board: z.array(z.array(CellValueSchema).length(10)).max(22),
  activePiece: z
    .object({
      type: PieceTypeSchema,
      x: z.number().int(),
      y: z.number().int(),
      rotation: RotationStateSchema,
    })
    .nullable(),
  ghostY: z.number().int().nullable(),
  holdPiece: PieceTypeSchema.nullable(),
  score: z.number().int().min(0),
  lines: z.number().int().min(0),
  pps: z.number().min(0),
  pendingGarbage: z.number().int().min(0),
});

export const MatchSnapshotPayloadSchema = z.object({
  matchId: z.string().min(1),
  snapshot: OpponentBoardSnapshotSchema,
});

export const MatchAttackPayloadSchema = z.object({
  matchId: z.string().min(1),
  lines: z.number().int().min(1).max(24),
});

export const MatchTopOutPayloadSchema = z.object({
  matchId: z.string().min(1),
});

export type OpponentBoardSnapshot = z.infer<typeof OpponentBoardSnapshotSchema>;
