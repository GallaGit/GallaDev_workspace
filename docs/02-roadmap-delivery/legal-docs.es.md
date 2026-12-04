# Paquete de documentación legal automatizada — Requisito futuro

> **Estado:** propuesto, no implementado · requisitos de Ociel más la orientación de los agentes legal y fiscal del 2026-12-04; el resto es borrador pendiente de validación · **Actualizado:** 2026-12-04
> **No presentar como comportamiento actual:** no existen tabla de paquetes legales, bucket `legal-documents`, rutas `/api/legal/*`, generación de PDF, facturación ni campos fiscales en los leads. Solo documentación: sin código ni migraciones.
> **No es asesoramiento legal.** Esta spec define un **sistema**. Las reglas de las secciones 4–6 y 11 son **orientación de los agentes legal y fiscal de Ociel** (criterio legal/fiscal 2026-12-04), recogida aquí para que el sistema la implemente. Los puntos marcados **[VERIFICAR]** no están confirmados y deben verificarse antes de usarse. El contenido de las plantillas debe revisarlo el agente del departamento legal de Ociel antes de cualquier uso (sección 13).
> Versión en inglés: [`legal-docs.md`](./legal-docs.md).

## 1. Contexto y objetivo

Cuando un lead se convierte en cliente, Ociel (autónomo programador en Valencia) debe entregar un conjunto de documentos legales y fiscales. Hacerlo a mano es lento y fácil de olvidar. El objetivo es un **paquete documental** que GDW propone, Ociel aprueba, GDW genera en PDF finales, Ociel firma, y Ociel revisa y envía desde Correo.

Principio: **humano en el bucle en cada paso hacia el exterior.** GDW prepara; Ociel decide, firma y envía.

### Qué existe hoy

| Pieza | Hecho actual |
| --- | --- |
| Estado del lead | `LEAD_STATUSES` en `src/lib/domain/lead.ts` incluye `Cliente` (el antiguo `Contratado` se mapea a él). Los cambios pasan por `PATCH /api/leads/:id` y se auditan como `lead.status_changed`. |
| Origen del lead | Columna `leads.source` (`text`, nullable, creada en `20260913152449_init_leads.sql`; `Lead.source: string \| null`). Texto libre: sin enum ni check. |
| Ingesta de la landing | `POST /api/ingest/lead` fija `source = "web-galladev"` (`INGEST_SOURCE` en `src/lib/ingest/validate-ingest.ts`). Otros canales (manual, email, referido, plataformas freelance) tienen lo que escriba el usuario, o nulo. |
| Datos fiscales | Ninguno. Los leads tienen `companyName`, `address`, `postalCode`, `city`, `province`, `email`, `phone`, pero no NIF/CIF/VAT, tipo de cliente ni país. |
| Facturación | Ninguna. GDW no emite facturas. |
| Email | Correo (`/correo`, Resend) con borradores (`email_drafts`) y bucket privado de adjuntos `email-attachments` (`EMAIL_ATTACHMENTS_BUCKET`). Ver [`company-email.es.md`](./company-email.es.md). |
| Auditoría | `public.audit_log`, nombres `entidad.verbo`, escritura solo desde servidor con `logAudit`, `lead_id` para que un Seller vea los eventos de sus leads. Ver [`audit-trail.es.md`](./audit-trail.es.md). |
| Retención | Existe un job de retención de datos (`20261020100000_data_retention.sql`). |
| Roles | `public.app_role`: `Admin`, `Seller`, `Viewer`. |

### Fuera de alcance (v1)

- Sin código, migraciones ni dependencias en esta PR; sin cambios en `docs/security`.
- Sin texto legal en esta spec ni interpretación legal automática: el sistema aplica las reglas de la sección 4; la redacción es del agente legal.
- Sin Verifactu nativo y sin guardar el certificado de Ociel (secciones 5 y 8).
- Sin envío automático de nada, nunca (sección 9).
- Sin TicketBAI (solo País Vasco; no aplica).
- Sin entrega por portal del cliente (ver [`client-portal.es.md`](./client-portal.es.md)); puede ser un canal posterior.

## 2. Glosario

| Término | Significado |
| --- | --- |
| **Paquete** | Conjunto de documentos propuesto para un lead cuando pasa a cliente. Un lead puede tener varios paquetes con el tiempo. |
| **Plantilla** | Fuente Markdown/HTML versionada para un tipo de documento e idioma. |
| **Aprobación** | La acción explícita de Admin que autoriza la generación. |
| **Origen** | `leads.source`: `web-galladev` (landing) u otro valor. Solo afecta a la redacción del art. 14 (sección 4). |
| **Aviso al cliente** | La información del art. 13 RGPD (un texto corto, igual para todos los orígenes). |
| **Contrato de encargado** | Contrato de encargado del tratamiento, art. 28 RGPD. |
| **ROI** | Registro de Operadores Intracomunitarios (modelo 036). |
| **VIES** | Servicio de la UE que valida números de IVA. |
| **Acuse** | Prueba de que el cliente recibió un documento (registro de entrega o una aceptación registrada). |

## 3. Disparador y puerta con humano en el bucle

1. Un lead pasa a `Cliente` (flujo actual). Esto **solo propone** un paquete: GDW crea un paquete en estado `proposed`, calcula el conjunto de documentos con las reglas de la sección 4 y muestra un aviso en el lead. No se genera, guarda ni envía nada.
2. Si faltan datos obligatorios (sección 6) o el caso está bloqueado (ROI, sección 5), el paquete se queda en `proposed` con una lista de lo que falta o del motivo del bloqueo.
3. Un **Admin** (Ociel) revisa la propuesta, responde la casilla de encargado (sección 4) y pulsa **Aprobar**. Solo entonces se habilita la generación.
4. La aprobación es una acción explícita aparte (`POST`, solo Admin, CSRF y rate limit como el resto de mutaciones). Pasar a `Cliente` nunca aprueba; aprobar nunca cambia el estado del lead.
5. Si el lead sale de `Cliente` antes de aprobar, el paquete pasa a `cancelled`. Tras aprobar, salir de `Cliente` no borra los documentos generados.

Máquina de estados (propuesta):

`proposed` → `approved` → `generated` → `signed` (PDF firmados subidos y verificados) → `drafted` (en Correo) → `sent` (marcado por Ociel) · `cancelled` desde `proposed`/`approved`. Un paquete sin documentos que requieran la firma de Ociel salta `signed`.

### Auditoría (sin contenido)

Cada paso se registra en `audit_log` con `entity = legal_package` (o `legal_document`, `invoice_data`), `entity_id` y `lead_id`. Nombres `entidad.verbo`. **Nunca** se guarda: contenido de documentos, NIF/CIF/VAT, direcciones, cuerpos de email ni el cuerpo de la respuesta de VIES; solo ids, tipos de documento, versiones de plantilla, recuentos, hashes y estado.

| Acción | Cuándo | Diff / `meta` |
| --- | --- | --- |
| `legal.package_proposed` | El lead llega a `Cliente` y se crea un paquete | `meta`: `documents` (tipos), `rulesVersion`, `missingFields` (nombres), `blocked` (código) |
| `legal.package_updated` | Cambia el conjunto, la casilla de encargado o los datos fiscales antes de aprobar | solo nombres de campo |
| `legal.package_blocked` | Una regla bloquea el caso (p. ej. inversión del sujeto pasivo UE sin ROI) | `meta.reason` (código) |
| `legal.package_approved` | Admin aprueba | `meta`: `documents` (tipos) |
| `legal.package_cancelled` | El lead salió de `Cliente` antes de aprobar, o Admin cancela | `meta.reason` |
| `legal.vies_checked` | Se ejecuta la validación VIES | `meta`: `valid`, `country`, `checkedAt`, `proofSha256` |
| `legal.document_generated` | Se genera un PDF final | `meta`: `type`, `templateVersion`, `sha256`, `size` |
| `legal.document_regenerated` | Regenerado tras cambio de datos/plantilla | igual, más `supersedes` |
| `legal.document_downloaded` | Admin descarga (se emite URL firmada) | `meta`: `type` |
| `legal.document_signed` | Ociel sube un PDF firmado y la verificación pasa | `meta`: `type`, `sha256`, `signatureLevel` |
| `legal.signature_rejected` | El PDF subido no está firmado, está alterado o no coincide con el generado | `meta.reason` |
| `legal.acceptance_recorded` | Se guarda la aceptación o el acuse del cliente | `meta`: `type`, `method` (`countersign`, `click`, `email`, `delivery_log`) |
| `legal.draft_created` | Se crea el borrador en Correo con los documentos firmados | `meta`: `draftId`, nº de documentos |
| `legal.document_sent` | Ociel marca el paquete como enviado tras enviarlo desde Correo | `meta`: `messageId`, nº de documentos |
| `invoice.data_prepared` | Se crean los datos de factura inmutables | `meta`: `number`, `kind` (`invoice`, `rectifying`), `sha256` |
| `invoice.exported` | Datos de factura exportados a la herramienta externa | `meta`: `number` |

El check de formato de `action` ya admite `entidad.verbo`; no se espera cambio ahí.

## 4. Documentos según el caso (criterio legal/fiscal 2026-12-04)

Orientación de los agentes legal y fiscal. Sustituye a la matriz propuesta anterior. No es asesoramiento legal; la redacción y las condiciones siguen siendo del agente legal.

### Documentos

| Documento | Cuándo | Notas |
| --- | --- | --- |
| **Aviso al cliente, art. 13 RGPD** | **Siempre** que intervenga una persona física: particular, autónomo o persona de contacto de una empresa. | **Un único aviso corto, el mismo para todos los orígenes.** La aceptación de privacidad de la landing **no basta**: la base jurídica es el contrato y las obligaciones legales (art. 6.1.b/c) y hay que informar de las finalidades nuevas. El cliente **no firma**; **basta la prueba de entrega (el log de Resend)**. |
| **Redacción del art. 14 RGPD** | Cuando los datos llegaron por **referido o plataforma** y no del propio cliente. | Indicar de dónde proceden. Entregar en **1 mes** o en el **primer contacto**. Es una variante del aviso, no un documento nuevo. |
| **Contrato de encargado, art. 28 RGPD** | **Solo** cuando Ociel vaya a tratar datos personales del cliente (su tienda, base de datos, CRM). | GDW lo pregunta con una casilla: **«¿accederé a datos personales del cliente?»** (sin valor por defecto; el paquete no se puede aprobar hasta responder). Requiere **aceptación de ambas partes**. |
| **Condiciones del servicio** | **Siempre.** | Requiere **aceptación de ambas partes**. |
| **Extras de consumidor** (TRLGDCU) | **Particulares (consumidores).** | Información precontractual (arts. 60 y 97) más el **derecho de desistimiento de 14 días** en contratos a distancia, con **solicitud expresa** si el trabajo empieza antes. Los **consumidores de la UE** pueden tener la protección de su país (Roma I, art. 6) **[VERIFICAR]** caso por caso. |
| **Carta IRPF 7 %** (art. 95.1 RIRPF) | **Solo** empresas y autónomos españoles. | Contenido mínimo abajo. GDW **deja de generarla desde 2029** (tipo 15 %). El pagador debe conservarla firmada, así que conviene firma; se guarda el acuse. |
| **Información de facturación / facturas** | Siempre, según tipo de cliente (sección 5). | Siempre **facturas completas**, nunca simplificadas. |

**Contenido mínimo de la carta IRPF:** profesional (nombre completo, NIF, domicilio fiscal); pagador (razón social, NIF); declaración de la fecha de inicio de actividad y de **no haber ejercido actividad profesional el año anterior**; 7 % el año de inicio y los dos siguientes (**2026–2028**); cita del **art. 95.1 RIRPF**; lugar, fecha y firma.

### Matriz de decisión — criterio legal/fiscal 2026-12-04

El origen no cambia el paquete; solo cambia la redacción del art. 14. Las filas son tipos de cliente.

| Tipo de cliente | Aviso (art. 13) | Encargado (art. 28) | Condiciones | Extras consumidor | Carta IRPF 7 % | Tratamiento de factura (sección 5) |
| --- | --- | --- | --- | --- | --- | --- |
| Empresa / autónomo ES | Sí | Si casilla = sí | Sí | No | **Sí** | IVA 21 % + «Retención IRPF 7 % (art. 95.1 RIRPF)» |
| Particular ES | Sí | Si casilla = sí | Sí | **Sí** | No | IVA 21 %, sin retención |
| Empresa UE, VAT válido en VIES | Sí (persona de contacto) | Si casilla = sí | Sí | No | No | Sin IVA español, inversión del sujeto pasivo. **Bloqueado hasta confirmar ROI** |
| Empresa UE, sin VAT válido | Sí | Si casilla = sí | Sí | Ver Q13 | No | Tratada como particular: IVA 21 % |
| Empresa no UE | Sí (persona de contacto) | Si casilla = sí | Sí | No | No | «Operación no sujeta a IVA (art. 69.Uno.1º LIVA)» |
| Particular no UE | — | — | — | — | — | **Marcar para revisión manual**; no se propone nada automáticamente |

Efecto del origen (el único): cuando `leads.source` indica referido o plataforma, el aviso usa la redacción del **art. 14**; para la landing y los canales directos usa el art. 13. `web-galladev` es el único valor de landing hoy; qué valores de `source` cuentan como «referido» o «plataforma» es Q3. Un `source` nulo o desconocido se trata como directo (art. 13) y se marca para que Ociel lo confirme.

Reglas:

- Las reglas son **config versionada** (`rulesVersion`), no código fijo, para que un cambio de criterio no exija cambiar código. Ociel puede ajustar el conjunto por paquete antes de aprobar (auditado).
- «Español» se decide por `country = ES` más el tipo de cliente; nunca se deduce del formato del VAT.
- La regla del año va en la config: la carta IRPF no se ofrece si la fecha del paquete es 2029 o posterior.

## 5. Facturación y Verifactu

### Tratamiento de factura por tipo de cliente

| Tipo de cliente | Tratamiento |
| --- | --- |
| Empresa / autónomo ES | IVA 21 % y línea **«Retención IRPF 7 % (art. 95.1 RIRPF)»**. |
| Particular ES | IVA 21 %, sin retención. |
| Empresa UE con VAT **válido en VIES** | Sin IVA español; **«Inversión del sujeto pasivo»** (art. 6.1.m RD 1619/2012) citando el VAT del cliente. Requiere que Ociel esté dado de alta en el **ROI (modelo 036)** y presente el **modelo 349**. **Ociel NO está en el ROI hoy**, así que GDW **bloquea este caso** hasta que un ajuste confirme el alta en el ROI. Guardar la **prueba de la consulta VIES y su fecha**. |
| Empresa UE **sin** VAT válido | Tratada como particular (IVA 21 %). |
| Empresa no UE | **«Operación no sujeta a IVA (art. 69.Uno.1º LIVA)»**. |
| Particular no UE | **Marcar para revisión manual.** |

Siempre **facturas completas** (nunca simplificadas), con los campos obligatorios del **art. 6 RD 1619/2012**.

### Bloqueo por ROI

- Un ajuste (propuesto `legal.roi_registered`, solo Admin, por defecto `false`) registra que Ociel está en el ROI. Mientras sea `false`, el caso UE con VIES válido está **bloqueado**: el paquete muestra el motivo, no se aprueba ni genera nada con ese tratamiento y se audita `legal.package_blocked`.
- Activar el ajuste se audita (`settings.changed`); no cambia retroactivamente paquetes existentes.
- La presentación del modelo 349 queda fuera de GDW (la hace Ociel); la spec solo se lo recuerda en el mensaje del caso bloqueado.

### Validación VIES

Ejecutar VIES para todo VAT de la UE antes de elegir el tratamiento. Guardar el resultado (válido/no, país, marca de tiempo) y la prueba (la respuesta o el identificador de consulta) en el bucket privado, con su `sha256`. Si VIES no está disponible, el paquete se queda en `proposed` («no se puede verificar»); nunca se presupone validez.

### Verifactu (RD 1007/2023)

Si GDW emite facturas, es un **sistema informático de facturación** según el RD 1007/2023. El plazo se aplazó por el **RDL 43/2026** a **antes del 6 oct 2028**. Requisitos: **facturas inmutables** (correcciones solo mediante **facturas rectificativas**), **registro encadenado por hash**, **código QR** y la **leyenda VERI*FACTU**.

- **Diseñar ya:** datos de factura y numeración inmutables, rectificativas como única vía de corrección, serie monótona sin huecos y guardar el hash del registro anterior para poder añadir la cadena después.
- **v1 recomendada:** GDW **prepara los datos de la factura**; **la factura se emite con una herramienta externa compatible con Verifactu** (Q14, sigue abierta). GDW guarda el PDF/número emitido como referencia, no como registro legal. Ociel investigará la herramienta; solo ejemplos, **sin recomendación**: Holded, Quipu. El plazo es **antes del 6 oct 2028**.
- **Fase futura:** Verifactu nativo (registro, cadena de hash, QR, leyenda) con su propia spec.
- **TicketBAI no aplica** (solo País Vasco).

Las facturas **no** necesitan firma; firmarlas es opcional (integridad, art. 10 RD 1619/2012).

## 6. Datos del cliente requeridos (por tipo)

| Tipo de cliente | Obligatorio | Recomendado / opcional |
| --- | --- | --- |
| Empresa / autónomo ES | Razón social, NIF, domicilio completo, email de facturación | — |
| Particular ES | Nombre, domicilio | NIF recomendado, opcional |
| Empresa UE | Razón social, VAT con prefijo de país, domicilio, **prueba VIES** | — |
| Empresa no UE | Razón social, identificador fiscal, domicilio, país, **prueba de actividad empresarial** | — |
| Particular no UE | Revisión manual | — |

Común: tipo de cliente y país (ISO 3166-1 alfa-2) son siempre obligatorios, y también la respuesta de la casilla del contrato de encargado (sección 4). Si faltan datos se bloquea la aprobación y la propuesta lista lo que falta.

Hoy `leads` tiene `companyName`, `address`, `postalCode`, `city`, `province` (datos comerciales, a menudo de scraping). **No** se asumen como datos fiscales: los campos fiscales se introducen o confirman explícitamente.

### Dónde guardarlos (PROPUESTA, migración futura)

Opción A (propuesta): una **tabla aparte** `client_fiscal_data`, una fila por lead (`lead_id` único, FK), con los campos de arriba, `vies_status`, `vies_checked_at`, `vies_proof_path`, `updated_by`, `updated_at`. Motivos: aísla datos sensibles, RLS más estricta que la de `leads` (toda la fila de `leads` la leen todos los roles) y los listados no los arrastran.

Opción B: columnas en `leads`. Más simple, pero expone los datos fiscales a todo rol que lea el lead y amplía exportaciones y el alcance del asistente de IA. **Decidido (Q4, 2026-12-04): Opción A**, una tabla aparte `client_fiscal_data` ligada al lead (FK `lead_id`); `leads` no se modifica.

En cualquier caso:

- **Es una migración futura**, no forma parte de esta PR; toda migración la aplica Ociel a mano antes del despliegue (convención del repo).
- La casilla de encargado (`processes_client_personal_data`, booleano nullable, nulo = sin responder) vive en el paquete, no en el lead.
- La validación de formato NIF/CIF/VAT es orientativa (avisa, no bloquea); VIES es la autoridad para el VAT de la UE.
- Los datos fiscales quedan **excluidos** de los diffs de auditoría (solo nombres de campo), de las herramientas del asistente de IA, de las exportaciones de leads y de los logs.

## 7. Generación

- **Plantillas:** versionadas, Markdown o HTML con marcadores (`{{legalName}}`, `{{taxId}}`…), por tipo de documento e idioma (ES primero, EN opcional). Una plantilla tiene `id`, `type`, `language`, `version`, `status` (`draft`, `approved`), `approved_by_legal`. Solo las plantillas con `approved_by_legal` se pueden usar (sección 13).
- **PDF finales:** cada documento se genera **completamente rellenado**. Editar tras firmar rompe la firma, así que cualquier cambio posterior a la generación produce un documento **nuevo** que sustituye al anterior, y el paso de firma empieza de nuevo para él.
- **Render:** HTML → PDF en servidor. El motor es Q6. Los marcadores se escapan; durante el render no se descargan recursos remotos (SSRF).
- **Almacenamiento:** Supabase Storage, **bucket privado** nuevo (propuesto `legal-documents`, variable de entorno tipo `LEGAL_DOCUMENTS_BUCKET`), nunca público. Ruta `leads/{leadId}/{packageId}/{type}-v{templateVersion}.pdf` (copias firmadas `…-signed.pdf`). Acceso solo mediante URLs firmadas de vida corta emitidas por el servidor tras comprobar RBAC. La RLS de `storage.objects` deniega a todos salvo al service role (misma postura que `email-attachments`).
- **Vínculo con el lead:** cada documento generado es una fila (propuesta `legal_documents`: `id`, `package_id`, `lead_id`, `type`, `template_id`, `template_version`, `storage_path`, `sha256`, `size`, `signed_path`, `signed_sha256`, `created_by`, `created_at`, `supersedes`). Tabla de paquetes (propuesta `legal_packages`): `id`, `lead_id`, `status`, `rules_version`, `document_types`, `processes_client_personal_data`, `proposed_by`, `approved_by`, `approved_at`, marcas de tiempo. Aceptaciones (propuesta `legal_acceptances`: `document_id`, `method`, `accepted_at`, `evidence_path`/`evidence_sha256`). Solo boceto, **no** una migración; todas con RLS.
- **Inmutabilidad:** un PDF generado no se edita; las versiones antiguas se conservan por trazabilidad.
- **Idempotencia:** generar dos veces el mismo paquete no duplica documentos salvo que cambien datos o versión de plantilla.
- **Datos de factura:** registro inmutable aparte (propuesta `invoice_data`: número, serie, tipo, `rectifies`, copia de los datos del cliente, líneas, impuestos, retención, texto de tratamiento, `prev_hash`, `hash`, `created_at`); sin UPDATE ni DELETE (trigger/RLS), correcciones solo con filas `rectifying`.

## 8. Firma

**NO guardar el certificado personal FNMT de Ociel en Vercel ni en Supabase** (ni su clave ni su contraseña). También da acceso a Hacienda y a la Seguridad Social.

### Flujo v1 (firma fuera de la app, verificación dentro)

1. GDW genera los **PDF finales** (sección 7).
2. Ociel los descarga y los **firma por lotes en local con AutoFirma** (PAdES; firma avanzada basada en certificado cualificado).
3. Ociel **sube los PDF firmados** a GDW (solo Admin).
4. GDW **verifica** cada subida: es un PDF con firma, el contenido firmado coincide con el documento generado (los bytes originales son la base sin modificar de la revisión firmada) y el archivo no está vacío ni alterado. Un fallo es `legal.signature_rejected`; un acierto es `legal.document_signed`.
5. Solo cuando todos los documentos que requieren la firma de Ociel están verificados, GDW crea el **borrador en Correo** (sección 9).

La verificación aquí comprueba estructura e integridad, no validez legal; la validación completa de la cadena del certificado es parte de la orientación del agente legal y una mejora futura (Q7b).

### Niveles de firma

- Una **firma simple** tiene valor legal, pero la carga de la prueba recae en Ociel.
- AutoFirma con **certificado FNMT en software** es una firma **avanzada**, no estrictamente **cualificada** **[VERIFICAR]**.

### Opción futura

Un **prestador cualificado de firma remota**, o un proveedor de firma (**Signaturit** / **DocuSign**) por API, **con Ociel aprobando cada firma** (sin firma desatendida). Necesita su propia spec y revisión legal.

### Firma y acuse del cliente

| Documento | Qué debe hacer el cliente | Qué guarda GDW |
| --- | --- | --- |
| Contrato de encargado (art. 28) | **Aceptar** (contrafirma, aceptación por clic con registro, o aceptación expresa por email) | La aceptación (método, marca de tiempo, hash de la evidencia) |
| Condiciones del servicio | **Aceptar** (mismas opciones) | Igual |
| Aviso art. 13 / 14 | Nada; basta la **prueba de entrega** | La referencia al log de Resend |
| Carta IRPF 7 % | **Acuse** (el pagador debe conservarla firmada) | El acuse o la prueba de entrega |
| Facturas | Nada; firma opcional | Número y hash |

**Decidido (Q15, 2026-12-04):** la aceptación del contrato de encargado (art. 28) y de las condiciones es un clic **«Estoy de acuerdo»** con un **registro de evidencias**: marca de tiempo, versión y hash del documento, IP, user agent y email. El agente legal confirma que es uno de los mecanismos válidos. El cliente abre desde el email un enlace de un solo uso y con caducidad (sin cuenta en GDW), ve el documento exacto y hace clic; el registro es solo de añadir.

## 9. Entrega (Correo, sin envío automático)

1. Con todos los PDF firmados requeridos verificados, Admin pulsa **Preparar email**. GDW crea un **borrador** en Correo (`email_drafts`, buzón Resend), dirigido al email del cliente, con los PDF firmados adjuntos y asunto/cuerpo desde una plantilla (también revisada por el agente legal). El texto del aviso art. 13/14 puede ser el cuerpo o un adjunto (lo decide el agente legal).
2. Ociel abre el borrador en `/correo`, lo edita si hace falta y **lo envía manualmente**. GDW nunca llama por su cuenta al envío de Resend para un paquete legal; no hay programador, reintento de envío ni envío masivo.
3. Tras enviar, el paquete pasa a `sent` cuando Ociel lo confirma («Marcar como enviado» o desde el vínculo del mensaje enviado). La referencia al log de Resend se guarda como **prueba de entrega** de los avisos.
4. Los adjuntos usan el mecanismo existente (`outbound-attachments*`) y sus límites (50 MB por archivo hoy); si llega el antivirus de [`email-rich-editor.es.md`](./email-rich-editor.es.md), aplican sus reglas.
5. El borrador nunca lleva datos fiscales al log de auditoría, solo ids.

## 10. RBAC

| Acción | Admin | Seller | Viewer |
| --- | --- | --- | --- |
| Ver el **estado** del paquete en el lead (estado, tipos de documento) | Sí | Solo en sus leads | Sí (solo lectura) |
| Ver documentos, datos de factura o datos fiscales (PDF, NIF/CIF/VAT, dirección, prueba VIES) | Sí | **No** (decidido; Q8) | **No** (decidido; Q8) |
| Editar datos fiscales, casilla de encargado, ajuste ROI | Sí | No | No |
| Ajustar el conjunto de documentos | Sí | No | No |
| **Aprobar** | **Sí** | No | No |
| Generar, subir PDF firmados, preparar borrador, **enviar**, preparar datos de factura | **Sí** | No | No |

Reglas:

- Se aplica en servidor (rutas y RLS), no solo en la UI. El endpoint de estado devuelve estado y **tipos** de documento, nunca campos fiscales ni rutas de storage, para no-Admin.
- La comprobación de Admin sigue el patrón existente de mutaciones solo Admin (`profiles.role` con la comprobación de `session_epoch`); otros roles propuestos en otras specs (p. ej. Dev) no tienen acceso. La cuenta demo tampoco.
- La visibilidad en auditoría sigue las reglas de enmascarado existentes.

## 11. Retención (criterio legal/fiscal 2026-12-04)

| Dato | Conservar |
| --- | --- |
| Facturas | Al menos **4 años** (art. 66 LGT); **recomendado 6**. |
| Carta IRPF 7 % | **2026–2028 más 4 años**. |
| Contrato de encargado y condiciones | Duración del servicio **más 5 años** (art. 1964.2 CC). |
| Prueba de entrega art. 13/14 | Mientras se traten los datos **más 3 años**. |
| Leads no convertidos | **12 meses** (job existente). |

Pasado el plazo: **bloquear y después borrar** (art. 32 LOPDGDD). Implementación: un `retain_until` por documento o registro calculado al crear según su tipo, un indicador de bloqueo (sin uso, acceso restringido) antes del borrado definitivo y un gancho en el job de retención existente (`20261020100000_data_retention.sql`). El job no debe borrar los documentos ni los datos de factura de un lead mientras corra un plazo, aunque el propio lead se purgue: el documento conserva solo lo necesario. Cómo interactúa con la purga de leads actual es un detalle de diseño de L9. Los borrados se auditan por tipo y recuento, nunca contenido.

## 12. Riesgos

- **Corrección legal.** Reglas o plantillas erróneas o desactualizadas son responsabilidad de Ociel. Mitigación: orientación fechada y versionada (`rulesVersion`), puntos [VERIFICAR] siempre visibles, puerta de revisión del agente legal, sin envío automático.
- **Exposición del certificado.** El certificado FNMT da acceso a Hacienda y a la Seguridad Social. Mitigación: nunca entra en GDW; la firma es local.
- **Exposición de datos sensibles.** Datos fiscales en tablas legibles por todos los roles, logs, auditoría, asistente de IA o exportaciones. Mitigación: tabla aparte, RLS, exclusiones, bucket privado.
- **Tratamiento de IVA erróneo.** Inversión del sujeto pasivo sin ROI, o un resultado VIES antiguo. Mitigación: bloqueo por ROI, prueba VIES con fecha guardada, revalidar si es antigua (Q13b).
- **Incumplimiento de Verifactu** si los datos de factura son mutables. Mitigación: numeración inmutable y rectificativas desde el inicio; herramienta externa en v1.
- **Rotura de la firma.** Editar tras firmar. Mitigación: solo PDF finales, sustituir en vez de editar.
- **Cambios de estado repetidos.** `Cliente` → otro → `Cliente` podría duplicar paquetes. Mitigación: como máximo un paquete abierto por lead.
- **El render de PDF como superficie de ataque** (SSRF, inyección de HTML desde datos del lead). Mitigación: escapar marcadores, sin red durante el render.
- **Conflictos de retención.** Retención fiscal frente a la purga de leads. Mitigación: sección 11.
- **Fin del 7 %.** Desde 2029 el tipo es 15 % y la carta no se genera. Mitigación: regla del año en la config y aviso visible a finales de 2028.

## 13. Aviso legal y puerta de revisión

- Esta spec define el **sistema**, no es asesoramiento legal. Las secciones 4–6 y 11 recogen orientación de los agentes legal y fiscal de Ociel (2026-12-04); los puntos **[VERIFICAR]** no están confirmados.
- La spec no redacta cláusulas ni interpreta normas; aplica las reglas indicadas.
- **Toda plantilla** (documentos, asunto/cuerpo del email y cualquier texto mostrado al cliente) debe ser revisada y aprobada por el **agente del departamento legal de Ociel** antes de marcarse como utilizable. El sistema lo exige con un estado de plantilla; una plantilla sin revisar no puede generar documentos.
- La config de reglas (`rulesVersion`) queda sujeta a la misma revisión cada vez que cambie.

## 14. Fases (propuesta)

Cada fase es una PR pequeña con tests; toda migración se aplica a mano antes del despliegue.

| Fase | Alcance | Depende de | Criterios de aceptación |
| --- | --- | --- | --- |
| **L0** | Solo docs (esta spec y el enlace en `GDW_context`). | — | Spec revisada por Ociel; preguntas abiertas respondidas o aplazadas; sin código ni migración en la PR. |
| **L1** | Datos fiscales: migración (tabla `client_fiscal_data`, `leads` sin tocar), tipo de dominio, validación por tipo de cliente, UI de edición Admin, auditoría por nombres de campo, exclusión de exportaciones/IA. | L0 | Campos obligatorios exigidos por tipo de cliente (sección 6); `leads` no recibe columnas nuevas; un no-Admin no puede leerlos ni escribirlos (tests de API y RLS); la auditoría muestra nombres de campo, nunca valores; el particular no UE queda marcado para revisión manual. |
| **L2** | **Validación VIES y ajuste ROI:** consulta VIES con prueba y fecha guardadas; ajuste `legal.roi_registered` (apagado por defecto). | L1 | Un VAT válido guarda la prueba (hash, fecha) en el bucket privado; VIES caído deja el caso sin resolver, nunca «válido»; con ROI apagado el caso de inversión del sujeto pasivo queda **bloqueado** (test); `legal.vies_checked` no lleva cuerpo de respuesta. |
| **L3** | **Paquetes y reglas:** `legal_packages`, máquina de estados, propuesta al pasar a `Cliente`, reglas como config versionada (matriz de la sección 4), **casilla de encargado**, redacción art. 13 vs 14 según `leads.source`, aviso en el lead. | L1, L2 | Pasar a `Cliente` crea un paquete `proposed` con el conjunto de la matriz; nada se genera ni envía; variante art. 14 para referido/plataforma; contrato de encargado solo si casilla = sí; extras de consumidor solo para particulares ES; carta IRPF solo para empresa/autónomo ES y nunca desde 2029; una segunda transición no duplica; Seller/Viewer ven solo el estado. |
| **L4** | Puerta de aprobación: endpoint de aprobar solo Admin, lista de datos pendientes y casilla, `legal.package_approved`. | L3 | Un no-Admin recibe 403; la aprobación se bloquea mientras falten datos, la casilla esté sin responder o el caso esté bloqueado; ningún endpoint genera desde `proposed`; la entrada de auditoría no tiene contenido. |
| **L5** | Plantillas y generación de **PDF finales**: plantillas versionadas con `approved_by_legal`, render, bucket privado + RLS, `legal_documents`, descarga con URL firmada, auditoría. | L4, Q6, revisión legal | Una plantilla sin revisar se niega a generar; todo marcador rellenado o la generación falla; PDF en privado y ligado al lead; `sha256` registrado; regenerar sustituye, nunca sobrescribe; el bucket no es legible públicamente (test). |
| **L6** | **Subida y verificación de PDF firmados:** Admin sube los firmados; verificar firma presente y contenido coincidente; `legal.document_signed` / `legal.signature_rejected`; sin manejo de certificados. | L5 | Un PDF sin firma o alterado se rechaza; una copia PAdES del PDF generado se acepta y se guarda en privado; se conserva el original; el paquete pasa a `signed` solo cuando todos los documentos requeridos verifican; nunca se sube ni guarda certificado, clave ni contraseña (punto de revisión). |
| **L7** | Entrega por Correo y acuses: «Preparar email» crea un borrador solo desde PDF firmados verificados; «Marcar como enviado»; prueba de entrega guardada; aceptación del cliente por clic «Estoy de acuerdo» con registro de evidencias; `legal.draft_created`, `legal.document_sent`, `legal.acceptance_recorded`. | L6 | No se envía sin que Ociel pulse Enviar en Correo (test de que ninguna ruta llama al envío de Resend); borrador rechazado si falta un PDF firmado requerido; el enlace de aceptación es de un solo uso y con caducidad y guarda marca de tiempo, versión y hash del documento, IP, user agent y email en un registro solo de añadir (sin UPDATE/DELETE); una versión nueva del documento exige nueva aceptación; `sent` solo por acción de Admin; referencia al log de Resend guardada; la auditoría guarda ids y recuentos. |
| **L8** | **Datos de factura inmutables:** `invoice_data` con serie de numeración, rectificativas, encadenado por hash de registros, tratamiento por tipo de cliente, exportación a la herramienta externa compatible con Verifactu. | L1, L2; Q14 (elección de herramienta) antes de exportar | Imposible UPDATE o DELETE sobre registros emitidos (test); una corrección crea un registro rectificativo; numeración monótona y sin huecos; cada factura lleva los campos del art. 6 RD 1619/2012; el texto de tratamiento coincide con la sección 5 para cada tipo; `invoice.data_prepared` / `invoice.exported` auditados sin importes ni identificadores fiscales. |
| **L9** | Retención: `retain_until`, bloquear y luego borrar, gancho en el job de retención, auditoría por tipo y recuento. | L5, L8 | Los plazos coinciden con la sección 11; los documentos dentro de un plazo sobreviven a la purga del lead según lo indicado; borrados auditados sin contenido. |
| **L10** | E2E (Admin, Seller, Viewer), accesibilidad, i18n ES/EN, actualizar el estado en los docs. | L1–L9 | Matriz de roles verificada de extremo a extremo; docs pasados de «propuesto» a implementado. |
| **Lx** | **Futuro:** Verifactu nativo (registro, cadena de hash, QR, leyenda) antes del **6 oct 2028**; firma remota o por proveedor (Signaturit/DocuSign) con aprobación por firma; validación de la cadena del certificado; entrega por portal del cliente; tipo del 15 % desde 2029. | Decisiones Q7b, Q14 (antes del **6 oct 2028**) | Cada una con su spec. |

## 15. Criterios de aceptación (v1, global)

1. Pasar un lead a `Cliente` nunca genera ni envía nada; solo crea un paquete `proposed` y su evento de auditoría.
2. Solo un Admin puede aprobar, generar, subir PDF firmados, preparar el borrador y marcar como enviado; Seller y Viewer reciben 403 y no pueden leer documentos ni datos fiscales.
3. Sin aprobación no existe ningún documento; sin que Ociel pulse Enviar en Correo nada sale de GDW.
4. El conjunto sigue la matriz de la sección 4; el origen solo cambia la redacción del art. 14; el contrato de encargado aparece solo cuando la casilla es sí.
5. El caso UE con VIES válido está bloqueado mientras el ajuste ROI esté apagado; se guardan la prueba VIES y su fecha.
6. Los documentos son finales, están en un bucket privado, ligados al lead, inmutables y versionados; las copias firmadas se verifican antes de crear cualquier borrador; no se guarda ningún certificado.
7. Los datos fiscales viven solo en `client_fiscal_data` (FK al lead); `leads` no cambia; solo Admin puede leerlos o ver los PDF.
8. La aceptación del cliente del contrato del art. 28 y de las condiciones es un clic registrado con registro de evidencias; los casos UE con inversión del sujeto pasivo siguen bloqueados.
9. Los datos de factura son inmutables, se corrigen solo con registros rectificativos y son exportables a una herramienta externa.
10. Cada paso produce un evento de auditoría `entidad.verbo` sin contenido de documento, sin NIF/CIF/VAT y sin direcciones.

## 16. Decisiones y preguntas abiertas

### Resueltas por la orientación legal/fiscal (2026-12-04)

- **Q1. Matriz.** Sustituida por la matriz de la sección 4. Ya no es origen × tipo de cliente sino solo tipo de cliente, y el origen solo afecta a la redacción del art. 14.
- **Q2. RGPD para leads de la landing.** La aceptación de privacidad de la landing **no basta**; el mismo aviso corto del art. 13 va a todos los orígenes (base jurídica art. 6.1.b/c). Basta la prueba de entrega (log de Resend); el cliente no firma.
- **Q5. Clientes extranjeros y UE.** Definido en las secciones 4–6 (UE con VIES válido: inversión del sujeto pasivo con bloqueo por ROI; UE sin VAT: como particular; empresa no UE: no sujeta; particular no UE: revisión manual).
- **Q7. Firma.** Sección 8: firma local por lotes con AutoFirma, PDF firmados subidos y verificados, certificado nunca guardado; firma remota o por proveedor como opción futura.
- **Q9. Retención.** Sección 11.

### Decisiones de Ociel (2026-12-04)

- **Q16. ROI.** Los clientes UE con inversión del sujeto pasivo **siguen bloqueados**: por ahora no se prevé el alta en el ROI. El ajuste `legal.roi_registered` sigue apagado; GDW no ofrece flujo alternativo.
- **Q4. Ubicación de los datos fiscales.** Una tabla aparte **`client_fiscal_data`** ligada al lead (FK `lead_id`). `leads` **no se modifica**. Si `companyName`/`address` del lead pueden precargarla sigue abierto (Q4b).
- **Q8. RBAC.** Seller y Viewer **no pueden** ver datos fiscales ni PDF por ahora; **solo Admin**. Siguen viendo el estado del paquete (estado y tipos de documento). Se revisa más adelante si Ociel quiere otra cosa.
- **Q15. Aceptación del cliente.** Clic **«Estoy de acuerdo»** con registro de evidencias (marca de tiempo, versión y hash del documento, IP, user agent, email) para el contrato del art. 28 y las condiciones; uno de los mecanismos válidos según el agente legal (sección 8).
- **Q14 sigue abierta.** Ociel investigará la herramienta externa compatible con Verifactu (ejemplos: Holded, Quipu; sin recomendación). Plazo: antes del 6 oct 2028.

### Preguntas abiertas

4b. **Precarga (Q4b).** ¿Pueden `companyName`/`address` del lead precargar los datos fiscales como valor inicial?

3. **Valores de origen (Q3).** ¿Qué valores de `source` cuentan como «referido» o «plataforma» (redacción art. 14)? ¿Lista normalizada o texto libre? ¿Qué hacer con un `source` nulo (propuesta: art. 13 y marcar)?
6. **Motor de PDF (Q6).** ¿Chromium headless, una librería de PDF o un servicio externo? ¿Marca (logo, tipografías)? ¿Solo ES o ES y EN?
7b. **Profundidad de la validación de firma (Q7b).** ¿Basta la verificación de estructura/integridad en v1 o GDW debe validar la cadena del certificado? **[VERIFICAR]** el nivel avanzada vs cualificada de un certificado FNMT en software.
10. **Casos límite del disparador (Q10).** Si un lead vuelve a `Cliente` tras un paquete anterior, ¿se propone uno nuevo o se reutiliza el previo? ¿Un cambio masivo a `Cliente` debe crear varias propuestas?
11. **Texto del email (Q11).** ¿Quién redacta asunto y cuerpo, en qué idiomas y qué buzón lo envía (`ociel@`)? ¿El aviso va en el cuerpo o como adjunto?
12. **Flujo con el agente legal (Q12).** ¿Cómo se registra la aprobación de plantillas y reglas (nombre, fecha, versión) para que el sistema pueda exigir la puerta?
13. **Empresa UE sin VAT válido (Q13).** Se trata como particular a efectos de IVA; ¿deben aplicar también los extras de consumidor o solo el tratamiento de IVA? ¿Cada cuánto hay que revalidar un resultado VIES (Q13b)?
14. **Herramienta de facturación y numeración (Q14), ABIERTA.** Ociel está investigando la herramienta (ejemplos: Holded, Quipu; sin recomendación; plazo antes del 6 oct 2028). ¿Qué serie y formato de numeración, y quién es dueño de la serie (GDW o la herramienta)?
17. **Particulares no UE (Q17).** ¿Qué significa en la práctica «revisión manual» (quién decide, con qué plantilla)?

Hasta que se responda: no empieza ningún trabajo; Correo, leads y el registro de auditoría siguen como están.
