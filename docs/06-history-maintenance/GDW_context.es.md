# Historial Y Mantenimiento

## Sesiones históricas

Este contexto consolida las antiguas notas de sesiones fechadas. Las fechas conservan trazabilidad, pero las entradas son históricas y no sustituyen al código actual ni al comportamiento de Supabase.

### 2026-09-04: pasada de desarrollo

Registró la base de desarrollo, las decisiones de producto y la transición desde un workspace individual hacia una validación SaaS por hitos.

### 2026-09-12: corrección de modo oscuro

Registró la corrección del modo oscuro y la verificación visual necesaria después de cambiar el tema y el layout compartidos.

### 2026-09-12: filtros compactos de leads

Registró el trabajo de compactación de filtros de leads y el comportamiento responsive esperado en la pantalla Leads.

### Corte a Supabase (PR #30)

Notion dejó de ser la fuente de verdad en runtime. Los leads persisten solo en Supabase. El script de migración sigue en `docs/archive/` y no está cableado a scripts de npm.

### Supabase Auth (PR #37)

Email + contraseña sustituyó el login de contraseña compartida. `AUTH_SECRET`, `AUTH_PASSWORD`, `SESSION_TTL_DAYS`, la comprobación del epoch de sesión y `POST /api/auth/logout-all` no forman parte de la app. Un Admin crea los usuarios en el Dashboard de Supabase; `on_auth_user_created` deja el perfil sin rol hasta que otro Admin lo asigne. **Cerrar todas las sesiones** llama a `supabase.auth.signOut({ scope: "global" })`.

### RBAC (PR #44)

Las mutaciones de settings son solo Admin. Las escrituras de leads y el análisis IA son Admin o Seller. Las escrituras de Viewer responden 403. `GET /api/team` es solo Admin.

### Slices de M2 (PR #53, PR #54)

Slice 1: Lint & TypeCheck, Unit Tests, Component Tests y E2E Tests son obligatorios en `master`. Slice 2: tests de ingesta 401/429/413, `error.tsx` / `global-error.tsx` y logs JSON de `src/lib/route-log.ts` (`route`, `status`, `errorClass`, `requestId`).

### Demo de visitante (PR #55)

Sesión de solo lectura sin contraseña (cookie httpOnly HMAC, apagada por defecto). `getSessionLeadRepository()` devuelve `DemoLeadRepository`. Las páginas `/settings` y `/email` redirigen a `/leads`; las APIs bloqueadas responden 403 `demo_readonly`.

### Decisión de producto 26-27 Sep 2026 (Ociel)

La sección «¿Qué es?» (EN: “What is it?”) está en el login, junto al botón «Entrar como visitante»: texto y capturas estáticas ficticias, sin sesión, y sigue el selector de idioma ES/EN. La demo de visitante se mantiene; la activación en Vercel Production sigue pendiente. Ver `docs/02-roadmap-delivery/`.

## Problemas conocidos

### La demo puede mostrar brevemente leads reales en caché tras una sesión real (prioridad baja)

Decisión de Ociel, 6 Dic 2026: no es un problema por ahora, solo se documenta. No implementado.

- **Síntoma:** en el mismo navegador, tras usar una sesión real (Admin), entrar a la demo (cookie de visitante) mostró brevemente la lista de leads reales. Recargar la página con el perfil demo hizo desaparecer los datos reales. En una ventana de incógnito la demo solo muestra los datos semilla ficticios («… Ejemplo …», `demo-XX@example.com`).
- **Alcance:** no es una fuga del lado del servidor. Con la cookie de visitante, `getSessionLeadRepository()` devuelve el repositorio demo y nunca abre Supabase; `/api/assistant/chat` responde 403 `demo_readonly` a los visitantes. Los visitantes externos en su propio navegador nunca ven datos reales. El riesgo existe solo en un dispositivo compartido / mismo perfil de navegador.
- **Causa probable:** la caché del cliente sobrevive al cambio de sesión real a demo: la caché en memoria de TanStack React Query (`QueryClient` en `src/components/providers.tsx` / `app-providers.tsx`) no se limpia al entrar/salir de la demo, y posiblemente la caché HTTP del navegador, porque las respuestas de `/api/leads` no envían `Cache-Control: private, no-store` (otras rutas como historial, auditoría, login y entrada/salida de demo ya lo hacen).
- **Posibles arreglos (no implementados):**
  1. Al entrar/salir de la demo llamar a `queryClient.clear()` y usar navegación completa (`window.location.assign`) en vez de enrutado del cliente.
  2. Cerrar la sesión real de Supabase al entrar a la demo.
  3. Añadir `Cache-Control: private, no-store` (y `Vary: Cookie`) a `/api/leads` y otras rutas JSON por usuario.
  4. Añadir un test e2e: iniciar sesión como Admin, entrar a la demo y comprobar que no aparece ningún lead real.
- **Nota:** el impacto en rendimiento de los arreglos es despreciable; la app depende de la caché en memoria de React Query, no de la caché HTTP.

## Política de archivo

Los scripts históricos se conservan solo cuando ayudan a explicar una migración o recuperación. `docs/archive/migrate-notion-to-supabase.mts` no forma parte del runtime y no debe conectarse a scripts de package sin una revisión deliberada.

## Reglas de mantenimiento

- Actualizar ambos archivos de idioma al cambiar el contexto canónico del producto.
- Separar el comportamiento actual de las decisiones históricas.
- No tratar `docs/archive/diagrams-notion-era/` como arquitectura actual (sigue mostrando Notion y `src/middleware.ts`). Describir el camino vivo en `docs/03-architecture-integrations/` en vez de copiar ese diagrama.
- No guardar secretos, tokens ni datos de producción en la documentación.
