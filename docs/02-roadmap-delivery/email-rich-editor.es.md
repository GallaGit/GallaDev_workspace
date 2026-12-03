# Correo: editor de texto enriquecido y seguridad de contenido — Fase futura

> **Estado:** propuesto, no implementado · requisitos de Ociel; el resto es borrador pendiente de validación · **Actualizado:** 2026-12-03
> **No presentar como comportamiento actual:** hoy Correo redacta en **texto plano** (con firma de texto por buzón) y muestra el HTML entrante sanitizado en un iframe aislado. No hay editor enriquecido, ni imágenes en línea, ni firmas HTML, ni escaneo antivirus. Solo documentación: esta spec no trae código ni migraciones.
> Versión en inglés: [`email-rich-editor.md`](./email-rich-editor.md). Spec base (implementada): [`company-email.es.md`](./company-email.es.md).

## 1. Contexto, objetivo y no-objetivos

El módulo Correo (`/correo`) está implementado (ver [`company-email.es.md`](./company-email.es.md)). Su spec está cerrada, así que esta mejora vive en un archivo propio en lugar de ampliarla.

### Qué existe hoy

| Pieza | Hecho actual |
| --- | --- |
| Redactar / responder / reenviar | Cuerpo en texto plano vía Resend, Cc/Cco, adjuntos salientes (`outbound-attachments*.ts`). |
| Firma | Una firma de texto por buzón (`email_mailbox_signatures`, máx. 2000 caracteres, solo Admin), añadida como bloque `-- ` (`src/lib/email/signature.ts`). |
| HTML entrante | Sanitizado con `sanitize-html` al guardar y otra vez al servir (`src/lib/email/sanitize-email-html.ts`), en un iframe aislado sin scripts; las imágenes remotas no se cargan (`email-srcdoc.ts`). |
| Adjuntos | Los bytes entrantes se guardan en el bucket privado `email-attachments` (`EMAIL_ATTACHMENTS_BUCKET`); 50 MB por archivo. **Sin escaneo de malware.** |
| Auditoría | `email.received`, `email.replied`, `email.linked`, `email.archived` ([`audit-trail.es.md`](./audit-trail.es.md)). |

### Objetivo (fase futura)

Permitir que Admin y Seller escriban correos enriquecidos en Correo: formato, colores, enlaces, imágenes en línea y firmas HTML. Sin abrir agujeros de XSS, inyección de CSS, rastreo ni malware, en ambos sentidos (lo que enviamos y lo que mostramos).

### No-objetivos

- Sin implementación en este PR: ni código, ni migraciones, ni dependencias nuevas.
- No se toca `docs/security` (cualquier hallazgo SEC o actualización del modelo de amenazas se hace cuando se aborde el trabajo).
- Sin roles, buzones ni carpetas nuevos. Sin carpeta Spam.
- Sin paridad total con Gmail (editor de tablas, plantillas, combinar correspondencia, envío programado).
- Sin carga de imágenes remotas del correo entrante por defecto (ver sección 4).
- Sin cambios al contrato del webhook de entrada ni a Resend como único transporte.

## 2. Capacidades del editor (propuesto)

Motor: un editor sin interfaz como **Tiptap** (ProseMirror) o Lexical, limitado a las extensiones de abajo. La elección es Q1. El editor produce HTML; el servidor nunca se fía de él (sección 4).

| Área | v1 propuesta | Notas |
| --- | --- | --- |
| Formato | Negrita, cursiva, subrayado, tachado, títulos (H1–H3), listas con viñetas y numeradas, cita, salto de línea, regla horizontal. | Cada uno corresponde a una etiqueta de la allowlist del sanitizador. Sin tablas ni bloques de código en v1. |
| Colores | Color de texto y de fondo (resaltado) desde una **paleta fija** (unos 12 valores, incluida la marca GDW). | Se guarda como `style="color:#RRGGBB"` / `background-color:#RRGGBB`. Sin selector libre, sin `rgb()`, `var()`, `url()` ni colores con nombre. El servidor revalida contra la misma paleta. |
| Enlaces | Barra de herramientas + pegar. Solo `https:` y `mailto:`. | Se rechazan `javascript:`, `data:`, `vbscript:`, `file:`, `http:` (se sube a `https:` solo si el usuario confirma), URLs relativas al protocolo y URLs con caracteres de control o credenciales incrustadas. Salida: `rel="noopener noreferrer nofollow"` y `target="_blank"`. Normalizar con `new URL()` y comparar el protocolo ya parseado, nunca una regex sobre el texto crudo. |
| Imágenes en línea | Insertar desde archivo, arrastrar y soltar o pegar. Límites: solo JPEG, PNG, GIF, WebP (**sin SVG**); 5 MB por imagen; 10 imágenes y 20 MB en total por mensaje. | Validadas por magic bytes, recodificadas en servidor (quita EXIF y contenido activo) y escaneadas (sección 5). Opciones de entrega abajo. |
| Firmas | Firma enriquecida (formato, enlaces, un logo) por buzón (empresa) y por usuario (personal). | Ver sección 6 para quién edita qué. Mismo sanitizador que el cuerpo. Se añade en servidor al enviar, nunca se confía en el cliente. |
| Parte en texto plano | Siempre se genera una alternativa `text/plain` desde el HTML sanitizado. | Mejor entregabilidad y accesibilidad; Resend acepta `html` + `text`. |

### Entrega de imágenes en línea: tres opciones

| Opción | Cómo | Pros | Contras |
| --- | --- | --- | --- |
| **A. URL alojada** (Supabase Storage, lectura pública por una ruta dedicada o URL firmada de larga duración) | `<img src="https://…/storage/…">` | Simple; correo ligero; funciona en todos los clientes; fácil de escanear antes de publicar. | Archivos públicos; cualquiera con el enlace puede cargar la imagen; la URL debe ser impredecible; los clientes bloquean imágenes remotas; se rompe si luego se borra (retención). |
| **B. Adjunto CID** | `<img src="cid:logo">` + `attachments[].content_id` de Resend | Autocontenido; sin URL pública; la retención es la del correo. | Mensaje más pesado; algunos clientes lo muestran como adjunto; Resend limita el tamaño total; cada envío vuelve a leer los bytes. |
| **C. Híbrida** | Logo de firma e imágenes de marca alojadas (A); imágenes pegadas puntuales como CID (B). | Lo mejor de ambas; los logos son estables y cacheables. | Dos caminos de código. |

Propuesta: **C**, con un bucket **privado** para las subidas antes del envío (`email-inline-images`, nuevo, nunca público) y una ruta de **lectura pública** solo para logos de firma aprobados. Q2 pide a Ociel confirmarlo. Hoy solo existe el bucket privado `email-attachments`; este PR no crea ningún bucket.

Modelo guardado (boceto, no una migración): mantener `body_html` (sanitizado) y `body_text` en `email_messages` / `email_drafts`; añadir una tabla mensaje-a-recurso para imágenes en línea con `sha256`, `mime`, `size`, `scan_status`.

## 3. Flujo de redacción (propuesto)

1. El editor emite HTML. El cliente lo sanitiza para la **vista previa** (misma allowlist, con DOMPurify).
2. Al enviar, el `POST` manda el HTML al servidor. El servidor lo sanitiza de nuevo (la autoridad), valida enlaces, resuelve imágenes en línea, añade la firma, construye la parte en texto plano y solo entonces llama a Resend.
3. Los borradores (`email_drafts`) guardan el HTML **sanitizado**. Al restaurar un borrador se vuelve a sanitizar.
4. El envío se bloquea mientras alguna imagen o adjunto referenciado tenga `scan_status` distinto de `clean` (sección 5).

## 4. Estrategia de sanitización de HTML

Principio: **allowlist, en profundidad, en cada frontera**. El sanitizador del cliente es una comodidad; el del servidor es el control.

| Frontera | Dónde | Librería (propuesta) |
| --- | --- | --- |
| Vista previa del editor (cliente) | Navegador, antes de pintar la vista previa | DOMPurify, configuración estricta |
| Saliente, antes de Resend | Servidor, en el `POST` de redactar / responder / reenviar / guardar borrador | `sanitize-html` (ya está en el repo, fijado a 2.17.5 porque desde 2.17.6 es solo ESM en Vercel) |
| Entrante, al guardar | Servidor, al procesar el webhook | `sanitize-html` (existe) |
| Entrante, al servir | Servidor, antes de construir el `srcdoc` del iframe | `sanitize-html` (existe) |

Mantener `sanitize-html` en el servidor evita un segundo parser (DOMPurify necesita jsdom allí). Cliente y servidor leen **una sola definición compartida de la allowlist** (etiquetas, atributos, estilos, paleta) para que no se desalineen. Q3 pregunta si Ociel prefiere una sola librería.

**Allowlist (saliente, desde el editor).**

- Etiquetas: `p, br, div, span, strong, b, em, i, u, s, h1–h3, ul, ol, li, blockquote, hr, a, img`.
- Atributos: `a[href, title, rel, target]`, `img[src, alt, width, height]`. Nada más (sin `id`, `class`, `data-*`, ni `on*`).
- `style` solo para `color` y `background-color` con valores de la paleta (y `text-align` si listas/títulos lo necesitan). Cualquier otra propiedad o valor se descarta.
- Esquemas: `href` → `https`, `mailto`; `img[src]` → `https` (solo nuestro host de Storage) o `cid:`. Los URIs `data:` se descartan (inflan el mensaje y esquivan el escaneo).

**Siempre se eliminan.** `script`, `style`, `iframe`, `object`, `embed`, `form`, `input`, `button`, `meta`, `link`, `base`, `svg`, `math`, `video`, `audio`; todo manejador `on*`; `srcset`; comentarios condicionales `<!-- -->`; CSS `expression()`, `url()`, `@import`, `behavior`, `position`, `-moz-binding`; entidades HTML que decodifican a esquemas bloqueados (el parser decodifica primero y luego valida).

**HTML entrante (al mostrar).** Se mantienen las reglas actuales (iframe aislado, sin scripts, `sandbox` sin `allow-scripts` ni `allow-same-origin`, CSP `default-src 'none'` dentro del `srcdoc`) y se añade:

- **Privacidad de imágenes remotas.** Los `<img>` remotos (píxeles de rastreo, URLs `http(s)` en `img`, `background` CSS) siguen bloqueados por defecto, con un aviso «Cargar imágenes». Cargarlas es una acción del usuario por mensaje (no por remitente en v1). Opcional más adelante: pasar por un proxy propio para que el remitente no vea IP ni user-agent (añade superficie de fetch y riesgo SSRF; fuera de v1).
- `a[href]` reescrito con `rel="noopener noreferrer nofollow"` y `target="_blank"`; esquemas inseguros descartados.
- Quitar `<meta http-equiv=refresh>`, `<base>` y acciones de formulario.
- Limitar el tamaño del HTML (el `MAX_EMAIL_BODY_CHARS` actual) y la profundidad de anidado para evitar DoS del parser.

**Privacidad saliente.** GDW **no** añade píxel de rastreo ni reescribe enlaces. El seguimiento de aperturas y clics de Resend queda apagado para Correo.

**Pruebas (cuando se implemente).** Un corpus XSS compartido (hoja de trucos de OWASP, payloads mXSS, esquemas anidados/ofuscados, inyección de CSS) contra ambos sanitizadores; una prueba que falla si las dos allowlists difieren; `vitest.sanitize.config.mts` es el lugar natural.

## 5. Antivirus / escaneo de malware

**Alcance.** (a) Imágenes subidas al editor, (b) adjuntos salientes, (c) adjuntos entrantes que se guardan en Storage. Hoy ninguno se escanea.

### Siempre (sin escáner)

- No se confía en la extensión ni en `Content-Type`: se detecta el tipo por **magic bytes** (p. ej. `file-type`) y debe coincidir con una allowlist según el uso (imágenes: JPEG/PNG/GIF/WebP).
- Las imágenes se decodifican y **recodifican** (p. ej. `sharp`) para quitar EXIF, políglotas y cargas incrustadas.
- Por defecto se bloquean ejecutables y contenedores de riesgo en salida (`.exe`, `.js`, `.vbs`, `.scr`, `.bat`, `.msi`, `.jar`, `.iso`, Office con macros); los entrantes se guardan pero nunca se previsualizan y siempre se descargan (`Content-Disposition: attachment`, `X-Content-Type-Options: nosniff`).
- Topes de tamaño (imágenes 5 MB; archivos mantienen los 50 MB actuales).

### Opciones de escáner

| Opción | Encaje con GDW (Vercel + Supabase) | Pros | Contras |
| --- | --- | --- | --- |
| **ClamAV sidecar / worker** (contenedor pequeño en Fly.io, Railway o un VPS; `clamd` por HTTP/TCP) | Una ruta de Vercel (o un Database Webhook / evento de Storage de Supabase) llama al worker con una URL firmada; el worker devuelve un veredicto. | Los archivos no salen de nuestra infraestructura; sin coste por escaneo; código abierto. | Lo operamos nosotros (firmas con `freshclam`, ~1–2 GB de memoria, disponibilidad); las funciones de Vercel no pueden alojar `clamd`; más débil con amenazas nuevas y macros de Office. |
| **API de VirusTotal** | El servidor sube el archivo o consulta por SHA-256. | Muchos motores; la consulta por hash es instantánea y no sube el archivo. | Términos de compartición pública: los archivos subidos quedan visibles a la comunidad (riesgo de privacidad con documentos de clientes); el plan gratis tiene límites y no es para uso comercial; haría falta el de pago. |
| **Cloudmersive Virus Scan API** | Llamada HTTPS con los bytes. | Simple, sin infraestructura, límites de tamaño documentados, su política indica que no retiene el contenido de la API. | Coste por llamada; los archivos salen de nuestra infraestructura; hace falta DPA con un tercero. |
| **MetaDefender Cloud (OPSWAT)** | API HTTPS multimotor, con CDR opcional. | Multimotor; sanitización (CDR) disponible. | Coste y límites; los archivos salen de nuestra infraestructura. |
| **Cloudflare (R2 + Workers / Gateway)** | Mover subidas/adjuntos a R2 y escanear en un Worker o con un producto de seguridad de Cloudflare. | Encaja con el DNS que ya está en Cloudflare; pipeline en el borde. | Añade un segundo proveedor de almacenamiento (el repo usa Supabase Storage); los productos de escaneo dependen del plan; coste de migración. |

Resumen: para un equipo pequeño la v1 de **menor arrepentimiento** es **magic bytes + recodificación + consulta por hash (VirusTotal solo hash o Cloudmersive)** dentro de un flujo de **cuarentena**; ClamAV es la mejora centrada en privacidad si sube el volumen o la confidencialidad. Nunca subir documentos de clientes a un servicio que los publique. Q4 pide a Ociel elegir.

### Flujo de cuarentena / escaneo asíncrono

1. La subida (o el guardado de un adjunto entrante) escribe en una ruta/bucket de **cuarentena** (privado) con `scan_status = pending`.
2. Un trabajo de escaneo (Vercel Cron / cola / webhook de Supabase; idempotente por `sha256`) actualiza `scan_status` a `clean`, `infected` o `error`.
3. Solo los `clean` se mueven/exponen: aptos para enviar, usar en línea o descargar. `pending` bloquea el envío («Escaneando…»). `infected` se borra o queda en cuarentena, se marca en la UI y se audita. `error` tras N reintentos se trata como bloqueado y lo ve un Admin.
4. Entrante: el mensaje se guarda de inmediato; sus adjuntos muestran «Escaneando…» y el endpoint de descarga (`GET /api/email/attachments/[id]`) rechaza todo lo que no sea `clean`. Las URLs firmadas de Resend se descargan, se escanean y luego se persisten; el cron de retención actual también purga archivos en cuarentena.
5. Falla cerrado: si el escáner cae, los adjuntos quedan `pending`; el correo en sí nunca se pierde.
6. Los logos de firma se escanean una vez, al subirlos.

## 6. RBAC y auditoría

El acceso a Correo sigue siendo Admin y Seller (`requireCorreoAccess`, RLS); Viewer y la demo de visitante no tienen. Matriz propuesta:

| Acción | Admin | Seller | Viewer / demo |
| --- | --- | --- | --- |
| Redactar / responder / reenviar con texto enriquecido e imágenes | Sí | Sí | No |
| Editar firma **de empresa** (por buzón) | Sí | No | No |
| Editar su **firma personal** | Sí | Sí | No |
| Editar la firma personal de otro usuario | Sí (soporte) | No | No |
| Elegir qué firma se aplica en un envío | Sí | Sí (empresa o propia) | No |
| Borrar un archivo en cuarentena/infectado, relanzar un escaneo | Sí | No | No |
| Cambiar allowlist, paleta o ajustes del escáner | Sí (por código/config) | No | No |

La firma de empresa vive con el buzón (amplía `email_mailbox_signatures`); las personales se identifican por `user_id` y RLS las limita al dueño y al Admin (Q5 pregunta si el Seller puede usar `ociel@` con la firma de empresa). Los nombres mostrados siguen D4 de la spec de Proyectos (nombre visible, nunca el email).

**Auditoría** (`audit_log` solo-añadir, `entidad.verbo`; solo metadatos, **nunca** cuerpos, HTML, texto de firma ni direcciones más allá de lo que ya existe):

| Evento | Cuándo | `meta` (sin contenido) |
| --- | --- | --- |
| `email.signature_updated` | Se guarda una firma de empresa o personal | `scope` (`company`/`personal`), `mailbox` o `userId`, campos cambiados |
| `email.attachment_scanned` | Termina un escaneo (por el sistema, `actor_id` nulo) | `attachmentId`, `verdict`, `engine`, `sha256` |
| `email.attachment_blocked` | Se rechaza subida, envío o descarga infectada/bloqueada | `reason` (`infected`, `type_mismatch`, `too_large`, `pending`), tamaño |
| `email.content_sanitized` | El sanitizador cambió de forma material el HTML saliente (opcional) | conteos de etiquetas/atributos eliminados, nunca el contenido |
| `email.replied` / redactar | Existente; añadir `meta.rich: true` y número de imágenes en línea | |

La retención y el enmascarado existente («Tú» / «Otra persona» para Seller) en la auditoría no cambian.

## 7. Riesgos

- **Desalineación del sanitizador** entre cliente, servidor y HTML histórico guardado. Se mitiga con allowlist compartida, pruebas de corpus y re-sanitizar al leer.
- **mXSS / diferencias entre parsers.** Sanitizar siempre con el mismo parser que produce la salida final; nunca reserializar después de sanitizar.
- **Rastreo y privacidad.** Las imágenes alojadas (opción A) las descargan los clientes de los destinatarios y pueden usarse como rastreador barato; URLs impredecibles, sin parámetros por destinatario.
- **Entregabilidad.** HTML pesado e imágenes pueden subir la puntuación de spam. Mantener parte en texto plano, mensajes pequeños y tono transaccional.
- **Coste y disponibilidad del escáner** y privacidad de documentos de clientes en terceros (sección 5).
- **Crecimiento del almacenamiento.** Imágenes en línea y archivos en cuarentena necesitan retención (ampliar el cron de retención).
- **Límites de Resend.** Aplican límites de tamaño total y adjuntos; verificar al implementar.

## 8. Trozos (propuesta)

| Trozo | Alcance | Depende de |
| --- | --- | --- |
| **E0** | Solo documentación (esta spec). | — |
| **E1** | Allowlist de sanitización compartida + pruebas con corpus XSS; endurecer el render entrante (CSP en `srcdoc`, aviso «Cargar imágenes», reescritura de enlaces). Sin cambios de UI al redactar. | — |
| **E2** | Editor enriquecido (negrita/cursiva/listas/títulos/enlaces, colores de paleta), sanitización saliente en servidor + parte en texto plano, borradores con HTML sanitizado. | E1 |
| **E3** | Validación por magic bytes + recodificación en subidas; bucket de cuarentena y `scan_status`; primera integración de escáner; bloquear envío/descarga hasta `clean`. | Q4 |
| **E4** | Imágenes en línea (alojadas/CID según Q2), límites, integración con el escaneo. | E2, E3 |
| **E5** | Firmas enriquecidas (empresa + personal), RBAC, eventos de auditoría. | E2, E3 (logo) |
| **E6** | Opcional: proxy de imágenes remotas entrantes, «cargar siempre» por remitente, panel de escaneos para Admin. | E1–E5 |

Cada trozo es un PR pequeño con pruebas, y toda migración se aplica a mano antes de desplegar (convención del repo).

## 9. Criterios de aceptación (cuando se implemente)

1. El HTML saliente con `<script>`, manejadores `on*`, enlaces `javascript:`/`data:`, `iframe` o CSS `url()`/`expression()` se elimina en el servidor aunque el cliente lo haya enviado.
2. Los colores fuera de la paleta se descartan. Los enlaces solo aceptan `https:` y `mailto:`.
3. El HTML entrante se muestra sin scripts, sin imágenes remotas por defecto y con enlaces que abren con `noopener noreferrer nofollow`.
4. Un archivo cuyos bytes no coinciden con su tipo declarado se rechaza. Un archivo de prueba EICAR queda `infected`, no se puede enviar ni descargar y genera `email.attachment_blocked`.
5. Un envío con una imagen/adjunto `pending` se bloquea y explica por qué; un adjunto entrante no se puede descargar hasta ser `clean`.
6. El Seller no puede editar la firma de empresa; Viewer y la demo no llegan a nada de esto. Cada cambio de firma y cada veredicto se audita sin contenido.
7. La redacción en texto plano, los borradores y la firma actuales siguen funcionando (compatible con mensajes de texto plano ya guardados).

## 10. Preguntas abiertas para Ociel

1. **Motor del editor (Q1).** Tiptap (recomendado: sin interfaz, ProseMirror, buen manejo de pegado) vs Lexical vs un contenteditable mínimo. ¿Alguna restricción de tamaño de bundle o licencia?
2. **Entrega de imágenes en línea (Q2).** ¿URL alojada (A), CID (B) o híbrida (C, propuesta)? ¿Son aceptables logos de firma con lectura pública?
3. **Librería de sanitización (Q3).** ¿Mantener `sanitize-html` en servidor + DOMPurify en cliente (propuesto), o solo `sanitize-html` (sin vista previa idéntica en vivo)?
4. **Escáner (Q4).** ¿Worker ClamAV (propio), API Cloudmersive/MetaDefender, o solo consulta por hash en v1? ¿Es aceptable que archivos de clientes salgan de nuestra infraestructura hacia una API de escaneo? ¿Techo de presupuesto?
5. **Firmas y RBAC (Q5).** ¿Puede el Seller editar su firma personal y usar la de empresa en `hola@` y `ociel@`? ¿Debe `ociel@` tener una firma que solo cambie Ociel?

Hasta que se respondan: el trabajo no empieza; la redacción en texto plano actual y la vista entrante sanitizada se quedan como están.
