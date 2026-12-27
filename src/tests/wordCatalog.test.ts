import { describe, expect, it } from 'vitest';
import {
  ANIMAL_WORDS,
  OBJECT_WORDS,
  WORD_CATALOG,
  isCatalogWord,
  pickRandomWord,
} from '@/lib/wordCatalog';

describe('wordCatalog', () => {
  it('mantiene animales y objetos separados sin duplicados', () => {
    const all = [...ANIMAL_WORDS, ...OBJECT_WORDS];
    expect(WORD_CATALOG).toEqual(all);
    expect(new Set(all).size).toBe(all.length);
  });

  it('solo contiene palabras en minúsculas, ASCII sin espacios ni números', () => {
    for (const word of WORD_CATALOG) {
      expect(word).toMatch(/^[a-z]{3,12}$/);
      expect(isCatalogWord(word)).toBe(true);
    }
  });

  it('no contiene conceptos abstractos ni emociones conocidos', () => {
    const forbidden = [
      'libertad',
      'esperanza',
      'alegria',
      'tristeza',
      'amor',
      'miedo',
      'justicia',
      'verdad',
      'tiempo',
      'sueno',
      'energia',
      'fuerza',
      'calma',
      'paciencia',
      'coraje',
      'suerte',
    ];
    for (const word of forbidden) {
      expect(isCatalogWord(word)).toBe(false);
    }
  });

  it('pickRandomWord excluye la palabra indicada al cambiar palabra', () => {
    const excluded = 'zorro';
    for (let i = 0; i < 40; i += 1) {
      expect(pickRandomWord(excluded)).not.toBe(excluded);
    }
  });
});
