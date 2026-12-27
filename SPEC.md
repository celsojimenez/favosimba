# SPEC.md — Aplicación web de tableros de enlaces tipo Symbaloo (3.º / 4.º ESO)

## 1. Objetivo del producto
Construir una aplicación web full-stack inspirada en Symbaloo pensada para alumnado de **3.º y 4.º de ESO**, donde puedan:
1. Crear y probar su primer tablero en **modo borrador local** sin gastar un nombre de usuario.
2. Registrarse con un **nombre de usuario autogenerado** (`<palabra_concreta><número_secuencial>`, p. ej. `zorro1`, `brujula14`) y un **PIN de 4 dígitos (0–9)**, o **iniciar sesión** con un usuario y PIN anteriores para recuperar su trabajo.
3. Crear, organizar y editar **tableros (webmixes)** con cuadrícula de tiles/enlaces.
4. **Compartir tableros** mediante un enlace público/privado de solo lectura (con slug único).

## 2. Diseño y experiencia de usuario (3.º / 4.º ESO)
- **Tono visual**: amigable, moderno y limpio (estilo herramienta creativa actual: ni infantil ni corporativo/denso).
- **Claridad en el acceso**:
  - Dos botones principales bien diferenciados: **«Crear usuario»** e **«Iniciar sesión»**.
  - En el registro, tarjeta de un solo paso con vista destacada del usuario asignado y del PIN de 4 dígitos, botón **«Cambiar palabra»**, botón **«Copiar usuario y PIN»** y aviso claro de que no hay recuperación por correo (al no pedir datos personales).
- **Ergonomía de aula**:
  - Alto contraste, objetivos clicables/táctiles cómodos, estados vacíos con ejemplos rápidos (añadir un tile en 2 clics).
  - Vista compartida (`/s/:shareSlug`) sin distracciones ni menús de edición.
  - Atajos simples (`ESC` para cerrar modales, confirmación clara antes de borrar un tablero).

## 3. Autenticación, registro diferido (lazy), TTL y login

### 3.1 Botones y flujo exacto
- **Botón «Crear usuario»**:
  - Solicita al backend una **reserva temporal** de `username` (`<palabra_concreta><número_secuencial>`) y genera automáticamente un **PIN de 4 dígitos** (`0000`–`9999`, conservando ceros a la izquierda).
  - Muestra ambos datos en pantalla con botón **«Copiar usuario y PIN»** y opción **«Cambiar palabra»**.
  - Si el alumno ya tenía un tablero/tiles en borrador local, los **migra automáticamente** al guardar la primera tarea guardable.
- **Botón «Iniciar sesión»**:
  - Muestra un formulario con `username` y `pin` (4 dígitos como `string`) para recuperar sus tableros y enlaces guardados anteriormente.

### 3.2 Regla de no gastar `username` (borrador + reserva temporal con TTL)
- **Modo borrador local (sin gastar `username`)**:
  - Al entrar en la aplicación, el alumno puede crear un tablero y añadir tiles en local (`localStorage` / estado de sesión temporal) **sin** asignar un `username` permanente ni crear fila en `users`.
- **Tareas consideradas «guardables»** (consolidan la cuenta de forma definitiva):
  1. Guardar/persistir un tablero nuevo o sus cambios en el servidor.
  2. Generar o activar un enlace para compartir (`/s/:shareSlug`).
- **Reserva temporal con expiración (TTL) y liberación automática**:
  - Cuando se ofrece un `username` desde **«Crear usuario»**, se guarda en una tabla `username_reservations(username, pin_hash, draft_session_id, expires_at, status)` con un TTL configurable (p. ej. **30 minutos** por defecto).
  - Mientras esté en estado `RESERVED` y **no se haya creado/guardado ningún tablero en el servidor**, el usuario **no se consolida** en `users`.
  - Si el TTL expira sin ninguna tarea guardable, un job periódico o limpieza perezosa marca la reserva como `EXPIRED` / la elimina y **libera el `username`** para otro usuario.
  - Al liberar un `username`, **nunca** se conserva el `pin_hash` ni el borrador anterior: la siguiente persona que lo reciba obtiene un PIN nuevo y una sesión limpia.
- **Algoritmo de asignación sin colisiones (reciclaje + contador)**:
  - Dentro de una transacción atómica en base de datos, al asignar un nuevo `username` para una palabra:
    1. Primero busca si existe un número liberado/expirado disponible para esa palabra (respetando un breve margen de enfriamiento si aplica).
    2. Si no hay huecos libres, incrementa atómicamente `word_counters.last_number` (`last_number + 1`).
  - Mantener restricción `UNIQUE` en `users.username` y en `username_reservations.username` activo.
- **Consolidación atómica**:
  - Al completar la primera tarea guardable, una transacción mueve/promueve la reserva a `users`, inserta el primer registro en `boards` (y sus `tiles` migrados desde el borrador local) y elimina/cierra la reserva en `username_reservations`.

### 3.3 Catálogo de palabras
- Exclusivamente **sustantivos concretos**: animales y objetos físicos (**prohibido** usar conceptos abstractos, emociones, verbos o adjetivos).
- Ejemplos: `zorro`, `buho`, `erizo`, `ancla`, `brujula`, `linterna`, `martillo`, `tambor`, `piano`, `cactus`.
- Guardar en archivo independiente y auditable (p. ej. `src/lib/wordCatalog.ts`).

### 3.4 PIN de 4 dígitos y ceros a la izquierda (OBLIGATORIO)
- Rango válido: `0000` a `9999` (exactamente 4 dígitos del `0` al `9`).
- **Conservación de ceros a la izquierda**:
  - Tratar el PIN **siempre como `string`** validado con `/^\d{4}$/` en frontend, API, DTOs y tests.
  - **Prohibido** convertirlo a `number`/`int` (evita que `0042` o `0419` se transformen en `42` o `419`).
  - En los inputs de UI, usar `type="text"`, `inputMode="numeric"`, `maxLength={4}` y `autoComplete="off"`.
- **Almacenamiento**: nunca en texto plano; hashear el string de 4 dígitos con `argon2` o `bcrypt`.

### 3.5 Sesión y Rate Limiting en red de aula (IP compartida)
- Sesión mediante cookie `HttpOnly`, `SameSite=Lax`, `Secure` (en producción).
- **Rate limiting (límite base: 60)**:
  - Configurar el límite por IP en **60** (por ventana, p. ej. 60 req/min en endpoints de auth y generales) para evitar falsos positivos cuando toda la clase sale bajo la misma IP pública del centro educativo.
  - Complementar con un **límite suave / backoff por `username`** tras varios intentos fallidos seguidos sobre la misma cuenta, para proteger el PIN sin bloquear al resto de la clase.

## 4. Funcionalidad principal (Tableros y enlaces)
- **Gestión de tableros**:
  - Crear, renombrar, reordenar, duplicar y eliminar tableros.
  - Fondo/color configurable (sólido o degradado suave).
  - Cuadrícula adaptable (p. ej. 7x5 en escritorio, responsive en pantallas pequeñas).
- **Gestión de tiles (enlaces)**:
  - Añadir/editar/eliminar tile con `url`, `title` (opcional), `icon_type`, `icon_value`, `color` y posición `(row_index, col_index)`.
  - Mover/intercambiar tiles con **drag & drop**.
  - Validación de URL: permitir únicamente `http://` y `https://` (bloquear `javascript:`, `data:`, etc.).
- **Compartir tableros**:
  - Cada tablero tiene `share_slug` (no predecible) y `is_public` (boolean).
  - Vista pública `/s/:shareSlug` en modo **solo lectura** (enlaces con `target="_blank" rel="noopener noreferrer"`).
  - Botón **«Copiar enlace para compartir»**, activar/desactivar acceso público y regenerar enlace.

## 5. Arquitectura y stack sugerido
- **Frontend**: Next.js (App Router) o React + Vite + TypeScript + Tailwind CSS + `@dnd-kit/core`.
- **Backend / API**: Route Handlers de Next.js o Node/Express/Fastify con validación Zod (`pin: z.string().regex(/^\d{4}$/)`).
- **Base de datos**: PostgreSQL + Prisma/Drizzle (o SQLite para prototipado rápido manteniendo migraciones).

## 6. Modelo de datos mínimo
- `word_counters`: `word (PK)`, `last_number (INT, default 0)`
- `username_reservations`: `id (UUID/PK)`, `username (UNIQUE)`, `word`, `seq_number`, `pin_hash`, `draft_session_id`, `status ('RESERVED' | 'CONFIRMED' | 'EXPIRED')`, `expires_at`, `created_at`
- `users`: `id (UUID/PK)`, `username (UNIQUE)`, `word`, `seq_number`, `pin_hash`, `created_at`
- `boards`: `id (PK)`, `user_id (FK)`, `title`, `share_slug (UNIQUE)`, `is_public (BOOL)`, `theme`, `cols`, `rows`, `created_at`, `updated_at`
- `tiles`: `id (PK)`, `board_id (FK, CASCADE)`, `title`, `url`, `icon_type`, `icon_value`, `color`, `row_index`, `col_index`, `position`

## 7. Plan de ejecución por fases (para Antigravity)
- **Fase 1 (MVP Auth + TTL)**: Esquema BD, `wordCatalog.ts`, endpoints de reserva/cambio de palabra/consolidación atómica, liberación por TTL, PIN con ceros a la izquierda, login y rate limit a 60 por IP + backoff por usuario.
- **Fase 2 (Borrador local + CRUD Tableros y Tiles)**: Editor en modo borrador (`localStorage`), migración al consolidar cuenta, alta/edición/baja de tiles, drag & drop persistido.
- **Fase 3 (Compartir y pulido)**: Ruta pública `/s/:shareSlug`, copiar enlace, favicons con fallback, tests de concurrencia en `username`, expiración TTL y PINs con ceros iniciales.

## 8. Criterios de aceptación
- Entrar a la app y probar el tablero en borrador no consume ningún `username` ni crea fila en `users`.
- Al pulsar **«Crear usuario»**, se ofrece `<palabra><número>` + PIN de 4 dígitos; si no se realiza ninguna tarea guardable antes del TTL, el `username` se libera automáticamente con limpieza total del PIN y borrador previos.
- Dos reservas/registros simultáneos sobre la misma palabra nunca producen el mismo `username`.
- El catálogo no incluye palabras abstractas.
- PINs con ceros a la izquierda (`0000`, `0007`, `0419`) se generan, validan, hashean y verifican sin perder ceros.
- El rate limit a **60** no bloquea el registro ni el acceso simultáneo de una clase tras una misma IP, manteniendo protección por cuenta ante fallos repetidos.
- Enlaces `/s/:shareSlug` públicos cargan en solo lectura; si `is_public = false`, devuelven 404/acceso restringido.