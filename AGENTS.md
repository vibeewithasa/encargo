# Encargo — guía para agentes

MVP independiente para una evaluación técnica. Comandos y arquitectura: `README.md`.

## Reglas

- Ejecuta `corepack pnpm verify` antes de dar un cambio por terminado; si toca el flujo web–API,
  también `corepack pnpm e2e`.
- Node 24.24.0 y pnpm 11.29.1. No cambies versiones sin pedirlo.
- TypeScript estricto. No silencies errores con `any`, `@ts-ignore` ni `eslint-disable`.
- Los datos que cruzan entre web y API se definen con Zod en `packages/shared`.
- La API corre sobre el borrado de tipos de Node: importa con extensión `.ts` y no uses `enum`,
  `namespace` ni propiedades de parámetro.
- Una dependencia nueva necesita un uso real en el mismo cambio.
- Solo datos ficticios. Nada de secretos en el repositorio; las variables nuevas se documentan en
  `.env.example`.
- No reutilices código, activos ni documentación de otros proyectos.
- El diseño visual definitivo y el modelo de negocio se implementan solo cuando se pidan.
