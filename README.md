# Aire CO₂ - Monitoreo y alerta temprana de la calidad del aire en ambientes cerrados

· Universidad Nacional Mayor de San Marcos 
· Ingeniería de Software 
· Curso: Internet de las Cosas 
· Grupo: 07
Docente: Ronald Alfonso Melgarejo Solis

**Integrantes:** 
· Espinoza Llacma Karim Andre 
· Victoria Escudero Raul Antonio 
· Romani Moscoso Anthony Paolo 
· Tejeda Navarro Edgar Carlos 
· Gutierrez Campos Edson Luis 
· Rojas Huamaní Percy Ares

## Descripción

AulaCO₂ es el framework de dos capas: aviso local por umbral y alerta remota basada en tendencia. **Aire CO₂** implementa la capa remota: valida y filtra telemetría, estima la tendencia y el tiempo al umbral, clasifica estados y muestra lecturas y alertas en un dashboard con persistencia en SQLite. La capa local está especificada y se emula con actuadores virtuales (LED, buzzer y ventilador) dentro del simulador.

El flujo principal de la demostración usa **simulación sintética** o **reproducción de mediciones de terceros**; es un proyecto solo de software y no hay nodo físico. El **ESP32 es una integración futura**: el repositorio incluye un sketch de referencia que nunca se compiló ni se probó en hardware, y el backend ya admite fuentes MQTT y HTTP para ese momento.

Ridge Regression se ejecuta en JavaScript **en paralelo** con la tendencia. Sus pronósticos y propuestas aparecen en el dashboard, pero la alerta convencional y el aviso reactivo conservan el control. [Cierre y guía de demostración de Fase 6](docs/audit/FASE_6_CIERRE.md) · [Ficha del modelo](docs/audit/FASE_5_MODEL_CARD.md).

```
Simulador / reproducción de datos reales ─▶ Pipeline ─▶ SQLite ─▶ REST / WebSocket ─▶ Dashboard
                                              ▲
ESP32 (integración futura, sketch no validado) ─ MQTT / HTTP ┘
```

## Evaluación científica

- [Estado del proyecto](PROGRESS.md) y [cierre de la Fase 2](docs/audit/FASE_2_CIERRE.md).
- [Ejecutar una campaña nueva](evaluation/README.md) y [recuperar y verificar la evidencia canónica desde un clon](docs/audit/CONSERVACION_EVIDENCIA_FASE_2.md).
- La campaña compara métodos convencionales sobre 9.000 sesiones simuladas. Las cifras históricas de 194/200 y 926/926 siguen sin verificarse. La validación física permanece pendiente; la suite del producto se resume en [Pruebas](#pruebas).
- Fase 3: [especificación de AulaCO₂ y diagramas](docs/arquitectura/AULACO2.md), [operación segura y política temporal](docs/arquitectura/OPERACION.md), [simulador de balance de masa](docs/arquitectura/SIMULADOR.md), [contrato predictivo](docs/arquitectura/PREDICTORES.md) y [cierre](docs/audit/FASE_3_CIERRE.md).

## Requisitos

- Node.js 20 o superior (`node -v`).
- Navegador moderno. No requiere Internet para el dashboard (Chart.js se sirve localmente).
- Solo para MQTT real: un broker local o privado; el proyecto **no incluye broker** ni usa un broker público. (La prueba automatizada levanta uno en memoria con `aedes`, solo como dependencia de desarrollo.)
- Solo para las pruebas de Python y la verificación visual: Python 3 con el entorno de `ml/requirements-phase5.txt`; la verificación visual añade Playwright y Chromium.

## Instalación y ejecución

```bash
npm ci
npm start
```

Abre <http://127.0.0.1:3000>. Sin archivo `.env` arranca con valores por defecto (simulador, puerto 3000). La base de datos `data/app.db` se crea sola y, en el primer arranque, se precargan 24 h de histórico simulado con varias alertas y ventilaciones. Los perfiles de seguridad y el proxy para despliegue remoto se detallan en [operación](docs/arquitectura/OPERACION.md).

## Configuración (`.env`, opcional)

Copia `.env.example` a `.env` y edita solo lo que necesites.

| Variable | Defecto | Descripción |
|---|---|---|
| `PORT` | `3000` | Puerto HTTP/WebSocket |
| `DATA_SOURCE` | `simulator` | `simulator` \| `mqtt` \| `http` \| `replay` |
| `REPLAY_FILE` | sin valor | Extracto CSV local, obligatorio para `replay`; usa SQLite en memoria |
| `DB_PATH` | `data/app.db` | Archivo SQLite |
| `DEVICE_ID` | `esp32-aula01` | Dispositivo del simulador |
| `SIM_INTERVAL_SECONDS` | `3` | Segundos reales por paso de cinco minutos de simulación/reproducción |
| `SEED` | `true` | Precarga 24 h de histórico en el primer arranque (simulador) |
| `DEVICE_INTERVAL_SECONDS` | `300` | Intervalo esperado de un ESP32 real; sin datos en 2× ese tiempo = *sin conexión* |
| `INGEST_TOKEN` | sin valor | Credencial obligatoria en modo HTTP, fuera del navegador |
| `MQTT_URL` | `mqtt://127.0.0.1:1883` | Broker; para remoto se requiere `mqtts://` y autenticación |
| `MQTT_TOPIC_BASE` | `iot/grupo07/aire` | Prefijo de tópicos |
| `MQTT_USERNAME` / `MQTT_PASSWORD` | vacío | Credenciales del broker, si aplica |

## Uso del dashboard

- **Dashboard:** estado en vivo e histórico de CO₂, tendencias futuras y Ridge experimental a 5/10/15/20 min, ETA por método, vigencia y diagnóstico de ventana. Conserva actuadores virtuales, rangos 1 h / 6 h / 24 h / 7 d y controles de los escenarios clásicos y ambientales.
- **Historial:** tabla paginada con filtros y **Exportar CSV**.
- **Alertas:** eventos con inicio, fin, duración, CO₂ máximo y ETA inicial.
- **Indicadores:** variación de CO₂, tasa de incremento, tiempo hasta el umbral, reducción tras ventilar y % de alertas correctas.
- **Configuración:** umbral y demás parámetros (se guardan en la BD), datos de conexión para el ESP32, arquitectura e integrantes.

> En modo simulador las horas mostradas son **horas simuladas**: cada lectura avanza 5 minutos, por lo que el reloj simulado corre más rápido que el real.

### Reglas de negocio

- **Filtrado:** se descartan lecturas con CO₂ fuera de 400–5000 ppm, temperatura fuera de −10–60 °C o humedad fuera de 0–100 % (quedan registradas: `GET /api/discards`).
- **Tendencia:** regresión lineal sobre las últimas *N* lecturas (N = 3) con los timestamps reales, en ppm/min.
- **ETA** = (umbral − CO₂) / tendencia, solo si la tendencia > 0,5 ppm/min.
- **Estado:** *Normal* (tendencia ≤ 2 y CO₂ < umbral) · *En ascenso* (tendencia > 2) · *Alerta temprana* (ETA ≤ 20 min con tendencia > 2, o CO₂ ≥ umbral). Umbral por defecto: 1000 ppm.
- **Actuadores virtuales:** LED verde/amarillo/rojo; buzzer solo en alerta; ventilador tras 2 lecturas seguidas en alerta y apagado con CO₂ < 700 ppm.
- **Alerta correcta (KPI):** se activó con el CO₂ por debajo del umbral y luego lo alcanzó.

## Integración futura con un dispositivo real (MQTT / HTTP)

Esta vía no se ha validado con hardware: las pruebas usan un broker local en memoria y telemetría sintética. Úsala para integrar un nodo cuando exista.

### Opción A — MQTT

1. En `.env`: `DATA_SOURCE=mqtt`, `MQTT_URL=...` y un `MQTT_TOPIC_BASE` autorizado en un broker local o privado. Un broker remoto exige `mqtts://`, usuario y contraseña; el backend rechaza el arranque si falta alguno.
2. `npm start`. El backend se suscribe a:

| Tópico | QoS | Contenido |
|---|---|---|
| `<base>/<device_id>/telemetria` | 0 | JSON de telemetría |
| `<base>/<device_id>/alerta` | 1 | Alerta local del ESP32 (solo se registra en consola) |
| `<base>/<device_id>/estado` | 1 | `online` / `offline` (Last Will) |

### Opción B — HTTP

En `.env`: `DATA_SOURCE=http` e `INGEST_TOKEN=<un token propio>`.

```bash
curl -X POST http://localhost:3000/api/ingest \
  -H "Authorization: Bearer $INGEST_TOKEN" -H "Content-Type: application/json" \
  -d '{"device_id":"esp32-aula01","ts":"2026-10-10T09:05:00-05:00","co2_ppm":705,"temp_c":22.6,"hum_pct":49,"mq135":195}'
```

Responde `202` si se aceptó, `422` si la lectura se descartó, `401` con token inválido y `409` si `DATA_SOURCE` no es `http`. Cambia el `ts` de ejemplo por una hora reciente (ver abajo).

### JSON de telemetría

```json
{"device_id":"esp32-aula01","ts":"2026-10-10T09:05:00-05:00","co2_ppm":705,"temp_c":22.6,"hum_pct":49,"mq135":195}
```

`mq135` es opcional. **`ts` es opcional en el esquema, pero debe enviarse en la práctica:** sin él se usa la hora de llegada y la tendencia se calcula con esos instantes.

- **Formato aceptado:** ISO 8601 con segundos y zona, `Z` o `±hh:mm` (por ejemplo `2026-10-10T14:05:00Z` o `2026-10-10T09:05:00-05:00`); admite fracción de 1 a 3 dígitos. Cualquier otro formato, o sin zona, se descarta (`timestamp inválido`).
- **Espaciado:** la tendencia y Ridge suponen mediciones cada `DEVICE_INTERVAL_SECONDS` (300 s por defecto). Ridge exige cuatro lecturas con pasos de exactamente 300 s.
- **Vigencia:** un `ts` más de 60 s en el futuro se descarta; uno más antiguo que 2 intervalos (10 min) o menor o igual que el último de ese dispositivo se guarda como *Histórica*, sin tendencia ni alerta.

## Probar MQTT sin hardware (`mosquitto_pub`)

Con `DATA_SOURCE=mqtt`, un broker local (p. ej. Mosquitto) y el backend corriendo; ajusta host y base a tu `.env`. Los comandos son para Bash (en Windows, Git Bash) con `date` de GNU. Usa una base de datos limpia (`DB_PATH` nuevo) entre un ejemplo y otro: una lectura más reciente convierte en *Histórica* a las más antiguas que publiques después.

Una lectura con la hora actual:

```bash
BASE=iot/grupo07/aire/esp32-aula01
mosquitto_pub -h 127.0.0.1 -t $BASE/telemetria \
  -m "{\"device_id\":\"esp32-aula01\",\"ts\":\"$(date -u +%Y-%m-%dT%H:%M:%SZ)\",\"co2_ppm\":705,\"temp_c\":22.6,\"hum_pct\":49,\"mq135\":195}"
```

Para ver una **alerta temprana**, publica tres lecturas con `ts` espaciados exactamente 5 min, desplazados para que las tres sigan vigentes (−550 s, −250 s y +50 s respecto a ahora); ejecútalo de una vez, en menos de 50 s:

```bash
NOW=$(date -u +%s); i=0
for v in 700 850 960; do
  TS=$(date -u -d "@$((NOW - 550 + 300 * i))" +%Y-%m-%dT%H:%M:%SZ)
  mosquitto_pub -h 127.0.0.1 -t $BASE/telemetria \
    -m "{\"device_id\":\"esp32-aula01\",\"ts\":\"$TS\",\"co2_ppm\":$v,\"temp_c\":23,\"hum_pct\":50}"
  i=$((i + 1))
done
```

Resultado esperado (verificado con el backend real): pendiente de 26 ppm/min, ETA de 1,5 min y estado *Alerta temprana* en la tercera lectura. **No publiques ráfagas sin `ts`:** el backend usaría la hora de llegada, y 80 ppm de diferencia con 5 s entre mensajes equivalen a una pendiente de 960 ppm/min.

Ridge necesita cuatro lecturas vigentes con pasos de 300 s, algo que una ráfaga no puede dar (la cuarta dejaría antigua a la primera). En esta prueba verás “Faltan lecturas para completar la ventana”; para observar el pronóstico, publica una lectura cada 5 min reales durante 15 min o consulta la prueba automatizada de [Pruebas](#pruebas).

Para ver *sin conexión*: `mosquitto_pub -h 127.0.0.1 -t $BASE/estado -q 1 -m offline`, o deja de publicar durante 2× `DEVICE_INTERVAL_SECONDS`. Un valor fuera de rango, por ejemplo `"co2_ppm":9000`, no aparece en las lecturas y queda en `GET /api/discards`.

## Probar MQTT sin hardware (`mosquitto_pub`)

Con `DATA_SOURCE=mqtt` y el backend corriendo (ajusta host y base a tu `.env`):

```bash
BASE=iot/grupo07/aire/esp32-aula01
mosquitto_pub -h 127.0.0.1 -t $BASE/telemetria \
  -m '{"device_id":"esp32-aula01","co2_ppm":705,"temp_c":22.6,"hum_pct":49,"mq135":195}'
```

Para ver una **alerta temprana** (publica una subida de CO₂ cada 5 s; la tendencia usa la hora real de llegada):

```bash
for v in 600 680 760 840 920; do
  mosquitto_pub -h 127.0.0.1 -t $BASE/telemetria \
    -m "{\"device_id\":\"esp32-aula01\",\"co2_ppm\":$v,\"temp_c\":23,\"hum_pct\":50}"
  sleep 5
done
```

Para ver *sin conexión*: `mosquitto_pub ... -t $BASE/estado -q 1 -m offline`, o deja de publicar durante 2× `DEVICE_INTERVAL_SECONDS`.

## Documentos de apoyo

- `docs/MANUAL_WINDOWS_GITBASH.md`: manual paso a paso para Windows con Git Bash.
- `docs/GUION_DEMO.md`: guion de demostración de 3 minutos con tiempos, qué mostrar y qué decir.
- `docs/firmware_esp32_ejemplo.ino`: sketch de referencia del ESP32, **no compilado ni validado físicamente**.
- `docs/audit/qa/`: capturas y métricas de la verificación visual a 1366 y 375 px.

## Pruebas

```bash
npm ci
npm test                                   # Node: unitarias, API, almacenamiento, Ridge y MQTT de extremo a extremo
python -m unittest discover -s ml/tests    # Python: evaluación y preparación de datos
```

**Última ejecución verificada (2026-12-09; Node 22.23.5, npm 10.9.9, Python 3.12.3):** `npm test`, 58 pruebas aprobadas y 0 fallidas, 0 omitidas (49 de nivel superior más subpruebas; incluye 4 de la prueba MQTT); `unittest`, 23 pruebas aprobadas. La suite HTTP necesita un entorno que permita loopback (`127.0.0.1`).

### Prueba MQTT de extremo a extremo

`test/mqtt-e2e.test.js` forma parte de `npm test` y también se ejecuta sola con `node --test test/mqtt-e2e.test.js`. No requiere Mosquitto ni red: levanta un broker [aedes](https://github.com/moscajs/aedes) (devDependency `aedes@1.2.0`) en el mismo proceso, en un puerto libre, arranca el backend con `DATA_SOURCE=mqtt` contra ese broker y publica en `iot/grupo07/aire/<device>/telemetria` con `ts` espaciados 5 min. Verifica que:

- las lecturas válidas se aceptan y su tendencia usa el `ts` de medición (12 ppm/min);
- un valor fuera de rango (9000 ppm) se descarta y aparece en `/api/discards`;
- el estado cambia según la regla (Normal → En ascenso → Alerta temprana, aviso reactivo y regreso a Normal);
- Ridge se abstiene con espaciado irregular (`invalid_cadence`) y con una cadencia configurada distinta de 300 s (`unsupported_cadence`), y calcula con cuatro puntos regulares.

El reloj del backend se inyecta (`config.now`) para publicar mediciones espaciadas sin esperar minutos reales. Termina sola en aproximadamente un segundo.

### Verificación visual

`python docs/audit/qa/qa_visual.py` arranca el servidor con el simulador, activa el escenario avanzado `acelerada` en lazo cerrado y, con Playwright y Chromium, mide desbordes y guarda capturas de las cinco vistas a 1366 y 375 px en `docs/audit/qa/`. No se ha ejecutado en otros navegadores.

## Disponibilidad del código

El código fuente, las pruebas y la evidencia de evaluación están disponibles en: **https://github.com/EdgarCTN/Iot_Grupo7.git**.

Para reproducir: clonar el repositorio, ejecutar `npm ci` y `npm test` (consulta [Pruebas](#pruebas)); el resumen de las fases y su evidencia está en [PROGRESS.md](PROGRESS.md).

## API

`GET /api/health` · `/api/devices` · `/api/readings` (`device_id`, `from`, `to`, `last_minutes`, `status`, `limit`, `offset`, `order`) · `/api/readings/latest` · `/api/alerts` · `/api/kpis` · `/api/export.csv` · `/api/settings` (GET/PUT) · `/api/connection` · `/api/discards` · `POST /api/ingest` · `POST /api/simulator/scenario` (`{"scenario":"ocupado","paused":false}`) · `GET /api/simulator/status`.
WebSocket `/ws` emite `{type, data}` con `type` ∈ `reading`, `alert`, `device_status`, `settings`.

## Firmware del ESP32 (integración futura)

`docs/firmware_esp32_ejemplo.ino` es un **sketch de referencia que no se ha compilado ni validado en hardware**. Tampoco corresponde exactamente al nodo del artículo (MH-Z19B, DHT22, LED y buzzer): incluye además un MQ-135 opcional (GPIO34) y un relé de ventilador (GPIO25). Pines: MH-Z19B por UART2 GPIO16/17, DHT22 GPIO4, LED GPIO27, buzzer GPIO26.

Se conecta por MQTT **sin TLS** (puerto 1883), así que solo sirve con un broker en la red local; el backend exige `mqtts://` para cualquier broker remoto. Librerías de Arduino: *PubSubClient*, *DHT sensor library* y *Adafruit Unified Sensor*. Edita Wi-Fi, broker y `TOPIC_BASE` (debe coincidir con el `.env`). El MH-Z19B necesita ~3 min de calentamiento: el firmware no publica antes. `PubSubClient` publica solo con QoS 0, por lo que `/alerta` y `/estado` salen con QoS 0; el Last Will sí usa QoS 1.

## Lista de verificación: qué debo ver en pantalla

**Modo simulador (`npm start`)**
- [ ] Indicador superior “Tiempo real” en verde y “Fuente: Simulador”.
- [ ] El dashboard muestra datos y una gráfica de CO₂ ya poblada (24 h de histórico) que sigue avanzando cada ~3 s.
- [ ] Al pulsar **Ocupado sin ventilación**: el CO₂ sube, el estado pasa a *En ascenso* y luego a **Alerta temprana** (insignia roja, banner con ETA, LED rojo, buzzer “Sonando”); tras 2 lecturas en alerta el **ventilador** pasa a “Encendido”.
- [ ] Al pulsar **Ventilación**: el CO₂ baja, vuelve a *Normal* (LED verde, buzzer en silencio) y el ventilador se apaga por debajo de 700 ppm.
- [ ] **Pausar**: el dispositivo pasa a “Sin conexión” a los pocos segundos; **Reanudar** lo devuelve a “En línea”.
- [ ] **Historial** lista lecturas con filtros y paginación; **Exportar CSV** descarga el archivo.
- [ ] **Alertas** muestra eventos cerrados y, durante una alerta, uno “En curso”.
- [ ] **Indicadores** muestra las 6 tarjetas con valores numéricos.
- [ ] **Configuración**: cambiar el umbral (p. ej. 800) y guardar mueve la línea de umbral de la gráfica; el botón de tema alterna claro/oscuro.

**Modo MQTT/HTTP**
- [ ] Tras `DATA_SOURCE=mqtt` (o `http`) el indicador dice “Fuente: MQTT” (o “HTTP”) y el panel del simulador desaparece.
- [ ] Con el broker alcanzable, `GET /api/health` muestra `source.connected: true`.
- [ ] Un mensaje de `mosquitto_pub` (o el ESP32) aparece en segundos como última lectura; los valores fuera de rango no aparecen y se cuentan en `/api/discards`.
- [ ] Si el ESP32 se apaga, el estado `offline` (Last Will) o 2× el intervalo sin datos lo marca “Sin conexión”.

## Solución de problemas

| Síntoma | Causa y solución |
|---|---|
| `Segmentation fault` al hacer `npm start`, o `exitCode: 3221225477` en `npm test` | Es el módulo `better-sqlite3` incompatible con tu versión de Node. Solución: `npm install better-sqlite3@12` (funciona con Node 20, 22 y superiores) y vuelve a `npm start`. Alternativa: pasar a Node 22 (`nvm install 22` y `nvm use 22`), luego `rm -rf node_modules` y `npm install`. |
| `npm ci` falla en `better-sqlite3` (`node-gyp`) | Conserva el lockfile y verifica primero la versión de Node y disponibilidad del binario nativo. El entorno comprobado usa Node 22 x64 y npm 10; si tu plataforma no tiene binario, prepara el toolchain nativo en un ambiente descartable. |
| “Puerto en uso” | Cambia `PORT` en `.env`. |
| Dashboard vacío en modo MQTT/HTTP | No hay histórico precargado: llegarán datos cuando el dispositivo publique. Revisa `GET /api/health` (`source.connected`) y la consola del backend. |
| Llegan datos ajenos o mezclados en MQTT | Varias instalaciones comparten el mismo broker y prefijo. Usa un `MQTT_TOPIC_BASE` único y ACL por tópico en un broker privado. |
| Pendientes de cientos de ppm/min, o lecturas marcadas *Histórica* en MQTT | Falta `ts`, o no está espaciado a 5 min, o es antiguo (más de 10 min) o futuro (más de 60 s). Revisa [JSON de telemetría](#json-de-telemetría). |
| Ridge muestra “Faltan lecturas” o “La ventana no tiene pasos exactos de 5 min” | Necesita cuatro lecturas vigentes con pasos de 300 s exactos y `DEVICE_INTERVAL_SECONDS=300`. |
| `401` en `/api/ingest` | El token del `Authorization: Bearer` no coincide con `INGEST_TOKEN`. |
| `409` en `/api/ingest` o `/api/simulator/scenario` | `DATA_SOURCE` no es `http` / `simulator`. |
| Lecturas que no aparecen | Revisa `GET /api/discards`: el motivo (esquema o rango) queda registrado. |
| Horas raras en el dashboard | En simulador son horas simuladas. Con ESP32 real, sincroniza la hora por NTP o no envíes `ts`. |
| Quiero un historial de prueba nuevo | Arranca con un `DB_PATH` distinto, sin tocar el historial operativo. |
