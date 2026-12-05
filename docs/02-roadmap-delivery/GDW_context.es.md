# Roadmap Y Entrega

## Secuencia de entrega

- **M1 Seguro:** autenticación, invalidación de sesiones, límites de tasa, límites de cuerpo, cabeceras de seguridad y aislamiento por filas.
- **Validación SaaS mínima:** un segundo usuario completa el flujo principal sin ver leads ajenos.
- **M2 Sólido:** más pruebas, gates de CI, observabilidad, gestión de errores y documentación endurecida.
- **M3 SaaS comercial:** billing, automatización propia, realtime y capacidades de escala.

Enriquecimiento opcional (checklist) desde temas del bootcamp — no sustituye esta secuencia: [`bootcamp-enrichment.es.md`](./bootcamp-enrichment.es.md).

## Estado actual

Supabase es la capa de persistencia activa y la única fuente de verdad. La aplicación actual incluye leads, Kanban, email, Daily Work, estadísticas, duplicados, settings, Supabase Auth con RBAC (Admin, Seller, Viewer), endpoints de ingesta y análisis IA. No hay integraciones con n8n (eliminadas el 2026-10-13). No hay alta pública.

### Base de seguridad M1 (2026-09-22)

- Verificación explícita de sesión en rutas API sensibles (`requireApiSession`; 401 sin sesión en producción).
- **Sustituido (PR #37):** «`AUTH_SECRET` obligatorio en producción» ya no aplica. El acceso es Supabase Auth (email + contraseña). `AUTH_SECRET`, `AUTH_PASSWORD` y `SESSION_TTL_DAYS` no se leen. `AUTH_DISABLED` es fail-closed en producción.
- Cabeceras de seguridad (HSTS, CSP, frame/content-type/referrer/permissions).
- Rate-limit en la ingesta pública, el análisis IA (10 / 60s por usuario), `POST /api/demo/enter` (8 / 15 min por IP) y `POST /api/auth/login` (20 / 15 min por IP de plataforma y 10 / 15 min por cuenta), más topes de cuerpo en ingesta y PATCH masivo. Con Upstash el cupo es compartido; si no, es por instancia.
- Migración RLS por rol aplicada en Supabase (`app_role`: Admin/Seller/Viewer; `profiles.role`; policies por rol en `leads`/`lead_activities`).
- Validación con `zod` en cuerpos PATCH de leads (`PATCH /api/leads/:id` y PATCH masivo).
- Higiene hecha: `LICENSE` MIT, Dependabot (npm y GitHub Actions; abre PRs, no los fusiona) y secret scanning con push protection (activados).
- Dependabot ignora las actualizaciones semver-major y agrupa las actualizaciones semanalmente.
- Higiene M1 que queda: **solo CodeQL**. El repositorio es público, así que el CodeQL default setup de GitHub no exige Advanced Security. Sigue sin haber workflow de CodeQL, y CodeQL no es un status check obligatorio.

### Cierre M1 / post-M1 en prod (2026-09-24)

Producción: `https://workspace.galladev.com`. `GET /api/health` responde `{"ok":true}` (el proceso atiende HTTP; sin sesión ni base de datos).

- **RBAC High** (PR #44): mutaciones de settings solo Admin; escrituras de leads y análisis IA para Admin o Seller; Viewer recibe 403 en escrituras. `GET /api/team` solo Admin. El análisis IA usa la sesión autenticada (RLS), no `service_role` en las peticiones normales, con tope de 10 peticiones / 60s. La UI se guía por el rol de la sesión.
- **Kanban, Statistics e higiene de release** (PR #43): eliminado el “+ añadir tarjeta” del Kanban (no persistía); selector de tipo de gráfico en Statistics (barras / donut / área); `GET /api/health`; `LICENSE` MIT; Dependabot.
- **M2 Slice 1 — gates de CI en `master` (PR #53):** obligatorios y estrictos, con `enforce_admins` activo: Lint & TypeCheck, Unit Tests, Component Tests, E2E Tests. CodeQL no es check obligatorio. Las revisiones requeridas no están por encima de 0.

### M2 Slice 2 (PR #54, hecho)

- Tests de ingesta de `POST /api/ingest/lead` (`/api/ingest/n8n` responde 410 desde 2026-10-10): 401 sin bearer válido, 429 del limitador en memoria, 413 si el cuerpo supera el tope.
- `src/app/error.tsx` y `src/app/global-error.tsx` (reintentar / inicio). No hay SDK de Sentry en el repo.
- Logs estructurados vía `src/lib/route-log.ts` en los catch de ingesta y análisis: campos JSON `route`, `status` cuando se informa, `errorClass`, `requestId` si ya venía un id de cabecera válido.

### Demo de visitante (PR #55, hecha, 2026-09-25)

Demo sin contraseña para reclutadores y revisores. Se mantiene. `DEMO_MODE_ENABLED` queda **apagado** si no está definido. Con `true` o `1` y `DEMO_SESSION_SECRET` (al menos 16 caracteres), el login ofrece «Entrar como visitante». Una cookie httpOnly firmada con HMAC (4 horas) se resuelve en servidor, por `getSessionLeadRepository()`, a `DemoLeadRepository` (leads ficticios en memoria). Las peticiones del visitante no construyen el cliente de sesión de Supabase ni el repositorio con service role. Las páginas `/settings`, `/email` y `/correo` redirigen a `/leads`. Las APIs bloqueadas responden 403 `demo_readonly`. `POST /api/demo/enter` responde 404 `demo_disabled`, 503 `demo_misconfigured` o 429. `GET /api/session` devuelve `visitor: true`. Unos pocos leads traen un análisis de dolores ya escrito. Para apagarla: `DEMO_MODE_ENABLED=false` o borrar la variable (sin cambio de código). La activación en Vercel Production sigue pendiente. Ver la guía de operación.

### Prioridad urgente — email de empresa (decisión 29 Sep 2026)

**Email de empresa (`galladev.com`).** Decisión de Ociel, 29 Sep 2026: solo `hola@galladev.com` recibe correo. Sin catch-all, sin Gmail, sin Google Workspace. La entrada y la salida pasan por Resend. **Implementado el 30 Sep 2026 (PR #65).** El buzón es el módulo Correo dentro de GDW (`/correo`), que reutiliza auth, RBAC y Supabase. Spec: [`company-email.es.md`](./company-email.es.md) (EN: [`company-email.md`](./company-email.md)). Sustituye la recomendación del 27 Sep (Cloudflare Email Routing).

Fue el paso nº 1 y ya está implementado (PR #65). La sección «¿Qué es?» del login (spec [`what-it-is.es.md`](./what-it-is.es.md)) se implementó el 10 nov 2026. El resto de M2 de la v0.3.0 (CodeQL, tests E2E de Viewer, historial de auditoría, limpieza de mocks de Notion) ya está en `master`.

### Slice «¿Qué es?» / “What is it?” (Ociel, 26-27 Sep 2026; implementado 10 nov 2026)

Implementado en el login. La demo de visitante no entra en este slice: se queda como está.

Convive con «Entrar como visitante». El título visible es «¿Qué es?» en español y “What is it?” en inglés, según el selector de idioma del login (añadido en la PR #74, después de la spec). Texto y capturas estáticas con datos ficticios, sin sesión. [`what-it-is.es.md`](./what-it-is.es.md) (EN: [`what-it-is.md`](./what-it-is.md)).

### Pendiente de M2

- **CodeQL** (también el último ítem de higiene de M1). No es check obligatorio. Repo público: el default setup no necesita Advanced Security.
- **Tests E2E de Viewer (403).** Las credenciales E2E de CI son solo Admin y Seller (`E2E_ADMIN_*`, `E2E_SELLER_*`, más `E2E_TEST_*`). No hay secreto de Viewer, así que los 403 de escritura los cubren tests unitarios (`src/lib/auth/rbac-routes.test.ts`) y no Playwright.
- ~~**Rate limiting distribuido.**~~ **Hecho (commit `657c539`).** `src/lib/rate-limit.ts` usa un cupo persistente con Upstash (`@upstash/ratelimit`) cuando está configurado, con fallback en memoria por instancia.
- ~~**Retención de datos personales.**~~ **Hecho (commit `833e856`).** Borrado automático de datos personales (12 meses / 6 años).
- **Historial de auditoría.** Implementado (leads, ajustes, roles, login/logout, Correo, fusiones y análisis IA). Ver abajo.

### Historial de auditoría (implementado)

El quién-hizo-qué para trabajo en equipo está especificado en
[`audit-trail.es.md`](./audit-trail.es.md) (EN: [`audit-trail.md`](./audit-trail.md)).
La identidad por usuario (Supabase Auth + `profiles.role`) ya existe. La
primera entrega registra eventos de leads, ajustes, roles y login/logout;
la segunda añade `email.received`, `email.replied`, `email.linked`,
`email.archived`, `lead.merged` y `lead.ai_analyzed` (sin migración, sin
cuerpos de correo ni textos de IA).

### Propuesto — pendiente de validación

- **Portal de cliente (traza del proyecto).** Especificado, no implementado, y no entra en M2. Ver [`client-portal.es.md`](./client-portal.es.md). Cuando un lead pasa a `Cliente`, un rol nuevo `client` (hoy `app_role` es solo Admin, Seller y Viewer) vería su proyecto en `/portal`. Decisiones de producto aprobadas por Ociel el 26 Sep 2026.
- **Proyectos / Issues (tablero de trabajo por lead).** Especificado, no implementado. Ver [`projects-issues.es.md`](./projects-issues.es.md) (EN: [`projects-issues.md`](./projects-issues.md)). Un lead tiene varios proyectos; cada proyecto abre un tablero «Issues» (Backlog, Todo, In Progress, In Review, Done, Canceled, Duplicate) con Linear como referencia. Colisiona con la tabla `projects` del portal de cliente (pregunta abierta Q1).
- **Ideas futuras de Proyectos/Issues (después de v1).** Un agente de IA dentro de GDW (triaje, resúmenes, sub-issues) y un servidor MCP para agentes externos. Solo ideas, sin compromiso: ver la sección 15 de [`projects-issues.es.md`](./projects-issues.es.md).
- **Asistente de IA interno — Beta (solo lectura).** Especificado, no implementado. Ver [`ai-assistant.es.md`](./ai-assistant.es.md) (EN: [`ai-assistant.md`](./ai-assistant.md)). Chat dentro de GDW que consulta leads (con actividad, Lead Score y `next_follow_up`), correo (búsqueda `tsvector`) y estadísticas de pipeline mediante herramientas de solo lectura, bajo la sesión y el RLS del usuario (Admin, Seller, Viewer). Decisiones de Ociel (3 Dic 2026): `pgvector` en Supabase, RAG solo para conocimiento estable (nunca datos vivos), capa MCP interna en Beta y servidor MCP externo diferido, cero herramientas de escritura, alcance inicial = datos que existen hoy. Rate limit propio `ai:assistant` y auditoría `assistant.*` sin guardar prompts ni respuestas.
- **Asistente de IA interno — A3 · Historial de conversaciones (propuesto).** Slice nueva de [`ai-assistant.es.md`](./ai-assistant.es.md) §11.1; A2 sigue siendo las herramientas de correo. Panel izquierdo con los chats del usuario (nuevo, seleccionar, renombrar, borrar; drawer en móvil) y derecho con la conversación; título automático tras el primer intercambio; persistencia en `assistant_conversations` / `assistant_messages` con RLS por usuario (migración manual de Ociel antes del merge); memoria con presupuesto objetivo de 400.000 tokens y resumen rodante para lo que no quepa en la ventana del modelo (~131k con `gpt-oss-120b`). Cambia la regla de privacidad: ahora se guardan prompts y respuestas (la auditoría sigue sin guardarlos); retención propuesta de 12 meses para archivadas, pendiente de decisión.
- **Calendario (fechas de entrega, citas con leads, Google Calendar).** Especificado, no implementado. Ver [`calendar.es.md`](./calendar.es.md) (EN: [`calendar.md`](./calendar.md)). Depende de añadir `due_date` a la spec de Proyectos/Issues; la sincronización con Google es por usuario, primero GDW → Google.
- **Gestión de emails en la plataforma GDW** («Correo», `/correo`). **Implementada el 30 Sep 2026 (PR #65).** Es la misma spec que el email de empresa: [`company-email.es.md`](./company-email.es.md) (EN: [`company-email.md`](./company-email.md)). El placeholder anterior (sin spec) queda cerrado por la decisión del 29 Sep 2026.
- **Editor enriquecido de Correo y seguridad de contenido (fase futura).** Especificado, no implementado (solo documentación). Redacción con texto enriquecido (formato, colores de paleta, enlaces, imágenes en línea, firmas), sanitización estricta de HTML y escaneo antivirus/cuarentena para imágenes y adjuntos. Ver [`email-rich-editor.es.md`](./email-rich-editor.es.md) (EN: [`email-rich-editor.md`](./email-rich-editor.md)).
- **Paquete de documentación legal automatizada (lead → cliente).** Especificado, no implementado (solo documentación). Cuando un lead pasa a `Cliente`, GDW solo *propone* un paquete; una aprobación solo Admin habilita la generación de PDF (bucket privado de Supabase, plantillas versionadas), entregados como borrador en Correo que Ociel revisa y envía a mano. El conjunto de documentos sigue el criterio de los agentes legal y fiscal del 2026-12-04 (por tipo de cliente; el origen solo cambia la redacción del art. 14), con validación VIES, bloqueo por ROI en la inversión del sujeto pasivo UE, datos de factura inmutables (preparados para Verifactu, herramienta externa en v1) y plazos de retención. Ociel firma en local los PDF finales con AutoFirma y los sube para verificación; su certificado nunca se guarda. Las plantillas requieren revisión del agente legal; los puntos [VERIFICAR] siguen abiertos. Ver [`legal-docs.es.md`](./legal-docs.es.md) (EN: [`legal-docs.md`](./legal-docs.md)).

## Roadmap por versiones

Las versiones siguen SemVer (pre-1.0: un `feat` sube la minor). Milestones de GitHub: `v0.3.0`, `v0.4.0`.

- **v0.1.0 (publicada, 23 Sep 2026):** go-live Auth + Supabase (M1).
- **v0.2.0 (ya en `master`, pendiente de publicar):** módulo Correo (hola@ / ociel@, redactar, borradores, bandeja, búsqueda FTS, adjuntos), i18n en inglés, cierre de hallazgos de seguridad SEC-005 a SEC-023, gitleaks, retirada de n8n, rate limiting persistente con Upstash y retención automática de datos.
- **v0.3.0 (resto de M2):** CodeQL, tests E2E de Viewer (403), historial de auditoría, limpieza de mocks de Notion y sección «¿Qué es?».
- **v0.4.0+ (M3):** portal de cliente, billing, realtime.

## Releases

Las releases se automatizan con [release-please](https://github.com/googleapis/release-please) (`.github/workflows/release-please.yml`, `release-please-config.json`, `.release-please-manifest.json`). En cada push a `master`, la acción lee los Conventional Commits y mantiene una PR de release que sube la versión de `package.json` y actualiza `CHANGELOG.md`. Al mergearla (manual, Ociel) se crean el tag `vX.Y.Z` y la GitHub Release. `build`, `chore`, `ci`, `test`, `refactor` y `style` no salen en el changelog.

Para que el CI obligatorio se ejecute en la PR de release, crear un PAT fine-grained (solo repo `GallaDev_workspace`; Contents: Read and write; Pull requests: Read and write) y guardarlo como secreto de Actions `RELEASE_PLEASE_TOKEN`. Sin él, el workflow usa `GITHUB_TOKEN` y el CI no se dispara solo en esa PR.

## Reglas de entrega

El trabajo se aísla con ramas y entornos, no con copias del repositorio. Los cambios de producto deben actualizar el contexto canónico y mantenerse alineados con el código y el esquema de base de datos. Los informes históricos de verificación son evidencias de su fecha, no garantías sobre el build actual.

## Evidencia de aceptación

Antes de marcar un hito como completado, hay que verificar lint, TypeScript, tests unitarios, tests de componentes, build, autenticación y RLS según corresponda. Los fallos y supuestos del entorno deben registrarse explícitamente. Ningún elemento futuro del roadmap debe presentarse como comportamiento actual sin código y evidencia de verificación.
