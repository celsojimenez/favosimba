import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'Favosimba — Tableros de enlaces para clase',
  description:
    'Crea, organiza y comparte tus enlaces favoritos en un tablero visual sin datos personales.',
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="es">
      <body className="min-h-screen antialiased">{children}</body>
    </html>
  );
}
