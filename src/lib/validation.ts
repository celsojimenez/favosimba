import { z } from 'zod';
import { pinSchema } from './pin';
import { isCatalogWord } from './wordCatalog';

export const usernameSchema = z
  .string({ required_error: 'El usuario es obligatorio.' })
  .trim()
  .toLowerCase()
  .regex(
    /^[a-z]+[1-9]\d*$/,
    'Formato de usuario inválido (ejemplo: zorro1).',
  );

export const optionalWordSchema = z
  .string()
  .trim()
  .toLowerCase()
  .refine((value) => isCatalogWord(value), {
    message: 'La palabra debe pertenecer al catálogo permitido.',
  })
  .optional();

export const httpUrlSchema = z
  .string()
  .trim()
  .url('URL no válida.')
  .refine(
    (value) => {
      try {
        const parsed = new URL(value);
        return parsed.protocol === 'http:' || parsed.protocol === 'https:';
      } catch {
        return false;
      }
    },
    { message: 'Solo se permiten URLs con protocolo http:// o https://.' },
  );

export const tileDraftSchema = z.object({
  title: z.string().trim().max(80).default(''),
  url: httpUrlSchema,
  iconType: z.enum(['favicon', 'emoji', 'letter', 'url']).default('favicon'),
  iconValue: z.string().max(300).default(''),
  color: z.string().trim().min(1).max(40).default('#334155'),
  rowIndex: z.number().int().min(0).max(19),
  colIndex: z.number().int().min(0).max(19),
  position: z.number().int().min(0).default(0),
});

export const boardDraftSchema = z.object({
  title: z
    .string()
    .trim()
    .min(1, 'El tablero debe tener un título.')
    .max(80, 'El título es demasiado largo.'),
  theme: z.string().trim().min(1).max(40).default('default'),
  cols: z.number().int().min(1).max(20).default(7),
  rows: z.number().int().min(1).max(20).default(5),
  isPublic: z.boolean().default(false),
  tiles: z.array(tileDraftSchema).max(200).default([]),
});

export const reserveBodySchema = z
  .object({
    word: optionalWordSchema,
    draftSessionId: z.string().trim().min(8).max(128).optional(),
  })
  .default({});

export const swapWordBodySchema = z
  .object({
    word: optionalWordSchema,
  })
  .default({});

export const loginBodySchema = z.object({
  username: usernameSchema,
  pin: pinSchema,
  draftBoard: boardDraftSchema.optional(),
});

/**
 * Regla estricta: no se puede consolidar una reserva sin al menos un tablero
 * válido (tarea guardable).
 */
export const consolidateBodySchema = z.object({
  board: boardDraftSchema,
});

export const createBoardBodySchema = z.object({
  title: z
    .string({ required_error: 'El título del tablero es obligatorio.' })
    .trim()
    .min(1, 'El título del tablero es obligatorio.')
    .max(80, 'El título es demasiado largo.'),
  theme: z.string().trim().min(1).max(40).default('ocean'),
  cols: z.number().int().min(1).max(20).default(7),
  rows: z.number().int().min(1).max(20).default(5),
  isPublic: z.boolean().default(false),
});

export const updateBoardBodySchema = z
  .object({
    title: z.string().trim().min(1).max(80).optional(),
    theme: z.string().trim().min(1).max(40).optional(),
    cols: z.number().int().min(1).max(20).optional(),
    rows: z.number().int().min(1).max(20).optional(),
    isPublic: z.boolean().optional(),
  })
  .refine((obj) => Object.keys(obj).length > 0, {
    message: 'Debes enviar al menos un campo para actualizar.',
  });

export const reorderBoardsBodySchema = z.object({
  orderedIds: z.array(z.string().trim().min(1)).min(1).max(200),
});

export const shareBoardBodySchema = z
  .object({
    isPublic: z.boolean().optional(),
    regenerateSlug: z.boolean().optional(),
  })
  .refine(
    (obj) =>
      typeof obj.isPublic === 'boolean' || typeof obj.regenerateSlug === 'boolean',
    {
      message: 'Debes indicar isPublic o regenerateSlug.',
    },
  );

export const addTileBodySchema = z
  .object({
    title: z.string().trim().max(80).default(''),
    url: httpUrlSchema,
    iconType: z.enum(['favicon', 'emoji', 'letter', 'url']).default('favicon'),
    iconValue: z.string().trim().max(300).default(''),
    color: z.string().trim().min(1).max(40).default('#4f46e5'),
    rowIndex: z.number().int().min(0).max(19),
    colIndex: z.number().int().min(0).max(19),
  })
  .superRefine((data, ctx) => {
    if (data.iconType === 'url') {
      const check = httpUrlSchema.safeParse(data.iconValue);
      if (!check.success) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['iconValue'],
          message: 'La URL del icono debe empezar por http:// o https://.',
        });
      }
    }
  });

export const updateTileBodySchema = z
  .object({
    title: z.string().trim().max(80).optional(),
    url: httpUrlSchema.optional(),
    iconType: z.enum(['favicon', 'emoji', 'letter', 'url']).optional(),
    iconValue: z.string().trim().max(300).optional(),
    color: z.string().trim().min(1).max(40).optional(),
  })
  .refine((obj) => Object.keys(obj).length > 0, {
    message: 'Debes enviar al menos un campo del enlace para actualizar.',
  })
  .superRefine((data, ctx) => {
    if (data.iconType === 'url' && typeof data.iconValue === 'string') {
      const check = httpUrlSchema.safeParse(data.iconValue);
      if (!check.success) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['iconValue'],
          message: 'La URL del icono debe empezar por http:// o https://.',
        });
      }
    }
  });

export const moveTileBodySchema = z.object({
  tileId: z.string().trim().min(1),
  targetRow: z.number().int().min(0).max(19),
  targetCol: z.number().int().min(0).max(19),
});
