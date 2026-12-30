import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { BoardGrid } from '@/components/BoardGrid';
import { getDatabase } from '@/db';
import { getPublicBoardBySlug } from '@/lib/boardService';

export const dynamic = 'force-dynamic';

type PageProps = {
  params: Promise<{ shareSlug: string }>;
};

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { shareSlug } = await params;
  const board = await getPublicBoardBySlug(await getDatabase(), shareSlug);
  if (!board) {
    return { title: 'Tablero no disponible — Favosimba' };
  }
  return {
    title: `${board.title} — Favosimba`,
    description: `Tablero compartido de ${board.ownerUsername} en modo solo lectura.`,
  };
}

export default async function SharedBoardPage({ params }: PageProps) {
  const { shareSlug } = await params;
  const board = await getPublicBoardBySlug(await getDatabase(), shareSlug);

  if (!board) {
    notFound();
  }

  return (
    <main className="mx-auto min-h-screen max-w-6xl px-4 py-8 sm:px-6 sm:py-12">
      <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
        <div>
          <span className="inline-flex items-center rounded-full bg-indigo-50 px-2.5 py-0.5 text-xs font-semibold text-indigo-700 ring-1 ring-indigo-200/70">
            Solo lectura
          </span>
          <h1 className="mt-2 text-3xl font-bold tracking-tight text-slate-900">
            {board.title}
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            Compartido por <span className="font-mono font-medium text-slate-700">{board.ownerUsername}</span>
          </p>
        </div>

        <Link
          href="/"
          className="rounded-xl border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-800 transition hover:bg-slate-50"
        >
          Crear mi tablero
        </Link>
      </div>

      <BoardGrid board={board} readOnly />
    </main>
  );
}
