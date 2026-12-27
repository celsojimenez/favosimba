import Link from 'next/link';

export default function SharedBoardNotFound() {
  return (
    <main className="mx-auto flex min-h-screen max-w-md flex-col items-center justify-center px-6 text-center">
      <div className="rounded-3xl border border-slate-200 bg-white p-8 shadow-sm">
        <p className="font-mono text-sm font-semibold text-indigo-600">404</p>
        <h1 className="mt-2 text-2xl font-bold text-slate-900">
          Tablero no disponible
        </h1>
        <p className="mt-2 text-sm text-slate-600">
          Este enlace ha dejado de ser público, se ha regenerado o no existe.
        </p>
        <Link
          href="/"
          className="mt-6 inline-flex rounded-xl bg-indigo-600 px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-indigo-700"
        >
          Volver a Favosimba
        </Link>
      </div>
    </main>
  );
}
