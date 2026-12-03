# Proyectos / Issues — Requisito Futuro

> **Estado:** propuesto, no implementado · requisitos de Ociel; el resto es borrador pendiente de validación · **Actualizado:** 2026-11-30
> **No presentar como comportamiento actual:** no existen las tablas `projects`, `issues`, `issue_comments`, `issue_assignees` ni `issue_labels`, ni las rutas `/proyectos` y `/api/projects`, ni eventos de auditoría de proyecto. Solo documentación: esta spec no trae código ni migraciones.
> Versión en inglés: [`projects-issues.md`](./projects-issues.md).

## 1. Contexto y objetivo

GDW cualifica leads hasta `Cliente`. Cuando hay trabajo que entregar (o que seguir) para un lead, hoy no hay dónde organizarlo. Esta spec añade un tablero de trabajo por proyecto, con **Linear** como modelo de referencia (docs públicas: issues, projects, workflow statuses, sub-issues, comments, priority, labels, assignee, duplicates, attachments). Se adapta, no se copia: la sección 3 lista dónde GDW se aparta a propósito.

Requisitos del dueño (Ociel), sin cambios:

1. Un lead puede tener **muchos proyectos**; un proyecto pertenece a **un único lead** (1:N).
2. Navegación: una carpeta/lista **«Proyectos»** muestra todos los proyectos. Abrir uno abre su tablero, llamado **«Issues»**.
3. Columnas/estados: **Backlog, Todo, In Progress, In Review, Done, Canceled, Duplicate**.
4. Cada issue: título como **H1**; descripción con **emojis y adjuntos**; **sub-issues**; **comentarios debajo, del más reciente al más antiguo**, con **respuestas anidadas** (hilos).
5. Cada issue: **prioridad de 3 niveles**, **uno o varios responsables** y **una etiqueta**; crear etiqueta es **texto libre** por ahora.

### Qué existe hoy

| Pieza | Hecho actual |
| --- | --- |
| Roles | Enum `public.app_role`: `Admin`, `Seller`, `Viewer` (no existe `Dev`, ver D6); `profiles.role`; `profiles` solo tiene `id`, `role`, `created_at` (sin nombre, ver D5); helper `public.current_app_role()`. |
| RLS de leads | Seller solo ve leads con `responsable = auth.uid()`; Viewer lee toda la cartera, solo lectura; Admin todo. |
| RBAC de API | `requireApiSession`, `requireApiRole`, `requireAdmin`, `requireLeadWriter` (`src/lib/api-auth.ts`). Viewer: 403 `forbidden`. |
| Auditoría | `public.audit_log` implementada (ver [`audit-trail.es.md`](./audit-trail.es.md)): append-only, escritura solo servidor con `logAudit`, `action` con formato `entidad.verbo`, columnas `actor_id`, `actor_role`, `entity`, `entity_id`, `lead_id`, `diff`. |
| Storage | El repo no tiene buckets creados. [`client-portal.es.md`](./client-portal.es.md) propone `project-files`; Correo propone adjuntos en Storage. Ninguno existe aún. |
| Tablero | Existe el Kanban de leads (`src/components/kanban/kanban-board.tsx`, arrastre → `PATCH`). Es la referencia de UX para arrastrar columnas. |
| Equipo | `GET /api/team` (solo Admin) lista usuarios con `auth.admin.listUsers()`. Seller y Viewer ven «Tú» u «Otra persona» en auditoría. |

> **Portal de cliente (decidido 30 Nov 2026).** Una sola tabla `projects`, 1:N, es la fuente de verdad. [`client-portal.es.md`](./client-portal.es.md) ya no usa `projects.lead_id` único: el portal referencia un proyecto concreto (`portal_enabled`). Ver D1.

## 2. Glosario

| Término | Significado en GDW |
| --- | --- |
| **Proyecto** | Contenedor de trabajo ligado a exactamente un lead. Un lead tiene 0..N proyectos. |
| **Issue** | Unidad de trabajo dentro de un proyecto: título, descripción, estado, prioridad, responsables, etiqueta. |
| **Sub-issue** | Issue con `parent_issue_id`. Pertenece al mismo proyecto que su padre. |
| **Tablero (Issues)** | Vista Kanban de los issues de un proyecto, una columna por estado. |
| **Estado** | Columna del tablero. Siete valores fijos (sección 6). |
| **Categoría de estado** | Agrupación semántica: abierto, en curso, cerrado (sección 6). |
| **Prioridad** | `high`, `medium`, `low`. Siempre una. |
| **Responsable** | Usuario con acceso al proyecto (Admin, el Seller del lead o un Dev miembro del proyecto) asignado al issue. Un issue admite varios. Los Viewer no son asignables. |
| **Dev** | Rol propuesto (D6): desarrollador que solo ve los proyectos a los que lo añade un Admin. No ve el CRM. |
| **Miembro de proyecto** | Fila de `project_members`: un usuario interno (en la práctica un Dev) con acceso explícito a un proyecto. |
| **Etiqueta** | Texto libre corto, una por issue en v1. |
| **Duplicate** | Estado cerrado con enlace `duplicate_of` al issue original. |
| **Hilo** | Comentario raíz más sus respuestas (`parent_comment_id`). |

## 3. Referencia Linear y diferencias deliberadas

| Tema | Linear | GDW v1 | Motivo |
| --- | --- | --- | --- |
| Jerarquía | Workspace → Team → Project → Issue. Un proyecto puede abarcar varios issues y equipos. | Lead → Proyecto → Issue. No hay equipos. | El eje de GDW es el lead. |
| Estados | Categorías (Backlog, Unstarted, Started, Completed, Canceled); cada equipo define estados propios. `Duplicate` es un estado de la categoría Canceled. | Siete estados **fijos** (Ociel). Mapa a categorías en la sección 6. | Simplicidad; sin configuración por equipo. |
| Prioridad | 5 niveles (No priority, Urgent, High, Medium, Low). | **3 niveles**: Alta, Media, Baja. Sin «sin prioridad»: valor por defecto Media. | Requisito. |
| Responsable | **Uno** por issue. | **Varios** (`issue_assignees`). | Requisito. Cambia las vistas «mis issues» y el filtro. |
| Etiquetas | Varias por issue; grupos; definidas por equipo/workspace. | **Una**, texto libre, sin catálogo gestionado (la tabla `labels` solo deduplica y sugiere). | Requisito «texto libre por ahora». |
| Sub-issues | Anidado sin límite fijo práctico; el padre puede cerrarse automáticamente. | Anidado con tope de profundidad 2 (issue → sub-issue) propuesto; sin autocierre. | Evitar árboles profundos en un tablero pequeño. Ver Q6. |
| Comentarios | Hilos con respuestas, reacciones, resolver hilo; descripción y comentarios en Markdown. | Hilos con una sola profundidad de respuesta; orden **descendente**; sin reacciones ni «resolver» en v1. | Requisito de orden; el resto fuera de v1. |
| Duplicados | Marcar duplicado cierra el issue y enlaza al original. | Igual: estado `Duplicate` exige `duplicate_of`. | Mantener la semántica. |
| Adjuntos | Archivos en descripción/comentarios y enlaces (attachments de integraciones). | Archivos en Storage, en descripción y comentarios. Sin integraciones. | Alcance. |
| Ciclos, estimaciones, vistas guardadas, SLAs, plantillas | Existen. | **Fuera de v1** (sección 12). | Alcance. |

## 4. Historias de usuario por rol

Coherentes con el RBAC existente. «Ver» un proyecto = poder ver su lead, **o ser miembro del proyecto** (rol Dev, D6).

**Admin**
- Veo todos los proyectos de todos los leads y creo proyectos en cualquier lead.
- Creo, edito, muevo y borro (archivo) issues, sub-issues y comentarios de cualquiera.
- Asigno issues a quien tiene acceso al proyecto: Admins, el Seller responsable de su lead y los Dev miembros del proyecto (D2, D6). Los Viewer no son asignables.
- Añado y quito miembros (Dev) de un proyecto (D6) y corrijo el nombre visible de cualquier usuario (D5).
- Borro físicamente un proyecto o un comentario de otro usuario (moderación).
- Consulto la auditoría de proyecto en Ajustes → Historial de cambios.

**Seller**
- Veo solo los proyectos de leads que puedo ver (`leads.responsable = auth.uid()`).
- Creo proyectos en mis leads; creo y edito issues, sub-issues y comentarios en ellos.
- Cambio estado y prioridad, arrastro entre columnas, me asigno y asigno solo a usuarios con acceso a ese proyecto (D2). Hoy, con un único `responsable` por lead, eso es yo mismo y los Admins.
- Edito/borro solo mis propios comentarios.
- No veo proyectos de leads ajenos ni sus eventos de auditoría.

**Dev (rol nuevo, D6)**
- No veo el pipeline ni el CRM: ni lista de leads, ni fichas, ni Correo, ni estadísticas. Entro directamente en «Proyectos».
- Veo solo los proyectos a los que un Admin me ha añadido como miembro, con la mínima información del lead: su nombre/empresa en la cabecera del proyecto, sin datos de contacto.
- En esos proyectos creo y edito issues y sub-issues, cambio estado, comento y respondo, subo adjuntos y puedo ser responsable.
- Edito/borro solo mis propios comentarios. No creo proyectos (Q19), no gestiono miembros y no veo la auditoría global.

**Viewer**
- Veo todos los proyectos e issues (como ve toda la cartera), solo lectura.
- No puedo crear, editar, arrastrar, comentar ni adjuntar. La UI oculta o desactiva las acciones; la API responde 403 `forbidden` y RLS lo impone igualmente.
- Puedo filtrar y abrir el detalle, y descargar adjuntos (URL firmada).

**Visitante de la demo:** sin acceso de escritura (403 `demo_readonly`), como en el resto de la app.

## 5. Modelo de datos propuesto (PROPOSED)

No hay migración. Boceto para validar; los nombres definitivos se fijan en la PR de migración.

```sql
-- Enumerados
CREATE TYPE public.issue_status AS ENUM
  ('backlog','todo','in_progress','in_review','done','canceled','duplicate');
CREATE TYPE public.issue_priority AS ENUM ('high','medium','low');

CREATE TABLE public.projects (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  lead_id     uuid NOT NULL REFERENCES public.leads(id) ON DELETE RESTRICT, -- 1:N, sin UNIQUE
  name        text NOT NULL CHECK (length(name) BETWEEN 1 AND 120),
  description text,
  due_date    date NULL,                           -- fecha de entrega (día completo); lee el Calendario
  archived    boolean NOT NULL DEFAULT false,
  created_by  uuid NOT NULL REFERENCES auth.users(id),
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON public.projects (lead_id);

CREATE TABLE public.issues (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id      uuid NOT NULL REFERENCES public.projects(id) ON DELETE CASCADE,
  parent_issue_id uuid NULL REFERENCES public.issues(id) ON DELETE CASCADE,
  number          integer NOT NULL,                -- secuencial por proyecto (GDW-12 en UI: ver Q7)
  title           text NOT NULL CHECK (length(title) BETWEEN 1 AND 200),
  description     text,                            -- Markdown + emojis Unicode; adjuntos por referencia
  status          public.issue_status NOT NULL DEFAULT 'backlog',
  priority        public.issue_priority NOT NULL DEFAULT 'medium',
  label           text NULL CHECK (label IS NULL OR length(label) BETWEEN 1 AND 40),
  duplicate_of    uuid NULL REFERENCES public.issues(id) ON DELETE SET NULL,
  position        double precision NOT NULL DEFAULT 0,  -- orden dentro de la columna
  created_by      uuid NOT NULL REFERENCES auth.users(id),
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now(),
  due_date        date NULL,                       -- fecha de entrega (día completo); lee el Calendario
  closed_at       timestamptz NULL,                -- se fija al entrar en done/canceled/duplicate
  UNIQUE (project_id, number),
  CHECK (parent_issue_id IS NULL OR parent_issue_id <> id),
  CHECK (duplicate_of IS NULL OR duplicate_of <> id),
  CHECK ((status = 'duplicate') = (duplicate_of IS NOT NULL))
);
CREATE INDEX ON public.issues (project_id, status, position);
CREATE INDEX ON public.issues (parent_issue_id);

CREATE TABLE public.issue_assignees (
  issue_id    uuid NOT NULL REFERENCES public.issues(id) ON DELETE CASCADE,
  user_id     uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  assigned_by uuid NOT NULL REFERENCES auth.users(id),
  created_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (issue_id, user_id)
);

CREATE TABLE public.issue_labels (          -- "labels": catálogo de sugerencias, texto libre
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name       text NOT NULL,
  created_by uuid NOT NULL REFERENCES auth.users(id),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX ON public.issue_labels (lower(name));

CREATE TABLE public.issue_comments (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  issue_id          uuid NOT NULL REFERENCES public.issues(id) ON DELETE CASCADE,
  parent_comment_id uuid NULL REFERENCES public.issue_comments(id) ON DELETE CASCADE,
  author_id         uuid NOT NULL REFERENCES auth.users(id),
  body              text NOT NULL CHECK (length(body) BETWEEN 1 AND 10000),
  edited_at         timestamptz NULL,
  created_at        timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON public.issue_comments (issue_id, created_at DESC);

CREATE TABLE public.issue_attachments (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  issue_id      uuid NOT NULL REFERENCES public.issues(id) ON DELETE CASCADE,
  comment_id    uuid NULL REFERENCES public.issue_comments(id) ON DELETE CASCADE, -- NULL = en la descripción
  storage_path  text NOT NULL,   -- bucket privado, p. ej. issue-attachments/{project_id}/{issue_id}/{uuid}-{nombre}
  file_name     text NOT NULL,
  mime_type     text NOT NULL,
  size_bytes    bigint NOT NULL CHECK (size_bytes > 0 AND size_bytes <= 52428800),
  uploaded_by   uuid NOT NULL REFERENCES auth.users(id),
  created_at    timestamptz NOT NULL DEFAULT now()
);
```

Notas:

- **`labels` vs. texto libre.** El campo `issues.label` guarda el texto. `issue_labels` es solo un catálogo para autocompletar y evitar «Bug»/«bug»/«BUG». Si Ociel prefiere no tener catálogo, se elimina la tabla (Q5). Cuando haya varias etiquetas por issue, `issues.label` se sustituye por una tabla puente.
- **Sub-issues.** `parent_issue_id` solo puede apuntar a un issue del **mismo `project_id`** (trigger) y, en v1, a un issue que no sea ya sub-issue (profundidad 2).
- **Hilos.** `parent_comment_id` solo puede apuntar a un comentario raíz del mismo `issue_id` (trigger): respuestas a respuestas se aplanan al raíz.
- **Orden de comentarios.** La API devuelve raíces por `created_at DESC`. Las respuestas dentro de un hilo van **ascendentes** (cronológico) para leerse como conversación; esto es una decisión de diseño a confirmar (Q8).
- **Adjuntos.** Bucket privado `issue-attachments`, tope 50 MB por fichero (coherente con portal y Correo), URL firmada de vida corta, nunca URL pública. Los emojis son Unicode en `description`/`body` (sin tabla). Las imágenes insertadas en la descripción se referencian por `issue_attachments.id`.
- **`number`.** Secuencial por proyecto, asignado en servidor dentro de una transacción.
- **`updated_at`** con trigger; `closed_at` lo fija la API al cambiar a estado cerrado y lo limpia al reabrir.

**`project_members` y rol `Dev` (D6).** Este nombre de tabla es nuevo y distinto de las cuentas de cliente del portal (renombradas a `portal_members` en [`client-portal.es.md`](./client-portal.es.md)).

```sql
-- PROPOSED — boceto. Requiere ampliar el enum app_role (ADD VALUE 'Dev') y los CHECK
-- que listan roles (p. ej. audit_log.actor_role); migración aplicada a mano por Ociel.
CREATE TABLE public.project_members (
  project_id uuid NOT NULL REFERENCES public.projects(id) ON DELETE CASCADE,
  user_id    uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  added_by   uuid NOT NULL REFERENCES public.profiles(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (project_id, user_id)
);

ALTER TABLE public.profiles ADD COLUMN display_name text NULL
  CHECK (display_name IS NULL OR length(display_name) BETWEEN 1 AND 80); -- D5
```

### RLS (PROPOSED)

Todas las tablas con RLS activada; `anon` sin acceso.

- **`projects` SELECT:** Admin y Viewer todos; Seller solo si `EXISTS` sobre `public.leads` con ese `lead_id` (la RLS de `leads` ya aplica `responsable = auth.uid()`), igual que el patrón de `audit_log`; **Dev solo si es miembro** (`EXISTS` en `project_members` con `user_id = auth.uid()`). El Dev no lee `public.leads`: el nombre del lead para la cabecera lo sirve el servidor con solo ese campo (D6).
- **`projects` INSERT/UPDATE:** Admin, y Seller con acceso al lead. Viewer nunca; Dev nunca (Q19). DELETE solo Admin; la app archiva (`archived`).
- **`issues`, `issue_assignees`, `issue_labels` (lectura/escritura), `issue_comments`, `issue_attachments`:** heredan por `EXISTS` sobre `projects` visible, lo que incluye a los Dev miembros. Escritura: Admin, Seller con acceso al proyecto y Dev miembro. Viewer solo SELECT.
- **`issue_comments` UPDATE/DELETE:** autor (Seller o Dev) o Admin.
- **`issue_assignees`:** un trigger comprueba que `user_id` sea Admin, Seller **con acceso al proyecto** (misma regla que `canWriteLead`: `leads.responsable = user_id`) o Dev miembro del proyecto. Rechaza Viewer, Sellers sin acceso y Dev que no son miembros, y lo hace la base de datos, no solo la UI (D2).
- **`project_members`:** SELECT para Admin y para el propio usuario (sus filas); INSERT/DELETE solo Admin (Q20: ¿también el Seller del lead?). Trigger: `user_id` debe tener rol `Dev` (o `Seller`, Q20). Quitar a un Dev borra también sus filas de `issue_assignees` en ese proyecto.
- **Storage:** bucket privado; políticas de `storage.objects` análogas (lectura por `EXISTS` sobre `issue_attachments` visible; subida solo por servidor con service role o política equivalente). Sin acceso `anon`.
- **Escrituras desde la app** pasan por rutas API que validan rol (`requireLeadWriter`-style) y además RLS; defensa en profundidad.
- Si un lead se reasigna y el Seller pierde acceso, pierde también sus proyectos (consecuencia directa de heredar RLS).
- **Lead archivado:** los proyectos siguen visibles pero de solo lectura (Q9).

## 6. Semántica de estados

| Estado | Etiqueta ES | Categoría (Linear) | ¿Cerrado? |
| --- | --- | --- | --- |
| `backlog` | Backlog | Backlog | No |
| `todo` | Todo | Unstarted | No |
| `in_progress` | In Progress | Started | No |
| `in_review` | In Review | Started | No |
| `done` | Done | Completed | **Sí** |
| `canceled` | Canceled | Canceled | **Sí** |
| `duplicate` | Duplicate | Canceled | **Sí** |

Reglas:

- **Cerrados** son `done`, `canceled` y `duplicate`: fijan `closed_at`, salen de los contadores «abiertos» y se pueden ocultar con el filtro «Ocultar cerrados».
- **`duplicate` exige `duplicate_of`.** Al arrastrar a esa columna se abre un selector de issue original (buscador dentro del mismo proyecto, y entre proyectos del mismo lead si Ociel lo aprueba, Q10). No se puede apuntar a sí mismo ni a otro duplicado (se resuelve a la raíz).
- Salir de `duplicate` limpia `duplicate_of`.
- **Transiciones libres** entre los siete estados (como el Kanban de leads); sin máquina de estados estricta. Reabrir (de cerrado a abierto) limpia `closed_at`.
- **Sub-issues:** el estado del padre no se deriva de sus hijos en v1; el detalle muestra «2/5 hechas» como indicador. Cerrar un padre con hijos abiertos pide confirmación (sin autocierre).
- Al crear un issue, estado por defecto `backlog` (o la columna desde donde se pulsa «+»).

## 7. UX del tablero

**Navegación**

- Rol Dev: tras el login aterriza en `/proyectos` (no en el Dashboard), y el sidebar solo muestra «Proyectos» y Ajustes (su nombre visible). `src/proxy.ts` y `requireApiRole` devuelven 403 en rutas del CRM, como pasa con otros roles sin acceso.
- Entrada **«Proyectos»** en `app-sidebar.tsx` → `/proyectos`: lista de todos los proyectos (nombre, lead, nº de issues abiertos, última actividad), con búsqueda y filtro por lead. Botón «Nuevo proyecto» (elige lead; en la ficha del lead hay además un bloque «Proyectos» con acceso directo y «Nuevo proyecto» ya ligado a ese lead).
- Abrir un proyecto → `/proyectos/[id]` muestra el tablero **«Issues»**.

**Tablero**

- Siete columnas en el orden de la sección 6, con contador. `Canceled` y `Duplicate` pueden aparecer plegadas por defecto (decisión de UX a confirmar).
- Tarjeta: número, título, chip de prioridad, avatares de responsables (apilados, máx. 3 + «+N»), etiqueta, indicador de sub-issues y de comentarios.
- **Arrastrar entre columnas** y reordenar dentro de la misma (`position`); actualización optimista con reversión si la API falla (como `patchStatus` del Kanban de leads). Soltar en `Duplicate` abre el selector de original.
- **Filtros** (combinables, en la URL como query params): prioridad (multi), responsable (multi, incluye «Yo» y «Sin asignar»), etiqueta (texto/autocompletar), ocultar cerrados. Con responsables múltiples, filtrar por una persona muestra el issue si ella es **una de** las asignadas.
- Viewer: arrastre y «+» desactivados.
- Crear rápido: «+» en la cabecera de columna (solo título; el resto después).
- Accesibilidad: movimiento por teclado alternativo (menú «Mover a…» en la tarjeta); i18n ES/EN.

## 8. UX del detalle del issue

- Se abre como panel lateral/modal con URL propia (`/proyectos/[id]/issues/[n]`).
- **Título como H1** (un solo `<h1>` por vista), editable en línea para quien puede escribir.
- **Descripción:** editor Markdown con **emojis** (selector y Unicode directo) y **adjuntos** por arrastrar/pegar; imágenes en línea, otros ficheros como lista descargable. Tope 50 MB por fichero.
- Propiedades en barra lateral: estado, prioridad (alta/media/baja), responsables (multi-selector), etiqueta (texto libre con sugerencias), **fecha de entrega** (opcional, selector de fecha), proyecto/lead (enlace a la ficha), fechas, `duplicate_of` cuando aplica.
- **Sub-issues:** lista bajo la descripción con estado, responsables y «+ Añadir sub-issue»; cada una se abre con su propio detalle y muestra a su padre en la cabecera.
- **Comentarios debajo del issue, más recientes primero.** Caja de nuevo comentario arriba de la lista; cada comentario tiene «Responder» y las respuestas aparecen sangradas bajo su raíz. Editar/borrar propio; Admin modera. Los borrados dejan «Comentario eliminado» si tiene respuestas.
- **Historial** del issue (cambios de estado, prioridad, responsables) desde `audit_log`, como la sección «Historial» del lead.

## 9. Eventos de auditoría

Formato `entidad.verbo` (ya admitido por el CHECK de formato de `audit_log`; **no requiere cambiar la restricción**, sí una migración si se quiere un `entity` nuevo con índices). Escritura solo servidor con `logAudit`. `lead_id` se rellena siempre (el proyecto cuelga de un lead), de modo que el Seller ve estos eventos con la misma regla que el resto. Los textos de descripción y comentarios **no** se guardan en el diff (solo nombres de campo, ids y contadores), como en el resto de la auditoría.

| Acción | Origen | Diff / `meta` |
| --- | --- | --- |
| `project.created` | `POST /api/projects` | campos; `meta.leadId` |
| `project.updated` | `PATCH /api/projects/:id` | nombre/descr. solo por nombre de campo |
| `project.archived` | `DELETE /api/projects/:id` | `["archived"]` |
| `project.member_added` | `PUT /api/projects/:id/members/:userId` | `meta`: `userId` (nunca correo) |
| `team.user_invited` | `POST /api/team/invite` (opcional, D7c) | `meta`: id y rol; sin correo |
| `project.member_removed` | `DELETE /api/projects/:id/members/:userId` | `meta`: `userId`, nº de asignaciones retiradas |
| `profile.display_name_changed` | `PATCH /api/profile` (D5) | solo `["display_name"]`, sin valores |
| `issue.created` | `POST /api/projects/:id/issues` | `meta`: `number`, `parentIssueId` |
| `issue.updated` | `PATCH /api/issues/:id` | título/descr. por nombre; `label` y `priority` before→after |
| `issue.status_changed` | idem y `POST /api/issues/:id/move` | estado before→after; `meta.duplicateOf` |
| `issue.priority_changed` | idem | prioridad before→after |
| `issue.assignees_changed` | `PUT /api/issues/:id/assignees` | `meta`: `added`, `removed` (ids) |
| `issue.archived` | `DELETE /api/issues/:id` | `["archived"]` (v1 propone borrado lógico; ver Q11) |
| `comment.created` | `POST /api/issues/:id/comments` | `meta`: `commentId`, `parentCommentId`, nº de adjuntos |
| `comment.edited` | `PATCH /api/comments/:id` | solo `["body"]` |
| `comment.deleted` | `DELETE /api/comments/:id` | `meta.commentId`; si borra un Admin ajeno, se ve en `actor_role` |
| `attachment.added` | `POST /api/issues/:id/attachments` | `meta`: `attachmentId`, tamaño, tipo (nunca el nombre completo si Ociel lo considera sensible) |
| `attachment.removed` | `DELETE /api/attachments/:id` | `meta.attachmentId` |

Una fila por mutación; si un PATCH mezcla campos, prevalece la prioridad estado > responsables > prioridad > resto (como en leads). `entity` = `project`, `issue`, `comment`, `attachment`; `entity_id` = id correspondiente. Sin auditoría para visitantes de la demo ni con `AUTH_DISABLED`.

## 10. Rutas de API (boceto, PROPOSED)

Todas exigen sesión (`requireApiSession`). Escritura: Admin, Seller con acceso y Dev miembro, más RLS; Viewer 403 `forbidden`. El Dev recibe 403 en cualquier ruta de leads. Hará falta un helper tipo `requireProjectWriter` (el `requireLeadWriter` actual no cubre al Dev).

| Método y ruta | Descripción |
| --- | --- |
| `GET/PUT/DELETE /api/projects/:id/members` | Lista y gestión de miembros (alta/baja solo Admin; lectura para miembros). |
| `PATCH /api/profile` | El usuario edita su `display_name` (D5); el Admin puede corregir el de otro vía `PATCH /api/team`. |
| `GET /api/projects` | Lista (filtros `leadId`, `q`, `archived`; paginada). |
| `POST /api/projects` | Crea `{ leadId, name, description? }`. |
| `GET/PATCH/DELETE /api/projects/:id` | Detalle, edición, archivo. |
| `GET /api/projects/:id/issues` | Issues del tablero (filtros `priority`, `assignee`, `label`, `status`, `includeClosed`). |
| `POST /api/projects/:id/issues` | Crea `{ title, description?, status?, priority?, label?, assignees?, parentIssueId? }`. |
| `GET/PATCH/DELETE /api/issues/:id` | Detalle (con sub-issues y adjuntos), edición, archivo. |
| `POST /api/issues/:id/move` | `{ status, position, duplicateOf? }` para arrastrar. |
| `PUT /api/issues/:id/assignees` | `{ userIds: [...] }` reemplaza el conjunto. |
| `GET /api/issues/:id/comments` | Hilos, raíces `DESC`. |
| `POST /api/issues/:id/comments` | `{ body, parentCommentId? }`. |
| `PATCH/DELETE /api/comments/:id` | Editar/borrar propio (Admin cualquiera). |
| `POST /api/issues/:id/attachments` | Prepara subida (URL firmada de subida) y registra metadatos. |
| `GET /api/attachments/:id/url` | URL firmada de descarga de vida corta. |
| `GET /api/issues/labels` | Sugerencias de etiqueta (autocompletar). |
| `GET /api/projects/:id/assignable` | Usuarios asignables: Admins, el Seller responsable del lead y los Dev miembros del proyecto (D2, D6). Sin exponer correos a Seller/Viewer; nombre visible o «Tú»/«Otra persona» según la política de auditoría (D4). |

Errores con el formato `{ error, code }` existente. Validación con los esquemas de dominio de `src/lib/domain/` (convención del repo).

## 11. Criterios de aceptación (v1)

1. Un lead admite varios proyectos; un proyecto no puede cambiar de lead (o solo Admin, Q12) ni tener dos.
2. «Proyectos» lista todo lo que el rol puede ver; un Seller no ve proyectos de leads ajenos ni por API ni por RLS directa.
3. Un Viewer no escribe nada (API 403, RLS rechaza); sí lee y descarga adjuntos.
4. El tablero muestra los siete estados y el arrastre persiste estado y orden; soltar en `Duplicate` sin original no se completa.
5. El detalle muestra el título en un `<h1>`, descripción con emojis y adjuntos, sub-issues y comentarios en orden descendente con respuestas anidadas.
6. Cada issue tiene siempre una prioridad (alta/media/baja), 0..N responsables y 0..1 etiqueta de texto libre.
7. Cada mutación de la sección 9 crea una fila en `audit_log` con actor correcto, sin contenido de texto.
8. Los adjuntos solo se sirven por URL firmada y respetan el tope de 50 MB.

## 12. Fuera de alcance en v1

Ciclos/sprints y hitos, estimaciones y puntos, notificaciones (correo, in-app, menciones `@`), suscripciones/seguimiento de issues, reacciones y «resolver hilo» en comentarios, vistas guardadas y filtros guardados, estados/flujos configurables, etiquetas múltiples y grupos de etiquetas, plantillas de issue, relaciones entre issues además de padre/duplicado (bloquea/relacionado), SLAs y fechas de entrega con hora (la fecha de entrega de día completo **sí** entra en v1, D7), importación/exportación (CSV, Linear), integraciones (GitHub, Slack), búsqueda de texto completo global, edición colaborativa en tiempo real, automatizaciones (autocierre, autoarchivo), acceso de clientes (eso es el portal), vista Lista/Timeline (solo tablero).

## 13. Decisiones y preguntas abiertas

### Decisiones de Ociel (30 Nov 2026)

**D1. Una sola tabla `projects`, 1:N (antes Q1).** El modelo nuevo gana: un lead/cliente puede tener muchos proyectos, es lo normal. No hay `UNIQUE (lead_id)`. El portal de cliente referencia un proyecto concreto en vez de «el proyecto del lead»: [`client-portal.es.md`](./client-portal.es.md) queda actualizado (`projects.portal_enabled`, `public_ref` solo para proyectos con portal).

**D2. Responsables: solo quien ya ve el proyecto (antes Q4).** Un responsable de issue tiene que poder ver el proyecto, es decir, ver su lead. Un Seller solo puede asignar issues de un proyecto a usuarios con acceso a ese proyecto. Los Viewer no son asignables (solo lectura). Si un lead llegara a tener varios Sellers, la misma regla vale.

Cómo funciona hoy la visibilidad de leads (verificado en el código y las migraciones `20260922000000_roles_rls.sql` y `20261002180000_least_privilege_signup_and_lead_rls.sql`, `src/lib/leads/lead-access.ts`, `src/lib/leads/enforce-lead-write.ts`):

- Cada lead tiene **un único** `leads.responsable` (`uuid` nulo, FK a `auth.users`). No existe una tabla de miembros ni varios responsables por lead.
- **Admin:** lee y escribe todos los leads, incluida la cola sin responsable (`responsable IS NULL`).
- **Seller:** lee y escribe solo leads con `responsable = auth.uid()`. No ve la cola sin responsable.
- **Viewer:** lee toda la cartera (también la cola sin responsable); no escribe.
- **Reasignación:** un Admin puede dejar el lead sin responsable o pasarlo a otra persona. Un Seller solo puede dejarlo asignado a sí mismo: no lo devuelve a la cola ni lo cede (`assignmentAllowed`, `enforce-lead-write.ts`).
- Las tablas hijas (`lead_activities`, `audit_log` con `lead_id`) heredan esa visibilidad por `EXISTS` sobre `leads`.

*Actualizado por D6:* el conjunto asignable es todos los Admin, el Seller `responsable` del lead y los Dev miembros del proyecto (Viewer sigue sin ser asignable). Consecuencia **hoy** sin Dev: todos los Admin, más el Seller que es `responsable` del lead. Si el lead no tiene responsable: solo Admins. Un Seller no puede asignar a otro Seller (no ve el lead) ni a un Viewer. Si cambia el `responsable` del lead, las asignaciones de issues de quien pierde acceso quedan huérfanas; el comportamiento (quitarlas automáticamente y auditarlo con `issue.assignees_changed`) se fija en la PR de P1/P4. La regla se impone en base de datos (trigger en `issue_assignees`) y en la API, no solo en la UI.

**D3. Un solo proyecto con portal por lead en v1 (decisión del dueño).** El índice único parcial `projects_one_portal_per_lead` (`lead_id` donde `portal_enabled`) queda aprobado por Ociel por ahora. Un lead puede tener muchos proyectos, pero solo uno con portal. Ver [`client-portal.es.md`](./client-portal.es.md).

**D4. Nombres visibles solo con nombre, nunca correo (antes Q17).** Los responsables y los autores de comentarios se muestran por **nombre visible**, nunca por correo, y solo a usuarios que ya tienen acceso a ese proyecto (Admins, el Seller del lead y los Dev miembros; el Viewer, de solo lectura, ve los nombres en los issues de los proyectos que puede leer). El nombre sale de `profiles.display_name` (D5); si está vacío se muestra «Usuario sin nombre», nunca el correo. No cambia el enmascarado «Tú»/«Otra persona» que ya existe en otros sitios (lista de leads, ficha del lead, auditoría).
- *Motivo:* el correo identifica a una persona fuera del CRM y no hace falta para trabajar un issue; el nombre sí. Limitar los nombres a quien ya ve el proyecto evita convertir issues en un directorio del equipo.
- *Cómo se sirven:* solo desde el servidor, con campos mínimos (`id`, nombre visible; sin correo, rol ni otros datos) y filtrados por la misma RLS del proyecto; el cliente nunca consulta `profiles` ni `auth.users`. No hay endpoint de listado de equipo para Seller ni Viewer: lo único que ven es `GET /api/projects/:id/assignable`, acotado al proyecto. `GET /api/team` sigue siendo solo Admin. Los nombres de los autores de comentarios se resuelven en la misma respuesta del hilo.
- *Requisito:* hoy `profiles` no tiene nombre (solo `id`, `role`, `created_at`); hace falta un campo de nombre visible, ver Q18.

**D5. Nombre visible: `profiles.display_name` (antes Q18).** Columna nueva. Cada usuario edita su nombre en Ajustes y el Admin puede corregirlo. Si está vacío se muestra «Usuario sin nombre», nunca el correo. Es el origen de los nombres de D4.

**D6. Rol nuevo `Dev` (desarrollador).** Ociel pensó al principio que Seller era el desarrollador; no lo es, hace falta un rol aparte. Definición propuesta:
- Un Dev **no ve** el pipeline ni el CRM: ni lista de leads, ni fichas, ni Correo, ni estadísticas.
- Solo accede a los proyectos a los que lo añade explícitamente un Admin como miembro (`project_members`).
- Dentro de esos proyectos crea y edita issues y sub-issues, cambia estado, comenta y responde, sube adjuntos y puede ser responsable.
- Del lead solo ve lo mínimo: nombre del lead/cliente en la cabecera del proyecto, sin datos de contacto (lo sirve el servidor con ese único campo).
- Aterriza en «Proyectos» tras el login.
- **Migración:** exige ampliar el enum `app_role` (`ADD VALUE 'Dev'`) y los CHECK que listan roles (por ejemplo `audit_log.actor_role`, hoy `Admin/Seller/Viewer`), además de `AppRole` en `src/lib/auth.ts`, `isAppRole` y el trigger de alta de usuarios (que hoy crea `Seller`). Ociel la aplica a mano en producción.
- Los eventos de auditoría de proyecto llevan `lead_id`; un Dev no lee `leads`, así que **no los ve** por la regla actual (Q22).

**D7. Roles y permisos se gestionan en la app, solo Admin, nunca editando Supabase.**

Qué hace hoy la sección Equipo (verificado en `src/app/api/team/route.ts` y `src/components/settings/settings-team.tsx`):
- Ajustes → Equipo solo se muestra a un Admin. `GET /api/team` (solo Admin, `requireAdmin`) lista las cuentas de Auth con su rol (`null` si aún no tienen perfil) usando service role.
- `PATCH /api/team` `{ id, role }` cambia el rol con un `<select>` por usuario. Hoy `ROLES = ["Admin","Seller","Viewer"]` y la validación usa `isAppRole`. Un Admin no puede quitarse a sí mismo el rol de Admin. Cupo de 20 cambios por minuto por Admin e IP; body máximo 2 KB.
- Audita `team.role_changed` (`entity = profile`, diff `role` antes→después). No existe en la app crear ni invitar usuarios: las cuentas se dan de alta en el Dashboard de Supabase (Authentication → Users) y no hay `inviteUserByEmail` ni `createUser` en el código.

Lo que se documenta aquí:
- **(a) Rol `Dev` en el selector existente.** `Dev` se añade a `ROLES`, a `AppRole`/`isAppRole` y al mensaje de validación de `PATCH /api/team`; sin pantalla nueva. Sigue siendo solo Admin, con el mismo cupo y la misma auditoría `team.role_changed`. Cambiar a alguien **desde** `Dev` a otro rol retira sus filas de `project_members` y de `issue_assignees` (y lo audita).
- **(b) Miembros de proyecto, solo Admin, en la app.** Desde la página del proyecto (pestaña «Miembros»: añadir y quitar Devs, con buscador por nombre visible) y, opcionalmente, desde Ajustes → Equipo (por usuario: «Proyectos» donde es miembro). Llama a `PUT/DELETE /api/projects/:id/members/:userId` (`requireAdmin`; el cambio no se puede hacer por PostgREST). Audita `project.member_added` / `project.member_removed`. El Admin ve el correo en esta pantalla solo por ser Admin (como en Equipo); los demás roles ven solo nombres (D4).
- **(c) Opcional y futuro: «Invitar usuario» en Ajustes → Equipo.** Hoy no hay alta pública, y las cuentas nuevas dependen del Dashboard. Propuesta: un Admin escribe un correo y un rol inicial; el servidor (service role, `createSupabaseAdminClient`) llama a `auth.admin.inviteUserByEmail` (o `generateLink` tipo `invite` entregado por Resend, como el portal), crea el perfil con ese rol, y se audita `team.user_invited` (sin el correo en claro: `meta` con id y rol). Solo Admin, con cupo y límite de cuerpo como `PATCH /api/team`. Importante: hoy el trigger `handle_new_user()` crea `Seller` por defecto; una cuenta invitada debería nacer con el rol elegido o sin acceso hasta que el Admin lo asigne. No es parte de v1 de Proyectos/Issues.

**D7. `due_date` en la migración de Proyectos/Issues (decisión de Ociel, 30 Nov 2026, desde la spec de Calendario).** `projects.due_date` e `issues.due_date` son columnas `date` opcionales (día completo, sin hora ni zona) que se crean en las migraciones de P1 y P4. Las lee el Calendario ([`calendar.es.md`](./calendar.es.md)): un usuario ve la entrega solo si ve ese issue o proyecto (el Dev, solo si es miembro). Cambiarlas audita `issue.updated` / `project.updated` con `due_date` en la lista de campos seguros (antes→después). Ambas specs coinciden en esto.

### Preguntas abiertas

La numeración original se conserva: Q1, Q4, Q17 y Q18 están resueltas (D1, D2, D4, D5).


2. **Nombre en la interfaz:** «Proyectos» e «Issues» tal cual, ¿o «Incidencias/Tareas» en español? ¿Se muestra un identificador tipo `GDW-12`?
3. **¿Los issues son solo internos?** ¿Algún día se compartirán con el cliente (portal) o nunca en v1?
5. **Etiqueta:** ¿catálogo de sugerencias (`issue_labels`) o texto completamente libre sin tabla? ¿Obligatoria u opcional? (Se propone opcional, una sola, 40 caracteres.)
6. **Sub-issues:** ¿profundidad 2 o ilimitada? ¿Un sub-issue puede tener estado distinto al padre y cerrarse el padre con hijos abiertos (se propone confirmar)?
7. **Numeración:** ¿`number` por proyecto o global? ¿Prefijo visible?
8. **Orden de las respuestas dentro de un hilo:** los comentarios raíz van descendentes (requisito). ¿Las respuestas, ascendentes (propuesto) o también descendentes?
9. **Lead archivado o en `Descartado`:** ¿sus proyectos quedan solo lectura, visibles u ocultos? ¿Se permite crear proyectos en leads que no son `Cliente`?
10. **Duplicados entre proyectos:** ¿`duplicate_of` solo dentro del proyecto, o entre proyectos del mismo lead?
11. **Borrado:** ¿issues y comentarios se borran de verdad o se archivan? ¿Y el borrado de un proyecto con issues (hoy se propone archivar)? Encaja con la política de retención de datos personales ya existente.
12. **¿Se puede mover un proyecto a otro lead?** ¿Solo Admin?
13. **Columnas Canceled/Duplicate:** ¿visibles siempre o plegadas por defecto?
14. **Cuota y tipos de adjunto:** tope de 50 MB por fichero (como portal y Correo); ¿límite por issue/proyecto, lista de tipos prohibidos, caducidad como en el portal (2 semanas) o conservar sin límite? Depende de la cuota de Storage.
15. **Edición de comentarios:** ¿ventana de tiempo, «editado» visible?
16. **Prioridad por defecto:** ¿Media, o «sin prioridad» como en Linear (no es posible con 3 niveles obligatorios)?
19. **Dev: ¿puede crear proyectos?** Propuesta: no; solo Admin (y Seller en sus leads) los crea, y el Dev entra al ser añadido.
20. **¿Un Seller puede añadir Devs** a los proyectos de sus leads, o solo el Admin (propuesta inicial)? Si pudiera, ¿también a otros Seller?
21. **Dev y portal de cliente:** ¿ve el Dev si el proyecto tiene portal (`portal_enabled`) y lo que publica el cliente? Propuesta: no ve nada del portal, solo issues.
22. **Dev e historial del issue:** ¿ve el historial de cambios de los issues de sus proyectos? Hoy esos eventos exigen poder leer el lead.
23. **Dato mínimo del lead:** confirmar que el nombre del lead es lo único que ve el Dev (¿también el estado del lead?).
24. **Invitar usuario (D7c):** ¿se hace en esta línea de trabajo o aparte? ¿Invitación de Supabase o de Resend? ¿Qué rol por defecto (o ninguno) hasta que el Admin asigne uno? ¿Hay que poder desactivar/eliminar cuentas desde la app?

## 14. Propuesta de PRs pequeñas

| PR | Contenido | Depende de | Riesgo |
| --- | --- | --- | --- |
| P0 | **Hecho (30 Nov 2026):** D1 y D2 resueltas (Q1 y Q4) y [`client-portal.es.md`](./client-portal.es.md) actualizado (solo docs). | — | — |
| P1 | Migración: enums, `projects` (con columnas de portal opcionales, D1), RLS y triggers (incluye la validación de responsables, D2); dominio `src/lib/domain/project.ts`; tests de RLS (Admin/Seller/Viewer). | P0 | Medio (RLS) |
| P1b | **Rol Dev y miembros:** migración que amplía `app_role` y los CHECK de roles, `project_members`, `profiles.display_name` (D5); `AppRole`/`isAppRole`/trigger de alta; helper `requireProjectWriter`; edición del nombre en Ajustes; eventos `project.member_*`; tests de RLS del Dev (no lee `leads`, solo sus proyectos). | P1 | Medio-alto (cambio de enum y RBAC; migración manual) |
| P1c | **Gestión en la app (D7a):** `Dev` en el selector de Ajustes → Equipo y en `PATCH /api/team`; limpieza de miembros y asignaciones al salir de `Dev`; tests de que solo Admin cambia roles (Seller/Viewer/Dev 403). | P1b | Bajo |
| P2 | API de proyectos + auditoría `project.*`; permisos con tests unitarios (Viewer 403). | P1 | Bajo |
| P3 | UI: «Proyectos» en el sidebar, lista, alta y bloque en la ficha del lead; i18n. | P2 | Bajo |
| P3b | **Miembros de proyecto en la UI (D7b):** pestaña «Miembros» en la página del proyecto (y opcional «Proyectos» por usuario en Equipo); `PUT/DELETE /api/projects/:id/members/:userId` solo Admin; `project.member_added/removed`. | P1b, P3 | Bajo |
| P4 | Migración y API de issues (CRUD, `number`, `position`, `closed_at`), auditoría `issue.*`. | P2, P1b | Medio |
| P5 | Tablero «Issues»: columnas, tarjetas, arrastre, filtros y selector de duplicado. | P4 | Medio |
| P6 | Detalle del issue: H1, descripción con emojis, propiedades, responsables múltiples, etiqueta. | P4 | Medio |
| P7 | Sub-issues (`parent_issue_id`, validaciones, lista en el detalle). | P6 | Bajo |
| P8 | Comentarios en hilo (`parent_comment_id`), orden descendente, edición/borrado, auditoría `comment.*`. | P6 | Bajo |
| P9 | Adjuntos: bucket privado, políticas de Storage, subida y URL firmada, `attachment.*`. | P6, P8 | Medio-alto (Storage por primera vez) |
| P10 | E2E (Admin, Seller y Dev), pulido de accesibilidad y actualización de docs de estado. | P5–P9 | Bajo |
| P11 | **Opcional, futuro (D7c):** «Invitar usuario» en Ajustes → Equipo (`inviteUserByEmail` o `generateLink` + Resend, solo Admin), alta de perfil con rol elegido y `team.user_invited`; revisar el rol por defecto de `handle_new_user()`. | P1c | Medio |

Las migraciones las aplica Ociel a mano en producción, como en las demás features.

## 15. Ideas futuras (después de v1)

Ideas del dueño, **no son v1 ni están comprometidas**. Ambas dependen de que Proyectos/Issues v1 esté en producción (al menos P1–P8). Sin código ni diseño cerrado.

### 15.1 Agente de IA dentro de GDW

> **Spec dedicada:** el asistente de IA interno (Beta, solo lectura, RAG con `pgvector`, capa MCP interna y guardarraíles) está especificado en [`ai-assistant.es.md`](./ai-assistant.es.md) (EN: [`ai-assistant.md`](./ai-assistant.md)). Esta sección conserva solo la idea sobre proyectos e issues (triaje, resúmenes, sub-issues); las sugerencias y acciones sobre issues entran en el Post-Beta de esa spec.

- **Objetivo:** un asistente que trabaja sobre proyectos e issues, al estilo de los agentes de Linear: triaje (sugerir prioridad, etiqueta y responsables), resumen de un issue o de un hilo largo, y propuesta de sub-issues.
- **Alcance aproximado:** acciones bajo demanda desde el detalle del issue («Resumir», «Proponer sub-issues», «Sugerir prioridad»). Primero **solo sugerencias** que el usuario acepta; creación automática solo en una fase posterior. Reutiliza el proveedor y modelo de IA ya configurados en Ajustes y el patrón de `lead.ai_analyzed`.
- **Seguridad:**
  - El agente actúa con los permisos del usuario que lo invoca (mismo rol, misma RLS); nunca con service role abierta. Un Viewer no puede lanzar acciones de escritura.
  - Las claves de IA siguen solo en servidor; los prompts y respuestas no se guardan en `audit_log` (solo modelo, éxito y contadores, como hoy).
  - El contenido de issues y comentarios es dato no fiable: riesgo de inyección de prompt; el agente no ejecuta instrucciones que vengan de ese texto, y no envía datos personales del lead más allá de lo necesario.
  - Eventos nuevos tipo `issue.ai_suggested` / `issue.ai_applied`; el actor es el usuario, con `meta.agent = true`.
- **Dependencias de v1:** issues, sub-issues (P7), comentarios (P8), auditoría `issue.*`/`comment.*`, rutas de API de escritura con validación de dominio.
- **Preguntas abiertas:** ¿el agente es un usuario propio («GDW Agent») asignable o solo una acción del usuario? ¿Qué acciones pueden aplicarse sin confirmar? ¿Coste y límite de uso por usuario y por día? ¿Se envía contenido de adjuntos o solo texto? ¿Debe poder leer proyectos de otros leads si el usuario es Admin?

### 15.2 Servidor MCP de GDW

> La capa MCP **interna** de solo lectura (Beta) vive en [`ai-assistant.es.md`](./ai-assistant.es.md) §6.4. Este servidor externo (HTTP, Cursor/Claude) queda diferido hasta que existan tokens personales revocables y reutilizará ese registro de herramientas.

- **Objetivo:** exponer proyectos e issues a agentes de IA externos (por ejemplo Cursor o Claude) mediante el Model Context Protocol.
- **Alcance aproximado:** herramientas de lectura (listar proyectos, leer issue, leer comentarios) y de escritura (crear y actualizar issue, cambiar estado, crear comentario). Versión inicial solo lectura; escritura después. Sin adjuntos binarios al principio.
- **Seguridad:**
  - Autenticación por token personal revocable ligado a un usuario (rol heredado: Admin, Seller o Viewer), con expiración y alcance de lectura o escritura; nada de claves compartidas.
  - Misma RLS y mismas reglas de rol que la API web; un Seller solo ve proyectos de sus leads, un Viewer es solo lectura (403 `forbidden`).
  - Toda llamada de escritura se registra en `audit_log` con las mismas acciones (`issue.created`, `comment.created`…) y `meta.via = "mcp"` y el id del token; las lecturas, al menos por contador.
  - Límite de tasa (el de Upstash ya existente), validación con los esquemas de dominio, y sin exponer correos de usuarios ni datos del lead fuera de lo que ya ve el rol.
  - El contenido devuelto al agente externo puede contener instrucciones maliciosas (inyección); se documenta y se acota al texto del issue.
- **Dependencias de v1:** API de issues y comentarios estable (P4, P8), auditoría, y un modelo de tokens de API (hoy no existe: habría que añadirlo; las rutas de ingesta usan otro mecanismo).
- **Preguntas abiertas:** ¿solo lectura primero? ¿Tokens por usuario o por integración? ¿Servidor remoto (HTTP) o solo local? ¿Se expone también la ficha de leads? ¿Quién puede crear y revocar tokens (¿solo Admin?)? ¿Retención de los registros de lectura?
