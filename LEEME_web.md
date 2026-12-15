# Paso 3: sitio web de Monitoreo DISTHARSA

Sitio estático (GitHub Pages) que habla directo con Supabase. No hay servidor propio ni paso de compilación: se sube la carpeta `web/` tal cual.

## Estructura

```
web/
├── index.html            carga fuentes, estilos, Supabase, SheetJS y app.js
├── config.js             URL y anon/publishable key de Supabase (lo único que se edita)
├── styles.css            estética 4.3 (Navy/Teal/Gold, Space Grotesk / IBM Plex Mono) + componentes nuevos
├── supabase-client.js    cliente, sesión y módulos, catálogos en caché, precio vigente, fechas SV
├── ui.js                 componentes comunes (tarjetas, campos, modales, buscador de cliente, Excel)
├── app.js                login, avisos (inactivo / sin módulos), menú por módulos, rutas #/...
├── modulos/
│   ├── llamadas.js       registro de llamadas + asistente de nota + devueltas + meta del día
│   ├── precios.js        solicitud, seguimiento ("cliente enterado") y autorización por producto
│   ├── credito.js        solicitud (productos, fecha de salida, saldo + compras 4 semanas → rotación) y autorización
│   ├── verificacion.js   meta por monitora, filtros, nota vs autorizado, confirmar/devolver
│   ├── bajas.js          aprobar/rechazar bajas, reactivar cliente, historial
│   ├── cargas.js         CLIENTE.DBF diario (solo Supervisora/Gerencia) y precios de referencia
│   ├── exportar.js       Excel de varias hojas por rango de fechas
│   ├── personal.js       reporte de acciones y catálogo de empleados
│   ├── asignacion.js     matriz usuario × módulo, usuarios, rutas, parámetros, reglas de crédito
│   ├── catalogos.js      productos, marcas, distribuidores, familias, equivalencias
│   └── taller.js         reservado
└── vendor/               supabase-js 2.120.0, htm+preact 3.1.1, fuentes (sin CDN salvo SheetJS)
```

Cada opción del menú aparece solo si el usuario tiene el módulo. La seguridad real está en RLS: aunque alguien escriba la ruta o llame a la API a mano, la base rechaza (probado).

## Despliegue (en este orden)

1. **Supabase → SQL Editor**: correr `esquema/01` … `05`, luego `08_parche_paso3.sql`, `09_permisos_tablas.sql` y `10_parche_paso4.sql`. El 09 es obligatorio en proyectos creados desde 2026: Supabase ya no da permisos por defecto sobre tablas nuevas y sin él todo responde "permission denied".
2. **Authentication → Providers → Email**: desactivar "Allow new users to sign up". Las cuentas solo las crea Gerencia.
3. **Authentication → Users → Add user** (6 veces, con "Auto Confirm User"), con metadata `{"nombre":"Nuria"}`, `Jennifer`, `Diana`, `Karina`, `Gloria`, `Gerencia`. El nombre debe ser exacto.
4. **SQL Editor**: correr `06_asignacion_usuarios.sql` y `07_seed_empleados.sql`.
5. **Project Settings → API**: copiar la URL y la anon key (o publishable key) a `web/config.js`. Nunca la service_role.
6. **GitHub**: subir el contenido de `web/` a un repositorio, Settings → Pages → rama `main`, carpeta raíz.
7. **Authentication → URL Configuration**: poner la URL de GitHub Pages como Site URL.
8. Entrar con Gerencia, ir a "Usuarios y módulos" → "Cartera (rutas)" y asignar rutas a cada monitora.
9. Con Gloria, en "Cargar datos": subir CLIENTE.DBF del día. Se repite cada día; el dato nuevo reemplaza al anterior.

## Pruebas que se corrieron (local, sin tocar Supabase real)

- `esquema/pruebas/correr_local.sh`: 87 pruebas SQL de RLS y triggers. Todas pasan.
- `web-pruebas/`: servidor local que imita Supabase (Auth + REST + RPC) sobre Postgres 16 con el esquema completo y datos demo, y pruebas en Chrome (Playwright) en `web-pruebas/e2e/`:
  - `recorrer.mjs`: abre las 14 pantallas y todas sus pestañas: 0 errores.
  - `t_negocio.mjs`: llamada → precio → crédito → Gloria aprueba/rechaza precios → Diana aprueba crédito → cliente enterado → Gloria devuelve llamada → Jennifer corrige → Gloria confirma. Gerencia no puede aprobar su propio crédito.
  - `t_resto.mjs`: baja en llamada → aprobación → reactivación; carga de clientes y precios con Excel generado; exportación (6 hojas); acción de personal con hora y anulación.
  - `t_admin.mjs`: asignar módulo, activar usuario, rutas, parámetros, regla de crédito, alias nuevo (sube versión), desactivar alias, equivalencia.
  - `t_prohibido.mjs`: rutas sin permiso redirigen; intentos por API (asignarse módulo, crear alias, cambiarse rol) los rechaza RLS.

Para repetirlas: `sh web-pruebas/preparar_demo.sh`, luego `DEPS=… node web-pruebas/servidor-local.mjs 8787 demo` y `node web-pruebas/e2e/<prueba>.mjs`.

## Limitaciones conocidas

- No hay "olvidé mi contraseña" en la pantalla: Gerencia la restablece desde Supabase → Users.
- SheetJS: `index.html` busca primero `vendor/xlsx.full.min.js` y, si no está, usa el CDN oficial. Falta poner ese archivo (0.20.3 oficial, https://cdn.sheetjs.com/xlsx-0.20.3/package/dist/xlsx.full.min.js); mientras tanto depende del CDN. No usar el 0.18.5 de la 4.3: tiene fallas de seguridad conocidas.
- Desde aquí no se puede abrir supabase.co (red bloqueada): en el proyecto real se probó por SQL con la identidad de cada usuaria (RLS, triggers, RPC), pero el inicio de sesión y las pantallas contra Supabase real solo se prueban con el recorrido de 30 minutos.

- Carga de CLIENTE.DBF: en local tarda ~3 s (1.1 s dentro de Postgres) para 3,676 clientes y ~1.4 MB. Supabase corta a los 8 s las consultas de usuarios autenticados; en el plan gratuito no se ha medido. Si un día da "statement timeout", se parte la carga en lotes.

## Proyecto de pruebas montado (2026-12-07)

- Proyecto Supabase **distharsa-monitoreo** (organización Distharsa). No es producción.
- Esquema 01–05, 08 y 09 aplicado (10 pendiente: ver abajo); verificado contra el local: mismas 36 tablas, 10 vistas, 89 políticas y funciones idénticas.
- 6 cuentas activas con su matriz de módulos y 38 empleados. Correos `nombre@monitoreo.test`; contraseñas en `despliegue-pruebas/CUENTAS_PRUEBA.txt` (no en el chat).
- `config.js` ya apunta a este proyecto con la publishable key.
- La base está **sin clientes**: el paso 1 del recorrido los carga con CLIENTE.DBF.

## Paso 4 (2026-12-08): CLIENTE.DBF y rotación digitada

- **Carga diaria**: Gloria (o Gerencia) sube `CLIENTE.DBF` en Cargar datos. Se lee en el navegador (dBASE III, CP850, se saltan registros borrados `*`, bytes de relleno NUL se limpian) y viaja una sola llamada `cargar_clientes`. Upsert por CODCLT: el dato del día pisa al anterior; no hay historial diario; ningún cliente se borra. Un cliente con baja aprobada sigue de baja aunque venga en el DBF.
- **Mapeo**: CODCLT→código, NOMBRE, ESTABLECI, TIPOCLT→categoría (solo PN/TD/SD; el resto se omite y se reporta), VENDEDOR→ruta, TELEF1/2, SALFN→saldo del sistema, LIMCRED, PLAZO, DIACOBRO, F_ULT_COMP, F_ULT_PAGO, PROMEDIO, QMES, QMAX, dirección/municipio/departamento. **Ignoradas**: CARTERA, PRECIO, ROTACION (también en el servidor, aunque alguien las mande).
- **Quién**: módulo `carga_clientes` **y** rol supervisora o gerencia. Una monitora con el módulo ve un aviso y la RPC la rechaza.
- **Ventas**: se quitó la pestaña de ventas; ya no se usa para la rotación.
- **Crédito**: la monitora digita saldo actual y compras de las últimas 4 semanas (ambos obligatorios). Rotación = compras ÷ saldo, la calcula el servidor (trigger) y nadie la edita; saldo 0 → "sin saldo". No se compara contra SALFN.
- **Rutas**: `monitora_rutas` debe usar los códigos de VENDEDOR (`100`, `097`, `005`…), no R01/R02.
- **SQL**: `esquema/10_parche_paso4.sql` (copia para pegar en `despliegue-pruebas/10_parche_paso4.sql`). 91 pruebas SQL.

## Paso 5 (2026-12-08): llamada manual y cambios aprobados en la demo
SQL a pegar en el SQL Editor, en orden: `11_parche_llamada_manual.sql` y luego `12_parche_monto_credito.sql`.
- Llamadas 100% manual: sin bot ni reloj. Orden: contacto y gestión → lo que nos compra (o "No nos compra nada") → competencia → una sola "Notas de la llamada" → acciones después de cerrar.
- Recordar usuario en el login ("Entrar como…", "No soy yo"); menú lateral con Cambiar usuario y Cerrar sesión.
- Montos con NumIn: se puede teclear "18." y seguir; acepta coma o punto.
- Sol. de precio sin "¿acepta prueba?" y sin unidad. Unidades quitadas de llamadas, verificación y exportación.
- Sol. de crédito sin límite actual ni días de mora. Monto = suma de cantidad × precio de los productos: lo muestra la pantalla y lo impone el servidor (trigger del 12); la monitora no lo digita.
- Buscadores: clientes por código o nombre desde la primera letra; empleados con buscador que filtra mientras se escribe.
- Hora en reporte de personal: hora y minutos en listas, AM/PM con botones (se guarda en 24 h).
- Pruebas: 106 SQL OK; navegador t_negocio, t_manual, t_resto, t_admin, t_prohibido, t_dbf OK.

## Paso 6 (2026-12-09): sin bot, catálogos para la supervisora, búsqueda en listas
SQL a pegar: `14_parche_sin_bot_catalogos.sql` (después de 11 y 12).
- Se quitó todo el bot: parser-bot.js, Diccionario del bot, alias/versión/conflictos en la base. Las columnas viejas propuesta_bot, parser_version y dic_version de llamadas quedan vacías.
- Nuevo módulo "Catálogos" (permiso interno 'diccionario', ahora de Gloria y Gerencia): productos, marcas de la competencia, distribuidores/proveedores, familias y equivalencias. Nada se borra: se desactiva.
- Listas con búsqueda (Combo en ui.js): se escribe y filtra en producto, proveedor, marca, motivo, tipo de acción, frecuencia, instancia y filtros de verificación.
- "Cada cuánto" obligatorio por producto en la llamada (nos compra y competencia) y en la solicitud de precio, con opción "Otro" de texto libre (se guarda como `otro:cada 3 días`).
- Pruebas: 109 SQL OK; navegador t_negocio, t_manual, t_resto, t_admin, t_prohibido, t_dbf OK.

## Paso 7 (2026-12-09): notificaciones, historial, saldo, reportes

- SQL: pegar `15_parche_paso7.sql` en el SQL Editor (se puede pegar más de una vez).
- Campana abajo a la derecha en todos los módulos (tabla `notificaciones`, la llenan triggers del servidor; se consulta cada 30 s y al cambiar de pantalla).
- Llamada: historial del cliente a la derecha (RPC `historial_cliente`: solo el resumen de la supervisora), confirmación de saldo obligatoria (Dio un saldo / No sabe / No se preguntó) con diferencia contra el sistema.
- La monitora edita su llamada hasta que la supervisora la confirma; confirmada = solo ver.
- Verificación: resumen para la próxima llamada (máx. 400, obligatorio para confirmar), botón "Copiar notas", columna Saldo. Si la monitora cambió la llamada mientras se revisaba, la confirmación no pasa.
- Personal: pestaña "Reportes de las monitoras" (y Empleados → "Reportes registrados"): corregir o rechazar con motivo; la monitora recibe la notificación.
- Pruebas: 132 SQL OK; navegador t_negocio, t_manual, t_resto, t_admin, t_prohibido, t_dbf OK.

## Paso 8 (2026-12-09): contado, eliminar, última compra, artículos

- SQL: pegar `16_parche_paso8.sql` (requiere 15; se puede pegar más de una vez; NO volver a pegar 15 después de 16).
- Saldo: opción "Contado" (sin monto).
- Notificaciones cada 15 s y al volver a la pestaña. Gloria recibe aviso por cada llamada cerrada y por cada corregida. La lista de Verificación se actualiza sola.
- Eliminar (llamadas, solicitudes de precio y crédito, bajas pendientes, reportes): la dueña mientras nadie lo haya resuelto/confirmado; después solo Supervisora o Gerencia. Desaparece de todo, pero queda una copia en el menú "Eliminados" (solo Supervisora y Gerencia): qué era, quién, cuándo y motivo. Si el motivo es "Me equivoqué de cliente" se cambia solo el código.
- Cargar datos → "Clientes, ventas y artículos": HIST.DBF + HISTOLD.DBF guardan la última compra de cada cliente (precio con IVA: factura con "-" ya trae IVA, sin guion × 1.13) y prellenan "Lo que nos compra" en cada llamada nueva. INV08.DBF agrega al catálogo los artículos que falten.
- Pruebas: 164 SQL OK; navegador t_negocio, t_manual, t_resto, t_admin, t_prohibido, t_dbf, t_paso8 OK.

## Paso 9 (2026-12-10): consumo de 4 semanas y los 4 archivos

- SQL: pegar `17_parche_consumo_cargas.sql` (requiere 16; se puede pegar más de una vez). Quita ultima_compra y cargar_ultimas_compras (sin uso).
- "Lo que nos compra" se prellena con el CONSUMO de 4 semanas: si el cliente compró en las 4 semanas que terminan en la fecha más reciente cargada, se suma ese período; si no, las 4 semanas que terminan en su última factura. Cantidad = suma; precio con IVA = el de su última factura de ese producto; "cada cuánto" arranca en Mensual. Siempre muestra fecha y factura de la última compra.
- HIST/HISTOLD: se guardan las líneas (4 semanas por cliente) en ventas_hist; subir un archivo reemplaza todo lo guardado en el rango de fechas que cubre. Gloria sube HIST todos los días.
- Cargar datos → "Archivos del sistema (DBF)": 4 cuadros (CLIENTE, HIST, HISTOLD, INV08) con fecha y hora de la última subida, quién, resumen, "Volver a subir" y subidas anteriores. Rechaza HIST en el cuadro de HISTOLD y al revés.
- Pruebas: 169 SQL OK; navegador t_paso8, t_dbf y demás OK.

## Paso 10 (2026-12-10): Administración en una pestaña y proveedor primero

- SQL: pegar `18_parche_admin_proveedores.sql` (requiere 17; se puede pegar más de una vez).
- Menú "Administración" (reemplaza Bajas de clientes, Empleados y Catálogos) con selector arriba: Clientes (bajas y reactivar), Productos (nuestro catálogo, equivalencias, familias), Proveedores (crear proveedor, asignarle artículos, crear artículos de la competencia), Empleados y Artículos nuevos. Los enlaces viejos (#/bajas, #/empleados, #/catalogos) abren la sección que corresponde.
- Llamada → competencia: primero el proveedor; "Qué le compra" muestra solo los artículos asignados a ese proveedor, más "Otro (no está en la lista)". Con proveedor "Otro" salen todos los artículos registrados.
- Lo escrito en "Otro" (artículo o proveedor) queda en Administración → Artículos nuevos y le llega aviso en la campana a quien administra los catálogos. Al agregarlo (nuevo o uno que ya existe) la llamada queda con el código y el artículo queda asignado al proveedor.
- Arranque: cada marca de la competencia queda asignada a su fabricante, y lo que ya se registró en llamadas, a su proveedor.
- Pruebas: 186 SQL OK; navegador t_paso10, t_admin, t_manual, t_resto, t_negocio, t_prohibido, t_paso8, t_dbf OK.

## Paso 11 (2026-12-10): resumen sin límite, crédito saldo 0, competencia con nuestros productos

- SQL: pegar `19_parche_resumen_credito0.sql` (requiere 18; se puede pegar más de una vez).
- El resumen de la supervisora ya no tiene límite de caracteres.
- Confirmación de saldo: opción "Crédito, saldo 0" (cliente de crédito sin deuda), aparte de "Contado".
- Competencia: "Qué le compra" muestra los artículos del proveedor y además TODOS nuestros productos (la competencia también vende West, etc.). Al cerrar la llamada, lo que se registró queda asignado a ese proveedor para la próxima vez.
- Pruebas: 189 SQL OK; navegador t_paso10, t_manual, t_negocio, t_paso8, t_admin, t_resto, t_dbf, t_prohibido OK.

## Paso 12 (2026-12-10): solicitud de precio con nuestros productos y "Otro"

- SQL: pegar `20_parche_precio_otro.sql` (requiere 19; se puede pegar más de una vez). Debe terminar con columnas=2, trigger=1, origen=1.
- "Marca que compra" muestra las marcas de la competencia, TODOS nuestros productos (ej. West, porque la competencia también lo vende) y "Otro" con texto libre. Al elegir uno nuestro, "Nuestro producto" se llena solo.
- "Le compra a" tiene "Otro" con texto libre para un proveedor que no está en la lista (ej. una SD de la zona).
- Cada "Otro" le llega a la supervisora en Administración → Artículos nuevos, con aviso en la campana. Si la llamada y su solicitud dicen lo mismo, queda un solo pendiente. Al agregarlo, la llamada y la solicitud quedan con el código correcto. Lo registrado (proveedor + artículo) queda asignado a ese proveedor.
- Autorizar precios, Seguimiento y Exportar muestran lo escrito en "Otro" (marcado "(otro)") mientras no se registre; nuestro producto sale marcado "(nuestro)".
- Pruebas: 201 SQL OK; navegador t_paso12 (nuevo), t_negocio, t_resto, t_manual, t_admin, t_dbf, t_paso8, t_paso10, t_prohibido OK.

## Paso 13 (2026-12-10): tipo de crédito con saldo 0

- SQL: pegar `22_parche_tipo_credito.sql` (se puede pegar más de una vez). Debe terminar con columna=1, vista=1. No depende del reinicio (21).
- Solicitud de crédito: si el saldo actual es 0, la monitora elige "Crédito nuevo" o "Ya nos compra a crédito" (obligatorio; el servidor también lo exige). Con saldo mayor que 0 no aparece.
- Quien autoriza lo ve en Autorizar crédito; también sale en "Mis solicitudes" y en Exportar (columna "Tipo de crédito").
- Compras de las últimas 4 semanas en 0 es válido (reactivación): la ayuda del campo lo dice.
- Pruebas: 207 SQL OK; navegador t_paso13 (nuevo), t_negocio, t_resto, t_paso8, t_paso10, t_paso12, t_manual, t_admin OK.

## Paso 14 (2026-12-10): llamadas históricas (Excel "Observaciones de llamadas DAC 4")

- SQL: pegar `23_llamadas_historicas.sql` (crea la tabla; se puede pegar más de una vez). Después, en orden, `historico/23_carga_parte_1.sql` … `_9.sql` (cada una ~0.8 MB; cada una termina con cargadas = esperadas). Volver a pegar una parte la reemplaza, no duplica.
- Tabla aparte `llamadas_historicas`: no cuenta para la meta, no pasa por verificación, no genera avisos. El reinicio (21) no la toca.
- En la llamada, "Llamadas anteriores" muestra abajo "Antes del sistema (N)": abierto solo si el cliente no tiene llamadas nuevas; plegado si ya tiene.
- Cargado: 10 hojas "Ruta…", 1,092 clientes, 17,764 llamadas (2002–2026). Prospectos sin código: no se cargan (Luis). 5 códigos corregidos por nombre exacto; 5 dudosos esperan respuesta de Luis (irán en una parte aparte).
- Pruebas: 207 SQL OK; navegador t_paso14 (nuevo), t_negocio, t_manual, t_paso8, t_paso10, t_resto OK.

## Paso 15 (2026-12-10): historial del cliente en Verificación

- Sin SQL (historial_cliente ya permitía el módulo de verificación; llamadas_historicas la leen todos los usuarios activos).
- Al abrir una llamada en Verificación, a la derecha sale el mismo panel de las monitoras: "Llamadas anteriores" (con el resumen que dejó la supervisora) y "Antes del sistema". La llamada que se está revisando no aparece en la lista.
- Cambian: modulos/verificacion.js, modulos/llamadas.js (Historial exportado), styles.css.
- Pruebas: navegador t_paso15 (nuevo), t_negocio, t_paso8, t_resto, t_paso14, t_manual OK.

## Paso 16: diferencia de saldo (sistema contra cliente)

- SQL: `24_parche_diferencia_saldo.sql` (columnas `saldo_motivo` y `saldo_motivo_detalle` en llamadas, `guardar_llamada` exige motivo al cerrar si no cuadra, vista `v_saldo_diferencias`, aviso `saldo_robo` a supervisora y gerencia).
- Diferencia = lo que dice el cliente (Contado y "Crédito, saldo 0" cuentan como $0) menos el saldo del sistema el día de la llamada. "No sabe" y "No se preguntó" no generan diferencia.
- Si no cuadra, la monitora elige: No se acordaba, Pago no aplicado, Posible robo o desvío (detalle obligatorio, avisa al cerrar) u Otro (detalle obligatorio).
- Verificación: el detalle muestra siempre Sistema · Cliente · diferencia · motivo; pestaña "Diferencias de saldo" con filtro por fechas, ruta y motivo, y resumen por ruta.
- Archivos: modulos/llamadas.js, modulos/verificacion.js, styles.css, ui.js (avisos de robo en rojo). md5 en md5_web_paso16.txt.

## Paso 17: cuadro del cliente, razón de la llamada y avisos de Windows

- SQL: `25_parche_categoria_vistas.sql` (agrega `categoria` al final de v_bajas, v_creditos y v_saldo_diferencias).
- Cuadro CLIENTE (código grande, PN/SD/TD, ruta) primero en la llamada y en el detalle de Verificación. El "(1495)" al final del nombre se muestra como "relacionado 1495", no como código.
- Código + tipo junto al nombre en: llamadas (en curso, devueltas, mis llamadas), Verificación (lista, detalle, diferencias de saldo), solicitudes de crédito, de precio y bajas.
- Razón de la llamada (tipo de gestión) con su nombre: columna en la lista de Verificación, cuadro en el detalle y en "Mis llamadas".
- Avisos de Windows: la campana pide permiso una vez ("Activar"); con la pestaña minimizada o detrás de otra ventana, cada notificación nueva sale abajo a la derecha. El aviso de posible robo se queda hasta que lo cierren. La pestaña muestra "(N)" sin leer. Requiere la página abierta (minimizada sirve, cerrada no).
- Archivos: ui.js, styles.css, modulos/llamadas.js, verificacion.js, credito.js, precios.js, bajas.js. md5 en md5_web_paso17.txt.

## Paso 18: estados de cuenta, abonos y cheques (módulo de Diana)

- SQL: `26_estados_cuenta.sql` (tablas facturas_hist, cxc_facturas, cxc_abonos, cxc_aplicaciones, cxc_cuadres; 3 vistas; bucket privado "comprobantes" para fotos; módulos estados_cuenta y abonos ya asignados). Verificación final: tablas=5, vistas=3, funciones=7, modulos=2.
- Archivo de facturas: cada carga de HIST guarda las facturas (por cliente, número, fecha y total) aunque ventas_hist solo guarde 4 semanas. Subir HISTOLD + HIST una vez después de pegar el 26.
- Estados de cuenta (Diana, Gloria, Gerencia): agregar factura de crédito por número (trae cliente, fecha y monto de HIST, +13% si no lleva "-"; marca retención 1%, código relacionado o "no está en HIST"); anular con motivo; abonos por confirmar; cheques por fecha de reserva; cuadre con el sistema; estado de cuenta imprimible.
- Abonos (todas las monitoras): cliente, monto, forma, factura, foto obligatoria en transferencia y cheque, cheque con banco, número y fecha de reserva. Cuenta en el libro solo cuando Diana lo confirma.
- Cuadre: en cada carga de CLIENTE.DBF compara SALFN contra el libro; avisa a Estados de cuenta si no cuadra 3 cargas seguidas, con la causa probable.
- En la llamada: tarjeta "Facturas de crédito pendientes" con las vencidas en rojo y botón "Registrar abono".
- Archivos: app.js, styles.css, modulos/llamadas.js y NUEVOS modulos/abonos.js, modulos/estados.js. md5 en md5_web_paso18.txt.

## Paso 18b: archivo completo de facturas

- SQL: `27_archivo_facturas.sql` (quita el trigger sobre ventas_hist del 26 y agrega `archivar_facturas`). Verificación: trigger_viejo=0, funcion=1.
- Al subir HIST o HISTOLD, la pantalla manda además TODAS las facturas del archivo (cliente, número, fecha, total con IVA) al archivo de estados de cuenta, en partes de 2,000. El resumen de la carga dice cuántas facturas archivó. ventas_hist sigue guardando solo 4 semanas por cliente.
- Después de subir: Gloria vuelve a subir HISTOLD y HIST una vez.
- Archivo: modulos/cargas.js. md5 en md5_web_paso18b.txt.

## Paso 18c: cuadre solo con copias nuevas y carga inicial

- SQL: `29_parche_cuadre_cambios.sql` (el cuadre y el aviso de 3 cargas seguidas ignoran una subida de CLIENTE.DBF sin clientes nuevos ni cambiados). Verificación: revisa_copia=1.
- SQL: `28_arranque_cxc.sql` (carga inicial desde la hoja CREDITOS, con las correcciones de Diana del 14/12; datos reales, no publicar). Correr después del 29. Verificación: clientes=51, no_cuadran=0, saldo_total=311304.75. Se niega a correr dos veces.
- Sin archivos web.

## Paso 19: abonos según el proceso de la oficina

- SQL: `30_abonos_proceso.sql`. Verificación: saldo_abono=1, columnas=4, nota_unica=1, cheque_3=1.
- Registrar abono: número de nota de abono (correlativo del talonario, único), factura obligatoria de la lista de pendientes del cliente (si no tiene en el libro, se escribe el número), monto y saldo que dictó el motorista. La pantalla compara al momento con el estado de cuenta; si no cuadra se puede registrar y queda marcado "revisar saldo".
- Confirmar: efectivo → Diana; transferencia → solo Gloria (o Gerencia), botón "Ya está en el banco"; cheque → "Registrar reserva" con el número de reserva (ahí cuenta). Rebotó lo anula y avisa a quien lo registró.
- Estado de cuenta: botón "Copiar para Teams" (formato del grupo de créditos: código, fecha, facturas con saldo, SALDO TOTAL y último abono).
- Archivos: modulos/abonos.js, modulos/estados.js, styles.css. md5 en md5_web_paso19.txt.

## Paso 20: Excel mensual de reportes de personal

- Pegar `31_exportar_personal.sql` en el SQL Editor. Al final debe mostrar tabla=1, vista=1, funcion=1.
- Subir `modulos/personal.js`. Es el único archivo que cambia respecto del paso 19; ver `md5_web_paso20.txt`.
- Uso: Gloria abre Reporte de personal → Reportes de las monitoras → elige el mes → Exportar a Excel. El Excel trae dos hojas:
  - Resumen: solo los empleados con reportes, el total y una columna por tipo.
  - Detalle: un reporte por fila.
- Solo salen los reportes vigentes; los rechazados no salen. No se borra nada. Cada exportación queda registrada con quién la hizo y cuándo.

## Recorrido de 30 minutos (en el proyecto de pruebas)

Antes: en Supabase → Authentication → Sign In / Providers, apagar "Allow new users to sign up". Abrir el sitio (GitHub Pages o local) en una ventana normal y otra de incógnito para cambiar de usuario sin cerrar sesión.

1. **Gloria · Cargar datos (5 min).** Pestaña "Archivos del sistema (DBF)": cuadro CLIENTE.DBF → "Subir" → revisar la vista previa (3,676 filas: PN 2,754 · TD 572 · SD 350; CARTERA, PRECIO y ROTACION en "Se ignoran") → Cargar. Anotar cuántos segundos tarda. Subirlo otra vez: debe decir 0 nuevos y 3,676 sin cambio. Pestaña "Precios": subir `3_precios_referencia.xlsx` → Cargar precios.
2. **Gerencia · Usuarios y módulos (3 min).** Pestaña "Cartera (rutas)": usar los códigos de VENDEDOR del DBF, p. ej. Jennifer → 100, Nuria → 097. Revisar la matriz: Gerencia no puede quitarse "Usuarios y módulos".
3. **Jennifer · Llamada (5 min).** Llamadas → buscar un cliente de la ruta 100 → Iniciar llamada → "Cliente" → nota: `3 qq ss a molsa a 29.50, famosa 2 qq; ab $50 c/15d` → bloques Atención y Cobro → revisar lo ámbar → marcar "Solicitud de precio" y "Solicitud de crédito" → Autorizar y cerrar. Completar la solicitud de precio (forma de pago, precio solicitado) y luego la de crédito: saldo actual y compras de las últimas 4 semanas (probar saldo 0: debe decir "sin saldo"; luego 1000 y 1100: rotación 1.1), fecha de salida, monto 1500, justificación.
4. **Gloria · Autorizar precios (3 min).** Aprobar un producto con precio, rechazar otro con motivo. Comprobar que no puede tocar nada que ella haya pedido.
5. **Diana · Autorizar crédito (2 min).** Aprobar con monto 1200, instancia DCC.
6. **Jennifer · Seguimiento (2 min).** Solicitud de precio → Seguimiento → "Cliente enterado". Solicitud de crédito → Mis solicitudes: debe decir aprobada.
7. **Gloria · Verificación (4 min).** Ver la llamada → Devolver con motivo. **Jennifer** → Llamadas → Devueltas → abrir → "Corregir y reenviar" (no debe volver a abrir precio ni crédito). **Gloria** → escribir el resumen → Confirmar. **Jennifer**: la campana avisa y la llamada queda solo para ver; en una llamada nueva al mismo cliente el resumen sale a la derecha.
8. **Nuria · Baja (2 min).** Llamada a un cliente de la ruta 097 → marcar "Baja de cliente" con motivo → cerrar. **Gloria** → Bajas → Aprobar; pestaña Reactivar → reactivarlo con motivo.
9. **Karina · Personal (2 min).** Reporte de personal → Llegada tarde (exige hora) → registrar: sale el N° 1. **Gloria** → Reporte de personal → "Reportes de las monitoras" → Rechazar con motivo. **Karina**: la campana muestra el rechazo.
10. **Gloria · Exportar (1 min).** Rango de hoy → Descargar Excel: 6 hojas.
11. **Gloria · Administración (2 min).** Proveedores → crear uno, asignarle un artículo y crear un artículo de la competencia. **Jennifer**: en una llamada, competencia → ese proveedor → solo salen sus artículos; elegir "Otro" y escribir uno. **Gloria** → Artículos nuevos → agregarlo.

Si algo falla: anotar usuario, paso y el texto rojo del aviso, y pasármelo tal cual.
