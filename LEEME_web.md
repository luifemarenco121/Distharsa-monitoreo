# Paso 3: sitio web de Monitoreo DISTHARSA

Sitio estático (GitHub Pages) que habla directo con Supabase. No hay servidor propio ni paso de compilación: se sube la carpeta `web/` tal cual.

## Estructura

```
web/
├── index.html            carga fuentes, estilos, Supabase, SheetJS, parser y app.js
├── config.js             URL y anon/publishable key de Supabase (lo único que se edita)
├── styles.css            estética 4.3 (Navy/Teal/Gold, Space Grotesk / IBM Plex Mono) + componentes nuevos
├── supabase-client.js    cliente, sesión y módulos, catálogos en caché, precio vigente, fechas SV
├── ui.js                 componentes comunes (tarjetas, campos, modales, buscador de cliente, Excel)
├── app.js                login, avisos (inactivo / sin módulos), menú por módulos, rutas #/...
├── parser-bot.js         COPIA idéntica de /parser/parser-bot.js (si se cambia uno, copiar al otro)
├── modulos/
│   ├── llamadas.js       registro de llamadas + asistente de nota + devueltas + meta del día
│   ├── precios.js        solicitud, seguimiento ("cliente enterado") y autorización por producto
│   ├── credito.js        solicitud (productos, fecha de salida, rotación) y autorización
│   ├── verificacion.js   meta por monitora, filtros, nota vs autorizado, confirmar/devolver
│   ├── bajas.js          aprobar/rechazar bajas, reactivar cliente, historial
│   ├── cargas.js         Excel diario de clientes, ventas del período, precios de referencia
│   ├── exportar.js       Excel de varias hojas por rango de fechas
│   ├── personal.js       reporte de acciones y catálogo de empleados
│   ├── asignacion.js     matriz usuario × módulo, usuarios, rutas, parámetros, reglas de crédito
│   ├── diccionario.js    conflictos, probador de notas, alias, equivalencias
│   └── taller.js         reservado
└── vendor/               supabase-js 2.120.0, htm+preact 3.1.1, fuentes (sin CDN salvo SheetJS)
```

Cada opción del menú aparece solo si el usuario tiene el módulo. La seguridad real está en RLS: aunque alguien escriba la ruta o llame a la API a mano, la base rechaza (probado).

## Despliegue (en este orden)

1. **Supabase → SQL Editor**: correr `esquema/01` … `05`, luego `08_parche_paso3.sql` y `09_permisos_tablas.sql`. El 09 es obligatorio en proyectos creados desde 2026: Supabase ya no da permisos por defecto sobre tablas nuevas y sin él todo responde "permission denied".
2. **Authentication → Providers → Email**: desactivar "Allow new users to sign up". Las cuentas solo las crea Gerencia.
3. **Authentication → Users → Add user** (6 veces, con "Auto Confirm User"), con metadata `{"nombre":"Nuria"}`, `Jennifer`, `Diana`, `Karina`, `Gloria`, `Gerencia`. El nombre debe ser exacto.
4. **SQL Editor**: correr `06_asignacion_usuarios.sql` y `07_seed_empleados.sql`.
5. **Project Settings → API**: copiar la URL y la anon key (o publishable key) a `web/config.js`. Nunca la service_role.
6. **GitHub**: subir el contenido de `web/` a un repositorio, Settings → Pages → rama `main`, carpeta raíz.
7. **Authentication → URL Configuration**: poner la URL de GitHub Pages como Site URL.
8. Entrar con Gerencia, ir a "Usuarios y módulos" → "Cartera (rutas)" y asignar rutas a cada monitora.
9. Con Gloria, en "Cargar datos": subir el Excel diario de clientes y las ventas del período (crédito y contado) para que la rotación salga calculada.

## Pruebas que se corrieron (local, sin tocar Supabase real)

- `esquema/pruebas/correr_local.sh`: 87 pruebas SQL de RLS y triggers. Todas pasan.
- `web-pruebas/`: servidor local que imita Supabase (Auth + REST + RPC) sobre Postgres 16 con el esquema completo y datos demo, y pruebas en Chrome (Playwright) en `web-pruebas/e2e/`:
  - `recorrer.mjs`: abre las 14 pantallas y todas sus pestañas: 0 errores.
  - `t_negocio.mjs`: llamada → precio → crédito → Gloria aprueba/rechaza precios → Diana aprueba crédito → cliente enterado → Gloria devuelve llamada → Jennifer corrige → Gloria confirma. Gerencia no puede aprobar su propio crédito.
  - `t_resto.mjs`: baja en llamada → aprobación → reactivación; carga de clientes, ventas y precios con Excel generado; exportación (6 hojas); acción de personal con hora y anulación.
  - `t_admin.mjs`: asignar módulo, activar usuario, rutas, parámetros, regla de crédito, alias nuevo (sube versión), desactivar alias, equivalencia.
  - `t_prohibido.mjs`: rutas sin permiso redirigen; intentos por API (asignarse módulo, crear alias, cambiarse rol) los rechaza RLS.

Para repetirlas: `sh web-pruebas/preparar_demo.sh`, luego `DEPS=… node web-pruebas/servidor-local.mjs 8787 demo` y `node web-pruebas/e2e/<prueba>.mjs`.

## Limitaciones conocidas

- No hay "olvidé mi contraseña" en la pantalla: Gerencia la restablece desde Supabase → Users.
- SheetJS: `index.html` busca primero `vendor/xlsx.full.min.js` y, si no está, usa el CDN oficial. Falta poner ese archivo (0.20.3 oficial, https://cdn.sheetjs.com/xlsx-0.20.3/package/dist/xlsx.full.min.js); mientras tanto depende del CDN. No usar el 0.18.5 de la 4.3: tiene fallas de seguridad conocidas.
- Desde aquí no se puede abrir supabase.co (red bloqueada): en el proyecto real se probó por SQL con la identidad de cada usuaria (RLS, triggers, RPC), pero el inicio de sesión y las pantallas contra Supabase real solo se prueban con el recorrido de 30 minutos.

## Proyecto de pruebas montado (2026-12-07)

- Proyecto Supabase **distharsa-monitoreo** (organización Distharsa). No es producción.
- Esquema 01–05, 08 y 09 aplicado; verificado contra el local: mismas 36 tablas, 10 vistas, 89 políticas y funciones idénticas.
- 6 cuentas activas con su matriz de módulos y 38 empleados. Correos `nombre@monitoreo.test`; contraseñas en `despliegue-pruebas/CUENTAS_PRUEBA.txt` (no en el chat).
- `config.js` ya apunta a este proyecto con la publishable key.
- La base está **sin clientes**: el paso 1 del recorrido los carga con los Excel de `despliegue-pruebas/excel-demo/`.

## Recorrido de 30 minutos (en el proyecto de pruebas)

Antes: en Supabase → Authentication → Sign In / Providers, apagar "Allow new users to sign up". Abrir el sitio (GitHub Pages o local) en una ventana normal y otra de incógnito para cambiar de usuario sin cerrar sesión.

1. **Gloria · Cargar datos (5 min).** Pestaña "Clientes": subir `1_clientes_demo.xlsx` → Cargar. Esperado: 48 nuevos, 1 omitido (el PNI). Pestaña "Ventas": subir `2_ventas_credito_noviembre.xlsx` → Cargar ventas al crédito. Pestaña "Precios": subir `3_precios_referencia.xlsx` → Cargar precios.
2. **Gerencia · Usuarios y módulos (3 min).** Pestaña "Cartera (rutas)": Jennifer → R01, Nuria → R02. Revisar la matriz: Gerencia no puede quitarse "Usuarios y módulos".
3. **Jennifer · Llamada (5 min).** Llamadas → buscar un cliente de R01 → Iniciar llamada → "Cliente" → nota: `3 qq ss a molsa a 29.50, famosa 2 qq; ab $50 c/15d` → bloques Atención y Cobro → revisar lo ámbar → marcar "Solicitud de precio" y "Solicitud de crédito" → Autorizar y cerrar. Completar la solicitud de precio (forma de pago, precio solicitado) y luego la de crédito (fecha de salida, monto 1500, justificación).
4. **Gloria · Autorizar precios (3 min).** Aprobar un producto con precio, rechazar otro con motivo. Comprobar que no puede tocar nada que ella haya pedido.
5. **Diana · Autorizar crédito (2 min).** Aprobar con monto 1200, instancia DCC.
6. **Jennifer · Seguimiento (2 min).** Solicitud de precio → Seguimiento → "Cliente enterado". Solicitud de crédito → Mis solicitudes: debe decir aprobada.
7. **Gloria · Verificación (4 min).** Ver la llamada → Devolver con motivo. **Jennifer** → Llamadas → Devueltas → abrir → "Corregir y reenviar" (no debe volver a abrir precio ni crédito). **Gloria** → Confirmar.
8. **Nuria · Baja (2 min).** Llamada a un cliente de R02 → marcar "Baja de cliente" con motivo → cerrar. **Gloria** → Bajas → Aprobar; pestaña Reactivar → reactivarlo con motivo.
9. **Karina · Personal (2 min).** Reporte de personal → Llegada tarde (exige hora) → registrar: sale el N° 1. **Gloria** → Empleados → Acciones → Anular con motivo.
10. **Gloria · Exportar (1 min).** Rango de hoy → Descargar Excel: 6 hojas.
11. **Gerencia · Diccionario (1 min).** Probar una nota en "Probar una nota"; revisar "Conflictos".

Si algo falla: anotar usuario, paso y el texto rojo del aviso, y pasármelo tal cual.
