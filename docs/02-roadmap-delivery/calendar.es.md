# Calendario — Requisito Futuro

> **Estado:** propuesto; C1 hecho (tablas `events` y `event_attendees`, RLS y dominio; PR #141); C2 hecho (API de eventos y `GET /api/calendar`; PR #142); C3 (UI `/calendario` y bloque de citas en la ficha del lead) en curso; el resto no implementado · requisitos de Ociel; el resto es borrador pendiente de validación · **Actualizado:** 2026-11-30
> **No presentar como comportamiento actual:** existen la tabla `events` (C1), las rutas `/api/events` y `GET /api/calendar` (C2) y, con C3 fusionado, la página `/calendario` y el bloque de citas de la ficha del lead; **no** existen las rutas `/api/calendar/google*` ni la integración con Google.
> Versión en inglés: [`calendar.md`](./calendar.md).

## 1. Contexto y objetivo

Hoy GDW no tiene una vista de tiempo: las fechas de seguimiento de los leads viven en la ficha y el trabajo de proyectos (spec [`projects-issues.es.md`](./projects-issues.es.md)) aún no tiene fechas de entrega. Ociel quiere un calendario con tres piezas, las tres pedidas:

1. **Fechas de entrega** de issues y proyectos.
2. **Citas y llamadas** (eventos propios de GDW, normalmente con un lead; también reuniones internas sin lead).
3. **Sincronización con Google Calendar**, por usuario, primero de GDW a Google y más adelante en los dos sentidos.

### Qué existe hoy

| Pieza | Hecho actual |
| --- | --- |
| Roles | Enum `public.app_role`: `Admin`, `Seller`, `Viewer`; `profiles.role`. El rol `Dev` está **propuesto** (D6 de la spec de Proyectos/Issues), no creado. |
| Visibilidad de leads | `leads.responsable` único; Admin lee/escribe todo; Seller solo `responsable = auth.uid()`; Viewer lee todo, no escribe. Helpers en `src/lib/leads/lead-access.ts` (`canReadLead`, `canWriteLead`). |
| Fechas en leads | `leads.next_follow_up` (tipo `date`, sin hora) y fechas de último contacto. No hay eventos con hora, ni zona horaria explícita. |
| Auditoría | `public.audit_log` ([`audit-trail.es.md`](./audit-trail.es.md)): `entidad.verbo`, escritura solo servidor con `logAudit`, `lead_id` para que el Seller vea los eventos de sus leads. |
| Correo | «Correo» (`/correo`), spec [`company-email.es.md`](./company-email.es.md). Es el único canal saliente (Resend). |
| Google | El repo no tiene integración con Google (ni OAuth ni API de Calendar). Supabase Auth usa email y contraseña. |
| Secretos | Las claves de IA se guardan solo en servidor (Ajustes). No hay hoy un almacén de tokens OAuth por usuario. |
| Zona horaria | No hay política definida en el repo. Esta spec la fija (sección 6). |

**Dependencia con Proyectos/Issues (decidida, D1).** La spec de Proyectos/Issues no tenía `due_date`; ahora incluye `projects.due_date` e `issues.due_date` (tipo `date`) en sus migraciones P1 y P4 ([`projects-issues.es.md`](./projects-issues.es.md), D7). El Calendario las lee. Hasta que esas PRs estén, el calendario solo muestra eventos y seguimientos de leads.

## 2. Glosario

| Término | Significado |
| --- | --- |
| **Evento** | Fila de `events`: cita, llamada u otra cosa con fecha y hora. Normalmente ligada a un lead; sin lead es una reunión interna (D2). |
| **Tipo** | `call`, `meeting`, `other`. |
| **Elemento de calendario** | Cualquier cosa que el calendario pinta: evento propio, fecha de entrega de issue/proyecto o seguimiento de lead. |
| **Fecha de entrega** | `due_date` (día completo, sin hora) de un issue o proyecto. |
| **Seguimiento** | `leads.next_follow_up` (día completo). Solo lectura en el calendario. |
| **Asistentes** | Usuarios internos invitados a un evento; si el evento tiene lead, deben tener acceso a él (misma idea que los responsables de issue). |
| **Conexión de Google** | Vínculo OAuth de un usuario con su propio Google Calendar. |
| **Calendario de GDW en Google** | Calendario secundario «GDW» creado en la cuenta de Google del usuario, donde se escribe. Nunca el calendario principal (D3). |

## 3. Reglas de acceso (RBAC)

Coherentes con el RBAC existente. Se reutiliza la regla de visibilidad de leads.

| Rol | Eventos con lead | Fechas de entrega | Seguimientos | Conexión Google |
| --- | --- | --- | --- | --- |
| **Admin** | Ve y gestiona todos. | Ve todas. | Ve todos. | Admin gestiona la suya; ve quién tiene conexión (sin tokens). |
| **Seller** | Solo de **sus** leads (`responsable = auth.uid()`): crea, edita y borra. | Las de proyectos que puede ver. | Los de sus leads. | La suya. |
| **Viewer** | Lee todos los eventos (como lee toda la cartera), solo lectura. | Lee las de proyectos que puede leer. | Lee todos. | Puede conectar su Google **solo para recibir** (si Ociel lo aprueba, Q8); no crea eventos. |
| **Dev** (propuesto) | **Nunca** ve citas ni llamadas de leads. | **Solo** las de issues y proyectos donde es miembro. | No. | No en v1. |

- Un evento hereda la visibilidad de su lead: quien no puede leer el lead no ve el evento. El evento no se comparte por proyecto: si tiene `project_id`, un Dev miembro de ese proyecto **sigue sin verlo**.
- **Eventos sin lead (D2, reunión interna):** los ven solo su **creador**, sus **asistentes** y los **Admins**. No los ven los Viewer (salvo que sean asistentes, que no pueden) ni los Dev. Los puede crear un Admin o un Seller.
- Un Dev recibe del servidor solo los elementos «fecha de entrega» de sus proyectos, con título y proyecto; sin datos del lead más allá del nombre (D6).
- Los asistentes de un evento **con lead** se eligen solo entre usuarios con acceso a ese lead (Admins y el Seller del lead; los Viewer no son asignables como asistentes activos, igual que no son responsables de issues). En un evento **sin lead** (D2) pueden ser Admins y Sellers; el Dev nunca (D5).
- Nombres por **nombre visible**, nunca correo (D4/D5 de Proyectos/Issues); «Tú»/«Otra persona» se mantiene en lead y auditoría.

## 4. Historias de usuario

**Admin:** veo el calendario de todo el equipo, filtro por usuario, tipo y proyecto; creo o muevo cualquier cita; consulto quién tiene Google conectado y puedo forzar una desconexión (revoca el vínculo del usuario).

**Seller:** agendo una llamada o reunión con un lead mío, con hora, enlace o lugar y notas; invito a un Admin; también creo una reunión interna sin lead e invito a quien haga falta; la veo en mi calendario y, si conecté Google, aparece en mi calendario «GDW» de Google; veo las fechas de entrega de los proyectos de mis leads y mis seguimientos.

**Viewer:** consulto citas y fechas en solo lectura; no creo ni edito nada.

**Dev:** solo veo las fechas de entrega de los issues y proyectos donde soy miembro, en el calendario y en el detalle; no veo ninguna cita con leads.

## 5. Modelo de datos propuesto (PROPOSED)

Sin migración. Boceto para validar.

```sql
CREATE TYPE public.event_type AS ENUM ('call','meeting','other');

CREATE TABLE public.events (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  lead_id      uuid NULL REFERENCES public.leads(id) ON DELETE CASCADE, -- NULL = reunión interna (D2)
  project_id   uuid NULL REFERENCES public.projects(id) ON DELETE SET NULL,
  type         public.event_type NOT NULL DEFAULT 'call',
  title        text NOT NULL CHECK (length(title) BETWEEN 1 AND 160),
  starts_at    timestamptz NOT NULL,                 -- UTC
  ends_at      timestamptz NOT NULL,                 -- UTC
  all_day      boolean NOT NULL DEFAULT false,
  timezone     text NOT NULL DEFAULT 'Europe/Madrid', -- zona de presentación (IANA)
  location     text NULL CHECK (location IS NULL OR length(location) <= 300),
  meeting_url  text NULL CHECK (meeting_url IS NULL OR meeting_url ~ '^https://'),
  notes        text NULL CHECK (notes IS NULL OR length(notes) <= 5000),
  created_by   uuid NOT NULL REFERENCES auth.users(id),
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now(),
  CHECK (ends_at >= starts_at),
  CHECK (lead_id IS NOT NULL OR project_id IS NULL)   -- sin lead, sin proyecto en v1
);
CREATE INDEX ON public.events (lead_id);
CREATE INDEX ON public.events (starts_at);

CREATE TABLE public.event_attendees (
  event_id   uuid NOT NULL REFERENCES public.events(id) ON DELETE CASCADE,
  user_id    uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (event_id, user_id)
);

-- Dependencia (spec de Proyectos/Issues): fechas de entrega.
-- ALTER TABLE public.issues   ADD COLUMN due_date date NULL;
-- ALTER TABLE public.projects ADD COLUMN due_date date NULL;

-- Sincronización con Google (por usuario). Los tokens nunca salen del servidor.
CREATE TABLE public.calendar_connections (
  user_id          uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  provider         text NOT NULL DEFAULT 'google' CHECK (provider = 'google'),
  google_email     text NOT NULL,                    -- solo visible para el propio usuario y Admin
  scopes           text[] NOT NULL,
  refresh_token_enc bytea NOT NULL,                  -- cifrado en servidor (AES-GCM), ver §8
  key_version      smallint NOT NULL DEFAULT 1,
  gdw_calendar_id  text NULL,                        -- id del calendario secundario «GDW»
  sync_direction   text NOT NULL DEFAULT 'push' CHECK (sync_direction IN ('push','two_way')),
  last_sync_at     timestamptz NULL,
  last_error       text NULL,
  created_at       timestamptz NOT NULL DEFAULT now(),
  revoked_at       timestamptz NULL
);

CREATE TABLE public.event_google_links (            -- mapa evento GDW <-> evento de Google
  event_id         uuid NOT NULL REFERENCES public.events(id) ON DELETE CASCADE,
  user_id          uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  google_event_id  text NOT NULL,
  google_etag      text NULL,
  last_pushed_hash text NULL,
  PRIMARY KEY (event_id, user_id)
);
```

Notas:

- **Un evento, como mucho un lead (D2).** `lead_id` es opcional: con lead es una cita con ese lead; sin lead es una reunión interna. `project_id` es opcional, solo con lead, y debe pertenecer al mismo lead (trigger). Los eventos sin lead no llevan `lead_id` en la auditoría (ver sección 9).
- **Elementos derivados** (fechas de entrega y seguimientos) **no se copian** a `events`: se leen de `issues.due_date`, `projects.due_date` y `leads.next_follow_up` y se unen en la respuesta de la API, para no duplicar fuente de verdad.
- **Hora en UTC, zona en presentación.** `starts_at`/`ends_at` en `timestamptz` (UTC). `timezone` guarda la zona IANA con la que se creó, para reconstruir la hora local y para Google (sección 6).
- **Sin recurrencia en v1** (sección 11).

### RLS (PROPOSED)

RLS activada; `anon` sin acceso. Los tokens y `calendar_connections` solo los toca el servidor.

- **`events` SELECT:** con lead: Admin y Viewer todos; Seller solo si el lead es suyo (`EXISTS` sobre `public.leads`, que aplica su RLS). **Sin lead (D2):** `created_by = auth.uid()`, o el usuario está en `event_attendees`, o es Admin; nadie más (ni Viewer). **Dev nunca** (no lee `leads` y no tiene política).
- **`events` INSERT/UPDATE/DELETE:** con lead: Admin; Seller si el lead es suyo. Sin lead: Admin, o el creador si es Seller (los asistentes no editan). Viewer y Dev nunca.
- **`event_attendees`:** hereda del evento; un trigger comprueba que `user_id` sea Admin o Seller y, si el evento tiene lead, que tenga acceso a ese lead (nunca Viewer ni Dev).
- **`calendar_connections` y `event_google_links`:** sin acceso `authenticated` por PostgREST; solo `service_role` desde rutas API. La API devuelve al propio usuario `google_email`, estado y fecha de última sincronización; nunca el token.
- **Fechas de entrega:** la visibilidad es la de `issues`/`projects` (miembros y roles de la spec de Proyectos/Issues).
- Las escrituras desde la app pasan por rutas API que validan rol y además RLS (defensa en profundidad).

## 6. Zona horaria y fechas

- **Zona por defecto: `Europe/Madrid`.** Se guarda siempre en **UTC** (`timestamptz`); se muestra en `Europe/Madrid` salvo que el usuario elija otra (preferencia posterior, Q6).
- Las fechas de entrega y seguimientos son **día completo** (`date`) y no se desplazan por zona: un `due_date` 2026-12-01 es el 1 de diciembre en cualquier zona.
- Cambios de hora (CET/CEST) los resuelve la librería de fechas con la zona IANA, nunca sumando horas a mano. Un evento «10:00 Madrid» sigue siendo las 10:00 tras el cambio de hora.
- En Google se envía `dateTime` con `timeZone` explícito (IANA), no solo el desplazamiento.

## 7. Vistas y UX

- Ruta **PROPOSED** `/calendario`, entrada «Calendario» en `app-sidebar.tsx`. El Dev, que no ve el CRM, **también** tiene «Calendario» (D5), pero solo con las fechas de entrega de sus proyectos: ni citas con leads ni reuniones internas.
- **Vistas:** mes, semana, día y **agenda** (lista cronológica, la más útil en móvil). Semana empieza en lunes. Botón «Hoy».
- **Elementos y color/icono por origen:** llamada, reunión, otro, entrega de issue, entrega de proyecto, seguimiento de lead. Las fechas de día completo van en la franja superior.
- **Filtros** (en la URL): tipo (llamada/reunión/otro/entregas/seguimientos), usuario (asistente o creador; Admin y Viewer pueden filtrar por cualquiera, el Seller solo ve lo suyo), proyecto y lead.
- **Crear:** pulsar un hueco abre el formulario (lead opcional —sin lead es reunión interna— con buscador solo de leads accesibles, tipo, inicio/fin, lugar o enlace, notas, asistentes). También desde la ficha del lead («Agendar llamada») y desde un proyecto («Agendar reunión del proyecto»).
- **Mover/redimensionar** arrastrando (Admin y Seller con acceso); Viewer sin arrastre; teclado: menú «Editar hora».
- Clic en una entrega abre el issue o proyecto; en un seguimiento, la ficha del lead (si el rol puede leerla).
- Detalle del evento: título, tipo, hora en la zona del usuario y en la del evento si difiere, lugar, enlace (abre en pestaña nueva con `rel="noopener noreferrer"`), notas, asistentes por nombre visible, estado de sincronización con Google.
- Conflictos de agenda: aviso (no bloqueo) si un asistente ya tiene un evento solapado.
- i18n ES/EN y fechas con `Intl` en la zona elegida.

## 8. Sincronización con Google Calendar

### Fases

| Fase | Dirección | Alcance |
| --- | --- | --- |
| **G1 (primero)** | **GDW → Google**, unidireccional | Los eventos de GDW donde el usuario es asistente (o creador) se crean/actualizan/borran en un calendario secundario «GDW» de su cuenta de Google. Lo que se cambie en Google **no** vuelve. |
| **G2 (después)** | **Dos sentidos** | Los cambios de hora, título y borrado hechos en Google sobre eventos de GDW se reflejan en GDW; los eventos creados en Google **no** se importan salvo decisión posterior (Q11). |

### OAuth por usuario

- Cada usuario conecta **su propia** cuenta (flujo OAuth 2.0 con consentimiento y PKCE desde el servidor). Nadie conecta en nombre de otro; ni siquiera un Admin.
- **Alcances mínimos:** G1 usa solo `https://www.googleapis.com/auth/calendar.app.created` (permite crear y gestionar calendarios creados por la app y sus eventos, sin leer el resto del calendario personal), más `openid email` solo para guardar `google_email`. **G2** necesitaría leer cambios sobre esos mismos eventos, que ese alcance ya cubre; si hiciera falta ver otros calendarios (p. ej. disponibilidad libre/ocupado), se pediría un alcance más amplio y se revisa antes. **Decisión D3:** nunca se escribe en el calendario principal; solo en el calendario «GDW» (`calendar.app.created`). No se pide `calendar` completo.
- `access_type=offline` para obtener refresh token; `prompt=consent` solo la primera vez.
- La app de Google Cloud (pantalla de consentimiento, verificación si procede) es un requisito externo a tratar antes de G1 (Q13).

### Almacenamiento de tokens

- Solo el **refresh token** se guarda, **cifrado en servidor** (AES-256-GCM, clave en variable de entorno del servidor, nunca en el cliente ni en la base en claro), con `key_version` para rotar la clave. El access token vive en memoria y se renueva al vuelo.
- La tabla `calendar_connections` no es legible por `authenticated`; ninguna ruta devuelve tokens. Los tokens no se escriben en logs ni en `audit_log`.
- La clave de cifrado se gestiona como el resto de secretos del servidor (Vercel env); su rotación y custodia las decide Ociel (Q14).

### Revocación y desconexión

- Botón «Desconectar Google» en Ajustes (por usuario): el servidor llama al endpoint de revocación de Google, borra el token cifrado y marca `revoked_at`; `event_google_links` se conserva o se limpia según Q15 (los eventos ya creados en Google no se borran sin consentimiento, o sí, a elección).
- Si Google devuelve `invalid_grant` (token revocado desde la cuenta de Google), la conexión pasa a `revoked_at` con `last_error` y la UI pide reconectar; no se reintenta indefinidamente.
- Si el usuario pierde acceso (rol cambiado, cuenta borrada, Seller que deja de ser responsable del lead), el servidor deja de empujar esos eventos y, en G1, borra de su calendario los de leads que ya no puede ver (Q16).
- Un Admin puede desconectar a un usuario (por ejemplo al dar de baja), nunca leer el token.

### Reglas de sincronización y conflictos

- **Fuente de verdad: GDW.** En G1, el cambio local gana siempre; un cambio hecho en Google se sobrescribe en el siguiente push (se avisa en la ayuda).
- **Identidad:** `event_google_links` mapea `event_id` ↔ `google_event_id`; `last_pushed_hash` evita empujes redundantes; los eventos se crean con una propiedad extendida privada `gdw_event_id` para reconciliar tras fallos.
- **Idempotencia y reintento:** el empuje es asíncrono (cola/trabajo; mecanismo a elegir, p. ej. Vercel Cron como en otras specs) con reintento exponencial y tope; un fallo de Google **no** bloquea ni revierte el guardado en GDW (mismo criterio fail-open que la auditoría y el envío de correo).
- **G2, conflictos:** se compara `updated_at` de GDW con `updated` y `etag` de Google. Gana el más reciente por campo de hora/título; si ambos cambiaron desde la última sincronización, **gana GDW** y se registra el conflicto. Borrado en Google ⇒ en GDW el evento se marca «cancelado en Google» y no se borra (Q17). Un Seller no puede mover en Google un evento de un lead que ya no es suyo.
- **Datos que salen de GDW (D4):** solo el **nombre del lead**, el **título**, la **hora** y el **enlace de la reunión**. **Nunca** datos de contacto del lead (email, teléfono, gestor), ni notas, ni lugar, ni análisis de IA. En un evento sin lead no sale nombre de lead. El conjunto es fijo: no hay preferencia de usuario para ampliarlo. Los asistentes **no** se invitan por correo desde Google en v1 (sin `sendUpdates`), para no enviar correos a leads ni a compañeros sin querer.
- Límite de tasa de la API de Google respetado (backoff en 403/429).

## 9. Eventos de auditoría

Formato `entidad.verbo` (el CHECK de formato de `audit_log` ya lo admite). Escritura solo servidor con `logAudit`. Los eventos de `events` con lead llevan `lead_id`, así que el Seller los ve con la misma regla que el resto; los eventos **sin lead** no llevan `lead_id` y los ve en auditoría solo el Admin (el creador y los asistentes no, hasta decidir lo contrario); **no se guardan** títulos, notas, ubicaciones ni enlaces en el diff: solo nombres de campo, ids y contadores.

| Acción | Origen | Diff / `meta` |
| --- | --- | --- |
| `event.created` | `POST /api/events` | `meta`: `type`, `projectId`, nº de asistentes |
| `event.updated` | `PATCH /api/events/:id` | campos por nombre; `starts_at`/`ends_at`/`type` before→after |
| `event.deleted` | `DELETE /api/events/:id` | `meta.type` |
| `event.attendees_changed` | `PUT /api/events/:id/attendees` | `meta`: `added`, `removed` (ids) |
| `calendar.google_connected` | callback OAuth | `meta`: `direction`; nunca tokens ni correo |
| `calendar.google_disconnected` | `DELETE /api/calendar/google` o desconexión por Admin | `meta`: `reason` (`user`, `admin`, `revoked`) |
| `calendar.google_sync_failed` | worker de sincronización | `meta`: código de error, sin cuerpo |
| `calendar.sync_direction_changed` | `PATCH /api/calendar/google` | `direction` before→after (G2) |

`entity` = `event` o `calendar_connection`; `entity_id` = id. Los eventos `calendar.*` **no** llevan `lead_id` y son visibles para el propio usuario y Admin (misma regla que los eventos no-lead de la auditoría). Sin auditoría para visitantes de la demo ni con `AUTH_DISABLED`. Las fechas de entrega se auditan con `issue.*`/`project.*` de la otra spec (`issue.updated` con `due_date` en la lista de campos seguros).

## 10. Rutas de API (boceto, PROPOSED)

Todas exigen sesión (`requireApiSession`). Escritura de eventos: Admin y Seller con acceso al lead; Viewer y Dev reciben 403 `forbidden`. Un helper de acceso al evento reutiliza `canWriteLead` sobre el lead del evento.

| Método y ruta | Descripción |
| --- | --- |
| `GET /api/calendar?from&to&types&user&project&leadId` | Rango de elementos: eventos + entregas + seguimientos, filtrados por rol (el Dev solo recibe entregas de sus proyectos). Paginado por rango, máximo 366 días. |
| `POST /api/events` | Crea `{ leadId?, projectId?, type, title, startsAt, endsAt, allDay?, timezone?, location?, meetingUrl?, notes?, attendees? }`. |
| `GET/PATCH/DELETE /api/events/:id` | Detalle, edición y borrado. |
| `PUT /api/events/:id/attendees` | `{ userIds: [...] }`; valida acceso al lead. |
| `GET /api/events/:id/attendees/assignable` | Asistentes posibles (solo nombre visible). |
| `GET /api/calendar/google` | Estado de la conexión propia (conectado, dirección, última sincronización, error). |
| `GET /api/calendar/google/connect` | Inicia OAuth (redirige a Google con `state` firmado). |
| `GET /api/calendar/google/callback` | Recibe el código, guarda el refresh token cifrado, crea el calendario «GDW». |
| `PATCH /api/calendar/google` | Cambia preferencias (campos que viajan, dirección en G2). |
| `DELETE /api/calendar/google` | Desconecta y revoca. |
| `POST /api/calendar/google/sync` | Fuerza una sincronización (cupo de tasa). |
| `GET /api/calendar/google/connections` | Solo Admin: quién está conectado (sin tokens ni correo de Google). |

Errores con el formato `{ error, code }`. Validación con esquemas de dominio (`src/lib/domain/`). Cupo de tasa con el mecanismo existente (`consumeRateLimit`) en creación, sincronización y OAuth.

## 11. Fuera de alcance en v1

Eventos recurrentes, invitaciones por correo a leads o asistentes, archivos `.ics` (importar/exportar), calendario compartido con el cliente (portal), recordatorios y notificaciones (correo, push, móvil), videollamadas creadas automáticamente (Meet/Zoom), reserva de citas por parte del lead (booking link), disponibilidad libre/ocupado, vistas por equipo con carga de trabajo, Outlook/iCloud u otros proveedores, importar eventos creados en Google, sincronización en dos sentidos (G2 es fase posterior), fechas con hora para issues, zona horaria por usuario, festivos, acceso del Dev a citas, y edición colaborativa en tiempo real.

## 12. Criterios de aceptación (v1 sin Google)

1. Un Seller solo ve y crea eventos de sus leads y las reuniones internas que creó o a las que está invitado; un Admin todos; un Viewer lee los eventos con lead y no escribe (403, RLS rechaza); un Dev no recibe ningún evento ni seguimiento, solo entregas de sus proyectos.
2. `due_date` aparece en issues y proyectos (tras su migración) y en el calendario solo para quien ve ese issue o proyecto.
3. Las horas se guardan en UTC y se muestran en `Europe/Madrid`; un evento a las 10:00 sigue a las 10:00 tras el cambio de hora.
4. Mes, semana, día y agenda funcionan con filtros por tipo, usuario y proyecto.
5. Cada mutación de la sección 9 crea una fila de auditoría con actor correcto y sin texto de títulos o notas.
6. Los asistentes de un evento con lead solo pueden ser usuarios con acceso al lead; un evento sin lead solo lo ven su creador, sus asistentes y los Admins.

Criterios de Google (G1): conectar y desconectar revoca y borra el token; ningún endpoint devuelve tokens; un fallo de Google no impide guardar el evento; no salen datos de contacto del lead.

## 13. Decisiones y preguntas abiertas

### Decisiones de Ociel (30 Nov 2026)

- **D1. `due_date` va en la migración de Proyectos/Issues.** `projects.due_date` e `issues.due_date` son `date` (día completo) en las migraciones P1 y P4 de [`projects-issues.es.md`](./projects-issues.es.md) (D7 de esa spec). El Calendario solo las lee. Antes Q1.
- **D2. Eventos sin lead.** Pueden existir reuniones internas: `events.lead_id` es nulo. RLS: **creador + asistentes + Admins**. Sin proyecto en v1. Antes Q2.
- **D3. Google escribe en un calendario «GDW» separado** (alcance `calendar.app.created`), **nunca en el principal**. Antes Q12.
- **D4. Datos enviados a Google:** nombre del lead, título, hora y enlace de la reunión; **nunca** datos de contacto ni notas (tampoco el lugar). Antes Q18.
- **D5. El Dev tiene vista «Calendario»** solo con las fechas de entrega de sus proyectos; sin citas con leads ni reuniones internas. Antes Q9.

La numeración original se conserva: Q1, Q2, Q3, Q4, Q5, Q6, Q7, Q9, Q10, Q12, Q18 y Q19 están resueltas.

### Decisiones de Ociel (25 Dic 2026)

- **Q3. Estados: sí.** `events.status`: programada (`scheduled`, por defecto), hecha (`done`), cancelada (`canceled`), no se presentó (`no_show`). Los tipos `call`, `meeting`, `other` bastan.
- **Q4. Al marcar hecha se registra en `lead_activities`**, con nota de resultado opcional (`events.outcome_note`). Se implementa en C2.
- **Q5. `next_follow_up` solo se muestra:** día completo, solo lectura; no se crea ningún evento al fijarlo.
- **Q6. `Europe/Madrid` fija en v1;** sin preferencia de zona por usuario.
- **Q7. Asistentes = Admin y Seller del lead;** sin Dev, ni en eventos con lead ni en reuniones internas.
- **Q10. El Seller solo ve sus eventos** (los de sus leads); no ve los de otros Sellers.
- **Q19. Sin invitaciones por correo en v1.**

### Preguntas abiertas

8. **Viewer:** ¿puede conectar Google solo para recibir las citas, o no?
11. **G2:** ¿importar eventos creados en Google (como «busy» o como citas con lead) o nunca?
13. **App de Google Cloud:** ¿quién la crea y mantiene (proyecto, pantalla de consentimiento, verificación)? Dominio y URIs de retorno.
14. **Clave de cifrado:** ¿variable en Vercel y rotación manual, o un servicio de claves? ¿Quién la custodia?
15. **Al desconectar:** ¿se borran del calendario de Google los eventos ya creados, o se dejan?
16. **Pérdida de acceso:** si un Seller deja de ser responsable de un lead, ¿se borra el evento de su Google automáticamente?
17. **Borrado en Google (G2):** ¿cancelar el evento en GDW, marcarlo «cancelado en Google» o ignorarlo?
20. **Retención:** ¿cuánto tiempo se conservan eventos pasados y encaja con la retención de datos personales ya existente (12 meses / 6 años)?
21. **Zonas de eventos con leads fuera de España:** ¿se guarda la zona del lead?
22. **Auditoría de reuniones internas:** ¿deben verlas también su creador y asistentes (hoy solo Admin, porque no hay `lead_id`)?

## 14. Propuesta de PRs pequeñas

Las migraciones las aplica Ociel a mano en producción, como en las demás features. Las PRs C1–C3 son independientes de Google y pueden ir antes.

| PR | Contenido | Depende de | Riesgo |
| --- | --- | --- | --- |
| C0 | **Hecho (30 Nov 2026):** D1–D5 resueltas (Q1, Q2, Q9, Q12, Q18) y `due_date` fijado en la spec de Proyectos/Issues (D7 de esa spec, sin cambios de código). | — | — |
| C1 | **Hecho: fusionado (PR #141, 25 Dic 2026), migración aplicada.** Migración `events` (con `lead_id` nulo, D2) y `event_attendees` con RLS y triggers (asistentes con acceso al lead; reuniones sin lead: creador, asistentes y Admin); dominio `src/lib/domain/event.ts`; tests de RLS (Admin/Seller/Viewer/Dev). `due_date` ya no es una migración aparte: viene en P1/P4 de Proyectos/Issues (D1). | C0 | Medio (RLS) |
| C2 | **Hecho: fusionado (PR #142, 26 Dic 2026).** API de eventos + `GET /api/calendar` (eventos + seguimientos) y auditoría `event.*`; helper de acceso con tests unitarios (Viewer y Dev 403). | C1 | Bajo |
| C3 | **En curso (26 Dic 2026).** UI `/calendario`: mes/semana/día/agenda, filtros, formulario, bloque en la ficha del lead; i18n; zona `Europe/Madrid`. | C2 | Medio (UI de calendario) |
| C4 | Entregas en el calendario: lectura de `issues.due_date`/`projects.due_date` con visibilidad por rol (incluye Dev miembro). | C3 y P1/P4 de Proyectos/Issues (`due_date`, D1) | Bajo |
| C5 | Google G1, parte 1: cifrado de tokens, tabla `calendar_connections`, OAuth connect/callback/disconnect, auditoría `calendar.google_*`. Sin sincronizar aún. | C2 | Alto (OAuth y secretos) |
| C6 | Google G1, parte 2: empuje GDW → Google (calendario «GDW», `event_google_links`, cola con reintento, sin datos de contacto), reglas de fallo y pérdida de acceso. | C5 | Alto |
| C7 | Ajustes: pantalla «Google Calendar» (estado, campos que viajan, desconectar, sincronizar ahora) y vista Admin de conexiones. | C5 | Bajo |
| C8 | E2E (Admin, Seller, Viewer, Dev) y pulido de accesibilidad; actualización del estado en los docs. | C3–C7 | Bajo |
| C9 | **Futuro:** Google G2 (dos sentidos), reglas de conflicto y `calendar.sync_direction_changed`. | C6, decisiones Q11/Q17 | Alto |
