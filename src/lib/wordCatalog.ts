import crypto from 'node:crypto';

/**
 * Catálogo auditable de palabras para usernames autogenerados (<palabra><número>).
 * Regla estricta (SPEC.md §3.3): EXCLUSIVAMENTE sustantivos concretos de
 * animales y objetos físicos tangibles. Prohibidos abstractos, emociones,
 * verbos o adjetivos. En minúsculas y sin tildes para URLs/usernames limpios.
 */
export const ANIMAL_WORDS = [
  'zorro',
  'buho',
  'erizo',
  'nutria',
  'lince',
  'tejon',
  'koala',
  'panda',
  'lemur',
  'foca',
  'morsa',
  'pulpo',
  'sepia',
  'calamar',
  'gaviota',
  'tucan',
  'flamenco',
  'colibri',
  'halcon',
  'jabali',
  'castor',
  'mapache',
  'tortuga',
  'cangrejo',
  'camaleon',
] as const;

export const OBJECT_WORDS = [
  'ancla',
  'brujula',
  'linterna',
  'martillo',
  'tambor',
  'piano',
  'cactus',
  'farola',
  'cubeta',
  'catalejo',
  'mochila',
  'lampara',
  'reloj',
  'tijera',
  'pincel',
  'timon',
  'casco',
  'rueda',
  'taza',
  'jarron',
  'globo',
  'flauta',
  'lupa',
  'iman',
  'candado',
] as const;

export const WORD_CATALOG = [...ANIMAL_WORDS, ...OBJECT_WORDS] as const;

export type CatalogWord = (typeof WORD_CATALOG)[number];

const WORD_SET = new Set<string>(WORD_CATALOG);

export function isCatalogWord(value: string): value is CatalogWord {
  return WORD_SET.has(value);
}

/**
 * Elige una palabra aleatoria del catálogo usando RNG criptográfico.
 * Permite excluir una palabra (p. ej. al pulsar «Cambiar palabra»).
 */
export function pickRandomWord(exclude?: string): CatalogWord {
  const candidates = exclude
    ? WORD_CATALOG.filter((word) => word !== exclude)
    : [...WORD_CATALOG];

  const pool = candidates.length > 0 ? candidates : WORD_CATALOG;
  const index = crypto.randomInt(0, pool.length);
  const picked = pool[index];
  if (!picked) {
    return WORD_CATALOG[0];
  }
  return picked;
}
