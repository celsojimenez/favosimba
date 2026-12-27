'use client';

import { useState } from 'react';
import {
  getSafeFaviconUrl,
  getTileFallbackLabel,
  isSafeHttpUrl,
  type TileItem,
} from '@/lib/boardShared';

interface FaviconImageProps {
  tile: Pick<TileItem, 'title' | 'url' | 'iconType' | 'iconValue'>;
}

export function FaviconImage({ tile }: FaviconImageProps) {
  const [failed, setFailed] = useState(false);

  if (tile.iconType === 'emoji' && tile.iconValue.trim()) {
    return (
      <span className="text-3xl leading-none select-none" aria-hidden="true">
        {tile.iconValue.trim().slice(0, 4)}
      </span>
    );
  }

  if (tile.iconType === 'letter' && tile.iconValue.trim()) {
    return (
      <span className="text-xl font-bold tracking-tight text-white select-none">
        {tile.iconValue.trim().slice(0, 2).toUpperCase()}
      </span>
    );
  }

  const customUrl =
    tile.iconType === 'url' && isSafeHttpUrl(tile.iconValue)
      ? tile.iconValue.trim()
      : null;
  const imgSrc = customUrl ?? getSafeFaviconUrl(tile.url);

  if (!imgSrc || failed) {
    return (
      <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-white/20 text-sm font-bold text-white select-none">
        {getTileFallbackLabel(tile)}
      </span>
    );
  }

  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={imgSrc}
      alt=""
      loading="lazy"
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className="h-9 w-9 rounded-lg bg-white/95 object-contain p-1 shadow-xs"
      draggable={false}
    />
  );
}
