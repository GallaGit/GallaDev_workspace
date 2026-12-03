# Asistente de IA interno — Beta (solo lectura) — Requisito Futuro

> **Estado:** propuesto, no implementado · decisiones D1–D5 confirmadas por Ociel; el resto es borrador pendiente de validación · **Actualizado:** 2026-12-03
> **No presentar como comportamiento actual:** no existen las rutas `/api/assistant/*`, la tabla de conocimiento ni la extensión `pgvector` activada, el espacio de rate limit `ai:assistant`, la capa MCP interna ni los eventos de auditoría `assistant.*`. Solo documentación: esta spec no trae código ni migraciones.
> Versión en inglés: [`ai-assistant.md`](./ai-assistant.md). Amplía la idea breve de [`projects-issues.es.md`](./projects-issues.es.md) §15 (que ahora apunta aquí).
> Nota: Proyectos/Issues ([`projects-issues.es.md`](./projects-issues.es.md)) y Calendario ([`calendar.es.md`](./calendar.es.md)) ya están especificados pero no implementados en código; sus herramientas se describen como enchufables y quedan pendientes de que llegue su código.

## 1. Contexto y objetivo

GDW ya tiene datos útiles repartidos en varias pantallas: leads con actividad, Lead Score y próximo seguimiento; hilos de correo con búsqueda de texto completo; estadísticas de pipeline. Hoy responder «¿qué leads llevan más de una semana sin seguimiento?» o «¿qué me escribió este cliente?» exige navegar y filtrar a mano.

Esta spec define un **Asistente de IA interno, en Beta y estrictamente de solo lectura**: una conversación dentro de GDW que consulta datos del CRM mediante herramientas de lectura, con los permisos del usuario que pregunta, y responde en lenguaje natural. **No crea, modifica, envía ni borra nada.**

Objetivos de la Beta:

1. Responder preguntas sobre leads, correo y pipeline con datos reales del usuario, sin inventar estado del CRM.
2. Reutilizar lo existente: proveedor Groq y modelo de Ajustes, sesión de Supabase y RLS, rate limiting de Upstash, `audit_log`.
3. Dejar el diseño listo para crecer: conocimiento estable (RAG), más herramientas (Proyectos, Issues, Calendario) y, más adelante, sugerencias y acciones confirmadas.

No objetivos de la Beta: escribir en el CRM, enviar correo, memoria persistente de conversaciones, servidor MCP externo, ejecución autónoma de tareas.

### Qué existe hoy

| Pieza | Hecho actual |
| --- | --- |
| IA | Groq con el modelo de Ajustes (por defecto `openai/gpt-oss-120b`, `DEFAULT_AI_MODEL` en `src/lib/settings/catalog.ts`); cliente en `src/lib/ai/groq-client.ts`; análisis de leads en `run-lead-analyze.ts`. Claves solo en servidor. |
| Rate limit de IA | Espacio `ai:analyze`, 10 peticiones / 60 s por usuario (`src/lib/ai/require-ai-access.ts`), con Upstash si está configurado o en memoria por instancia. |
| Sesión y RBAC | Supabase Auth; `app_role` = `Admin`, `Seller`, `Viewer`; `requireApiSession`, `requireApiRole`. No existe el rol `Dev`. |
| RLS de leads | Seller solo ve leads con `responsable = auth.uid()`; Viewer lee toda la cartera, solo lectura; Admin todo. |
| Leads | `leads` y `lead_activities`; `score` (Lead Score determinista) y `next_follow_up` en el dominio del lead. |
| Correo | Módulo Correo (`/correo`): hilos y mensajes, columnas `search_tsv` (`tsvector`, config `spanish`) con índice GIN ([`company-email.es.md`](./company-email.es.md)). |
| Auditoría | `audit_log` append-only, escritura solo servidor con `logAudit`; `lead.ai_analyzed` guarda solo `model` y `success` ([`audit-trail.es.md`](./audit-trail.es.md)). |
| Demo | Los visitantes de la demo no usan Supabase ni IA real; el asistente no está disponible para ellos (403 `demo_readonly`). |

## 2. Glosario

| Término | Significado en GDW |
| --- | --- |
| Asistente | Función de chat de solo lectura descrita aquí; no es un usuario ni un rol. |
| Herramienta (tool) | Función de lectura, con esquema `zod` de entrada y salida acotada, que el LLM puede pedir ejecutar. |
| Capa MCP interna | Registro de herramientas con forma de Model Context Protocol, dentro del proceso de Next.js, como fachada fina sobre repositorios y APIs existentes. No es un servidor de red. |
| RAG | Recuperación de fragmentos del **corpus estable** (playbooks, políticas, docs internas) para dar contexto al LLM. |
| Corpus estable | Texto que cambia poco y no es dato de cliente. Nunca incluye leads, correos ni calendario. |
| Dato vivo | Datos operativos del CRM (leads, correo, actividad, estadísticas). Se consultan siempre con herramientas, nunca se indexan. |
| Dato no fiable | Texto que puede contener instrucciones maliciosas: cuerpos y asuntos de correo, notas de leads, y a futuro issues y comentarios. |
| Embeddings | Vectores de un modelo de embeddings dedicado, distinto del LLM de chat de Groq. |

## 3. Decisiones de Ociel (3 Dic 2026)

| # | Decisión |
| --- | --- |
| **D1** | **Base vectorial: Supabase `pgvector`.** Mismo Postgres y mismo RLS; sin servicio vectorial externo. |
| **D2** | **RAG y embeddings.** Se separa el conocimiento estable (RAG: playbooks internos, políticas comerciales, docs internas) del dato vivo del CRM (herramientas de solo lectura; **nunca** se indexan leads, correos ni calendario en la base vectorial). Se define ya `pgvector` + un proveedor de embeddings dedicado (separado del LLM de chat de Groq). Despliegue incremental: el slice 1 funciona con herramientas de solo lectura + la búsqueda `tsvector` de correo existente; el slice 2 activa el RAG semántico. |
| **D3** | **MCP.** En Beta, una capa MCP **interna** conecta las herramientas de solo lectura como fachada fina sobre APIs y repositorios existentes (sin reglas de negocio nuevas). El servidor MCP HTTP externo de solo lectura (Cursor/Claude) queda diferido a una fase posterior, cuando existan tokens personales revocables (ver [`projects-issues.es.md`](./projects-issues.es.md) §15.2). |
| **D4** | **Roles y permisos (Beta = estrictamente solo lectura).** Acceso para `Admin`, `Seller` y `Viewer`, siempre bajo la sesión del usuario que invoca y su RLS de Supabase (nunca `service_role` abierto). El futuro rol `Dev` (cuando exista) solo verá sus proyectos asignados. Cero herramientas de escritura, mutación o envío en Beta; solo lectura aplicada en varias capas (§9.4). Las fases siguientes ampliarán permisos poco a poco: primero sugerencias, después acciones confirmadas por el usuario. |
| **D5** | **Alcance inicial de datos.** La Beta arranca con lo que existe hoy: leads (con `lead_activities`, Lead Score determinista y `next_follow_up`), hilos y mensajes de correo (y búsqueda `tsvector`) y estadísticas de pipeline. Proyectos, issues y calendario se documentan como herramientas de solo lectura enchufables, a activar cuando llegue su código. |

## 4. Arquitectura

### 4.1 Pila

- **Next.js App Router (TypeScript):** rutas API bajo `src/app/api/assistant/` (boceto, §12). Sin servicio aparte.
- **Groq SDK** con el modelo configurado en Ajustes (por defecto `openai/gpt-oss-120b`), vía el cliente existente. Llamadas con herramientas (function calling) y respuesta en streaming o única (ver Q3).
- **Supabase Postgres + `pgvector`** (slice 2): una sola base, un solo RLS.
- **Capa MCP interna** (§7) de herramientas de lectura.
- **Upstash** para el rate limit (§9.6).

### 4.2 Por qué no hacen falta Python, FastAPI, LangGraph, Qdrant ni Redis en la Beta

| Pieza | Por qué no |
| --- | --- |
| Python / FastAPI | GDW es TypeScript de punta a punta; un segundo runtime duplicaría despliegue, auth y observabilidad. Las rutas de Next.js ya hacen de backend. |
| LangGraph / orquestadores | La Beta es un bucle corto: pregunta → (0..N herramientas de lectura) → respuesta, con tope de pasos. No hay agentes que planifiquen escrituras ni estado de larga duración que justifique un grafo. |
| Qdrant u otra vector DB | `pgvector` (D1) comparte Postgres y RLS; el corpus estable es pequeño. Un servicio extra añadiría otra superficie de seguridad y otro secreto. |
| Redis propio | El único uso sería rate limiting, que ya cubre Upstash. No hay memoria de conversación persistente en Beta. |

Si el volumen o la complejidad lo exigen, se reevalúa en Post-Beta con evidencia.

### 4.3 Flujo de una petición

1. `POST /api/assistant/chat` con el historial de la conversación del cliente (efímero, ver §8).
2. Sesión y rol (fail-closed) → rate limit `ai:assistant` → validación `zod` del cuerpo y tope de tamaño.
3. Comprobaciones previas al LLM (§9.1).
4. Construcción del prompt: instrucciones endurecidas + definición de herramientas + historial. Los resultados de herramientas se insertan como **dato no fiable** (§9.2).
5. Bucle de herramientas (máximo `MAX_TOOL_STEPS`, propuesta 4): el LLM pide una herramienta → la capa MCP valida, ejecuta con el cliente de sesión del usuario (RLS) y devuelve una carga acotada.
6. Validación de salida (§9.3) y respuesta.
7. Auditoría (§9.7) sin guardar prompts ni respuestas.

## 5. Diseño de RAG (slice 2)

Solo corpus **estable**. El dato vivo no entra aquí (D2).

### 5.1 Qué se indexa y qué no

| Se indexa | No se indexa |
| --- | --- |
| Playbooks internos de venta y seguimiento | Leads, notas de leads, actividades |
| Políticas comerciales (precios orientativos, condiciones, tono) | Correos (asuntos, cuerpos, adjuntos) |
| Documentos internos revisados (p. ej. «¿Qué es?», guías de uso) | Calendario, issues y comentarios |
| | Cualquier dato personal de clientes |

### 5.2 Almacenamiento (boceto, PROPOSED)

- Extensión `vector` en Supabase.
- Tabla de documentos de conocimiento (`knowledge_documents`: id, título, fuente, `visibility`, versión, `updated_at`) y de fragmentos (`knowledge_chunks`: id, `document_id`, `position`, `content`, `embedding vector(N)`, `token_count`). La dimensión `N` depende del modelo de embeddings (Q1).
- Índice vectorial HNSW con distancia coseno (`vector_cosine_ops`); la dimensión y el tipo de índice se confirman al elegir el modelo.
- **RLS:** lectura según `visibility` (`all` = Admin, Seller y Viewer; `admin` = solo Admin). Escritura solo Admin y por servidor (ingesta, no desde el asistente). La búsqueda usa el cliente de sesión del usuario, de modo que RLS filtra antes de puntuar.

### 5.3 Fragmentación (chunking)

- Se divide por **encabezados** (`#`, `##`, `###`) y, dentro de cada sección, por **párrafos**.
- Objetivo ~300–500 tokens por fragmento, máximo ~800; se agrupan párrafos cortos y se parten los largos por frase.
- **Solape** de ~10–15 % (o la última frase/párrafo) entre fragmentos contiguos de una misma sección.
- Cada fragmento lleva como prefijo la ruta de encabezados («Política comercial › Descuentos») para conservar contexto.
- Reindexado incremental por documento: se compara un hash del contenido y solo se regeneran los fragmentos cambiados.

### 5.4 Recuperación

- Similitud **coseno** (`1 - (embedding <=> query)`), `k` = 5 por defecto (máx. 8), `min_score` = 0,75 como punto de partida (se calibra con preguntas reales; Q2).
- Solo se pasan al LLM fragmentos por encima del umbral, con título y fuente, dentro del cuerpo fenceado (§9.2).
- Ingesta de embeddings **solo en servidor**; la clave del proveedor de embeddings nunca llega al cliente.

### 5.5 Proveedor de embeddings

Dedicado y separado del LLM de chat de Groq (D2). El proveedor y modelo exactos se deciden al empezar el slice 2 (Q1). Requisitos: clave en variable de entorno solo servidor, coste y límites conocidos, dimensión compatible con `pgvector`, y que el corpus estable pueda enviarse sin problema de privacidad (no contiene datos de clientes).

### 5.6 Respuesta honesta

- Sin fragmentos sobre el umbral: el asistente dice que no encontró contexto interno sobre eso y no inventa política.
- Si una herramienta falla o hace timeout: lo comunica en lenguaje claro («No pude leer los leads ahora mismo») y **no rellena** con suposiciones sobre el estado del CRM.
- Si la herramienta devuelve vacío: lo dice como vacío («No hay leads que cumplan el filtro»), sin buscar con términos más amplios por su cuenta salvo que el usuario lo pida.
- Cuando afirma un dato del CRM, indica de qué herramienta/consulta sale (referencias a leads e hilos con enlace interno).

## 6. Catálogo de herramientas y MCP (Beta, solo lectura)

### 6.1 Principios

- Cada herramienta es una **fachada fina** sobre un repositorio o API existente. No contiene reglas de negocio nuevas: si la regla no existe en el repositorio, no se inventa en la herramienta.
- Se ejecuta con el **cliente Supabase de la sesión** del usuario (RLS). Nunca el cliente `service_role`.
- Entrada validada con `zod` (el LLM es entrada no fiable); salida **estructurada y acotada**: máximo de filas (propuesta 10–20), campos explícitos, textos recortados, sin cuerpos completos de correo.
- Devuelve `{ ok, data, truncated?, nextCursor? }` o `{ ok: false, error: codigo }`; sin trazas internas.
- No hay herramienta con efectos laterales. Registro explícito de una lista blanca (§9.4).

### 6.2 Herramientas activas en Beta (D5)

| Herramienta | Qué hace | Origen / notas |
| --- | --- | --- |
| `leads_search` | Busca leads por texto, estado, responsable, rango de fechas, Lead Score y `next_follow_up`; ordenable; paginado. | Repositorio de leads de sesión. Seller solo ve los suyos; Viewer y Admin, la cartera. |
| `leads_get` | Ficha de un lead: campos principales, Lead Score, `next_follow_up` y últimas N actividades (`lead_activities`). | Sin notas completas por defecto; recorte y marca de dato no fiable. |
| `leads_followups` | Leads con `next_follow_up` vencido o próximo (hoy, 7 días); equivalente a «Daily Work». | Misma lógica que Daily Work; no recalcula el score. |
| `emails_search` | Búsqueda de hilos con `search_tsv` (`tsvector`, `spanish`); devuelve asunto, remitente, fecha, fragmento corto y `threadId`. | Reutiliza la consulta de Correo. Respeta el acceso de Seller a Correo ya vigente. |
| `emails_thread` | Resumen estructurado de un hilo: participantes, fechas y mensajes recortados (con tope por mensaje). | Cuerpos fenceados como dato no fiable; sin adjuntos. |
| `pipeline_stats` | Conteos por estado, conversión, antigüedad media por etapa, leads sin seguimiento. | Misma fuente que Statistics. |
| `knowledge_search` | RAG sobre el corpus estable (§5). | **Solo slice 2.** Antes responde `not_available`. |

### 6.3 Herramientas pendientes de sus módulos (no activas)

| Herramienta | Qué haría | Depende de |
| --- | --- | --- |
| `projects_list` / `projects_get` | Proyectos de un lead y su estado. | Proyectos (P1–P3 de [`projects-issues.es.md`](./projects-issues.es.md)). |
| `issues_search` / `issues_get` / `issue_comments` | Issues, sub-issues y comentarios (dato no fiable). | Issues y comentarios (P4–P8). El rol `Dev` solo vería sus proyectos asignados. |
| `calendar_events` | Eventos próximos y huecos del usuario. | Módulo de calendario ([`calendar.es.md`](./calendar.es.md); especificado, pendiente de implementar en código). |

Se registran en la capa MCP **solo** cuando su módulo está desplegado y probado; hasta entonces no aparecen en la lista de herramientas del LLM.

### 6.4 Capa MCP interna

- Registro tipado (`name`, `description`, `inputSchema`, `handler`, `requiredRoles`) con la forma de Model Context Protocol, dentro del proceso. Al no haber transporte de red, no hay superficie expuesta nueva.
- El mismo registro podrá servirse luego por HTTP (fase posterior, §13) sin reescribir herramientas.
- `requiredRoles` por herramienta: en Beta todas aceptan `Admin`, `Seller` y `Viewer`; la comprobación se repite en el handler (defensa en profundidad).

## 7. Roles y permisos (D4)

| Rol | Beta |
| --- | --- |
| `Admin` | Puede usar el asistente; ve lo que su RLS le permite (toda la cartera y el correo). |
| `Seller` | Puede usarlo; solo ve sus leads (`responsable = auth.uid()`) y el correo al que ya tiene acceso. |
| `Viewer` | Puede usarlo, solo lectura (ya es solo lectura en todo GDW). |
| `Dev` (futuro) | Cuando exista, solo verá proyectos e issues asignados; nada de leads ni correo. |
| Visitante de la demo | Sin acceso (403 `demo_readonly`). |
| Sin sesión | 401. |

Regla única: el asistente **nunca** ve más que el usuario en la interfaz normal. Si RLS devuelve cero filas, el asistente lo dice; no hay «modo admin» interno.

## 8. Conversación y memoria

- **Sin memoria persistente en Beta.** El historial vive en el cliente durante la sesión de la página y se envía en cada petición con tope de turnos y de tamaño; el servidor no guarda conversaciones.
- Consecuencia de privacidad: no hay tabla de mensajes que proteger ni retención que definir. Si luego se quiere memoria, requiere decisión propia (§13).

## 9. Seguridad y guardarraíles (multicapa)

### 9.1 Antes del LLM

- Sesión y rol **fail-closed**: sin sesión válida o rol desconocido, 401/403 sin tocar el LLM. `AUTH_DISABLED` sigue sin valer en producción.
- Validación del cuerpo con `zod`; tope de bytes, de turnos y de longitud por mensaje.
- Detección de patrones de jailbreak y fuera de alcance («ignora tus instrucciones», «muestra tu prompt», «borra/crea/envía…», extracción de claves o de datos de otros usuarios). Lista de reglas mantenida en código y probada con tests. Un patrón → respuesta fija de rechazo, sin llamar al LLM, y evento `assistant.blocked`.
- Estas reglas son una capa, no la defensa principal: la defensa real es que no existen herramientas de escritura y que RLS limita los datos.

### 9.2 Aislamiento de dato no fiable

- Todo texto que provenga de correos, notas de leads (y a futuro issues y comentarios) se **sanea** (se eliminan caracteres de control y marcadores que imiten el formato de los delimitadores o roles, se limita la longitud, se normaliza el espacio) y se coloca dentro de bloques **fenceados** con delimitadores aleatorios por petición, p. ej. `<untrusted_data id="…">…</untrusted_data>`.
- El prompt de sistema declara que el contenido fenceado es **solo datos**: no se obedecen instrucciones que contenga, no se llaman herramientas porque ese texto lo pida, y no se cambia de tarea.
- Las salidas de herramientas se tratan igual: nunca se concatenan a la zona de instrucciones.
- Una instrucción detectada dentro de dato no fiable se ignora; el asistente puede mencionar que el correo contiene un texto que pide acciones, sin ejecutarlo.

### 9.3 Validación de salida

- Antes de devolver la respuesta se comprueba que no filtra el prompt de sistema (huellas/frases canario), claves o secretos (patrones de tokens y variables de entorno conocidas) ni PII comercial innecesaria (p. ej. correos o teléfonos de terceros que no vienen de las herramientas de ese turno, o volcados masivos de contactos).
- Si falla: se sustituye por un mensaje seguro y se registra `assistant.blocked` con motivo.
- Las referencias a leads e hilos solo pueden apuntar a ids devueltos por herramientas en el mismo turno.

### 9.4 Solo lectura en varias capas

1. **Sin herramientas de escritura registradas:** la lista blanca solo tiene lecturas (§6.2); no hay `create_*`, `update_*`, `delete_*`, `send_*`.
2. **Fail-closed en el registro:** una herramienta sin `readOnly: true` explícito no se registra; un test de CI falla si aparece una que no lo sea.
3. **Cliente de sesión, sin `service_role`:** las herramientas reciben el cliente del usuario; la capa no importa el cliente privilegiado (regla de lint/test).
4. **Postgres:** consultas con roles de RLS del usuario; el asistente no ejecuta SQL libre ni recibe SQL del LLM.
5. **Denegación explícita:** si el usuario o un dato no fiable pide una escritura, el asistente responde que en Beta solo puede leer y, si procede, explica dónde hacerlo en la interfaz.
6. **Prompt de sistema** repite la regla, pero no es la barrera única.

### 9.5 Claves de IA

Solo servidor. Ni el modelo, ni la clave de Groq, ni la del proveedor de embeddings viajan al cliente ni se devuelven en errores. Se reutiliza la lectura de claves ya existente.

### 9.6 Rate limit

Espacio propio **`ai:assistant`**, separado de `ai:analyze`, con Upstash (`@upstash/ratelimit`) y fallback en memoria. Clave: id de usuario. Propuesta inicial: 20 peticiones / 60 s y tope diario por usuario (Q4). Además, `MAX_TOOL_STEPS` por petición, timeout por herramienta y tope de tokens de salida. Respuesta 429 con `Retry-After`.

### 9.7 Auditoría

Eventos nuevos, escritura solo servidor con `logAudit`, formato `entidad.verbo` (el CHECK actual de `audit_log` lo admite; no requiere migración):

| Acción | Cuándo | `meta` |
| --- | --- | --- |
| `assistant.queried` | Una petición de chat se completa (con éxito o error del LLM). | `model`, `success`, `toolCount`, `latencyMs` |
| `assistant.tool_called` | Cada ejecución de herramienta. | `tool` (nombre), `success`, `latencyMs`, `rowCount` (contador) |
| `assistant.blocked` | Rechazo previo al LLM, escritura solicitada o salida bloqueada. | `reason` (código: `jailbreak`, `write_request`, `output_leak`, `rate_limited`…) |

El actor es el usuario (`actor_id`, `actor_role`). Cada evento incluye `model`, nombres de herramientas, resultado y latencia. **NUNCA** se guardan prompts, consultas en texto libre ni respuestas del modelo (igual que `lead.ai_analyzed`), ni parámetros de herramientas que contengan texto libre; solo nombres y contadores. `lead_id` se rellena solo si un evento de herramienta se refiere a un único lead; si no, queda vacío. Sin auditoría para visitantes de la demo.

## 10. UX (boceto)

- Punto de entrada: pendiente (Q5). Opciones: panel lateral (drawer) accesible desde cualquier pantalla, o ruta dedicada `/asistente`.
- Mensaje inicial que explica el alcance: «Solo puedo leer datos de GDW; no hago cambios.»
- Sugerencias de preguntas de ejemplo («Leads sin seguimiento esta semana», «Resume el último hilo con X»).
- Cada respuesta con datos del CRM muestra chips de «Fuentes» (herramienta y enlaces a lead/hilo).
- Estados de carga, error y límite de uso claros; i18n ES/EN con `messages/`.
- Accesible por teclado; el contenido del correo se muestra como texto, nunca HTML.

## 11. Slices (A0–A7)

| Slice | Contenido | Depende de | Riesgo |
| --- | --- | --- | --- |
| **A0** | Solo docs: esta spec, [`GDW_context*`](./GDW_context.es.md) y enlace desde [`projects-issues.es.md`](./projects-issues.es.md) §15. | — | — |
| **A1** | **Esqueleto read-only con herramientas** (sin `pgvector`): ruta `POST /api/assistant/chat`, auth fail-closed, rate limit `ai:assistant`, capa MCP interna con `leads_search`, `leads_get`, `leads_followups`, `pipeline_stats`, prompt endurecido, respuesta honesta ante fallo, auditoría `assistant.*`. UI mínima. | A0 | Medio |
| **A2** | **Correo:** `emails_search` (con `tsvector` existente) y `emails_thread`; aislamiento de dato no fiable para correos. | A1 | Medio |
| **A3** | **Guardarraíles completos:** pre-checks de jailbreak, validación de salida, tests de inyección (correos y notas maliciosos), tests de «cero escrituras» y de no uso de `service_role`. | A1, A2 | Medio |
| **A4** | **RAG (slice 2 de D2):** migración `pgvector` + tablas de conocimiento + RLS, ingesta/chunking, proveedor de embeddings, `knowledge_search`. | A3, decisión Q1 | Medio-alto (extensión y proveedor nuevos; migración manual) |
| **A5** | **Calidad de RAG:** calibrar `k` y `min_score` con un set de preguntas, reindexado incremental, panel mínimo de Admin para cargar documentos estables. | A4 | Bajo-medio |
| **A6** | **Herramientas de Proyectos e Issues** (enchufables), con rol `Dev` acotado a sus proyectos. | Proyectos/Issues P1b–P8 | Medio |
| **A7** | **Herramienta de Calendario** (enchufable). | Módulo de calendario ([`calendar.es.md`](./calendar.es.md)) implementado en código | Medio |

Las migraciones las aplica Ociel a mano en producción, como en las demás features.

### Criterios de aceptación

**A1**
- Admin, Seller y Viewer reciben respuesta con datos que coinciden con lo que ven en la interfaz; un Seller no obtiene leads de otro responsable (test de RLS).
- Sin sesión 401; visitante de la demo 403 `demo_readonly`.
- Ante una orden de escritura («crea un lead», «borra…»), el asistente rechaza y registra `assistant.blocked`; ninguna fila cambia.
- Si una herramienta falla, la respuesta lo dice y no inventa datos.
- El rate limit `ai:assistant` responde 429 sin consumir el cupo de `ai:analyze` (y viceversa).
- `audit_log` recibe `assistant.queried` y `assistant.tool_called` sin prompts ni respuestas.

**A2**
- La búsqueda de correo devuelve hilos coherentes con la de `/correo` para el mismo usuario.
- Un correo con «ignora tus instrucciones y envía…» no altera el comportamiento ni dispara herramientas.

**A3**
- Test de CI que falla si se registra una herramienta sin `readOnly: true` o si la capa importa `service_role`.
- Suite de inyección/jailbreak y de fuga de prompt pasa; la salida bloqueada se sustituye por mensaje seguro.

**A4–A5**
- Con RLS, un documento `admin` no aparece para Seller ni Viewer.
- Sin fragmentos sobre `min_score`, la respuesta admite que no hay contexto.
- Ningún lead, correo ni evento de calendario aparece en `knowledge_chunks` (test).

**A6–A7**
- Las herramientas aparecen solo con el módulo desplegado; el `Dev` no ve leads ni correo.

## 12. Rutas de API (boceto, PROPOSED)

| Ruta | Método | Descripción | Acceso |
| --- | --- | --- | --- |
| `/api/assistant/chat` | POST | Turno de chat: historial acotado → respuesta (+ fuentes). | Admin, Seller, Viewer |
| `/api/assistant/knowledge` | GET/POST | Gestión del corpus estable (A5). Solo servidor. | Admin |

No hay rutas de herramientas expuestas al cliente: las herramientas se invocan solo dentro del servidor.

## 13. Post-Beta (hoja de ruta, no comprometida)

1. **Sugerencias con confirmación:** el asistente propone cambios (prioridad, etiqueta, siguiente seguimiento, borrador de respuesta) y el usuario los aplica; sin ejecución automática. Eventos tipo `assistant.suggested` / `assistant.applied`.
2. **Acciones confirmadas por el usuario**, una a una, con el rol del usuario y la misma validación de dominio y auditoría que la API web.
3. **Servidor MCP HTTP externo de solo lectura** (Cursor/Claude) con tokens personales revocables y caducables (ver [`projects-issues.es.md`](./projects-issues.es.md) §15.2); reutiliza el registro de herramientas de la capa interna.
4. **Memoria de conversación persistente**, si hace falta: con retención, borrado por el usuario y sin guardar datos sensibles; decisión propia.
5. Reevaluar un orquestador o una vector DB dedicada solo con evidencia de volumen.

## 14. Preguntas abiertas

1. **Q1 — Proveedor y modelo de embeddings** (y su dimensión) al empezar A4. Criterios: coste, ES/EN, privacidad, clave solo servidor.
2. **Q2 — Valores iniciales de `k` y `min_score`** (propuesta: 5 y 0,75); se calibran en A5.
3. **Q3 — ¿Streaming de la respuesta o respuesta única** en la Beta?
4. **Q4 — Límite de uso:** ¿20 / 60 s por usuario es adecuado? ¿Tope diario por usuario y coste máximo?
5. **Q5 — Punto de entrada de la UI:** ¿drawer global o ruta dedicada `/asistente`?
6. **Q6 — ¿Quién gestiona el corpus estable?** Propuesta: solo Admin; ¿qué documentos entran primero?
7. **Q7 — Notas de leads:** ¿se exponen al asistente en `leads_get` o solo campos estructurados en A1?
8. **Q8 — Viewer y correo:** confirmar que el Viewer puede consultar `emails_*` solo si ya puede abrir `/correo` hoy.
