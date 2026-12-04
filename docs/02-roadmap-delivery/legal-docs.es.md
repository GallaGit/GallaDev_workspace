# Paquete de documentación legal automatizada — Requisito futuro

> **Estado:** propuesto, no implementado · requisitos de Ociel; el resto (incluido el mapeo origen → conjunto de documentos) es borrador pendiente de validación · **Actualizado:** 2026-12-04
> **No presentar como comportamiento actual:** no existen tabla de paquetes legales, bucket `legal-documents`, rutas `/api/legal/*`, generación de PDF ni campos fiscales en los leads. Solo documentación: sin código ni migraciones.
> **No es asesoramiento legal.** Esta spec define un **sistema**. No contiene texto legal. El contenido de las plantillas debe revisarlo el agente del departamento legal de Ociel antes de cualquier uso (sección 11).
> Versión en inglés: [`legal-docs.md`](./legal-docs.md).

## 1. Contexto y objetivo

Cuando un lead se convierte en cliente, Ociel (autónomo programador en Valencia) debe entregar un conjunto de documentos legales y fiscales. Hacerlo a mano es lento y fácil de olvidar. El objetivo es un **paquete documental** que GDW propone, Ociel aprueba, GDW genera en PDF, y Ociel revisa y envía desde Correo.

Principio: **humano en el bucle en cada paso hacia el exterior.** GDW prepara; Ociel decide, firma y envía.

### Qué existe hoy

| Pieza | Hecho actual |
| --- | --- |
| Estado del lead | `LEAD_STATUSES` en `src/lib/domain/lead.ts` incluye `Cliente` (el antiguo `Contratado` se mapea a él). Los cambios pasan por `PATCH /api/leads/:id` y se auditan como `lead.status_changed`. |
| Origen del lead | Columna `leads.source` (`text`, nullable, creada en `20260913152449_init_leads.sql`; `Lead.source: string \| null`). Es texto libre: sin enum ni check. |
| Ingesta de la landing | `POST /api/ingest/lead` fija `source = "web-galladev"` (`INGEST_SOURCE` en `src/lib/ingest/validate-ingest.ts`). Otros canales (alta manual, importaciones, email, referido, plataformas freelance) tienen lo que escriba el usuario, o nulo. |
| Datos fiscales | Ninguno. Los leads tienen `companyName`, `address`, `postalCode`, `city`, `province`, `email`, `phone`, pero no NIF/CIF/VAT, tipo de cliente ni país. |
| Email | Correo (`/correo`, Resend) con borradores (`email_drafts`) y bucket privado de adjuntos `email-attachments` (`EMAIL_ATTACHMENTS_BUCKET`). Ver [`company-email.es.md`](./company-email.es.md). |
| Auditoría | `public.audit_log`, nombres `entidad.verbo`, escritura solo desde servidor con `logAudit`, `lead_id` para que un Seller vea los eventos de sus leads. Ver [`audit-trail.es.md`](./audit-trail.es.md). |
| Roles | `public.app_role`: `Admin`, `Seller`, `Viewer`. |

### Fuera de alcance (v1)

- Sin código, migraciones ni dependencias en esta PR; sin cambios en `docs/security`.
- Sin texto legal en esta spec ni interpretación legal automática.
- Sin integración de firma electrónica en v1 (sección 8).
- Sin envío automático de nada, nunca (sección 7).
- Sin entrega por portal del cliente (ver [`client-portal.es.md`](./client-portal.es.md)); puede ser un canal posterior.

## 2. Glosario

| Término | Significado |
| --- | --- |
| **Paquete** | Conjunto de documentos propuesto para un lead cuando pasa a cliente. Un lead puede tener varios paquetes a lo largo del tiempo (p. ej. un nuevo encargo). |
| **Tipo de documento** | Una de las clases de documento de abajo. |
| **Plantilla** | Fuente Markdown/HTML versionada para un tipo de documento e idioma. |
| **Aprobación** | La acción explícita de Admin que autoriza la generación. |
| **Origen** | `leads.source`: `web-galladev` (landing) u otro valor (sección 4). |

## 3. Disparador y puerta con humano en el bucle

1. Un lead pasa a `Cliente` (flujo actual). Esto **solo propone** un paquete: GDW crea un paquete en estado `proposed`, calcula el conjunto sugerido (sección 4) y muestra un aviso en el lead. No se genera, guarda ni envía nada.
2. Si faltan datos fiscales obligatorios (sección 5), el paquete se queda en `proposed` con una lista de datos pendientes.
3. Un **Admin** (Ociel) revisa la propuesta, puede ajustar el conjunto y pulsa **Aprobar**. Solo entonces se habilita la generación.
4. La aprobación es una acción explícita aparte (`POST`, solo Admin, CSRF y rate limit como el resto de mutaciones). Pasar a `Cliente` nunca aprueba; aprobar nunca cambia el estado del lead.
5. Si el lead sale de `Cliente` antes de aprobar, el paquete pasa a `cancelled`. Tras aprobar, salir de `Cliente` no borra los documentos generados.

Máquina de estados (propuesta):

`proposed` → `approved` → `generated` → `drafted` (en Correo) → `sent` (marcado por Ociel) · `cancelled` desde `proposed`/`approved`.

### Auditoría (sin contenido)

Cada paso se registra en `audit_log` con `entity = legal_package` (o `legal_document`), `entity_id` y `lead_id`. Nombres `entidad.verbo`. **Nunca** se guarda: contenido de documentos, NIF/CIF/VAT, direcciones ni cuerpos de email; solo ids, tipos de documento, versiones de plantilla, recuentos y estado.

| Acción | Cuándo | Diff / `meta` |
| --- | --- | --- |
| `legal.package_proposed` | El lead llega a `Cliente` y se crea un paquete (actor = quien cambió el estado) | `meta`: `documents` (tipos), `matrixVersion`, `missingFields` (solo nombres) |
| `legal.package_updated` | Cambia el conjunto de documentos o los datos fiscales antes de aprobar | solo nombres de campo |
| `legal.package_approved` | Admin aprueba | `meta`: `documents` (tipos) |
| `legal.package_cancelled` | El lead salió de `Cliente` antes de aprobar, o Admin cancela | `meta.reason` |
| `legal.document_generated` | Se genera un PDF | `meta`: `type`, `templateVersion`, `sha256`, `size` |
| `legal.document_regenerated` | Regenerado tras cambio de datos/plantilla | igual, más `supersedes` (id del documento) |
| `legal.document_downloaded` | Admin descarga (se emite URL firmada) | `meta`: `type` |
| `legal.draft_created` | Se crea el borrador en Correo con los documentos | `meta`: `draftId`, nº de documentos |
| `legal.document_sent` | Ociel marca el paquete como enviado tras enviarlo desde Correo | `meta`: `messageId`, nº de documentos |
| `legal.document_signed` | Ociel sube el PDF firmado (sección 8) | `meta`: `type`, `sha256` |

El check de formato de `action` ya admite `entidad.verbo`; no se espera cambio ahí.

## 4. Conjunto de documentos según origen y tipo de cliente

### Documentos candidatos

| Id | Documento | Notas |
| --- | --- | --- |
| **(a)** | Información sobre tratamiento de datos (RGPD) | Contenido que define el agente legal. |
| **(b)** | Información de facturación (datos de facturación) | Usa los datos fiscales del cliente (sección 5). |
| **(c)** | Información sobre retención de IRPF | Hecho conocido: Ociel, como profesional nuevo, puede aplicar el **tipo reducido del 7 % en 2026–2028**, y debe **comunicarse por escrito** a clientes empresa y autónomos españoles. Solo aplica cuando el cliente retiene. |
| **(d)** | Solo (c), más (b) | Combinación con nombre, no un documento nuevo. |

Hechos conocidos que usa esta spec, y nada más: el 7 % reducido para profesional nuevo en 2026–2028, comunicado por escrito a clientes empresa y autónomos españoles; sin retención para particulares ni clientes extranjeros. La redacción exacta, la base legal y las condiciones son cosa del agente legal (sección 11).

### Matriz de decisión — PROPUESTA, pendiente de confirmar por Ociel

Ociel **no** especificó el mapeo. La tabla es una propuesta. **No es regla del sistema hasta que se confirme (Q1).**

Filas: origen × tipo de cliente. Columnas: documentos. «Con retención» = empresa o autónomo español (aplica IRPF); «Sin retención» = particular o cliente extranjero.

| Origen | Tipo de cliente | (a) Info RGPD | (b) Facturación | (c) IRPF 7 % | Conjunto propuesto |
| --- | --- | --- | --- | --- | --- |
| Landing (`web-galladev`) | Empresa / autónomo español (con retención) | Reducida o ninguna (hipótesis H1) | Sí | Sí | **(d)** = (b) + (c); (a) según Q2 |
| Landing (`web-galladev`) | Particular (sin retención) | Reducida o ninguna (H1) | Sí | No | (b); (a) según Q2 |
| Landing (`web-galladev`) | Cliente extranjero (sin retención) | Reducida o ninguna (H1) | Sí | No | (b); (a) según Q2 |
| Otro canal (manual, email, referido, plataforma freelance…) | Empresa / autónomo español (con retención) | Completa | Sí | Sí | (a) + (b) + (c) |
| Otro canal | Particular (sin retención) | Completa | Sí | No | (a) + (b) |
| Otro canal | Cliente extranjero (sin retención) | Completa | Sí | No | (a) + (b) |

**Hipótesis H1 (solo propuesta, no un hecho):** un lead de la landing ya aceptó la política de privacidad en el formulario de galladev.com, así que podría necesitar menos información RGPD; los demás canales necesitarían la información completa de tratamiento de datos. Si la aceptación del formulario basta, y qué significa «reducida», lo deciden Ociel y el agente legal (Q2). Hasta confirmarlo, el valor por defecto seguro es **proponer (a) en todas las filas** y que Ociel lo desmarque.

Reglas de la matriz:

- La matriz es **dato** (config versionada con `matrixVersion`), no código fijo. Ociel puede cambiar el conjunto por paquete antes de aprobar; el cambio se audita (`legal.package_updated`).
- El origen se lee de `leads.source`. `web-galladev` es el único valor de landing hoy. Un `source` nulo o desconocido cuenta como «otro canal» (conjunto completo). Un enum de origen normalizado es una posible mejora futura (Q3).
- «Español» se decide por `country = ES` más el tipo de cliente; el sistema nunca lo deduce del formato del VAT.
- Los clientes extranjeros (incluida la UE) sin retención pueden tener otras necesidades de facturación (tratamiento del IVA, operaciones intracomunitarias). Esta spec **no** las cubre; se señala para el agente legal (Q5).

## 5. Datos fiscales del cliente requeridos

Necesarios antes de generar. Si faltan, se bloquea la aprobación (generar sigue deshabilitado; la propuesta lista lo que falta).

| Campo | Significado | Obligatorio |
| --- | --- | --- |
| Nombre legal | Razón social, o nombre completo si es persona física | Sí |
| NIF / CIF / VAT | Identificador fiscal (NIF/NIE/CIF en España; nº de VAT en el extranjero) | Sí |
| Dirección fiscal | Calle, código postal, ciudad, provincia/región | Sí |
| Tipo de cliente | `company`, `autonomo`, `individual` (ampliable) | Sí |
| País | ISO 3166-1 alfa-2 (`ES`, `FR`…) | Sí |

Hoy `leads` tiene `companyName`, `address`, `postalCode`, `city`, `province` (datos comerciales, a menudo de scraping). **No** se asumen como datos fiscales: los campos fiscales se introducen o confirman explícitamente.

### Dónde guardarlos (PROPUESTA, migración futura)

Opción A (propuesta): una **tabla aparte** `client_fiscal_data`, una fila por lead (`lead_id` único, FK), con los cinco campos más `updated_by`, `updated_at`. Motivos: aísla datos sensibles, la RLS puede ser más estricta que la de `leads` (toda la fila de `leads` la leen todos los roles) y los listados de leads no los arrastran.

Opción B: columnas en `leads`. Más simple, pero expone los datos fiscales a todo rol que lea el lead y amplía exportaciones y el alcance del asistente de IA.

Q4 se lo pregunta a Ociel. En cualquier caso:

- **Es una migración futura.** No forma parte de esta PR, y toda migración la aplica Ociel a mano antes del despliegue (convención del repo).
- Tipo de cliente es enum o texto con check; la validación del formato NIF/CIF/VAT es orientativa (avisa, no bloquea).
- Los datos fiscales quedan **excluidos** de los diffs de auditoría (solo nombres de campo), de las herramientas del asistente de IA, de las exportaciones de leads y de los logs.
- La retención sigue las reglas de retención de datos existentes; Q9.

## 6. Generación

- **Plantillas:** versionadas, en Markdown o HTML con marcadores (`{{legalName}}`, `{{taxId}}`…), por tipo de documento e idioma (ES primero, EN opcional). Una plantilla tiene `id`, `type`, `language`, `version`, `status` (`draft`, `approved`), `approved_by_legal`. Solo las plantillas con `approved_by_legal` se pueden usar (sección 11).
- **Render:** HTML → PDF en servidor. El motor (Chromium headless, `@react-pdf`, un servicio de PDF…) es Q6; debe correr en el runtime de Vercel o en un worker externo. Los marcadores se escapan; durante el render no se descargan recursos remotos (SSRF).
- **Almacenamiento:** Supabase Storage, **bucket privado** nuevo (nombre propuesto `legal-documents`, variable de entorno tipo `LEGAL_DOCUMENTS_BUCKET`), nunca público. Ruta `leads/{leadId}/{packageId}/{type}-v{templateVersion}.pdf`. Acceso solo mediante URLs firmadas de vida corta emitidas por el servidor tras comprobar RBAC. La RLS de `storage.objects` para el bucket deniega a todos salvo al service role (misma postura que `email-attachments`).
- **Vínculo con el lead:** cada documento generado es una fila (propuesta `legal_documents`: `id`, `package_id`, `lead_id`, `type`, `template_id`, `template_version`, `storage_path`, `sha256`, `size`, `created_by`, `created_at`, `supersedes`). Tabla de paquetes (propuesta `legal_packages`): `id`, `lead_id`, `status`, `matrix_version`, `document_types`, `proposed_by`, `approved_by`, `approved_at`, marcas de tiempo. Ambas con RLS; es un boceto, **no** una migración.
- **Inmutabilidad:** un PDF generado no se edita. Un cambio produce un documento nuevo que `supersedes` al anterior; el viejo se conserva por trazabilidad.
- **Idempotencia:** generar dos veces el mismo paquete no duplica documentos salvo que cambien datos o versión de plantilla.

## 7. Entrega (Correo, sin envío automático)

1. Tras generar, Admin pulsa **Preparar email**. GDW crea un **borrador** en Correo (`email_drafts`, buzón Resend), dirigido al email del cliente, con los PDF adjuntos y asunto/cuerpo desde una plantilla (también revisada por el agente legal).
2. Ociel abre el borrador en `/correo`, lo edita si hace falta y **lo envía manualmente**. GDW nunca llama por su cuenta al envío de Resend para un paquete legal; no hay programador, reintento de envío ni envío masivo.
3. Tras enviar, el paquete pasa a `sent` cuando Ociel lo confirma («Marcar como enviado», o vínculo desde el mensaje enviado). El vínculo usa el enlace hilo/lead existente.
4. Los adjuntos se copian al mecanismo de adjuntos del borrador (`outbound-attachments*`) y respetan sus límites (50 MB por archivo hoy). Si llega el análisis antivirus de [`email-rich-editor.es.md`](./email-rich-editor.es.md), aplican las mismas reglas.
5. El borrador nunca lleva datos fiscales al log de auditoría, solo ids.

## 8. Firma (fuera de la app en v1)

En v1 la firma es un **paso fuera de la app**: Ociel descarga el PDF, lo firma con **AutoFirma** y su **certificado digital** en su equipo, y adjunta el PDF firmado al borrador (o lo sube al paquete como `legal.document_signed`). GDW no guarda su certificado ni su clave privada y no firma.

Posible fase futura (sin compromiso): integración con un flujo de firma (protocolo de AutoFirma, un prestador de confianza cualificado o firma en el cliente), contrafirma del cliente y validación de firmas. Necesita su propia spec y revisión legal (Q7).

## 9. RBAC

| Acción | Admin | Seller | Viewer |
| --- | --- | --- | --- |
| Ver el **estado** del paquete en el lead (propuesto/aprobado/generado/enviado, tipos de documento) | Sí | Solo en sus leads | Sí (solo lectura, como lee toda la cartera) |
| Ver documentos o datos fiscales (PDF, NIF/CIF/VAT, dirección) | Sí | **No** (propuesto; Q8) | **No** (propuesto; Q8) |
| Editar datos fiscales | Sí | No (propuesto; Q8) | No |
| Ajustar el conjunto de documentos | Sí | No | No |
| **Aprobar** | **Sí** | No | No |
| Generar, preparar borrador, **enviar**, subir copia firmada | **Sí** | No | No |

Reglas:

- Se aplica en servidor (rutas y RLS), no solo en la UI. El endpoint de estado devuelve estado y **tipos** de documento, nunca campos fiscales ni rutas de storage, para no-Admin.
- La comprobación de Admin sigue el patrón existente de mutaciones solo Admin (`profiles.role` con la comprobación de `session_epoch`); Dev u otros roles propuestos en otras specs no tienen acceso.
- La cuenta demo no tiene acceso.
- La visibilidad en auditoría sigue las reglas de enmascarado existentes.

## 10. Riesgos

- **Corrección legal.** Una plantilla errónea o desactualizada es responsabilidad de Ociel. Mitigación: puerta de revisión del agente legal, versiones de plantilla, sin envío automático.
- **Exposición de datos sensibles.** Datos fiscales en una tabla legible por todos los roles, logs, auditoría, asistente de IA o exportaciones. Mitigación: tabla aparte, RLS, exclusiones de la sección 5, bucket privado.
- **Conjunto equivocado.** La matriz es una hipótesis. Mitigación: es config, se puede cambiar, y nada se envía sin revisión.
- **Datos obsoletos.** Datos fiscales editados tras generar. Mitigación: los documentos son inmutables; regenerar crea una versión que sustituye a la anterior.
- **Cambios de estado repetidos.** `Cliente` → otro → `Cliente` podría duplicar paquetes. Mitigación: como máximo un paquete abierto por lead.
- **El render de PDF como superficie de ataque** (SSRF, inyección de HTML desde datos del lead). Mitigación: escapar marcadores, sin red durante el render.
- **Retención.** Los documentos fiscales pueden tener que conservarse por motivos tributarios mientras el cron de retención de datos personales purga datos del lead; la interacción es Q9.

## 11. Aviso legal y puerta de revisión

- Esta spec define el **sistema**, no es asesoramiento legal.
- Los únicos hechos legales que usa son los de la sección 4. No redacta cláusulas, no cita artículos ni interpreta normas.
- **Toda plantilla** (documentos, asunto/cuerpo del email y cualquier texto mostrado al cliente) debe ser revisada y aprobada por el **agente del departamento legal de Ociel** antes de marcarse como utilizable. El sistema lo exige con un estado de plantilla; una plantilla sin revisar no puede generar documentos.
- La matriz de decisión también queda sujeta a esa revisión.

## 12. Fases (propuesta)

Cada fase es una PR pequeña con tests; toda migración se aplica a mano antes del despliegue.

| Fase | Alcance | Depende de | Criterios de aceptación |
| --- | --- | --- | --- |
| **L0** | Solo docs (esta spec y el enlace en `GDW_context`). | — | Spec revisada por Ociel; Q1–Q9 respondidas o aplazadas conscientemente; sin código ni migración en la PR. |
| **L1** | Datos fiscales: migración (tabla o columnas según Q4), tipo de dominio, validación, UI de edición en el lead (Admin), auditoría por nombres de campo, exclusión de exportaciones/IA. | L0, Q4 | Admin guarda los cinco campos; un no-Admin no puede leerlos ni escribirlos (tests de API y RLS); la auditoría muestra nombres de campo, nunca valores; un país inválido o un obligatorio vacío se rechaza. |
| **L2** | Paquetes: `legal_packages`, máquina de estados, propuesta al pasar a `Cliente`, matriz como config versionada, aviso/estado en el lead, `legal.package_proposed/updated/cancelled`. | L1 | Pasar un lead a `Cliente` crea un paquete `proposed` con el conjunto de la matriz (origen de `leads.source`, tipo de cliente de L1); no se crea ni envía ningún documento; una segunda transición no lo duplica; salir de `Cliente` cancela un paquete sin aprobar; Seller/Viewer ven solo el estado. |
| **L3** | Puerta de aprobación: endpoint de aprobar solo Admin, lista de datos pendientes, `legal.package_approved`. | L2 | Un no-Admin recibe 403; la aprobación se bloquea mientras falten datos; ningún endpoint genera desde `proposed`; la entrada de auditoría no tiene contenido. |
| **L4** | Plantillas y generación: plantillas versionadas con `approved_by_legal`, render PDF, bucket privado + RLS, `legal_documents`, descarga con URL firmada, `legal.document_generated/regenerated/downloaded`. | L3, Q6, revisión legal | Una plantilla sin revisar se niega a generar; el PDF se guarda en privado y ligado al lead; descargas solo por URL firmada de vida corta para Admin; `sha256` registrado; regenerar sustituye, nunca sobrescribe; el bucket no es legible públicamente (test). |
| **L5** | Entrega por Correo: «Preparar email» crea un borrador con adjuntos; «Marcar como enviado»; `legal.draft_created`, `legal.document_sent`. | L4 | No se envía nada sin que Ociel pulse Enviar en Correo (test de que ninguna ruta de código llama al envío de Resend); el borrador contiene solo los PDF aprobados; el paquete pasa a `sent` solo por acción de Admin; la auditoría guarda ids y recuentos. |
| **L6** | Subida de copia firmada (flujo manual AutoFirma): subir PDF firmado, `legal.document_signed`, estado en el paquete. | L4 | Admin sube un PDF ligado al paquete; se guarda en privado; se conserva el original. |
| **L7** | E2E (Admin, Seller, Viewer), accesibilidad, i18n ES/EN, actualizar el estado en los docs. | L1–L6 | Matriz de roles verificada de extremo a extremo; docs pasados de «propuesto» a implementado. |
| **Lx** | **Futuro:** firma integrada, entrega por portal del cliente, variantes de facturación extranjero/UE, enum de origen normalizado, reglas de retención. | Decisiones Q3, Q5, Q7, Q9 | Cada una con su spec. |

## 13. Criterios de aceptación (v1, global)

1. Pasar un lead a `Cliente` nunca genera ni envía nada; solo crea un paquete `proposed` y su evento de auditoría.
2. Solo un Admin puede aprobar, generar, preparar el borrador y marcar como enviado; Seller y Viewer reciben 403 y no pueden leer documentos ni datos fiscales.
3. Sin aprobación no existe ningún documento del lead; sin que Ociel pulse Enviar en Correo, nada sale de GDW.
4. El conjunto propuesto sigue la matriz confirmada y Ociel puede cambiarlo antes de aprobar.
5. La generación se bloquea si faltan datos fiscales obligatorios o la plantilla no está aprobada por el agente legal.
6. Los documentos están en un bucket privado, ligados al lead, inmutables y versionados.
7. Cada paso produce un evento de auditoría `entidad.verbo` sin contenido del documento, sin NIF/CIF/VAT y sin direcciones.

## 14. Preguntas abiertas para Ociel

1. **Matriz (Q1).** ¿Es correcto el mapeo origen × tipo de cliente propuesto en la sección 4? En concreto: ¿qué filas llevan (a), (b), (c) y cuáles la combinación (d)? **PROPUESTA, pendiente de confirmar.**
2. **RGPD para leads de la landing (Q2).** ¿Basta la aceptación de la política de privacidad en el formulario de galladev.com para necesitar menos (o nada) de la información de tratamiento de datos (hipótesis H1), o quieres (a) para todos? ¿El formulario registra la aceptación (fecha, versión de la política)?
3. **Valores de origen (Q3).** ¿Qué valores de `source` usarás además de `web-galladev` (p. ej. `manual`, `email`, `referido`, `upwork`…)? ¿Lista normalizada o texto libre?
4. **Ubicación de los datos fiscales (Q4).** ¿Tabla aparte `client_fiscal_data` (propuesta) o columnas en `leads`? ¿Se reutiliza `companyName`/`address` del lead como valor inicial?
5. **Clientes extranjeros y UE (Q5).** ¿Necesitas otros documentos para ellos (tratamiento del IVA, operaciones intracomunitarias) o solo información de facturación? ¿«Sin retención» es la única diferencia?
6. **Motor de PDF (Q6).** ¿Chromium headless, una librería de PDF o un servicio externo? ¿Requisitos de maquetación o marca (logo, tipografías)? Idiomas: ¿solo ES, o ES y EN?
7. **Firma (Q7).** ¿Vale el flujo manual con AutoFirma en v1? ¿Firmará también el cliente (contrafirma) y debe GDW guardarla?
8. **RBAC (Q8).** ¿Puede un Seller ver los datos fiscales o los PDF de sus propios clientes, o se queda en solo el estado (propuesta)? ¿Debe el Viewer ver el estado?
9. **Retención (Q9).** ¿Cuánto tiempo se conservan los documentos generados y los datos fiscales, y cómo encaja con la retención de datos personales existente (12 meses / 6 años)?
10. **Casos límite del disparador (Q10).** Si un lead vuelve a `Cliente` tras un paquete anterior, ¿se propone un paquete nuevo o se reutiliza el previo? ¿Un cambio masivo a `Cliente` debe crear varias propuestas?
11. **Texto del email (Q11).** ¿Quién redacta asunto y cuerpo del email, y en qué idiomas? ¿Qué buzón lo envía (`ociel@`)?
12. **Flujo con el agente legal (Q12).** ¿Cómo se registra la aprobación de una plantilla (nombre, fecha, versión) para que el sistema pueda exigir la puerta?

Hasta que se responda: no empieza ningún trabajo; Correo, leads y el registro de auditoría siguen como están.
