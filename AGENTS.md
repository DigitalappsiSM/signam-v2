# Guía para agentes — SIGNAM V2

Lee este archivo antes de modificar el repositorio. Complementa al `README.md`.

## Deriva entre código y documentación

Este documento y `CLAUDE.md` no son material de apoyo: `CLAUDE.md` se carga
automáticamente en cada sesión de IA y este fichero es la especificación
autoritativa de las reglas de negocio. Cuando el código cambia y ellos no, la
siguiente persona o la siguiente IA actúa sobre reglas falsas. Ya pasó: durante
días la documentación afirmó que el informe «no extrapola» mientras el código
extrapolaba.

Por eso CI ejecuta en cada pull request `scripts/check-docs-freshness.mjs`, que
**bloquea el merge** si se toca código sensible sin abrir el documento que lo
especifica. El mapeo vive en las `RULES` de ese script y se prueba en
`scripts/check-docs-freshness.test.mjs`; al añadir una regla de negocio nueva,
añade también su entrada.

El guardia no valida el contenido —ninguna máquina puede— sino que alguien
revisara el fichero correcto. Si un cambio de verdad no altera nada documentado,
`[skip-docs]` en el cuerpo del PR lo omite y deja constancia de quién lo decidió.

Lo que sí es comprobable lo comprueba `src/tests/docsInvariants.test.ts`: ata los
**literales** de este documento y de `CLAUDE.md` a las constantes del código —la
fila 1 del CSV tal y como la escribe el serializador, el encabezado definitivo y
el heredado, el valor constante de `RETAILERS` y un ejemplo de nombre de campaña
generado por `buildAdmiraCampaignName`—. Si el código cambia y aquí no, falla.

Por eso este fichero es la **única fuente normativa**. `README.md` y
`docs/CONTEXTO.md` describen qué hace la aplicación y enlazan aquí en lugar de
repetir las reglas; la misma prueba comprueba que no vuelvan a copiarlas. La
duplicación no era teórica: la misma regla llegó a vivir en cuatro ficheros y
tres de ellos describían mal el separador de artículos.

## Reglas de trabajo

- Confirma que `origin` apunta a `DigitalappsiSM/signam-v2`.
- No construyas una app monolítica en un solo `index.html`: mantén la
  arquitectura modular (`src/modules`, `src/domain`, `src/services`).
- Todo cambio debe: estar documentado, tener pruebas, pasar
  `lint` + `typecheck` + `test` + `build`, ir en un commit claro y presentarse
  en un pull request.
- **No** incluyas contraseñas, tokens, cuentas de servicio ni llaves privadas.
  `.env` está en `.gitignore`; solo se versiona `.env.example`.
- Si falta una decisión que pueda cambiar el modelo de datos o el resultado de
  los CSV, **pregunta antes de asumirla**.

## Invariantes de dominio (no romper sin decisión documentada)

- **Encabezados del maestro** (`src/domain/constants.ts`): orden y texto literal
  autoritativos. El encabezado definitivo es `TIPO DE PASES`; la estructura
  antigua `Pases` se **reporta**, no se corrige en silencio.
- **Metadatos SIGNAM** (`active`, `createdAt`, `version`, etc.) se guardan
  **separados** de los campos originales del maestro y nunca se exportan dentro
  del maestro (ver `AdmiraScreen` en `src/domain/models.ts`).
- **Consolidación**: la llave es `Campaña + RESOLUCION`. No separar por circuito,
  soporte, `ARTICULOS` ni `TIPO DE PASES`.
- **Nombre de campaña Admira**: `<Campaña>_ <ARTICULOS>` (espacio tras `_`).
  Varios artículos se unen con **espacio, signo más y espacio**, deduplicando en
  orden de aparición. El ejemplo canónico, generado por el propio código y atado
  por `src/tests/docsInvariants.test.ts`, es:
  `Nike Verano_ ARTICULO 1 + ARTICULO 2`.
- **`TIPO DE PASES`**: informativo, va en cada fila del CSV; no divide campañas
  ni forma parte del nombre.
- **Soportes InStore Media** (`MUPPI'S`, `PENDON`): **consolidan y generan CSV**
  como cualquier soporte (`consolidate` los incluye por defecto). En el catálogo
  se cruzan por su equivalente digital (`MUPPI'S` → `MEGA MUPI DIGITAL`, `PENDON`
  → `BANNER DIGITAL`, mismo alias de Quividi) salvo que el maestro ya los mapee con
  su nombre literal. El **análisis de baja ocupación** conserva su criterio
  histórico y los sigue excluyendo (`matchCampaignScreens` sin `includeInstore`).
- **Pantallas ISM** (`TIPO DE pantallas` con `ISM`, p. ej. los Mega Mupi y Banner
  digitales de In-Store Media): **entran al CSV** como cualquier pantalla del
  catálogo. Su exclusión fue provisional mientras no existía el catálogo Admira y
  se retiró; además lo hacía **en silencio** (sin incidencia), por lo que una
  campaña de Mupi con tiendas quedaba con 0 CSV y 0 incidencias. Toda exclusión
  de la consolidación debe dejar incidencia. El universo del **análisis de baja
  ocupación** conserva su propio filtro ISM (`isEligibleScreen`).
- **Mupi/Pendón sin detalle de tiendas** (`MUPPI'S`, `PENDON`, `MEGA MUPI DIGITAL`,
  `BANNER DIGITAL` marcados sin comentario ni «todas» explícito;
  `consolidation/instoreEkon.ts`): SIGNAM toma las tiendas de la campaña **Ekon
  vinculada** (asignaciones vigentes de la última importación cuyo periodo se
  traslapa con la vigencia, circuito compatible y `determinanteKey`; sin centro
  administrativo ni conflictos). Es la misma regla del informe Quividi
  (`functions/src/quividi/effectiveScope.ts`). Sin número Ekon vinculado, sin lote
  completado o sin tiendas de ese circuito **se bloquea con incidencia**
  (`ekon-sin-vinculo` / `ekon-sin-lote` / `ekon-sin-tiendas`) y **nunca** se expande
  a todas las tiendas del catálogo. `consolidate` refuerza esto: un Mupi/Pendón sin
  detalle que llegue **sin resolver** se deja fuera con la incidencia
  `mupi-pendon-sin-resolver`, nunca se expande. La resolución se aplica en
  Campañas (CSV, ZIP, Excel), Seguimiento, dashboard y Reporting
  (`useEkonResolvedCampaigns`), para que metas de testigos y CSV coincidan. Los
  roles que no pueden leer Ekon (comercial) no lo consultan: esos soportes se
  retiran sin incidencia. Aplica a campañas de Liverpool y manuales;
  el formulario manual ofrece «Sin detalle: usar las tiendas de Ekon» para estos
  soportes **sin opción preseleccionada**: lo que la persona guarda (tiendas
  específicas o «todas») siempre prevalece y Ekon solo entra si lo elige. El `fallbackCsv` descrito abajo (sintetizar un soporte no marcado) es
  otra regla y sigue sin conectarse a la pantalla.
- **CSV de Admira**: Admira **ignora la primera columna**, así que la **columna
  A** se usa como columna "guarda": va **vacía** en las filas de datos y su
  encabezado en `A1` es **`LIVERPOOL`** (`ADMIRA_CSV_TITLE`). Las columnas reales
  empiezan en **B**. La fila 1 es
  `LIVERPOOL,ARTICULOS,BRANDS,CENTROS,CIRCUITO,RESOLUCION,RETAILERS,Tipo de Pases`
  y cada fila de datos comienza con una celda vacía. El **encabezado escrito**
  rotula la última columna como **`Tipo de Pases`** (`ADMIRA_CSV_HEADER_LABELS`),
  mientras la **llave interna** de las filas (`AdmiraCsvRow`) y el **encabezado
  del maestro** permanecen `TIPO DE PASES`. `RETAILERS` es constante =
  `LIVERPOOL` (`RETAILERS_VALUE`).
- **Asociación campaña ↔ Ekon**: relación muchos-a-uno (cada campaña tiene como
  máximo un número; un mismo número puede repetirse en varias campañas),
  persistida en `campaignEkonLinks/{campaignId}`. La identidad canónica es el
  `id` existente del documento `campaigns`; `campaignIdentity` es solo una
  huella de comparación y nunca una llave persistente. No se reserva la unicidad
  del número: al reutilizarlo, la UI avisa y pide confirmación. Los enlaces
  legacy basados en `nameKey` se copian una vez a cada flight existente y luego
  cada flight se edita de forma independiente.
- **Campañas manuales** (`origin: 'manual'`). Liverpool no siempre sube al
  calendario campañas que sí hay que operar (samplings, campañas de proveedor).
  Se capturan a mano desde Campañas («Nueva campaña manual», permiso
  `campaign.createManual`: admin/operator; `firestore.rules` lo exige también).
  **Regla: todo lo manual tiene seguimiento operativo.** Es una campaña normal
  en `campaigns`: consolida, genera CSV de Admira y Quividi, y su documento de
  `campaignOperationalTracking/{campaignId}` se crea en el mismo lote atómico que
  la campaña. **Origen y clasificación son ejes independientes**: `origin`
  (`liverpool` | `manual`, legacy = `liverpool`) dice de dónde viene; `tipo`
  (lista cerrada `Institucional` · `Proveedor` · `Sampling`) dice qué es.
  `Sampling` se clasifica como **Proveedor** (`classifyFromTipo`): marca,
  testigos y aprobaciones completos. Campos mínimos: nombre, tipo, fechas,
  soportes y tiendas (del catálogo activo, o «todas»). Un alta se **bloquea** si
  ya existe una campaña con mismo nombre y fechas (posiblemente Liverpool ya la
  subió) y pide confirmación si solo se parece (`findManualDuplicates`).
  **Vinculación con el calendario**: una manual no adoptada **nunca** se da de
  baja por no venir en el archivo ni se empareja sola. Cada fila nueva se puntúa
  contra ellas (`scoreManualMatch`): nombre igual + fechas idénticas = **sugerida**;
  nombre igual/similar con fechas distintas o traslapadas, o mismas fechas y
  ≥80 % de tiendas = **posible duplicado**. Ambas exigen confirmación en «Campañas
  por emparejar» (`reason: 'manual'`); nunca se fusiona en silencio. **Adoptar**
  conserva el `campaignId` (y con él seguimiento, testigos, Ekon), pasa a
  `origin: 'liverpool'`, guarda `adoptedFromManualAt/By` y `manualSnapshot`, y
  desde entonces manda el calendario (fechas/tiendas/soportes); si difieren, el
  diff lo muestra; las correcciones (`manualOverrides`) hechas a la versión manual
  **no se reaplican**: se limpian y quedan en `manualSnapshot`. El alta usa un id
  determinístico (nombre + fechas) dentro de una transacción, más una verificación
  fresca de duplicados, y exige años 2000–2100. Si Liverpool cambia las fechas de una campaña con testigos, solo se
  avisa: no se revalidan aprobaciones. Los metadatos de origen se guardan aparte
  de los datos importados y nunca entran al CSV.
  **Edición**: mientras siga siendo manual (y activa), admin/operator la editan
  con «Editar» en Campañas (nombre, tipo, vigencia, link, soportes y tiendas).
  Exige un **motivo** y deja el evento en el historial append-only
  `campaigns/{id}/corrections`; conserva el `campaignId`, el seguimiento y Ekon,
  y sincroniza el nombre visible del seguimiento (su `campaignNameKey` es
  inmutable). No revalida testigos: solo avisa si ya hay marcados. Una vez adoptada
  por el calendario el botón desaparece y se usa «Corregir» (`manualOverrides`).
  El Dashboard las trata como cualquier campaña (la clasificación sale del
  seguimiento y, si falta, del `tipo`) y ofrece un filtro **Origen** (Todos /
  Calendario Liverpool / Campaña manual) que recorta carga y resumen operativo.
- **Vista de Campañas**: inicia con la vigencia que intersecta el mes actual
  al abrir el módulo (fecha local del navegador), igual que Seguimiento.
  «Restablecer» y limpiar filtros recuperan ese mes; «Ver todo» quita las fechas.
  La búsqueda, clasificación y estado se combinan con el periodo. Los contadores
  visibles y la exportación masiva Excel respetan ese filtro, por lo que al abrir
  se exporta el mes actual, no todo el histórico. La tabla tiene páginas de 50
  filas; filtros y orden vuelven a la primera página. Los contadores y el Excel
  masivo incluyen **todas** las campañas filtradas, no solo la página visible.
  La tabla se muestra tras las lecturas base y migraciones legacy, sin esperar
  el contexto Ekon ni la disponibilidad Quividi. Mientras Ekon resuelve las
  tiendas, se muestra «Verificando…» y se bloquean las descargas operativas que
  dependen de ese contexto (incluidos sus flights homónimos consolidados); las
  demás campañas y el Excel filtrado sin dependencias Ekon siguen descargándose.
  La consolidación y el contexto Ekon se calculan para
  el periodo consultado, incluyendo los flights homónimos fuera del periodo para
  conservar la llave `Campaña + RESOLUCION` y el CSV individual vigente.
  Quividi consulta solo la página visible y los estados que permiten informe;
  su caché dura mientras el módulo está montado y se invalida al actualizar,
  corregir/crear una campaña, cambiar estado o vincular/desvincular Ekon.
  Las respuestas tardías de una carga anterior no sustituyen los datos nuevos.
  Un fallo de cobertura se muestra como error reintentable, no como ausencia de
  cobertura. La callable agrupa las lecturas de campañas y enlaces, comparte los
  índices del catálogo y las solicitudes Ekon pendientes, y procesa como máximo
  ocho campañas concurrentes. Las lecturas base siguen incluyendo el histórico
  completo para búsqueda, duplicados y diálogos de estado; no se migra el modelo
  de fechas ni se modifican datos, importación o permisos.
- **Vista de Seguimiento operativo**: por defecto muestra campañas cuya vigencia
  intersecta el mes actual al abrir el módulo, no el campo textual `mes`.
  «Restablecer» y limpiar filtros vuelven a ese mes; «Ver todo» quita las fechas.
  Los enlaces `?campana=` conservan la excepción temporal de la campaña enlazada.
  Marcar checks no reinicia la página: solo cambiar filtros u orden lo hace.
  Si una fila deja de cumplir el filtro al marcarla, desaparece; si se reduce el
  número de páginas, se muestra la última válida. El orden por estado o vencimiento
  puede recolocar filas al guardar. Es una vista en cliente, sin reducir lecturas
  de Firestore ni modificar históricos, exportaciones o alertas del Dashboard.
- **Seguimiento operativo**: colección independiente
  `campaignOperationalTracking/{campaignId}`. Dos flights homónimos tienen
  seguimientos independientes y una actualización de fechas, tiendas, soportes,
  link u otros datos conserva el mismo `campaignId` y todo su historial. Los
  documentos legacy basados en `campaignIdentity` se copian de forma idempotente
  al `campaignId`. Contiene solo
  datos operativos; nunca se mezcla con `campaigns` y la importación no borra ni
  sobrescribe checks manuales ni el estado de ciclo de vida. Los
  indicadores se editan **inline como casillas** en la tabla (sin modal). Seis
  indicadores editables: **Link de descarga** (por defecto automático — marcado
  si `campaign.link` es URL válida — pero editable: al cambiarlo `source:manual`
  manda; si no, se deriva del calendario), **Validación Liverpool** (por defecto
  marcada si Institucional **o** hay link válido; editable), **Programación
  CSM**, **T Arranque**, **T Completos** y **Evidencia de pases** (manuales). Reglas de testigos: marcar
  T Completos marca también T Arranque; no se puede desmarcar T Arranque mientras
  T Completos siga marcado. **Los testigos NO aplican a campañas Institucional**:
  T Arranque y T Completos se muestran como **"No aplica"** (sin casilla), no
  generan estados/vencimientos/alertas y su valor efectivo se trata como
  satisfecho solo para los agregados (`isFullyTracked`); la regla vive en el
  dominio (`applyCheckChange` **rechaza** esos cambios con `TrackingError` y
  `markAllComplete` no los toca), no solo en la UI, y **conserva** los valores
  históricos (reaparecen si vuelve a Proveedor). Los testigos **solo aplican a
  Proveedor**: con clasificación **pendiente** no se asume ningún régimen (no
  generan vencimientos ni alertas de testigo), muestran "Clasifica primero" y no
  ofrecen "Marcar…". Una campaña **terminada** con indicadores **aplicables**
  incompletos (p. ej. Institucional sin CSM) sigue apareciendo como _terminada
  con pendientes_ en el Dashboard (alerta `finished-pending`), aunque los testigos
  no apliquen. En campañas **terminadas** (fecha de fin ya pasada) y **ya
  clasificadas** aparece un botón por fila: **"Marcar todas"** (Proveedor: marca
  los seis) o **"Marcar aplicables"** (Institucional: marca solo Link, Validación
  Liverpool y CSM). Cada campaña tiene
  además una **bitácora de comentarios** (`comments[]`,
  historial con autor y fecha) en un panel expandible; los comentarios se agregan
  al final y no se borran desde el cliente. Clasificación
  **Institucional/Proveedor** obligatoria
  (se elige en la importación cuando el `tipo` no es inequívoco; nunca se asume
  Proveedor). Fechas civiles (sin desfase por zona horaria): T Arranque vence al
  **5.º día hábil inclusivo** desde el inicio (solo se excluyen sábado/domingo;
  aún sin festivos); T Completos: la entrega arranca el día inmediato posterior
  al fin de campaña y hay **4 días naturales** para completarla, por lo que vence
  en `fechaFin` **+ 4 días naturales** (`WITNESS_COMPLETE_GRACE_DAYS`).
  **Evidencia de pases** (`passesEvidence`, sexto check): reporte de pases de
  Admira que Liverpool pide a los **5 días naturales** del inicio
  (`PASSES_EVIDENCE_DAYS`, vence en `fechaInicio + 5`, inclusivo). **Solo aplica a
  Proveedor** (incluye manuales/Sampling): `applyCheckChange` la rechaza en
  Institucional o clasificación pendiente y `markAllComplete` solo la marca en
  Proveedor; en otro caso no aplica (sin estado ni alerta) y cuenta como
  satisfecha solo en agregados. Avisa (`due-soon`) 2 días naturales antes de
  vencer y alerta `passes-overdue` al vencer; entra en `overall`, `nextDeadline`,
  `isFullyTracked` y en el Dashboard (vencidas, atención inmediata y próximos
  vencimientos). Campo opcional: documentos anteriores se leen como desmarcado.
  Objetivo de arranque =
  `Math.ceil(tiendasDistintasConsolidadas * 0.10)`. En esta fase **no** se suben
  evidencias ni se seleccionan tiendas individuales. Permisos: la matriz reserva
  `tracking.write` a admin/operator y las reglas de Firestore aplican la misma
  restricción. `viewer` y `commercial` son solo lectura. `read` requiere autenticación;
  **sin borrado físico** desde el cliente. Fechas mostradas en `dd/mm/aaaa`.
- **Perfil Comercial**: rol `commercial`, independiente de `viewer`. Su lista
  cerrada de rutas es Panel (`/`), Campañas (`/campanas`) y Seguimiento operativo
  (`/seguimiento`); escribir cualquier otra ruta redirige al Panel. Ve todas las
  campañas, el detalle completo (Ekon solo como texto), checks, vencimientos,
  comentarios y cancelaciones. No corrige campañas, no vincula Ekon, no modifica
  seguimiento y no accede a Storage. Su única descarga es el informe Quividi en
  PDF o Excel; no ve contenido creativo, PPT, PDF de errores, Excel general,
  CSV, ZIP ni exportación masiva. Firestore permite únicamente las lecturas que
  requieren esos tres módulos y bloquea todas sus escrituras.
- **Estados de campaña (Activa / En pausa / Cancelada / Duplicada)**: estado
  manual editable desde **Campañas** y **Seguimiento operativo** por
  admin/operator (`tracking.write`), siempre con **motivo** (catálogo por estado
  + «Otro» con texto libre obligatorio; reactivar también exige motivo) e
  **historial completo** (`statusHistory`, solo se agrega). Un historial vacío
  permite editar checks; Firestore lo valida sin recortar la lista vacía. Con
  eventos, el historial anterior debe permanecer como prefijo intacto. Se guarda
  en el documento de seguimiento `campaignOperationalTracking/{campaignId}`
  (`lifecycleStatus`, `statusReason {code,label,detail}`,
  `duplicateOfCampaignId/Name`, `lifecycleUpdatedAt/By*`; `cancellationReason`
  queda como resumen de texto por compatibilidad), por lo que la importación del
  calendario **nunca** lo toca. Un quinto estado, **Retirada del calendario**, no
  se edita: se deriva de la baja lógica de la importación
  (`campaign.active === false`) y domina sobre el manual. La matriz de efectos
  vive en `campaigns/campaignStatus.ts` (`STATUS_EFFECTS`/`statusAllows`) y es la
  única fuente de decisión:

  | Área | Activa | En pausa | Cancelada | Duplicada | Retirada |
  |---|---|---|---|---|---|
  | Alertas/vencimientos del seguimiento | sí | no | no | no | no |
  | Checks editables | sí | sí | no («No aplica») | no | — |
  | Resumen operativo del Dashboard | sí | no (sección «Estados de campaña») | no (ídem) | no (ídem) | no (ídem) |
  | Carga por tienda/soporte | sí | no | no | no | no |
  | Consolidación y CSV de Admira | sí | **sí** | no | no | no |
  | Baja ocupación | sí | no | no | no | no |
  | Informe Quividi | sí | sí | no | no | no |

  Reglas: (1) documentos legacy sin estado se interpretan como `active`;
  cancelaciones legacy sin motivo reciben «Migrado (sin motivo registrado)» (o
  «Otro» con su texto) y un evento de historial sintético (`normalizeTracking`,
  aplicada en lecturas **y** dentro de las transacciones); (2) la transición es
  pura (`changeTrackingStatus`) y transaccional (`changeCampaignStatus`), no
  modifica checks, clasificación ni comentarios, y la validación de negocio
  (`validateStatusChange`) exige motivo y, para **Duplicada**, una campaña
  original vigente de SIGNAM (distinta, no duplicada y sin duplicados propios
  apuntándole); (3) `updateCheck`/`markAllChecks` rechazan cambios sobre una
  Cancelada o Duplicada (`TrackingError`); (4) al sacar del CSV una campaña con
  **Programación CSM** marcada se avisa que debe retirarse **a mano en Admira**;
  (5) si el calendario modifica o vuelve a subir una campaña con estado manual,
  la importación **conserva** el estado y solo avisa (`importStatusNotices`);
  (6) la Cloud Function `quividi-campaignReport` rechaza canceladas, duplicadas
  y retiradas (`functions/src/quividi/campaignStatus.ts`), no solo el botón; (7)
  `firestore.rules` valida el enum, exige motivo fuera de `active` y original en
  `duplicate`, y solo deja crecer el historial.
- **Reimportación y emparejamiento**: coincidencias exactas usan
  `campaignIdentity` como huella; una única campaña entrante y una única guardada
  con el mismo nombre se actualizan conservando `campaign.id`. Si varios
  homónimos cambian y no hay correspondencia inequívoca, SIGNAM bloquea el
  guardado hasta que el usuario los empareje. Un cambio de nombre siempre pide
  confirmación. Las ausentes se inactivan (`active:false`), no se borran. Las
  fechas vacías, imposibles, invertidas o con año fuera de `2000–2100` son
  errores bloqueantes y **no se escribe ninguna campaña**. Después de cada
  guardado se vuelve a leer campañas y seguimiento: toda campaña activa debe
  tener seguimiento por `campaign.id` (o por identidad legacy). Los fallos de
  inicialización se reportan por campaña y el reintento es idempotente; nunca
  se sobrescriben checks manuales ni el ciclo de vida existente.
- **Correcciones manuales de campaña**: admin/operator pueden corregir desde
  Campañas únicamente fechas, link, mes, vendido por y tipo; nombre, soportes y
  tiendas siguen bajo control de la importación. Cada guardado exige motivo,
  conserva `campaign.id`, recalcula `signature`, registra un evento append-only
  en `campaigns/{campaignId}/corrections` y guarda el valor como
  `manualOverrides`. Los overrides prevalecen sobre reimportaciones posteriores;
  nunca reinician checks, comentarios, Ekon ni ciclo de vida. Si falta el
  seguimiento, la corrección intenta crearlo de forma idempotente y solicita
  clasificación cuando `tipo` no sea inequívoco.
- **Corrección de fechas en la importación**: una campaña **nueva** cuya
  vigencia de origen es inválida (año fuera de 2000–2100, texto no interpretable
  o inicio posterior a fin) bloquea la importación. Se puede corregir su fecha
  desde la propia pantalla de importación **sin modificar el archivo**: la
  corrección se aplica en memoria (por fila de origen) para desbloquear y, al
  guardar, se persiste como `manualOverrides` del alta más un evento en su
  bitácora `corrections`, idéntica a una corrección de Campañas. Las campañas ya
  existentes con fecha inválida se corrigen desde Campañas, no aquí.
- **Mapeo calendario↔catálogo**: columna del maestro `NORMALIZACION LIVERPOOL`
  (metadato `calendarSupport`); el cruce es por `Numero de Tienda` +
  `calendarSupport`. Un comentario presente sin números de tienda nunca equivale
  a circuito completo: queda con alcance `invalid`, bloquea el guardado y se
  resuelve en la importación seleccionando tiendas activas del soporte o
  confirmando explícitamente “todas”. Los marcadores inequívocos `TODAS`,
  `TODAS LAS TIENDAS` y `TODAS LAS PANTALLAS` se aceptan como alcance global.
  Las resoluciones humanas se recuerdan por `soporte + comentario` en
  `storeCommentResolutions`; si una tienda seleccionada deja de estar activa o
  cambia de soporte, se solicita confirmación nuevamente. Los documentos legacy
  sin `scope` conservan compatibilidad: lista vacía = todas, lista poblada =
  selección.
- **Alcance Quividi por cocomercialización**: esta regla es exclusiva del
  reporte de audiencia y no cambia la autoridad general de Conciliación/CSV.
  Tiendas explícitas del Calendario mandan; “todas” explícito usa circuito
  completo. Sin comentario, `VIDEO WALL CRIUS` y
  `VIDEO WALL POSTER LED` usan circuito completo; los demás soportes intentan
  completar el alcance desde la campaña Ekon vinculada, usando solo
  determinantes físicos vigentes, sin conflicto, con periodo solapado y circuito
  compatible. El resultado es derivado: nunca escribe tiendas Ekon dentro de
  `campaigns`. Las importaciones nuevas guardan `scopeSource` para distinguir
  “sin comentario” de “todas” explícito.
  Para Quividi, `MUPPI'S` se resuelve como `MEGA MUPI DIGITAL` (alias
  tolerado `MEGAMUPI DIGITAL`) y `PENDON` como `BANNER DIGITAL`.
- **Salud operativa Quividi por cámara**: colección backend-only
  `quividiCameraHealthDaily`, con identidad idempotente
  `YYYY-MM-DD__locationId`. Se deriva del catálogo activo de `screens`,
  nunca del alcance de una campaña. La identidad preferida es
  `Numero de Tienda + calendarSupport + quividiLocationId`; el alias
  `quividiCameraName` queda como referencia visual y fallback temporal para
  registros legacy. El job diario migra de forma conservadora los registros que
  solo tienen alias cuando ese alias coincide con una única location Quividi, y
  sincroniza el alias canónico cuando ya existe Location ID. El proceso diario analiza una ventana móvil de 28 días desde el histórico persistido para
  conservar el baseline de duración de la medición existente y persiste el último
  día completo; si la colección está vacía, el primer ciclo carga los 28 días.
  Existe un backfill administrativo explícito de 1–90 días. Un nombre de cámara
  asignado a más de una tienda/soporte se excluye y se reporta como ambigüedad.
  Además del resumen diario, se consulta OTS a resolución `1h` y se persiste la
  cobertura operativa de **10:00–22:00**, separando la ventana núcleo
  **11:00–22:00**: la hora 10:00–11:00 es tolerancia de arranque porque algunas
  tiendas encienden sus cámaras hasta las 11:00. La salud futura debe evaluarse
  al cierre del día, no generar una alerta inmediata por ausencia a las 10:xx.
  `measurementStatus` y `hasOts` son señales distintas: **OTS = 0 no equivale
  por sí solo a avería técnica**.
- **Segunda cámara por pantalla (`quividiLocationId2`/`quividiCameraName2`)**:
  caso real de un mismo equipo (PC) que opera 2 flujos de video con distinto
  Box ID/Location ID de Quividi, representado en el catálogo Admira por una
  sola fila (p. ej. Toreo, Satélite, Mitikah, Delta, donde ese mismo PC también
  corre Quividi). `SignamMetadata` admite un segundo par opcional
  `quividiLocationId2`/`quividiCameraName2`, capturable y validable desde
  `Catálogo Admira` e importable/exportable desde el maestro (columna opcional
  `CAMARA QUIVIDI 2`, solo alias — el Location ID siempre se valida en la app,
  igual que la primera cámara). `buildOperationalPairs` (salud operativa) y
  `buildEffectiveSupportPairs`/`quividiPairsForCampaign` (alcance comercial)
  tratan ambas cámaras de una misma pantalla como identidades independientes
  que se suman al mismo par tienda+soporte; la salud sigue evaluándose por
  `locationId`, nunca por pantalla, así que cada cámara conserva su propia
  alerta e historial aunque compartan fila de catálogo. La inmensa mayoría de
  pantallas solo usa la primera cámara; la segunda queda vacía por defecto y no
  requiere migración de datos existentes.
- **Punto SIGNAM estable + tickets Odoo**: cada slot Quividi puede tener
  `measurementPointCode` y `measurementPointId` (segunda cámara: sufijo `2`).
  El ID se construye como `LIV-TIENDA-SOPORTE-PUNTO` y sobrevive a cambios de
  Alias, Box ID o Location ID cuando el punto físico no cambia. El código de
  punto admite solo mayúsculas y números (1–8 caracteres) y debe ser único.
  Para cámaras legacy con Location ID pero sin Punto SIGNAM, la sincronización
  de catálogo asigna de forma persistente `P1`, `P2`, `P3`... por
  tienda+soporte ordenando por Location ID. Respeta códigos ya existentes y
  no migra automáticamente grupos con Location ID o códigos de punto duplicados.
  En Liverpool, SIGNAM consulta la etapa real en Odoo para los tickets del
  mismo punto y conserva cualquier folio abierto en su etapa actual. Si todos
  están cerrados, reabre el último resuelto en **En progreso** cuando han
  transcurrido menos de **120 horas naturales** desde su cierre en Odoo y
  registra el motivo. Desde las 120 horas crea un folio nuevo con referencia al
  anterior. Sin un cierre previo elegible crea el primer folio. Los cancelados
  no se reabren. La reserva transaccional por punto y la búsqueda en Odoo
  permiten recuperar la operación en un reintento. Si no se puede verificar
  Odoo, la gestión queda pendiente y se muestra el error.
  `no_ots` gestiona el ticket automáticamente. `no_measurement` y
  `partial_measurement` requieren una acción de admin/operator desde Salud de
  cámaras para reabrir o crear. Un folio recuperado deja disponible esa acción
  cuando la falla está vigente. SIGNAM registra la recuperación y el equipo
  técnico conserva el control del cierre. El estado vive en
  `quividiCameraTicketState/{measurementPointId}`.
- **Motor de salud Quividi (Fase 2.2)**: la salud vigente se decide **solo con el
  último día completo**. El histórico se usa únicamente para calcular desde
  cuándo persiste una anomalía; una caída antigua ya recuperada **no crea alerta
  retroactiva**. La evaluación usa la ventana núcleo 11:00–22:00 y conserva
  10:00–11:00 como tolerancia de arranque. Estados: `normal`,
  `no_measurement` (0 horas núcleo con medición), `partial_measurement`
  (cobertura núcleo <80%) y `no_ots` (cobertura suficiente pero OTS núcleo = 0).
  Una sola incidencia puede cambiar de tipo mientras siga sin existir un día
  normal entre medias. `quividiCameraHealthAlertState/{locationId}` mantiene el
  estado actual/puntero y es además el **punto de serialización transaccional por
  cámara**: scheduler y backfill no pueden dejar dos incidencias activas para el
  mismo `locationId`. `quividiCameraHealthAlerts/{locationId__inicio}` conserva
  cada incidente. Al volver a normal, la incidencia activa pasa a `recovered`
  usando como `recoveredDate` el **primer día normal observado** y como
  `lastAnomalousDate` el último día anómalo previo. Si una cámara deja el scope
  activo (inactiva, borrada, ambigua o sin mapeo Quividi), su incidencia no se
  marca como recuperada: pasa a `retired` con razón `out_of_scope` y su estado
  queda `monitored:false`. Si faltan días entre la última evaluación persistida
  y el histórico recibido (por ejemplo, un backfill demasiado corto), SIGNAM no
  asume continuidad: retira la incidencia previa con `history_gap` y abre una
  nueva desde el último día observado. Una cámara que vuelve al scope después de
  estar `monitored:false` también inicia una incidencia nueva y nunca reactiva
  un documento histórico `recovered`/`retired`. El motor de salud no crea
  tickets retroactivos: la capa Odoo actúa solo sobre el estado vigente del
  último día completo (`no_ots` automático; `no_measurement` y
  `partial_measurement` bajo decisión manual).
- **Histórico Quividi Liverpool (ingestión independiente)**: la network autorizada
  es la `3089`; se obtiene su inventario mediante `/network/3089/locations/`,
  incluidas las locations inactivas que devuelva Quividi. Ninguna consulta de
  histórico usa `/locations/` sin acotar. Cada partición fuente conserva su
  respuesta JSON original comprimida en Storage bajo `quividi-history/network-3089/`
  y un manifiesto backend-only en `quividiHistoryPartitions`. Su identidad
  idempotente es network + Location ID + fecha + tipo de export + resolución;
  una huella del conjunto de filas independiente del orden omite respuestas
  iguales y conserva revisiones distintas. Las exportaciones `extrapolated_*`
  quedan etiquetadas `derived` y jamás se mezclan con medición observada. Los
  exports por `site` se consultan una sola vez por sitio y quedan
  `site_aggregate`, sin adjudicarse a las cámaras ni tiendas integrantes.
  El catálogo vigente acredita directamente una tienda desde la fecha de
  observación. Si una location tiene una única tienda y soporte válidos,
  se proyecta esa relación al backfill anterior como `catalog_inferred`,
  distinguible de evidencia histórica. Una corrección manual elimina la
  inferencia de esa location y reindexa sus particiones, sin alterar el RAW.
  `quividiHistoryBindings` guarda relaciones
  Location ID → `LIV-TIENDA` / soporte / Punto SIGNAM opcional con vigencia. Una fecha sin vínculo
  único queda `needs_review`, sin tienda inventada. Guardar es por cámara y
  periodo, sin ponderar ni extrapolar: las reglas multi-cámara pertenecen al
  reporte. El histórico no modifica Campañas ni la salud/alertas existentes.
  El backfill empieza el 2026-01-01 y es independiente de la ingesta normal:
  el coordinador histórico solo encola rangos mensuales pendientes; el trabajador los divide en segmentos de hasta siete días y omite cada partición ya completa. Al agotar
  su plan, marca el control como `completed` para no volver a producir trabajo.
  La ingesta ordinaria corre una vez al día sobre **D-1** y no reabre meses
  anteriores: encola **una tarea por serie para toda la network**, y el
  trabajador la convierte en **un export con todas las ubicaciones**
  (`locations=a,b,c`; las series `finest` van en grupos de 20 ubicaciones y un
  día). Cada fila se guarda en la partición de su `location_id`. Ubicaciones con
  los mismos días pendientes van juntas y un día ya `complete` nunca se vuelve a
  descargar para otra ubicación (`planBatchExports`). La misma tarea revisa los
  siete días anteriores y solo exporta lo que siga sin dato completo (un día que
  falló). Una tarea que necesita más de un export se divide en tareas `chunk`
  de un solo export. Si una serie no trae `location_id` por fila, o una ubicación
  sin licencia rechaza el lote, se aísla por ubicación sin perder las demás.
  **Series vigentes** (decisión de negocio del 19/10/2026, a pedido de Quividi):
  las cinco operativas más `viewers_apc` finest, `compass` 1h,
  `extrapolated_ots`/`extrapolated_watchers` 1h, `footfall` 1h/finest y
  `retail_analytics_footfall` 1h/finest/`_aggregated` 1h: 14 en total. Las
  demás dejaron de pedirse; lo ya guardado se conserva y una tarea encolada
  antes del recorte termina sin exportar.
  **Datos atrasados.** Una cámara sin internet no envía nada y Quividi devuelve
  vacío. Al guardar, si su `last_seen` no pasó del final del día, ese día queda
  `provisional` (sigue `complete`, con lo que haya). `last_seen` no declara zona
  horaria, por eso se compara contra la ubicación más reciente de la network
  (`lastSeenCoversDay`); sin topología o con toda la network sin señal, todo
  queda provisional. `historyLateDataRecheck` (07:50 y 14:50 México) relee los
  días provisionales **solo cuando el `last_seen` de esa cámara avanzó**; tras
  volver se confirma dos veces (puede tardar en subir lo atrasado), con un
  máximo de cinco relecturas y 60 días hacia atrás. Si un día ya usado cambia,
  `quividiHistoryLateData/{fecha}` invalida los snapshots de campaña de esa
  fecha. Una tienda que sigue sin señal no genera exports.
  Las cinco series que alimentan reportes,
  salud y rollup se encolan primero en `quividi-historyOperationalPartition`; el
  archivo usa `quividi-historyPartition`. Ambos trabajadores y las consultas de
  hoy comparten un máximo global de dos exports mediante leases transaccionales
  en `quividiHistoryControl/liverpool/exportSlots`; uno queda reservado para
  trabajo operativo. Leases por partición impiden duplicar fechas entre colas.
  El estado `completed` del control histórico significa que terminó de encolar,
  no que todos los datos hayan terminado de descargarse; la disponibilidad se
  decide por las particiones fuente.
  Reportes y salud leen exclusivamente particiones completas de días cerrados.
  Si falta alguna, encolan solamente las ubicaciones + fechas faltantes, una
  tarea por serie que se exporta en lote, y
  devuelven un estado reintentable de información en preparación; no vuelven a
  exportar toda la campaña ni la ventana de 28 días y no generan evaluaciones
  de salud/tickets con una carga incompleta. Salud automática reintenta hasta
  tres veces con espera de 5–15 minutos. El cierre diario de salud y rollup es
  ayer en `America/Mexico_City`, también durante la tarde.
  Hoy se consulta por separado, con las cuatro series de reporte y el inventario
  autorizado de la network 3089. Los exports se comparten entre campañas durante
  una hora bajo `liveExports`; su RAW provisional se guarda en Storage, separado
  de las particiones completas. La hora mostrada y la edad del snapshot conservan
  el instante más antiguo realmente consultado. La caché parcial no se reutiliza
  al cierre operativo de las 22:00; al día siguiente se regenera desde D-1 antes
  de considerar definitivo un informe final. Forzar un reporte recalcula el
  snapshot, pero respeta la caché compartida de fuente.
  `exportAudit` registra origen, rango, serie, ubicaciones/sitio, peticiones HTTP
  de preparación y resultado de cada export real, sin credenciales. Una respuesta
  HTTP 403 aplica una espera por ubicación y serie antes de probar
  disponibilidad de nuevo (`exportCapabilities`): seis horas en las series
  operativas, siete días en las de archivo; no elimina familias ni
  convierte un error en cero. Un export `failed` es reintentable, no evidencia de
  familia sin licencia. Estas subcolecciones son backend-only bajo las reglas
  cerradas existentes. La API solo
  expone los datos que efectivamente conserva y autoriza; errores de
  familia/licencia se registran como `unsupported`, no como cero medido.
  La fecha de inicio de medición de cada location es el primer día con filas
  de audiencia o tráfico observadas en Quividi dentro de la ventana consultada.
  Los exports vacíos anteriores se archivan, pero no cuentan como medición ni
  como pendientes de conciliación; no se infiere una fecha de instalación.
  Una revisión tardía puede adelantar esa fecha, nunca retrasarla. El catálogo
  diario conserva el índice `firstMeasuredDate` de cada location.
  El tablero separa el inventario total de locations de las que tienen
  particiones `needs_review`. Los contadores de asociadas, sin tienda y sin
  acceso cuentan particiones (fecha + tipo + resolución), no cámaras. El
  formulario de conciliación muestra inicialmente solo las locations con
  datos pendientes; admin puede expandir el inventario para corregir una
  asociación ya hecha. La ingesta no espera esa conciliación.
  La conciliación histórica exige tienda y soporte seleccionados del catálogo
  Admira: número y nombre en un desplegable, con tiendas inactivas y sin cámara,
  y soportes disponibles para la tienda elegida. No admite captura libre de tienda
  ni soporte. El backend verifica el par vigente y obtiene el nombre del catálogo.
  El Punto SIGNAM es opcional; si se proporciona, debe corresponder a tienda y
  soporte. Esto no cambia la validación estricta de puntos en el catálogo ni salud.
  Si falta tienda o soporte, queda pendiente sin detener importación. La vigencia
  manual comienza por defecto en la primera medición encontrada, sin fin; puede
  ajustarse al cambiar de tienda. Reemplaza vínculos automáticos traslapados,
  conservando tramos fuera del intervalo; otros vínculos manuales no pueden
  traslaparse. Una migración automática incorpora cámaras del catálogo que antes
  se omitían por no tener punto y reindexa datos existentes sin volver a descargarlos.
- **UI Salud de cámaras**: ruta `/salud-camaras` dentro de Operación. La carga
  normal y **Actualizar vista** solo leen los estados persistidos. Admin y
  operator disponen además de **Actualizar desde Quividi**, que ejecuta el mismo
  ciclo del scheduler sobre el último día completo, incluyendo catálogo, OTS,
  incidencias y sincronización Odoo. El proceso usa un lock global en
  `quividiCameraHealthRefresh/control`, evita ejecuciones concurrentes, aplica
  cooldown de 5 minutos y expone etapas reales de progreso sin porcentajes
  simulados. Viewer puede observar el estado/progreso, pero no disparar la
  consulta. Se auditan última ejecución automática y manual (usuario).
  El número de ticket (tabla y tarjetas de «Recuperaciones») liga a
  `https://in-storemedia.odoo.com/odoo/helpdesk/6/tickets/<id>` en pestaña
  nueva (equipo Helpdesk 6, el mismo con que se crean). Una recuperación solo
  muestra ticket si `incidentStartedDate` del estado coincide con su
  `startedDate`, porque el estado guarda únicamente el ticket más reciente.
  `Catálogo Admira` permite capturar y validar `quividiLocationId`; al
  validarlo contra Quividi se guarda también el alias canónico.
- **Reporte comercial de audiencia (PDF)**: la descarga para marcas es una vista
  agregada del resultado de campaña. No publica tráfico, ranking ni rendimiento de
  una tienda individual por nombre salvo en «Tiendas TOP» (ver más abajo, que
  publica agregados ajustados, nunca incidencias). El detalle técnico por
  tienda/cámara y las métricas operativas permanecen en el Excel técnico.
- **Estado del proyecto: Fase 1 de 2.** El PDF describe seis secciones —
  Portada, Evolución, Audiencia, Horarios, Tiendas TOP, Cierre— construidas sobre
  el mismo motor de extrapolación **día/par** que ya existía (`brandCampaignSummary`,
  `brandDaily`, `brandWeeklyEvolution`). La Fase 2 —un motor de extrapolación
  **hora a hora** que complete huecos horarios distinguiendo «hora que debía
  medir y no reportó» de «hora fuera de operación»— está **bloqueada**: SIGNAM
  no tiene hoy ninguna fuente fiable del horario de apertura/cierre por soporte
  (se buscó en `src/domain/quividi.ts`, en el Catálogo Admira y en la ventana de
  «Salud de cámaras», que es una regla de evaluación global de 10:00–22:00, no un
  horario real por tienda). Mientras esa fuente no exista o no se decida una
  aproximación explícita, no se debe: (a) completar horas sin dato en el Excel
  con una hoja «Detalle de extrapolación» hora a hora, ni (b) aplicar un factor
  horario a `brandHourlyDistribution` para convertirlo en «OTS ajustados por
  hora». Quien retome la Fase 2 debe traer esa decisión documentada aquí antes
  de tocar el motor horario.
- **KPIs del PDF comercial**: una sola cifra de OTS de campaña en portada (sin
  desglosar medido/extrapolado como cifras protagonistas separadas), OTS
  promedio diario y vigencia. **Sin dwell time** (decisión de negocio
  2026-11-20: ni en portada ni en Tiendas TOP; el Excel lo conserva). **Léxico
  de marca**: el PDF nunca muestra la sigla «OTS»; la rotula como
  **«impactos»** («IMPACTOS DE CAMPAÑA», «IMPACTOS PROMEDIO DIARIOS», etc.).
  Es sólo el rótulo: la cifra es la misma OTS publicada (oportunidades de ver,
  no personas únicas) y el Excel sigue diciendo OTS. La
  portada **no** lleva ningún pie con reparto de OTS entre tiendas con/sin
  medición — desde la Fase 3 ese indicador se movió al pie de la página de
  Evolución (ver el punto «Pie de página relocalizado» más abajo) y se
  simplificó a un % por conteo de tiendas, no por OTS. No se muestran Watchers
  ni Conversion Rate en ningún punto del PDF. Los segmentos de audiencia se
  comunican únicamente como distribuciones porcentuales agregadas (género, edad,
  hora), nunca como conteos absolutos. El campo «Retailer» no existe en el PDF.
- **Circuito medible y extrapolación**: la cifra publicada cubre
  **únicamente los formatos de soporte con medición** durante la vigencia
  (`brandMeasurableScope`). Un formato sin ninguna cámara —CRIUS, Poster LED,
  video walls no instrumentados— **queda fuera del OTS**: aplicarle el promedio
  de un mupi supondría que un pasillo y un atrio ven pasar a la misma gente.
  Dentro del circuito medible se extrapola **formato a formato**, cada uno con
  su propio promedio de OTS por par-día medido, nunca con un promedio único del
  circuito.

  El promedio de cada formato se calcula sobre sus par-día **medidos** y no
  sobre su rejilla completa: si los días sin dato entraran al numerador como
  cero, deflactarían el promedio que luego rellena el resto, un sesgo que crece
  con la vigencia (despreciable por debajo de ~14 días, por encima del 20 % a
  partir de 60). Todo hueco dentro de un formato medible recibe el mismo
  tratamiento, sea un soporte sin cámara o un día que la cámara no reportó. Un
  OTS observado en `0` (cámara activa, cero personas detectadas) es un dato
  real y **nunca** se trata como hueco.

  **Antes de la extrapolación por formato, relleno con promedio propio**
  (decisión de negocio, octubre 2026, casos LEGO y «Mupis igual que Banners» —
  `quividiGapFill.ts`): cada tienda tiene su propio tráfico y una falla de
  hardware no debe penalizar la cifra, así que lo que una cámara que **sí
  midió** no reportó se completa con el promedio de **esa misma tienda +
  formato + cámara**, nunca con el del formato. Aplica igual a Mupis y Banners
  (hoy son los únicos soportes con cámara) y se evalúa **hora a hora** dentro
  de la franja 10:00–22:00 (`BRAND_OPERATIONAL_HOURS` = 12), a partir de
  `supportHours`:

  - **promedio propio** = total de la franja de sus días **completos** (las 12
    horas medidas) del **mismo tipo** — entre semana (lunes a viernes) o fin de
    semana (sábado y domingo); si no tiene ninguno de ese tipo, de todos sus
    días completos; si no tiene ningún día completo, de sus días medidos
    (`basisKind`). Un día con huecos nunca entra a la base mientras haya días
    completos: deflactaría el promedio que luego rellena;
  - **hora sin dato**: cada hora de la franja que la cámara no reportó vale
    ese promedio **÷ 12** — reparto parejo, decisión explícita de negocio
    («hagámoslo fácil»: a veces compensa y a veces penaliza; no usar el perfil
    horario sin decisión documentada). Un día sin ninguna hora es el caso
    extremo (12 × ÷ 12 = el promedio completo, `reason: 'missing-day'`); un día
    con algunas horas lleva `reason: 'missing-hours'` y `missingHours`;
  - **2+ cámaras**: se rellena **cada cámara** con su propio promedio y
    **después** se combina como el backend — zona partida (Mupi de
    Insurgentes, `BANNER DIGITAL`) suma; el resto toma la más alta y aplica
    `publishedFactor` (× 2 con 2 cámaras). En la regla de la más alta, lo
    estimado sólo entra por lo que **supera** a lo que midió su hermana esa
    hora, y se atribuye a la cámara estimada que ganó. Para eso
    `supportHours[].cameraReadings` trae la lectura de cada cámara en **todo**
    par de 2+ cámaras, más `zoneSplit` y `publishedFactor` por hora (schema
    v10; en v9 sólo zona partida);
  - una **cara/piso sin cámara en zona partida** (cámara configurada que no
    reportó en toda la vigencia) **copia día a día** el valor de su hermana —
    `BANNER DIGITAL` y Mupi de Insurgentes—. Fuera de zona partida no se
    copia: la cámara que sí reporta ya es la cifra (la más alta × 2);
  - la duplicación no cambia: el promedio de un par de 1 cámara se toma sobre
    la cifra ya publicada (× 2, o tal cual en el Mupi de Polanco); en 2+
    cámaras se aplica `publishedFactor` al combinar;
  - sin `supportHours` (reporte antiguo o export horario fallido) degrada al
    relleno por **día completo** sobre `supportDays`/`cameraDays`;
  - el relleno se calcula siempre en la franja (la misma cifra que suma el
    PDF), también cuando el Excel lo aplica sobre el día completo de «Detalle
    Soportes»;
  - **antes de la primera lectura — sólo Chedraui OUT** (decisión de negocio,
    diciembre 2026, caso Mérida Caucel; `fillsFromFirstReading`, informe con
    `retailerLabel: 'Chedraui'`). **Liverpool no cambia**: conserva el relleno
    propio en toda la rejilla y la atribución de «Tiendas TOP» de siempre. En
    Chedraui, los días de la vigencia anteriores al
    primer dato de esa cámara **no** se rellenan con su promedio propio —
    dos días de una cámara recién vinculada se proyectaban hacia atrás dos
    semanas—. Esos par-día quedan sin dato y la extrapolación por formato los
    completa con `brandFormatRate`, igual que un soporte sin cámara; «Tiendas
    TOP» (`brandStoreAttribution`) los atribuye a la propia tienda (también los
    días sin fila), igual que `brandFormatAverageAssignments`. El relleno propio
    cubre sólo los huecos desde la primera lectura (en 2+ cámaras, cámara por
    cámara);
  - con otra franja (`operationalStartHour`, p. ej. Chedraui OUT 06:00–22:00 =
    16 h) el divisor es el número de horas de esa franja; `windowHours` viaja en
    cada relleno horario para que la leyenda diga «n de 16 h … 1/16»;
  - una pantalla **sin ningún día medido** no tiene promedio propio y sigue con
    el promedio de su formato, igual que un soporte sin cámara; el día
    incompleto nunca se rellena. Ese promedio de formato (`brandFormatRate`)
    se calcula sólo sobre observación directa: excluye los par-día
    enteramente rellenados (si no, una tienda pesaría más cuantos más días le
    faltaran) pero conserva las horas/caras rellenadas de un día medido (sin
    ellas ese par-día real valdría menos y deflactaría el promedio).

  Lo estimado se publica en el PDF **igual que lo medido** (portada, evolución,
  Tiendas TOP + «Demás universo de tiendas», horarios, demografía; todas las
  cifras concilian con la portada) y **nunca** se distingue
  ahí. Sólo se documenta en el Excel: «Auditoría de cifras» separa
  `measuredOts` (sólo medido) + `filledOts` (promedio propio) +
  `extrapolatedOts` (por formato) = `estimatedOts`, y su sección 11 lista cada
  relleno por tienda · soporte · cámara · fecha (con las horas estimadas y el
  método: «Horas sin dato (n h)», «Día sin dato», «Cara sin cámara»), con la
  celda en **amarillo** y una nota con el método; «Detalle Soportes» marca igual la cifra publicada de
  esas filas. La demografía estimada reparte los watchers rellenados con el
  perfil medido del propio soporte. Las filas tocadas llevan `gapFill` (nunca
  viene del backend); `brandCoverage`, `brandExtrapolationBasis`,
  `brandStoreAudit` y `brandSingleCameraDuplication` cuentan sólo lo medido.

  El porcentaje de cobertura por tienda y por tienda-día (`brandCoverage`) se
  conserva como referencia operativa del despliegue de cámaras. El divisor por
  tienda sigue siendo el universo de campaña: una tienda con sólo formatos no
  medibles deja el reparto conservador, que es el sentido seguro para un dato
  que va a marca.

  **Campaña todavía vigente al generar el reporte**: la rejilla sobre la que
  se extrapola (`measuredPeriodDays`, consumida por `brandSupportFormats`,
  `brandMeasurableScope`, `brandCoverage` y la hoja de auditoría por tienda)
  se recorta a `effectiveEndDate` — el último día **completo** consultado,
  nunca posterior al fin de vigencia. El corte lo fija el servidor
  (`measurementCutoff` en `functions/src/quividi/measurement.ts`, hora de la
  Ciudad de México) y viaja en el reporte (`measuredEndDate`, `partialDate`,
  `partialUntil`, schema v6):

  - antes de las **10:00** → hasta ayer;
  - de **10:00 a 22:00** (horario operativo) → incluye hoy como **día
    incompleto**, medido hasta la hora de la consulta;
  - desde las **22:00** → hoy cuenta como día completo.

  Un día de vigencia **futuro** no es un hueco de medición: no ha ocurrido,
  así que no entra ni a la rejilla ni al promedio que rellena huecos. El **día
  incompleto** queda también **fuera de la rejilla** (decisión de negocio,
  octubre 2026): suma **sólo lo medido** a la cifra (`partialOts` en
  `brandCampaignSummary`, último punto de `brandDaily`), no entra al promedio
  por par-día ni a los promedios diarios (un día a medias los deflactaría) y
  sus huecos no se extrapolan. Se marca «Día incompleto, medido hasta HH:MM»
  (`partialDayLabel`/`partialDayNote`) **sólo donde aparece su fecha**: barra
  de evolución y gráfica de género del PDF, columna «Observación» de las hojas
  por fecha del Excel y la hoja de auditoría — nunca en portada. Reportes
  anteriores a v6 (sin `measuredEndDate`) cortan en ayer
  (`lastCompleteDateAt`). La cifra es «reales + extrapolación de huecos de
  días completos + lo medido hoy». La
  vigencia contratada completa (`periodDays`) se conserva para lo puramente
  informativo: la etiqueta de portada, el nombre de archivo y el umbral de 28
  días que decide evolución diaria vs. semanal (`brandHeader.days`) — nunca
  para el cálculo del OTS.

- **Evolución (`brandDaily`/`brandWeeklyEvolution`) concilia con el total de
  portada.** Cada día se extrapola **formato a formato** con el mismo promedio
  por par-día medido que `brandCampaignSummary`: el hueco de un formato en un
  día concreto se completa con el promedio de ese mismo formato, nunca con un
  factor único de circuito. Esto es lo que garantiza la identidad `suma de
  `brandDaily(...).estimatedOts` === `brandCampaignSummary(...).estimatedOts``
  (antes de esta fase, `brandDaily` escalaba cada día con un único factor
  `totalPares/paresMedidos`, que no reconciliaba con la extrapolación por
  formato de portada cuando había más de un formato — se corrigió aquí).
  Si la vigencia es de **28 días o menos**, el PDF dibuja una barra por día
  (día de la semana + día del mes en el eje). Por encima de 28 días dibuja
  `brandWeeklyEvolution`: semanas **de lunes a domingo**, con **semanas
  parciales en los extremos** de la vigencia, sumando (nunca promediando) los
  días de cada semana — también concilia con el total.
- **El PDF no publica incidencias de medición**: qué soporte falló un día
  concreto es operación interna y de cara a la marca sólo añade ruido. El
  detalle de completo / parcial / sin dato / sin cámara vive en la hoja
  «Auditoría de cifras» del Excel.
- **Hoja «Auditoría de cifras» del Excel**: el Excel técnico incluye una hoja que
  reconstruye paso a paso la cifra del PDF — universo contratado, reparto
  exhaustivo de la rejilla par-día (completo / parcial / sin dato / sin cámara),
  la cadena aritmética de OTS medidos a OTS estimados, las dos lecturas de
  cobertura y la aportación por tienda. Consume las **mismas funciones puras**
  que el PDF (`quividiBrandReport.ts`), nunca recalcula: una discrepancia entre
  hoja e informe debe ser imposible por construcción. Es la única vista que
  desglosa por tienda, y existe sólo para auditar la construcción del agregado.
  Nueve secciones numeradas:
  1. Universo contratado. 2. Qué se midió realmente. 3. Construcción de la
  cifra formato a formato — la tabla trae, por formato, **dos columnas de
  motivo del hueco** («Extrapolados: sin dato» / «Extrapolados: sin cámara»,
  `brandExtrapolationByReason`), y dos filas de totales agregadas
  inmediatamente después de «De los cuales, extrapolados»: `missingOts` (días
  sin dato con cámara instalada) y `uncoveredOts` (soportes sin cámara),
  cuya suma reconcilia exactamente con `extrapolatedOts` sin recalcularlo
  — Fase 2 seguía pendiente de este desglose a nivel **hora**; a nivel **día**
  ya está resuelto. 4. El circuito por formato. 5. Cobertura — dos lecturas
  distintas (por tienda vs. por tienda-día). **6. Clasificación informativa
  vs. clasificación técnica**: hace explícito que el % de OTS atribuido a
  «tiendas con medición» (`brandStoreAttribution().measuredStoresSharePercent`,
  clasifica tiendas) y el % de «OTS medidos» sobre el total
  (`summary.measuredOts / summary.estimatedOts`, clasifica par-día) casi nunca
  coinciden — son la clasificación informativa que antes vivía en el pie de
  portada y la clasificación técnica del Excel, ahora una junto a la otra para
  que la diferencia sea imposible de pasar por alto. 7. Derivados del informe.
  **8. Aportación por tienda — observado y ajustado**: además del OTS medido
  (crudo, para trazabilidad), cada tienda trae su **OTS ajustado**
  (`brandStoreAttribution().stores[].adjustedOts`, «—» si su único soporte es
  un formato sin medición), y la tabla cierra con tres filas que reconstruyen
  el total de portada: OTS ajustados de tiendas con medición (suma) + OTS de
  tiendas sin medición (residuo) = OTS estimados de campaña. 9. Regla
  aplicada. Sigue pendiente de Fase 2 (bloqueada por la falta de horario de
  operación descrita arriba): la hoja «Detalle de extrapolación» hora a hora
  que pide el encargo de negocio, con una fila por tienda/formato/fecha/hora
  estimada.
- **Multi-cámara**: cuando un par tienda+soporte tiene 2+ cámaras, la
  combinación se decide en el **origen del dato**
  (`functions/src/quividi/cameraCombination.ts`, `combineCameraValues` /
  `isZoneSplitPair`), compartida por la agregación diaria
  (`measurement.ts` → `buildMeasurementRows`, alimenta el Excel) y la horaria
  (`hourly.ts` → `buildSupportHours`, alimenta el PDF vía
  `brandOperationalReport`) — por diseño, así el PDF y el Excel nunca pueden
  divergir en esto. El frontend (`quividiBrandReport.ts` → `brandSupportDays`)
  es un passthrough puro de `report.supportDays`; ya no corrige nada ahí.
  Tres casos, en este orden:
  1. **Zona partida → suma siempre**, sin importar la brecha: el **Mupi de
     Insurgentes** (dos cámaras en pisos distintos que miden demografías
     distintas; octubre 2026: sólo el Mupi, no otros soportes de la tienda) y
     cualquier soporte `BANNER DIGITAL`
     (Mitikah, Toreo, Satélite, Delta y cualquier otro: sus 2 caras dan a
     lados distintos del hueco central del centro comercial, así que la
     oportunidad de ver es genuinamente el doble, no una redundancia de la
     misma pantalla).
  2. **En cualquier otro caso → la lectura más alta** (octubre 2026, caso
     Coapa: 28,068 vs 7,929 OTS), para OTS, OTS efectivos y watchers. Antes
     se promediaba salvo brechas mayores a 1,000 OTS; ahora la cámara alta es
     siempre la referencia. El campo `quividiLocationId2` nació para un mismo
     PC con 2 flujos de video de la MISMA pantalla (ver `src/domain/models.ts`),
     así que una lectura baja apunta a ángulo u obstrucción, no a menos
     público. El umbral `CAMERA_PAIR_GAP_THRESHOLD` (1,000) sigue vivo sólo
     para la alerta operativa de brecha entre cámaras (`detectCameraPairGaps`).

  Antes de esta regla, Insurgentes se corregía sólo en el frontend, a partir
  de `cameraDays` — pero `brandOperationalReport` (la vista que acota el PDF
  a la franja horaria) vaciaba `cameraDays` antes de que esa corrección
  pudiera leerlo, así que **nunca llegaba al PDF real** que ve la marca, sólo
  al Excel (que leía el reporte crudo). Era una divergencia de facto entre
  PDF y Excel no documentada como tal. Mover la regla al origen del dato la
  corrige de paso: ahora `report.supportDays`/`report.supportHours` ya llegan
  combinados correctamente a ambos, y `brandOperationalReport` ya no necesita
  tocar `cameraDays` en absoluto (`cameraDays` sigue existiendo en el reporte
  sin cambios, para el detalle técnico por cámara del Excel).
- **Watchers y demografía siguen la regla de OTS.** Fuera de zona partida,
  los watchers del par son los de la cámara más alta y el perfil de género ×
  edad sale de la cámara con más watchers ese día; en zona partida se suman
  (antes los watchers se promediaban siempre). `DemographicRow` trae
  `watchers` (combinado), `publishedWatchers` (duplicado donde aplica) y
  `cameraWatchers` (la lectura tal cual de cada cámara). En el informe
  comercial la demografía se **extrapola** igual que el OTS
  (`brandDemographics`): lo medido con `publishedWatchers`; los días sin dato
  y los soportes sin cámara de los formatos medibles se completan con el
  promedio de watchers por par-día medido del formato, repartido según su
  perfil de género × edad medido; el día incompleto suma sólo lo medido; los
  formatos sin ninguna medición quedan fuera. Como Quividi entrega la
  demografía por **día completo** (sin hora) y el PDF acota los watchers a
  10:00–22:00, lo medido se **escala par-día a par-día** a los watchers
  publicados de ese par-día en la franja (`demographicScale`, octubre 2026):
  conserva el perfil género × edad medido y hace que los conteos cuadren
  exactamente con la cifra publicada. Un par-día sin fila en la franja queda
  fuera; la parte rellenada trae su propia demografía estimada.
- **Excel: «Quividi sin modificar» → «Publicado» → «Racional».** Las hojas
  «Detalle Soportes» y «Demografía» (`quividiPublishedDetail.ts`) ponen lado
  a lado la lectura tal cual de cada cámara (Cám. 1 / Cám. 2), la cifra que
  publica el informe y una frase con la regla aplicada (1 cámara × 2, la más
  alta de 2 × 2, pantalla única = tal cual, zona partida suma, sin dato o
  sin cámara = promedio del
  formato, día incompleto = sólo lo medido, formato sin medición = fuera). Los
  soportes del universo sin cámara aparecen como filas «Sin cámara (n
  soportes)» por fecha y formato. Lo publicado de «Detalle Soportes» concilia
  con `brandCampaignSummary` sobre el día completo (00:00–23:59); la portada
  del PDF acota a 10:00–22:00 y puede quedar un poco por debajo — la nota de
  la fila 1 de la hoja lo dice.
- **Duplicación de la cifra (1 y 2 cámaras) — directriz de negocio, no
  extrapolación.** La mayoría de los circuitos tienen 2 pantallas en el
  mismo sitio y la cámara mide una. Se duplica (`duplicatesPublishedValue`,
  según cuántas cámaras tiene **asignadas** el catálogo, no cuántas reportaron
  ese día/hora):
  - **1 cámara configurada**: su lectura × 2;
  - **2 cámaras configuradas fuera de zona partida** (octubre 2026, caso
    Coapa): la lectura más alta × 2; si ese día/hora sólo reportó una, la que
    reportó × 2;
  - **zona partida** (Mupi de Insurgentes, `BANNER DIGITAL`) y **3+
    cámaras**: no se duplica (la zona partida ya suma sus 2 audiencias);
  - **Mupi de Polanco** (octubre 2026, `isSingleScreenPair`): es una sola
    pantalla, así que su lectura se publica **tal cual**, sin sumar ni
    duplicar (con 2 cámaras tomaría la más alta, también sin duplicar).
  El factor aplicado viaja en el reporte (`publishedFactor`, 1 o 2, en
  `SupportDay`/`SupportHour` desde schema v10) para que el relleno del
  informe comercial y el racional del Excel no reimplementen la regla.
  Se calcula en el mismo origen del dato que la regla de Multi-cámara
  (`cameraCombination.ts` → `publishedValue`, `SINGLE_CAMERA_DUPLICATION_FACTOR
  = 2`), aplicado **después** de `combineCameraValues`.
  Dwell time y attention time de un par multi-cámara salen de la misma cámara
  de referencia que watchers y demografía (octubre 2026): fuera de zona
  partida, sólo la de **más watchers**; en zona partida, ponderado de todas
  (`combineCameraAverageSeconds`, compartido por diario, horario y Fase 3).
  Se duplican OTS, OTS efectivos y watchers; **no** se duplican dwell time ni
  attention time (son promedios por persona, no conteos — duplicar el tiempo
  que alguien mira la pantalla no tiene sentido), pero sí pesan el doble al
  ponderar esos promedios entre tiendas (`weightedAverage` usa
  `publishedWatchers`, no `watchers`): si la tienda cuenta el doble de
  audiencia, su dwell time debe pesar el doble al combinarse con otras.

  Esto crea DOS valores paralelos en `SupportDay`/`SupportHour` /
  `QuividiSupportDay`/`QuividiSupportHour`: `ots`/`effectiveOts`/`watchers`
  (lo medido, sin tocar) y `publishedOts`/`publishedEffectiveOts`/
  `publishedWatchers` (después del ajuste; igual a los primeros si el par
  no se duplica). **El informe comercial (`quividiBrandReport.ts`)
  lee los campos `published*`** en toda la cadena que alimenta la cifra
  publicada (`brandSupportFormats`, `brandExtrapolationBasis`,
  `brandCampaignSummary`, `brandDaily`, `brandHourlyDistribution`,
  `brandStoreAttribution`, `weightedAverage`) — por eso el PDF publica la
  cifra ya duplicada donde aplica, y la extrapolación de huecos hereda el
  ajuste (un día sin dato en un formato de 1 sola cámara se rellena con el
  promedio *ya duplicado* de ese formato, consistente con el racional de
  negocio). **El Excel técnico (`quividiCampaignExcel.ts`,
  `quividiMarketingSheets.ts`) sigue leyendo los campos crudos** (lo medido
  sin duplicar: la cámara, o la más alta de 2; la hoja «Cámaras» conserva
  cada cámara por separado). **Excepción: las hojas comerciales**
  («Dashboard Ejecutivo», «Tiendas», «Días y Horarios», «Evolución Diaria»,
  «Detalle Horario»; `quividiExecutiveDashboard.ts`) publican la misma cifra
  que el PDF — franja 10:00–22:00, relleno de huecos, duplicación y
  extrapolación por formato —, calculada con las mismas funciones
  (`brandCampaignSummary`, `brandTopStores`/`brandStoreAttribution`,
  `brandDaily`, `brandHourlyDistribution`, `brandGender`/`brandAge`), así que
  concilian con la portada y «Tiendas TOP» (decisión octubre 2026: el Top
  medido de día completo ordenaba distinto que el PDF). A diferencia del PDF,
  marcan lo estimado: «*» en el Top 5 del dashboard; columnas «OTS medidos» /
  «OTS estimados» en «Tiendas» y «Evolución Diaria» (amarillo); filas
  «Relleno» en «Detalle Horario». «Tiendas» cierra con los soportes sin
  cámara y el total de campaña; el mapa de «Días y Horarios» reparte cada día
  por su propio perfil horario y suma la portada; «Detalle Horario» no lleva
  la extrapolación por formato (no tiene hora ni tienda). Sólo las hojas
  técnicas («Detalle Soportes», «Cámaras», «Auditoría de cifras», …) siguen
  con lo medido de día completo.

  La única excepción es `brandStoreAudit` (hoja de auditoría, sección
  «Qué se midió realmente»): su `measuredOts` por tienda se queda crudo a
  propósito, y gana un `publishedOts` nuevo al lado para que la brecha entre
  ambos sea visible fila por fila. La hoja «Auditoría de cifras» además
  agrega la sección **10 · Duplicación de la cifra (1 y 2 cámaras)**
  (`brandSingleCameraDuplication`): pares duplicados dentro del
  circuito medible, su OTS medido sin duplicar, lo añadido por la
  duplicación y el total publicado — `summary.measuredOts -
  duplication.addedOts` es lo medido sin ningún ajuste de negocio, en toda
  la campaña. No se mezcla con `missingOts`/`uncoveredOts`: duplicar no es
  rellenar un hueco de medición, es una suposición de negocio sobre un dato
  100% medido.

  **Cambiar la forma de `SupportDay`/`SupportHour` exige subir
  `SNAPSHOT_SCHEMA_VERSION`** (`functions/src/quividi/index.ts`) y el tipo
  `QuividiCampaignReport.schemaVersion` (`src/domain/quividi.ts`). El reporte
  se cachea comprimido en Firestore (`campaignAudienceSnapshots`) **sólo
  mientras el corte de medición siga siendo el mismo** (`snapshotIsFresh`,
  `measurementCutoff`): al cerrar un día, entrar o salir del horario operativo
  se regenera — antes, un informe generado el día 1 se seguía sirviendo el día
  2 sin el día 1. Con día incompleto vive como máximo **1 hora**
  (`PARTIAL_DAY_CACHE_MS`); si no, hasta 24h. Además se invalida si
  `schemaVersion` no coincide. `admin` y `operator` pueden saltarse la caché con «Actualizar datos
  de Quividi» en Campañas (`forceRefresh`, `QUIVIDI_REPORT_REFRESH_ROLES` ↔
  `quividi.refresh`). Agregar `publishedOts`/`publishedEffectiveOts`/`publishedWatchers`
  sin subir la versión (v4→v5) dejó snapshots viejos sirviéndose tal cual sin
  esos campos — el frontend los lee directo (sin fallback) y los trata como
  `0` ante su ausencia, así que el informe entero salía en ceros excepto
  género/edad (`demographics`, un arreglo aparte que no depende de
  `supportDays`/`supportHours`). Nunca asumas que un reporte cacheado tiene
  los campos de la versión actual del código; la versión es la única señal
  de invalidación.
- **Tiendas TOP (`brandTopStores` sobre `brandStoreAttribution`)**: página
  con título exacto «Tiendas TOP», maquetada como **leaderboard de una sola
  columna** — rango, nombre de tienda, barra horizontal proporcional al OTS
  ajustado con su cifra (sin columna de dwell time); la fila #1 lleva acento
  rosa. Lista **como máximo 10 tiendas** (`BRAND_TOP_STORES_LIMIT`, octubre
  2026: por presentación, una sola página; nunca se pagina), las de más OTS
  ajustado entre las que tuvieron medición directa en algún momento
  (`everMeasured`): dato propio, huecos completados y lo medido del día
  incompleto. Cierra con dos renglones que hacen que la página **sume
  exactamente la portada**:
  `«Demás universo de tiendas (N tiendas)» · X OTS` — el resto del universo
  de tiendas de la campaña, con cámara o calculadas con el promedio de su
  formato, sin distinguir entre ambas (enfoque 100 % comercial: **nunca** se
  menciona en el PDF que una tienda no tiene cámara); X = portada − suma del
  top — y `«Total de la campaña» · X OTS` (= portada). Con día incompleto el
  subtítulo lo dice («Incluye el dd/mm/aaaa · Día incompleto…»). El detalle
  por tienda de lo calculado con el promedio del formato vive sólo en el
  Excel (sección 12 de «Auditoría de cifras», `brandFormatAverageAssignments`,
  con motivo neutro «promedio del formato»; el servidor manda la lista en
  `coverage.unmappedPairs`, v10).
- **Pie de página relocalizado (Fase 3): un solo indicador, solo en
  Evolución.** El PDF ya no publica en portada ni en Tiendas TOP ninguna
  cifra de cobertura de medición. El único lugar donde aparece es el pie de la
  página de Evolución, como nota discreta en gris a la derecha:
  `«<%> tiendas con cámara · <%> tiendas proyectadas»`, calculada por
  **conteo de tiendas** (`brandCoverage(report).measuredPercent` /
  `estimatedPercent`), no por par-día ni por OTS. Es intencional que esta cifra
  no coincida con `scope.measuredPercent`/`brandExtrapolationBasis` del Excel
  (que clasifican **par-día**, no tiendas): son dos clasificaciones distintas
  y el PDF nunca las etiqueta como «real vs. extrapolado».
- **Distribución horaria (`brandHourlyDistribution`): porcentajes sobre el
  total de portada (octubre 2026), acotada a la franja operativa de cara a la
  marca** — `BRAND_OPERATIONAL_START_HOUR`–`BRAND_OPERATIONAL_END_HOUR`
  (10:00–22:00, hora 22 excluida; lo de fuera de la franja no se publica).
  Por formato: lo medido va a su hora (`supportHours`); lo rellenado con el
  promedio propio va a la **hora exacta** que se rellenó
  (`report.estimatedHours`, que deja `quividiGapFill.ts` a partir de
  `BrandGapFillEntry.hourlyOts`); lo que resta para llegar al total del
  formato (extrapolación por formato) se reparte según el perfil horario de
  ese mismo formato. El 100 % de la gráfica es exactamente
  `brandCampaignSummary(report).estimatedOts` y los textos dicen «de los OTS
  de la campaña». Si el reporte no trae `supportHours`, el bloque se omite en
  vez de dibujar ceros.
- **`brandOperationalReport` acota TODO el PDF comercial a la franja
  operativa — no sólo la distribución horaria.** `report.supportDays` (el
  export diario de Quividi, `time_resolution: '1d'` en
  `functions/src/quividi/index.ts`) viene pre-sumado 00:00–23:59: no hay forma
  de recortarlo por hora después del hecho. `brandOperationalSupportDays`
  reconstruye filas «por día» sumando sólo las horas de `supportHours` dentro
  de la franja (una fila por fecha/tienda/soporte con al menos una hora ahí,
  medida o no; sin hora en la franja, sin fila — nunca fabrica un «sin dato»);
  `brandOperationalReport` sustituye `supportDays` por esa reconstrucción;
  `cameraDays` ya no necesita tocarse aquí (la combinación multi-cámara se
  resuelve en el backend, ver «Multi-cámara» arriba). Si el reporte no trae
  `supportHours`, degrada a `report` sin tocar (mostrar
  cero por falta de detalle horario es peor que mostrar el total sin acotar).
  `buildQuividiCampaignPdfBlob` llama `brandOperationalReport(report)` **una
  sola vez** y pasa ese resultado a las seis páginas — nunca `report` a
  medias, porque `supportHours`/`demographics` (sin hora, no se pueden
  acotar) quedan iguales en ambos objetos, así que no hace falta pasar dos
  reportes distintos.
  **El Excel técnico NO usa esta vista**: `quividiCampaignExcel.ts` y
  `quividiAuditSheet.ts` siguen leyendo `report.supportDays` sin recortar, tal
  como declaran conservar el dato medido. Esto es una divergencia **deliberada
  y documentada en la propia hoja** (nota bajo el título de «Auditoría de
  cifras»): si hubo medición fuera de 10:00–22:00, el total de esa hoja es
  mayor que el de portada — no una discrepancia por bug, sino dos alcances
  distintos a propósito. No «arreglar» esto haciendo que el Excel también
  filtre por hora sin decisión explícita: el Excel existe justamente para
  conservar el dato crudo tal cual Quividi lo mide.
- **No existe cruce hora × demografía — bloqueo de datos, no de diseño.** El
  mockup aprobado de la página «Horarios» incluía un corte mañana/tarde/noche
  por género y edad; **no se implementó en el generador real** porque el
  esquema no lo permite: `QuividiDemographicRow` no trae `hour` y
  `QuividiSupportHour` no trae `gender`/`age` — ninguna fuente une hora del día
  con demografía. `horariosPage()` en `quividiCampaignPdf.ts` se limita al
  reparto horario simple (`brandHourlyDistribution`, ver punto anterior). Si
  Quividi llega a exponer ese cruce, se puede portar el mockup tal cual; hasta
  entonces no intentar aproximarlo con los datos actuales (mezclar `supportHours`
  y `demographics` por fecha, sin hora, daría un cruce falso).
- **Composición por género por día (`brandGenderByDay`)**: porcentaje diario de
  mujeres/hombres/no identificado sobre lo observado ese día (o agregado por
  semana natural cuando la vigencia supera 28 días, ponderado por watchers). El
  género «no identificado» se conserva tal cual lo reporta Quividi y nunca se
  redistribuye entre mujeres y hombres para forzar que ambos sumen 100. En la
  página «Audiencia», la tendencia día a día se dibuja como **dos líneas**
  (`sparkline()` en `quividiPdfKit.ts`), nunca barras apiladas (rechazado
  explícitamente por diseño: «no quiero que sean apilados»); ambas líneas
  **comparten un único dominio** de escala (mín/máx combinado de las dos
  series, con margen) para que la variación día a día se compare correctamente
  entre géneros — normalizar cada línea por separado exagera visualmente
  diferencias mínimas (bug encontrado y corregido en Fase 3). El resumen de
  cabecera de género (mujeres/hombres/no identificado) se lee de `brandGender()`
  y **no** de `brandGenderAge()`: la pirámide de `brandGenderAge()` ya excluye
  «no identificado» y renormaliza a 100, así que derivar el «no identificado»
  de ella siempre da 0 (bug encontrado y corregido en Fase 3).
- **Tono y metodología del PDF**: es un reporte de resultados para marketing, no
  un documento de auditoría. El cierre reemplaza la antigua explicación
  metodológica de tres notas por recomendaciones comerciales breves, calculadas
  de los propios datos de la campaña (día de mayor audiencia, hora de mayor
  tránsito, rango de edad dominante) y con la advertencia explícita de que la
  audiencia medida no prueba ventas. La metodología técnica completa —
  incidencias, detalle de cámaras, cadena aritmética— vive únicamente en las
  hojas «Metodología» y «Auditoría de cifras» del Excel. El cierre de **Chedraui OUT**
  (`chedrauiClosing`) usa el mismo criterio en cuatro tarjetas —día con más
  tráfico, franja de 5 h de mayor tránsito, hora pico y público predominante
  (género + rango de `brandGenderAge`)— calculadas con las mismas funciones que
  Evolución, Audiencia y Horarios, más una franja con sucursales del circuito,
  horario 06:00–22:00 y la sucursal con más impactos (`brandTopStores`); sin
  dato suficiente la tarjeta lo dice, nunca inventa cifra. Su foto (`assets.chedrauiClosing`) es un
  mupi Chedraui con un anuncio ficticio, sin marcas reales: en el navegador
  `public/report-assets/chedraui-mupi-closing.jpg` y en el PDF que genera Cloud
  Functions (`functions/render-kam-pdf.ts`) `functions/assets/kam/chedraui-mupi.jpg`;
  nunca reutiliza la foto de cierre de Liverpool. El pie de esa página no lleva
  el porcentaje de tiendas con flujo vinculado. La portada presenta la
  cifra como `OPORTUNIDADES DE VER · OTS` y no la califica de estimada. A
  partir de la Fase 3 esto se extiende a toda página interior: no hay leyendas
  ni citas que describan el método de extrapolación (por ejemplo «OTS
  ajustados»), ni notas de descargo sobre proyección de tiendas/horas fuera del
  pie relocalizado de Evolución — cualquier fraseo de ese tipo que reaparezca
  en una página distinta a la Evolución es una regresión, no una decisión de
  redacción libre.
- **Look & feel del PDF comercial (Fase 3): dashboard SaaS minimalista sobre
  A4 horizontal.** Lienzo **apaisado** 1123×794 px (297×210 mm) — se evaluó
  vertical y horizontal y se optó por horizontal para dar más ancho a las
  gráficas de tendencia y evitar áreas en blanco. Un solo visual dominante por
  página (una gráfica, un leaderboard, una pirámide), sin fondos de tarjeta
  en azul pálido, con barras delgadas (≤26 px) y etiqueta de valor en cada
  barra. Cada página de datos cierra con una fila de 3–4 conclusiones
  calculadas de los propios datos de la campaña (promedio, día/hora pico,
  delta fin de semana, etc.) en vez de un párrafo metodológico o una cita —
  reemplazo explícito de las leyendas de método de la Fase 1/2. Iconografía
  lineal propia (`clockIcon`, `calendarIcon`, `eyeIcon`, `trendIcon`,
  `peopleIcon` en `quividiPdfKit.ts`, dibujados con primitivas de jsPDF, sin
  assets externos) junto a las cifras clave de cada eyebrow/stat. Estructura
  fija de **seis páginas**: Portada, Evolución, Audiencia, Horarios, Tiendas
  TOP, Cierre — ver el punto de paginación más abajo. En los gráficos de
  género, rosa es **siempre** mujeres y azul **siempre** hombres — por
  identidad, nunca por posición o ranking — con `GRAY_DARK` (`quividiPdfKit.ts`)
  para «no identificado»; antes de esta fase el bloque superior de género
  coloreaba por orden de magnitud, lo que pintaba de rosa al género
  mayoritario aunque fuera masculino. Las fotografías **nunca ocupan una
  sección completa ni se cortan en seco**: se integran dentro de un bloque
  navy y se disuelven en él con degradados — y **nunca llevan blur**: se
  probó difuminar la foto completa para integrarla al fondo navy y se
  descartó explícitamente («el punto es que se distinga perfectamente el
  soporte»); solo el degradado navy cubre el lado del texto, la fotografía en
  sí queda nítida. Como jsPDF no dibuja degradados, `quividiPdfKit.ts` los
  compone
  con **rectángulos acumulativos anclados a un borde**: tiras contiguas dejan
  bandas visibles (cada borde compartido se suaviza por su lado y asoma un
  hilo de imagen sin velar) y solaparlas produce líneas oscuras, porque la
  opacidad se compone como `1-(1-a1)(1-a2)`. Cada `fade` cubre un solo sentido
  y sus `stops` deben ser **no crecientes**; un degradado de dos lados son dos
  llamadas. Las fotos se recortan con `photoCover`, que emula `object-fit:
  cover` y **exige pasar `null` como estilo a `doc.rect`** para que el trazado
  sirva de recorte: sin él jsPDF lo traza, cierra el trazado y `clip` recorta
  la página entera, haciendo desaparecer la imagen sin que nada falle.

  Los assets viven en `public/report-assets/` y deben ser **JPEG o PNG con
  cabecera de dimensiones legible**: jsPDF no soporta WebP y, si no puede leer
  el tamaño, la imagen se dibuja deformada al marco. El logotipo del informe es
  `instore-media-color.png`, **no** el de `assets/ppt`, que es la versión blanca
  para diapositivas oscuras y sobre el blanco del informe resulta invisible.
  Un texto que use `tracking` (interletraje) y contenga paréntesis literales se
  escribe en el PDF con los paréntesis escapados (`\(`/`\)`, requisito del
  formato); no asumir en pruebas que el texto crudo del PDF contiene el
  paréntesis sin escapar.

- **Perfil de audiencia**: página «Audiencia» (`audiencePage()`), separada de
  «Horarios» desde la Fase 3 (antes era una sola página «Perfil y horarios»).
  Publica el reparto de género y el cruce **género × edad** como pirámide
  (`brandGenderAge`, porcentajes sobre el total para que «mujer adulta» y
  «hombre adulto» se comparen entre sí, descartando el género desconocido en
  lugar de repartirlo) más un pill de insight con el rango de edad dominante.
  Cuando el reporte no trae detalle horario o demográfico, el bloque
  correspondiente se omite en lugar de dibujar ceros.
- **El número de páginas del PDF se adapta al contenido, con un mínimo de
  seis secciones fijas** (`MIN_PAGE_COUNT = 6`): Portada, Evolución,
  Audiencia, Horarios, Tiendas TOP, Cierre. «Tiendas TOP» ya no se pagina
  (máximo 10 tiendas en una página). El número de página de cada página interior se
  lee de `doc.getNumberOfPages()` en el momento de dibujarla, nunca de una
  constante — necesario porque la cantidad de páginas ya no es fija.
- **El maquetado del PDF se expresa en píxeles de un lienzo A4 horizontal a
  96 dpi** (1123 × 794 — ancho primero, es apaisado desde la Fase 3;
  anteriormente era vertical 794 × 1123). `quividiPdfKit.ts` convierte a
  milímetros y puntos vía `u(px)`, escalado sobre el ancho real de la página
  (297 mm), y expone `sparkline()` para minigráficas de tendencia (usada en
  portada y en la página de Audiencia) — al dibujar **más de una** serie con
  `sparkline()` en el mismo eje hay que pasarles un `domain` explícito y
  compartido: cada llamada normaliza a su propio mín/máx si no se le da uno,
  lo que exagera artificialmente diferencias mínimas entre series (ver el
  punto de género por día más arriba). Mantener la unidad del diseño en
  píxeles es lo que permite transcribir el mockup sin recalcular cada posición
  a mano; no introducir coordenadas en mm en las páginas.
- **El informe de marca no publica comparativos entre periodos ni métricas de
  costo**: cada informe reporta su propia vigencia, sin deltas ni CPM/CPC/coste
  por impacto. La comercialización sigue siendo a costo fijo.
- **El PDF no nombra las plataformas internas o de medición**: ningún texto
  visible, pie de página ni nombre de archivo cita Quividi ni SIGNAM. Se presenta
  como medición de audiencia de in-Store Media y se descarga como
  `Audiencia_<campaña>_<inicio>_<fin>.pdf`. Los nombres `quividi*` pueden
  permanecer en la implementación interna y el Excel técnico.
- **Excepción de Guadalajara Galerías**: solo tienda 78 + `VIDEO WALL CRIUS`
  (ver `GUADALAJARA_GALERIAS_EXCEPTION`).
- Pantallas inactivas: permanecen con su historial pero no consolidan ni generan
  filas de CSV; una campaña que las solicite produce una incidencia explícita.

### Inteligencia Comercial Quividi — Fase 3 (no romper sin decisión documentada)

Capa comercial derivada, separada de Fase 1 (reporte por campaña) y Fase 2
(histórico + salud de cámaras): nunca llama a VidiCenter de nuevo, nunca
modifica el crudo ni los snapshots por campaña. Detalle completo en
`docs/QUIVIDI_PHASE_3.md`.

- **Combinación/duplicación multi-cámara: reusa `cameraCombination.ts`, no
  reimplementa nada.** El rollup comercial (`quividiCommercialDaily`,
  `functions/src/quividi/commercial/commercialRollup.ts`) construye su cifra
  con **las mismas** `combineCameraValues` / `isZoneSplitPair` /
  `publishedValue` que ya usa Fase 1 (`measurement.ts`/`hourly.ts`), para que
  Inteligencia Comercial nunca pueda divergir de la cifra que ya ve la marca
  en el reporte por campaña. Zona partida (Mupi de Insurgentes, cualquier soporte
  `BANNER DIGITAL`) suma siempre sus puntos; cualquier otro caso toma el de
  mayor OTS. La cifra publicada (`publishedOts`/`publishedEffectiveOts`/
  `publishedWatchers`) duplica (×2) cuando el par tiene 1 punto configurado,
  o 2 fuera de zona partida — nunca con 3+ puntos, en zona partida ni en el
  Mupi de Polanco (pantalla única, se publica tal cual).
  Attention/Dwell Time **nunca se duplican** (son promedios por watcher, no
  conteos). Vive únicamente en `quividiCommercialDaily`; **no** toca
  `quividiHistoryPartitions` ni `campaignAudienceSnapshots`. Si
  `cameraCombination.ts` cambia, el rollup comercial cambia con él sin
  requerir ningún ajuste aquí — esa es la garantía de reusarlo en vez de
  tener una copia propia de la regla.
- **Auditoría de consistencia**: solo lectura, nunca corrige ni dispara
  alertas. Compara por `locationId`/punto en el backend; el cliente siempre
  rotula por Tienda+Soporte, nunca por Location ID
  (`quividi-commercialAudit`).
- **Permisos**: `quividi.commercial` (ver) lo tienen los cuatro roles, igual
  que `quividi.report`. El Excel técnico del informe («Datos completos
  (Excel)», permiso `quividi.reportExcel`) es solo `admin`/`operator`; `viewer`
  y `commercial` ven la opción deshabilitada con el aviso «Disponible solo para
  administradores y operadores.» y conservan el PDF. Es una restricción de UI:
  ambos formatos se arman en el cliente desde el mismo informe del servidor, así
  que el backend no la replica. `quividi.commercial.generate` (confirmar/generar una
  propuesta final) excluye a `viewer` — mismo criterio que
  `QUIVIDI_HEALTH_REFRESH_ROLES`. `quividi.commercial.rebuild` (reconstruir
  `quividiCommercialDaily` desde el histórico, `quividi-commercialRollupBuild`)
  es solo `admin`/`operator`. Espejo en
  `functions/src/quividi/access.ts`. La ruta `/inteligencia-comercial`
  necesita estar en `COMMERCIAL_ROUTE_PATHS` (`src/app/routes.ts`) además del
  permiso, porque el rol `commercial` tiene navegación cerrada.
- **El PDF de propuestas comerciales no se guarda en Storage**: `commercial`
  no lee ni escribe Storage (`storage.rules`). Se renderiza en cliente desde
  el registro Firestore reproducible (`quividiCommercialProposals`),
  reusando `src/modules/exports/quividiPdfKit.ts`. El agente LLM (Vertex AI
  Gemini) sigue la misma regla que el PDF de Fase 1: puede citar cifras
  finales, nunca metodología ni el mecanismo de duplicación.
- **Demografía no está en el rollup todavía**: el backfill de Fase 2 no pide
  el export de `viewers` con desglose demográfico; agregarlo es una familia
  nueva de cuota, aislada en su propia sub-fase.

## Integración Ekon (no romper sin decisión documentada)

Dominio puro en `src/domain/ekon`, servicios en `src/services/ekon*.ts`, módulos
`src/modules/ekon-import` y `src/modules/reconciliation`. Colecciones nuevas y
**separadas**: nunca modifican `campaigns`, el catálogo Admira ni el seguimiento.

- **Autoridad entre fuentes**: Ekon es autoritativo del número de campaña,
  producto, tipo, periodos ERP y artículo/circuito; **Liverpool** manda en fechas
  exactas, tiendas operativas y soportes solicitados; el **Master Admira** resuelve
  las pantallas físicas. La conciliación **compara**, nunca corrige ni mueve
  asociaciones. Única excepción, siempre humana: la **confirmación de soportes
  Calendario ↔ Ekon** (abajo).
- **Identidad estable de asignación**: `Año + Campaña + Línea campaña +
Determinante + Artículo` (`identity.ts`). Perfilado sobre el archivo real
  (21 327 filas → 21 317 llaves; 10 colisiones son la misma asignación con solo
  `Importe neto` distinto; **0** llaves multi-periodo). Un cambio de periodo es
  **modificación** de la misma asignación, no alta+baja. **No** incluir periodo,
  fechas, importe ni factura en la identidad (van al fingerprint).
- **Estados**: `Nueva`, `Sin cambios`, `Modificada`, `No incluida`, `Restaurada`,
  `Conflicto` (`diff.ts`). `No incluida` solo dentro del **alcance de periodos
  confirmado**; fuera del alcance, intacta. Nunca se borra: se marca inactiva y se
  conserva historial (`ekonRevisions`).
- **Tipos de campaña Ekon → Ratio** (`campaignType.ts`, **distinto** de baja
  ocupación): Institucionales/Liverpesos = Ratio 3 sin testigos; Liverpool/General
  = Ratio 1 con testigos. Campaña mixta con ≥1 línea Ratio 1 → Ratio 1 global. No
  toca el módulo de baja ocupación ni el seguimiento.
- **Determinante `0` = Centro Administrativo**: no es tienda, no se concilia como
  tienda, no genera incidencia de tienda faltante, nunca se programa. Solo las
  filas con determinante real `0` quedan fuera de la conciliación de tienda.
- **Mapeo circuito Ekon ↔ soporte Liverpool** (`supportMapping.ts`): tabla cerrada
  y probada; alias `MEGA MUPI DIGITAL → MEGA MUPI`. La conciliación acepta
  cualquiera de los soportes permitidos del circuito (sin igualdad literal). Los
  soportes InStore del calendario se evalúan por su equivalente digital (mismo
  alias que la consolidación y Quividi): `MUPPI'S` → `MEGA MUPI DIGITAL`
  (circuito `MEGA MUPI`) y `PENDON` → `BANNER DIGITAL` (circuito `ESPECTACULAR
  IN STORE`).
- **Fallback CSV** (`fallbackCsv.ts` + `modules/consolidation/ekonFallback.ts`):
  solo `MEGA MUPI DIGITAL` (desde `MEGA MUPI`) y `BANNER DIGITAL` (desde
  `ESPECTACULAR IN STORE`). Precedencia: si Liverpool marca el soporte, se usa el
  flujo Liverpool y **no** hay fallback (nunca ambos). Requiere vínculo manual
  Ekon y lote completado; solo asignaciones vigentes. Conserva fechas y universo
  de tiendas Liverpool; el Master resuelve pantallas por `Numero de Tienda` +
  `NORMALIZACION LIVERPOOL`. Sin tiendas operativas → **bloquea**, nunca expande a
  todas. El CSV conserva encabezados, columna guarda, BOM, escape y llave
  `Campaña + RESOLUCION` (reutiliza `consolidate`).
- **Asociación campaña ↔ Ekon**: sigue siendo **manual y muchos-a-uno** en
  `campaignEkonLinks`; la importación Ekon nunca la crea ni la mueve. Un cambio de
  número Ekon no reasocia campañas automáticamente.
- **Confirmación de soportes Calendario ↔ Ekon** (`modules/campaigns/supportOverride.ts`,
  `campaignSupportOverrides/{campaignId}`). El calendario se captura a mano y puede
  traer el soporte o las tiendas equivocados (caso real: APPLE vino como `MUPPI'S`
  cuando se pautó en `BANNER DIGITAL`; Ekon lo tenía bien). Con número Ekon
  vinculado, SIGNAM compara **tienda por tienda el soporte** del calendario contra el
  circuito Ekon (`detectSupportDiscrepancies`, sobre `reconcileCampaign`). **No compara
  fechas**: solo entran las asignaciones cuyo periodo se traslapa con la vigencia,
  para no mezclar flights. Mupi/Pendón sin detalle se resuelven antes con Ekon (no
  son diferencia) y un soporte sin lista de tiendas no se compara tienda por tienda.
  Si difieren, se muestra un **aviso visual** en Campañas y en Seguimiento operativo
  («Soporte/tiendas difieren de Ekon»). **No bloquea** el CSV ni nada más.
  Un admin/operator (`tracking.write`) decide, con **motivo obligatorio** e
  **historial que solo crece**:
  - **Usar Ekon**: los soportes del calendario **con tiendas** se reemplazan por los
    de Ekon. Cada circuito se traduce al soporte Liverpool que el catálogo Admira
    tiene **activo** en esa tienda (`ESPECTACULAR IN STORE` puede ser LED, Columna o
    Banner); si hay varios candidatos (o ninguno), el usuario elige. Los soportes
    **sin** lista de tiendas que ningún circuito Ekon cubre se conservan. Mupi/Pendón
    sin detalle se descartan porque Ekon ya los cubre. En la práctica equivale a
    «reemplazar todo por Ekon», salvo esos soportes sin detalle que Ekon no vende.
  - **Mantener calendario**: no cambia nada y apaga el aviso.
  La decisión vive **fuera** de `campaigns`: la reimportación del calendario nunca
  la toca y sobrevive. Se aplica **antes** de la resolución Ekon y de
  `consolidate` en todo consumidor: CSV/Excel/PPT de Campañas, Seguimiento y
  Dashboard (`useEkonResolvedCampaigns`), Reportes (`reportingModel`) y Quividi en
  servidor (`withSupportOverride` / `applySupportOverrideDoc` antes de
  `buildEffectiveSupportPairs`: el informe, la auditoría comercial y la
  disponibilidad). Guarda huellas del calendario y de Ekon. Si alguna cambia
  después de confirmar, la decisión **se sigue aplicando** y el aviso vuelve como
  «Revisar: cambió desde la confirmación». El «ojito» (detalle de campaña) muestra
  siempre las tiendas finales: confirmadas, del calendario o resueltas desde Ekon.
- **Idempotencia**: `contentHash` del contenido normalizado; reimportar el mismo
  archivo y alcance no duplica. Un fallo a mitad deja el lote sin `completed` y es
  reintentable (el diff se recalcula sobre el estado vigente).
- Eliminación física de pantallas: existe en el catálogo (`deleteScreen`) para
  limpiar registros de prueba o cargados por error. **Inactivar es la acción
  preferida** (conserva historial); no se deben eliminar pantallas ya
  referenciadas por exportaciones. Antes de liberar se restringirá a admin.

## Catálogo Grassfish · Chedraui OUT

- **Datos → Catálogo Grassfish** (`/catalogo-grassfish`) consulta
  `grassfishPlayers/{boxId}` con `catalog.read`. Solo admin puede guardar
  mediante `catalog.write` y las reglas de Firestore. Usa los mismos
  componentes de encabezado, filtros y tabla que Admira. El filtro Quividi
  distingue players con cámaras vinculadas y sin cámaras vinculadas.
- La carga inicial importa un CSV por Box-ID de Grassfish. Cada fila reemplaza
  la ficha de ese player, incluidos campos vacíos. Los Box-ID ausentes permanecen
  en el catálogo. El archivo se valida completo y se guarda en un lote atómico.
  Los datos operativos se cargan en el entorno autorizado y no se versionan.
- Cada player representa dos mupis. `storeKey` recibe la clave maestra de
  Chedraui que comparte IN y OUT cuando existe, o queda pendiente. Una cámara
  se identifica por su Location ID de Quividi. Se admiten cero, una o dos
  cámaras por player y se muestran por separado.
- `primary` configura el primer slot como cámara designada para el total de
  tienda. `both` solo se configura cuando Operaciones confirma que las cámaras
  cubren zonas distintas. En esta etapa se guarda la configuración del total.
  La sincronización de altas y telemetría Grassfish depende de la API. La
  validación opcional del CSV usa la network Quividi Chedraui **3365** y
  consulta el inventario de esa red con la cuenta de integración. Solo admin
  puede solicitarla. La carga manual puede continuar si la validación no está
  disponible. Salud y audiencia de OUT requieren una ingesta por network +
  Location ID, separada del histórico Liverpool (3089).

## Salud de cámaras · Chedraui OUT

- El selector de red en **Salud de cámaras** abre Chedraui OUT (3365).
  Consulta los Location ID vinculados en `grassfishPlayers` y registra la
  última comunicación que Quividi devuelve para cada cámara, incluyendo
  cámaras sin señal y Location ID fuera de la red.
- Guarda una lectura por día civil de Ciudad de México en
  `quividiChedrauiHealthSnapshots` y muestra las últimas 30 lecturas. La
  lectura automática corre a las 08:15. Admin y operator pueden actualizar
  desde Quividi. Viewer puede consultar el historial guardado.
- La misma tabla que Liverpool muestra tienda, soporte, cámara, estado,
  inicio de la incidencia, cobertura de 11:00 a 22:00, OTS, último día y
  ticket Odoo. La cobertura y el estado usan la exportación horaria de OTS
  del último día civil completo por Location ID de Chedraui. La vista conserva
  la última comunicación. Las lecturas antiguas y las exportaciones fallidas
  sin datos horarios muestran medición no disponible.
- Cada 15 minutos, SIGNAM verifica si transcurrieron cuatro horas desde la
  última comunicación de cada cámara vinculada en 3365. Usa el instante
  plausible más reciente cuando Quividi omite la zona horaria y también
  admite cuatro horas de observaciones sin un cambio en la última señal. Una fecha
  ausente o inválida, un Location ID duplicado y un punto ausente en la red
  quedan fuera de la automatización.
- Odoo recibe el ticket en el equipo exacto **Chedraui**, con asunto
  `[Camaras] Soporte: Mupi Digital`. La referencia de la incidencia se
  conserva en la descripción y el estado se guarda por Location ID en
  `quividiChedrauiCameraTicketState`. Una lectura con menos de cuatro horas
  de antigüedad permite detectar una incidencia posterior. La vista muestra el
  enlace al ticket activo o al último recuperado. Admin y operator pueden pulsar
  Crear ticket si existe una incidencia de medición en el último día completo.
  La acción manual y la automática comparten la misma reserva por Location ID.
  Los reportes manuales se recuperan tras un día posterior normal y comunicación
  reciente. El equipo de Odoo conserva el control del cierre.

## Directorio de tiendas

- `storeDirectory/{storeNumber}` es la **fuente única de ubicación** de cada
  tienda Liverpool: nombre, estatus, calle, colonia, municipio, estado, zona,
  código postal y coordenadas. El dominio puro vive en `src/domain/stores/`
  (importado vía `@/domain/stores`, fuera del barril principal); la pantalla es
  **Directorio de tiendas** (`/tiendas`, módulo `store-directory`).
- El id del documento es el número de tienda normalizado sin ceros a la
  izquierda (`0078` y `78` son la misma tienda), igual que en consolidación;
  las reglas de Firestore rechazan ids numéricos con cero inicial.
- **No interviene en el flujo Liverpool↔Admira**: no forma parte del maestro,
  del CSV ni de la consolidación, y guardar el directorio nunca escribe en
  `screens`, `campaigns` ni en ninguna otra colección. El catálogo Admira solo
  lo **lee** para mostrar CP y estado por `Numero de Tienda`; las pantallas no
  guardan una copia del CP (dos copias acabarían contradiciéndose).
- Importación desde Excel (uno o varios archivos a la vez): se reconoce
  cualquier hoja cuyo encabezado tenga número de sucursal/tienda o
  `Determinante` y otro campo conocido. La hoja con dirección/CP aporta los
  datos postales; la que trae `Latitud`/`Longitud` (hoja «Centros» del archivo
  Ekon) aporta coordenadas con origen `ekon`. Las demás hojas se ignoran.
  `Alta en Ekon` no se interpreta como estatus. Si el archivo no trae columna
  de estatus, se conserva el guardado (una actualización parcial nunca reactiva
  una tienda inactiva); una tienda nueva sin estatus entra como activa.
- Reglas de validación (`directory.ts`, `geography.ts`):
  - El CP se normaliza a 5 dígitos (Excel pierde el `0` de la CDMX). Un CP cuyo
    prefijo SEPOMEX pertenece a otro estado se **reporta y se guarda tal cual**;
    nunca se corrige ni se inventa.
  - Estados con alias (`CDMX`, `Estado de México`, `Baja California Norte`) se
    canonizan a los nombres del GeoJSON del mapa. Estado o zona desconocidos se
    reportan. Sin estado, se deduce del CP.
  - Coordenadas fuera de México (p. ej. lat/lng invertidas) se descartan con
    aviso; nunca se pintan en el mar.
  - Un número de tienda repetido en la misma hoja es error y conserva la primera
    fila.
- Fusión con lo guardado (`diff.ts`): un dato vacío del archivo no borra uno
  guardado; coordenadas capturadas a mano (`coordinateSource = 'manual'`) no las
  pisa una importación; las tiendas guardadas que el archivo no trae **se
  conservan** (no hay borrado: una tienda cerrada se marca `inactive`). El
  usuario ve nuevas/cambiadas/sin cambios/ausentes antes de confirmar y solo se
  escriben nuevas y cambiadas.
- Cobertura: la pantalla cruza el directorio contra las pantallas **activas**
  del catálogo y lista tiendas del catálogo sin ficha y tiendas activas sin
  pantallas.
- Acceso: lectura para cualquier usuario autenticado (el mapa del panel, que
  ven todos los roles, la leerá en la fase 2 del Centro de Control; hoy solo la
  leen esta pantalla y el catálogo); escritura con `canWriteWorkspace()` y validación
  estructural (CP de 5 dígitos o nulo, lat/lng numéricos o nulos, estatus
  cerrado); `delete` denegado. En la UI, importar/editar requiere
  `catalog.write`.

## Centro de Control (panel inicial)

- El Panel (`/`) es el **Centro de Control Operativo**: una sola vista sin
  pestañas. Encima del semáforo, prioridades, estados de campaña y carga de
  siempre (sus reglas no cambian) va un **mapa de México** con tres capas:
  - **Campañas**: lo que está **al aire hoy** (vigentes a la fecha de consulta,
    con los filtros del panel pero sin su periodo), separado en
    **marcas/proveedor (azul)** y **Liverpool institucional (rosa)**, desde
    `buildOccupancyDashboard` con rango de un día (misma clasificación que la
    carga). **Una campaña es una campaña**: el KPI «Campañas al aire» y los
    totales por estado cuentan campañas **distintas** por `campaign.id`, nunca
    campaña × tienda ni campaña × soporte. Por tienda se muestran sus campañas
    distintas.
  - **Incidencias**: tickets **abiertos** de Liverpool en Odoo Helpdesk
    (Soporte, Contenido, Cámaras, Sin clasificar; etiquetas `[Soporte]`,
    `[Contenido]`, `[CAMARAS]`, con o sin corchetes) más las cámaras Quividi en
    alerta vigente (sin OTS, sin medición, medición parcial). Severidad: ticket
    abierto > 72 h o cámara sin OTS = crítica; > 24 h o sin medición = alta.
    Incluye un navegador que recorre las incidencias y centra el mapa en cada
    tienda.
  - **Audiencias**: OTS del último día medido por tienda (suma de cámaras con
    medición).
- El modelo puro es `src/modules/dashboard/controlCenter/mapModel.ts`; cruza por
  número de tienda normalizado con el **Directorio de tiendas**, pero el universo
  del mapa son solo las tiendas **con soportes**: al menos una pantalla **activa**
  en el catálogo Admira (`storesWithActiveSupports`; un catálogo futuro suma su
  propio conjunto). Una tienda del directorio sin soportes no se evalúa ni se
  cuenta. Tickets y cámaras solo existen en tiendas con soportes; si llegara uno
  de otra tienda, se avisa como dato fuera del mapa, nunca se pierde. Una tienda sin
  coordenadas cuenta en su estado y en las listas, pero no se dibuja (nunca se
  inventa ubicación). Datos de una tienda fuera del directorio se avisan.
- Tickets y cámaras llegan por la callable **`controlCenter-overview`**
  (`functions/src/controlCenter`): lectura **agregada y de solo consulta para
  los cuatro roles, incluido `commercial`** (decisión de negocio). Devuelve una
  proyección mínima (sin descripción ni solicitante), no escribe nada, cachea
  5 min por instancia y falla por fuente: sin Odoo, el panel muestra cámaras y
  campañas con un aviso. No amplía el acceso de `odoo-overview` ni de las
  callables de Quividi, que conservan sus roles.
- Todo detalle del Panel (indicadores del mapa, tiendas, estados, tarjetas del
  semáforo operativo y barras/celdas de la carga) se abre en la **ventana
  flotante translúcida** `controlCenter/GlassDialog.tsx` (montada en `body`, con
  desenfoque): no abre espacio debajo de la tarjeta.
- El mapa de estados es Natural Earth (dominio público), simplificado, en
  `controlCenter/mexico-states.json`; sus nombres son los canónicos de
  `MEXICAN_STATES`. Colores por tema en `controlCenter/palette.ts` (canvas) y
  `ControlCenter.css`; el panel sigue el tema claro/oscuro de la app.

## Diagnóstico de pases Admira

- La página de baja ocupación conserva un único análisis vigente del reporte de
  pases en Firestore. El Excel original no se sube ni se persiste.
- El resultado se publica mediante `admiraPassAnalysisState/current` y un
  snapshot en `admiraPassAnalysisSnapshots/{snapshotId}/units`; primero se
  escribe completo, después se cambia el puntero y al final se elimina el
  snapshot anterior. La interfaz no ofrece históricos.
- Persistir el diagnóstico no concilia campañas con Signam ni cambia las reglas
  de Ratio 1/Ratio 3, el catálogo, los CSV o la planeación estimada.

## Operación Digital multirretailer

- La Comer y Chedraui con `COPETE DIGITAL` viven exclusivamente en las ocho
  colecciones `digital*` y en Storage bajo `digital-imports/`. Una importación
  digital nunca escribe en `campaigns`, `screens`, `campaignEkonLinks`,
  consolidaciones, `csvExports` ni seguimiento Liverpool.
- El alcance se decide por coincidencia exacta normalizada contra perfiles
  activos del catálogo. No se buscan palabras en creatividad u observaciones.
- La identidad de fila es año + campaña + línea + retailer + soporte +
  creatividad + periodo. La identidad operativa omite la línea. Los originales
  conservan las 39 columnas y su orden.
- `Tipo Fijación` es autoritativo: Fijación → `fixation`, Revisión →
  `continuous`; desconocidos bloquean. Decisión 2026-12: si Ekon lo deja vacío
  en un Copete Digital (La Comer o Chedraui) se asume Fijación y la vista previa
  lo avisa por fila; un valor no vacío desconocido sigue bloqueando. Los conflictos y duplicados requieren
  confirmación y nunca se suman automáticamente.
- El seguimiento digital tiene exactamente tres checks (link, validación de
  cadena y programación CMS). No usa testigos, objetivos, días hábiles, Admira,
  PPT, CSV/ZIP ni los reportes Excel Liverpool.
- El papel de trabajo se exporta desde Operación Digital con una catorcena exacta
  obligatoria e independiente de los filtros. Solo incluye elementos vigentes en
  fuente y no cancelados; genera `CHEDRAUI` y `LACOMER` con las diez columnas del
  formato acordado, concatena la bitácora en `Comentarios` y conserva `Arte`
  vacío con su ancho. No reutiliza ni modifica exportadores Liverpool.
- Mupi Digital de Chedraui entra por Importación Digital con el perfil de
  Grassfish. Su identidad de fila y seguimiento usa campaña + línea Ekon +
  retailer + formato + fechas de catorcena. La creatividad puede llegar
  después: se completa en el mismo registro y un vacío posterior conserva el
  valor anterior. Cada línea mantiene sus tres checks y su bitácora.
  Un tipo de fijación vacío para Mupi queda por definir; los tipos
  desconocidos siguen bloqueando.
- Una importación parcial solo actualiza las líneas seleccionadas. Las
  ausencias se inactivan únicamente cuando el operador declara el archivo
  completo y dentro de cada combinación de cadena, formato y catorcena
  confirmada presente en el archivo. Nunca hay borrado físico.

## Comandos

```bash
npm run lint && npm run typecheck && npm run test && npm run build
npm run format        # antes de commitear
```

Cloud Functions (`functions/`) tienen su propio `package.json` y `tsconfig`:

```bash
cd functions && npm install && npm run build
```

## Seguridad

Las reglas de Firestore/Storage son la fuente de verdad del control de acceso.
`src/app/permissions.ts` es solo para la UI. Si cambias permisos en el cliente,
actualiza también `firestore.rules` / `storage.rules`.

## Análisis de incidencias Odoo · Digital Signage

- Ruta `/analisis-incidencias-odoo`, módulo independiente de solo lectura en
  Operación. `odooIncidents.read`: admin/operator/viewer; comercial excluido.
  La callable `odoo-overview` valida el rol en servidor, usa `ODOO_API_KEY` y no
  expone el secreto. No añade colecciones ni permisos Firestore/Storage.
- Alcance: equipos Liverpool, Chedraui, La Comer y Farmacias San Pablo. Periodo
  por fecha de creación, mes inicial de Ciudad de México; no es un inventario
  de todo el backlog ni cuenta reaperturas como nuevos tickets.
- Categoría y modalidad son independientes. Cámaras por etiquetas explícitas
  `[camaras]`, Cámara(s), Quividi o Camara sin conexion; soporte/contenido por
  etiquetas explícitas, prefijos estructurados o `Tipo de ticket:`. Conflictos
  quedan Sin clasificar. Sin evidencia: Liverpool Sin clasificar; otros General.
  Remoto/In-Situ/En sitio se normalizan; ambas modalidades = Mixta; ausencia =
  Sin dato. No inferir visitas realizadas desde solicitudes en comentarios.
- SLA global viene de todas las políticas de Odoo: cualquier failed = Incumplido;
  todas reached = Cumplido; reached/ongoing = En curso. Sin políticas o sin
  acceso = Sin dato. Cancelados = No aplica. Denominador: únicamente tickets
  Cumplido/Incumplido no cancelados. Mostrar también resultado por política.
  No recalcular horarios, pausas ni SLA contractuales con fechas simples.
- Primera respuesta/resolución usan los campos reportados por Odoo, si existen;
  faltantes no son cero. Respuesta cero sin fecha de primera respuesta se omite
  por no poder distinguir un valor por defecto. Resolución solo en resueltos.
  El resultado SLA y el estado actual permanecen separados en reaperturas.
- Tienda solo desde `Tienda:` explícito o partner con determinante numérico.
  Solicitante desde `Solicitante:`; no usar responsable como solicitante.
  Ranking técnico solo Soporte/Cámaras con tienda, no contenido, general ni
  cancelados; no es una tasa de fallas por pantalla. Un ticket cuenta una vez.
- Lectura paginada, máximo 5,000 registros por modelo/mes; si se excede se
  rechaza toda la consulta, nunca se publica un total truncado. Errores de SLA
  se advierten y se omiten sus porcentajes. Ver `docs/ODOO_INCIDENTS.md`.
- El análisis Odoo incorpora gráficas interactivas de creación diaria, SLA por
  categoría, modalidad y horas medias por retailer; el detalle textual de cada
  gráfica es accesible. Mediana y P90 usan solo observaciones disponibles;
  percentiles interpolados, sin metas inventadas. Antigüedad abierta = horas
  naturales desde alta a consulta (no SLA; reapertura no reinicia edad).
  Desglose por responsable refleja asignación actual, no intervención histórica.
  Excel con resumen, tickets, políticas, agrupaciones, evolución, calidad y
  metodología: todas las hojas respetan los mismos filtros. Descarga autorizada
  para los mismos roles de lectura; sin almacenamiento ni envío automático.
- Incidencias Odoo es la última ruta de Operación. Vistas Resumen ejecutivo,
  Tiempos y equipos y Detalle comparten los filtros y Excel. Filtros con estilo
  propio y responsive; carga/error conservan estructura y métricas pendientes
  como guion, sin ceros ficticios. Reintento explícito y diagnóstico controlado.
- Las lecturas Odoo heredan el idioma de la cuenta de API, sin forzar `es_MX`
  (la instalación puede tener solo `es_ES`). Periodo México independiente del
  idioma. Clasificar errores HTTP sin exponer ni registrar cuerpos o claves;
  solo modelo/método/estado/motivo. La sesión SIGNAM y la credencial de Odoo son
  diagnósticos separados. Validar en producción después del despliegue.
- El despliegue comprueba la lectura real Odoo antes de publicar, con el secreto
  existente y el mes México actual (`scripts/check-odoo-connection.mjs`). Un
  fallo bloquea el despliegue completo; cero tickets y SLA opcional ausente no
  son fallo. Log solo de conteos/motivo controlado. No sustituye prueba del
  login y de la callable desplegada.

- Incidencias Odoo destaca el SLA de resolución y mantiene primera respuesta y
  global como indicadores independientes. Cada tipo usa sus políticas: nombre
  explícito (primera respuesta / first response / first reply; resolución / cierre)
  o etapa objetivo reconocida (Resuelto/Cerrado/Solucionado, En progreso; equivalentes
  ingleses). Nombres ambiguos y etapas desconocidas no se asignan. Sin política
  identificada = Sin dato, nunca inferir cumplimiento desde horas o SLA global.
  Cumplidos / (Cumplidos + Incumplidos) por tipo, excluyendo cancelados, en curso y
  sin dato; una primera respuesta tardía no penaliza resolución. La lectura opcional
  de helpdesk.sla aporta stage_id sin cambiar permisos; si falla conserva nombres
  y avisa. Mantiene resultados actuales de Odoo, incluidos vencidos abiertos y
  reaperturas, y respeta sus calendarios/pausas. KPI, gráficas, detalle, filtros y
  Excel muestran ambos tipos y denominadores; global conserva la regla anterior.

## Mis campañas y rol KAM

El administrador asigna el rol KAM en Usuarios y permisos y vincula la cuenta
activa al nombre de Comercial de Ekon. Cada nombre admite un solo UID. Una vez
vinculada, la KAM entra a Mis campañas con su correo y contraseña sin confirmar
un enlace. Cada consulta y descarga comprueba el rol vigente, el UID y que el
correo de la sesión coincida con el correo actual de Firebase y el vínculo.
Solo publica campañas digitales activas con un comercial inequívoco en todas
las líneas del mismo retailer y número de campaña. Las pendientes se consultan
en administración. Las campañas existentes se resuelven desde la importación
guardada, incluido el Comercial de los campos de origen.

Mis campañas agrupa cliente, creatividad, catorcena, retailer, soporte y número
de campaña, y permite consultar los checks de cada línea. Cada elemento sin
creatividad queda pendiente por separado. La consulta es de solo lectura.

Las cuentas sin rol explícito quedan pendientes de asignación. Antes del
despliegue, verificar los usuarios internos históricos que usaban Consulta
sin claim y asignarles viewer. Desplegar reglas de Firestore, Storage y
Functions antes de habilitar cuentas KAM. Storage decide solo por el claim
del token (`admin`, `operator`, `viewer`); no consulta el espejo de roles en
Firestore, porque esa consulta cruzada exige un rol IAM extra y sin él
rechazaba cargas de cualquier usuario (decisión 2026-12). Pruebas con dos identidades
locales y servicios emulados mediante npm run test:kam-access.

### Cadena en los catálogos CMS

Campo descriptivo y editable por registro. Los registros históricos sin campo
se muestran como Liverpool en Admira y Chedraui en Grassfish. El XLSX de
Admira admite y exporta la columna opcional Cadena, almacenada en metadata
y separada de los 12 campos oficiales. El CSV Grassfish admite Cadena como
séptima columna. Una actualización de metadatos o de player sin valor de Cadena
conserva el valor existente. Cambiar la etiqueta no asigna campañas ni habilita
una red Quividi nueva. La consulta de cámaras Chedraui considera sus players.

La carga histórica del 8-dic-2026 guarda Liverpool en screens.metadata.cadena
y Chedraui en grassfishPlayers.cadena cuando el campo está vacío. Se limita
a documentos creados hasta las 13:35:50 de México y vuelve a comprobar cada
registro en una transacción. El workflow Cadena histórica informa el conteo
de documentos actualizados por catálogo.

En Grassfish, el administrador puede agregar y editar un player desde el
catálogo. Box-ID identifica el documento y es de solo lectura en una edición.
El catálogo exporta todos los registros en XLSX con las columnas que admite
la carga de Grassfish. La carga reconoce XLSX y conserva la compatibilidad con
CSV. La edición y la carga comparten la validación de los campos del player.

La ruta Campañas KAM permite a administradores consultar las campañas digitales
activas de todas las cuentas y filtrar por Comercial de Ekon. También muestra
líneas con asignación pendiente para facilitar su revisión. La callable
verifica el rol vigente del administrador. Mis campañas conserva la consulta
por cuenta KAM y el vínculo asignado por el administrador.

Campañas KAM y Mis campañas consultan ventanas activas de Mupi Digital de
Chedraui (retailerCode CHEDRAUI, supportCode MUPI_DIGITAL). La restricción
también aplica al detalle, al vínculo de Ekon y a la descarga del PDF. Para
la cuenta KAM se muestran los datos que identifican el informe y la descarga
a demanda. Los checks operativos se devuelven al administrador.

Al pulsar Descargar PDF de audiencia, la callable valida el alcance, resuelve
el circuito de 15 sucursales por Box ID en Grassfish y pide los 10 flujos
acordados de la red Quividi 3365. Las series de Quividi se guardan en caché
privada de Storage. La callable vuelve a verificar los permisos antes de
entregar únicamente el PDF de hasta 5 MiB. No depende de publicación previa.

El informe usa las reglas de cálculo del PDF de Liverpool. Para Chedraui se
aplica 06:00–22:00 CDMX. Las estimaciones incluyen las tiendas sin flujo del
circuito en días completos. El día de consulta en curso incluye solo medición
disponible y su hora de corte. Catorcenas contiguas con el mismo cliente,
campaña y creatividad comparten informe y muestran sus subtotales.

El generador de PDF de KAM se empaqueta para Cloud Functions. Importar las
etiquetas de edad y género directamente desde `@/domain/quividi` evita cargar
el lector de Excel de la aplicación web al iniciar las funciones. CI comprueba
el arranque de `lib/index.js` en un directorio aislado con las dependencias de
producción de `functions`.

El PDF comercial de Chedraui presenta los indicadores del circuito y el corte.
El Excel de auditoría es exclusivo de administradores y usa la misma medición y
reglas que el PDF. La hoja «Medición real» detalla las lecturas por tienda y día
en horario operativo. «Ajustes y conciliación» muestra duplicación, relleno y
promedio del formato, junto con el total que se publica en la portada.

Las listas de Campañas KAM y Mis campañas usan los filtros compartidos de
SIGNAM. El mes actual (Ciudad de México) incluye cualquier vigencia que cruce
el mes. El filtro de catorcena incluye año y fechas. La tabla muestra una fila
por número de Ekon, cliente, retailer, soporte y catorcena. Si existen varias
creatividades o líneas pendientes, se elige el registro dentro de la fila.
La descarga y el seguimiento conservan el identificador del registro elegido.
