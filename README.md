# Encargo

MVP fullstack para la evaluación técnica de New World LATAM. Estado actual: **contratos y reglas
del pedido** en [`packages/shared`](packages/shared/README.md). La API y la web todavía no los usan:
la web solo comprueba que llega a la API y que la API llega a PostgreSQL.

## Requisitos

- Node.js 24.24.0 (`.node-version`)
- pnpm 11.29.1 mediante Corepack (`packageManager` en `package.json`)
- Docker con Docker Compose

Con fnm, si tu PowerShell todavía no lo activa (solo afecta a esa ventana):

```powershell
fnm env | Out-String | Invoke-Expression
```

```powershell
fnm use
```

## Primer arranque

```powershell
Copy-Item .env.example .env
```

```powershell
corepack pnpm install --frozen-lockfile
```

```powershell
corepack pnpm dev
```

`dev` levanta PostgreSQL y espera a que esté sano; después arranca la API y la web. La web queda en
<http://127.0.0.1:5174>. `Ctrl+C` detiene la API y la web; la base de datos sigue activa hasta:

```powershell
corepack pnpm db:down
```

`db:down` conserva los datos (volumen `encargo_pgdata`).

## Comandos

| Comando | Qué hace |
|---|---|
| `corepack pnpm dev` | Base de datos, API y web en modo desarrollo |
| `corepack pnpm verify` | Lint, typecheck, pruebas unitarias y build |
| `corepack pnpm e2e` | Pruebas de punta a punta (levanta lo que necesita) |
| `corepack pnpm db:up` / `db:down` | Solo PostgreSQL |

`e2e` arranca sus propios servidores, así que `dev` debe estar detenido. La primera vez necesita
Chromium:

```powershell
corepack pnpm --filter @encargo/e2e exec playwright install chromium
```

Si ya tienes `pnpm` en el PATH puedes escribir `pnpm` en lugar de `corepack pnpm`. Los scripts usan
`corepack pnpm` por dentro para no exigir `corepack enable`, que modifica la instalación de Node.

## Puertos

Todos escuchan solo en `127.0.0.1` y se cambian en `.env`.

| Servicio | Puerto | Variable |
|---|---|---|
| Web (Vite) | 5174 | `WEB_PORT` |
| API | 3001 | `API_PORT` |
| PostgreSQL | 5434 | `DB_PORT` (ajusta también `DATABASE_URL`) |

## Estructura

```text
apps/api         Express: GET /api/health
apps/web         React + Vite
packages/shared  Contratos Zod y reglas del pedido
e2e              Playwright
compose.yaml     PostgreSQL 18
```

## Decisiones técnicas

- **Contrato compartido.** La API tipa su respuesta con el esquema de `@encargo/shared` y la web la
  valida con ese mismo esquema. La unión discriminada impide estados contradictorios.
- **Sin compilación en la API.** Node 24 ejecuta TypeScript eliminando los tipos. No hace falta
  `tsx` ni un `dist/`; `erasableSyntaxOnly` hace que `tsc` rechace lo que Node no podría ejecutar.
  Los tipos se comprueban con `typecheck`, no al arrancar.
- **Proxy de Vite en lugar de CORS.** El navegador solo habla con un origen.
- **`createApp` recibe sus dependencias.** La API se prueba, incluido el fallo de la base de datos,
  sin un PostgreSQL real.
- **TypeScript 6.0 y no 7.** `typescript-eslint` todavía no admite TypeScript 7.
- **Versiones exactas** y `pnpm-lock.yaml` versionado, para instalaciones reproducibles.
- **Compose aislado.** El proyecto se llama `encargo`, así que su contenedor, red y volumen no
  chocan con los de otros proyectos.

## Limitaciones actuales

- No hay esquema de datos ni migraciones; `drizzle-kit` se añadirá con la primera tabla.
- React Router y React Hook Form se añadirán cuando existan rutas y formularios.
- No hay configuración de despliegue ni integración continua. `build` solo genera la web.
- E2E se ejecuta únicamente en Chromium.
