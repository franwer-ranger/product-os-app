# Product OS App

Monolito self-hosted (single-node, single-user) para operar un vault Product OS.
Stack V1: Next.js (App Router), TypeScript, Tailwind CSS, shadcn/ui, SQLite y
Docker Compose.

Este repositorio arranca la base operativa. La conexión a GitHub, el índice del
vault y el runtime de agentes pertenecen a historias posteriores.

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
