# Product OS App

Monolito self-hosted (single-node, single-user) para operar un vault Product OS.
Stack V1: Next.js (App Router), TypeScript, Tailwind CSS, shadcn/ui, SQLite y
Docker Compose.

Este repositorio incluye el acceso single-user, la conexión e índice de GitHub,
y un board responsive para consultar y editar stories con control optimista
(POA-001 y POA-002). El runtime de agentes pertenece a historias posteriores.

## Conectar un vault (POA-001)

1. Define los secretos requeridos en `.env` (ver *Variables de entorno*).
2. Abre la app, entra con `INSTANCE_PASSWORD` y ve a **Setup**.
3. Introduce `owner`, `repo` y un **fine-grained PAT** con permiso
   `Contents: read and write`, valida el acceso y elige la rama a indexar.
4. La app indexa los artefactos Product OS (`01 Projects/`, `project.md`,
   `roadmap.md`, epics, stories, spikes, decisions, context) y muestra los
   diagnósticos (frontmatter inválido, IDs duplicados, referencias rotas).
5. **Refrescar índice** vuelve a leer la revisión actual; ante un fallo de red,
   rate limit, rama ausente o credencial revocada se conserva el último índice
   confirmado con una causa accionable.

El PAT se cifra en reposo (AES-256-GCM) y nunca se devuelve por API, se registra
en logs ni se guarda en Markdown.

## Board y edición segura (POA-002)

- La home lista los proyectos indexados; cada proyecto abre un board con los
  ocho estados canónicos de Product OS.
- En escritorio los estados se distribuyen en columnas y en móvil se muestran
  como grupos apilados con selector. Cada card puede moverse con drag-and-drop,
  teclado o un selector táctil.
- El detalle de una story tiene URL propia y muestra frontmatter, cuerpo,
  diagnósticos y relaciones resolubles.
- Crear usa `02 Templates/story.md` y la convención
  `<ID>-<titulo-kebab>.md`. Editar conserva claves desconocidas compatibles.
- Cada escritura crea un commit desde la revisión leída y avanza la rama sin
  `force`. Si la rama cambia, se rechaza el guardado y se muestran las versiones
  local y remota; nunca se sobrescribe silenciosamente.
- Mover una card solo reemplaza la línea `status`. Antes de entrar en `ready`,
  la UI muestra y valida la Definition of Ready.

## Requisitos

- Node.js 22.23+ (incluye el módulo `node:sqlite`)
- npm 10+
- Docker Engine y Docker Compose v2 (para el camino de instalación principal)

## Instalación local

```bash
cp .env.example .env
npm install
npm run dev
```

Abre [http://localhost:3000](http://localhost:3000).

## Variables de entorno

| Variable | Descripción | Valor por defecto |
| --- | --- | --- |
| `SQLITE_PATH` | Ruta del fichero SQLite operacional (relativa al cwd o absoluta) | `data/product-os.sqlite` |
| `WORKSPACES_PATH` | Raíz reservada para workspaces de ejecución futuros | `workspaces` |
| `PORT` | Puerto HTTP | `3000` |
| `INSTANCE_PASSWORD` | Contraseña de login single-user (**requerida**) | — |
| `SESSION_SECRET` | Clave HMAC para firmar la cookie de sesión, ≥32 chars (**requerida**) | — |
| `ENCRYPTION_KEY` | Clave de 32 bytes (base64/hex) para cifrar el PAT (**requerida**) | — |

Las tres variables requeridas se leen server-side; si falta alguna, la app falla
de forma clara y no abre ninguna pantalla de GitHub desprotegida. Genera valores
con `openssl rand -base64 48` (sesión) y `openssl rand -base64 32` (cifrado).

No introduzcas secretos (tokens GitHub, claves, etc.) en `.env.example`, la
imagen Docker, el repositorio ni los logs. Copia `.env.example` a `.env` para
desarrollo local; `.env` no se versiona.

## Checks

Desde la raíz del repositorio, tras `npm install`:

```bash
npm run lint
npm run typecheck
npm test
npm run build
docker compose config --quiet
```

`npm test` ejecuta pruebas reales de resolución de ruta y apertura de SQLite
con el runner nativo de Node.

## Docker Compose

Camino principal de instalación. Los datos operacionales y los workspaces
futuros viven fuera de la imagen:

```bash
docker compose up --build -d
```

- App: [http://localhost:3000](http://localhost:3000)
- Volumen `operational-data` → `/data` (`SQLITE_PATH=/data/product-os.sqlite`)
- Volumen `workspaces` → `/workspaces`

Detener:

```bash
docker compose down
```

Los volúmenes se conservan salvo que uses `docker compose down -v`.

## shadcn/ui

Configuración en `components.json`. El componente mínimo `Button` demuestra
que el sistema está cableado. Las skills de agente viven en
`.agents/skills/shadcn` (y `migrate-radix-to-base`).

## Notas técnicas

- No se usa `next/font/google`: el build no descarga fuentes ni recursos
  externos.
- SQLite usa `node:sqlite` (API experimental de Node 22) sin ORM ni esquema de
  dominio todavía.
- `package.json` fija overrides de `postcss` (≥8.5.10) y `sharp` (≥0.35.3) para
  silenciar avisos transitivos de Next.js sin aceptar el downgrade que propone
  `npm audit fix --force`.
- `shadcn` CLI queda en `devDependencies`. `npm audit --omit=dev` debe quedar
  limpio; avisos residuales del CLI no afectan la imagen de runtime.
