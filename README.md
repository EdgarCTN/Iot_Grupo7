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

AulaCO₂ es el framework de dos capas: aviso local por umbral y alerta remota basada en tendencia. **Aire CO₂** implementa la capa remota: valida y filtra telemetría, estima la tendencia y el tiempo al umbral, clasifica estados y muestra lecturas y alertas en un dashboard con persistencia en SQLite.

La demostración usa **simulación sintética** o **reproducción de mediciones de terceros**. Se incluye un firmware ESP32 de referencia; el nodo físico no se ha ensamblado ni validado. El backend admite fuentes MQTT y HTTP para una futura integración.

Ridge Regression se ejecuta en JavaScript **en paralelo** con la tendencia. Sus pronósticos y propuestas aparecen en el dashboard, pero la alerta convencional y el aviso reactivo conservan el control. [Cierre y guía de demostración de Fase 6](docs/audit/FASE_6_CIERRE.md) · [Ficha del modelo](docs/audit/FASE_5_MODEL_CARD.md).

```
ESP32 ──Wi-Fi──▶ MQTT / HTTP ──▶ Backend (Node.js · SQLite) ──WebSocket──▶ Dashboard
```

## Evaluación científica

- [Estado del proyecto](PROGRESS.md) y [cierre de la Fase 2](docs/audit/FASE_2_CIERRE.md).
- [Ejecutar una campaña nueva](evaluation/README.md) y [recuperar y verificar la evidencia canónica desde un clon](docs/audit/CONSERVACION_EVIDENCIA_FASE_2.md).
- La campaña compara métodos convencionales sobre 9.000 sesiones simuladas. Las cifras históricas de 194/200 y 926/926 siguen sin verificarse. La suite de integración del producto y la validación física permanecen pendientes.
- Fase 3: [especificación de AulaCO₂ y diagramas](docs/arquitectura/AULACO2.md), [operación segura y política temporal](docs/arquitectura/OPERACION.md), [simulador de balance de masa](docs/arquitectura/SIMULADOR.md), [contrato predictivo](docs/arquitectura/PREDICTORES.md) y [cierre](docs/audit/FASE_3_CIERRE.md).

## Requisitos

- Node.js 20 o superior (`node -v`).
- Navegador moderno. No requiere Internet para el dashboard (Chart.js se sirve localmente).
- Solo para MQTT: un broker local o privado; el proyecto **no incluye broker**.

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

## Pasar a datos reales

### Opción A — MQTT

1. En `.env`: `DATA_SOURCE=mqtt`, `MQTT_URL=...` y un `MQTT_TOPIC_BASE` autorizado en un broker local o privado. Use TLS y ACL por tópico para un broker remoto.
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
  -d '{"device_id":"esp32-aula01","co2_ppm":705,"temp_c":22.6,"hum_pct":49,"mq135":195}'
```

Responde `202` si se aceptó, `422` si la lectura se descartó, `401` con token inválido y `409` si `DATA_SOURCE` no es `http`.

### JSON de telemetría

```json
{"device_id":"esp32-aula01","ts":"2026-10-10T09:05:00-05:00","co2_ppm":705,"temp_c":22.6,"hum_pct":49,"mq135":195}
```

`ts` es opcional: si falta se usa la hora del servidor y se identifica ese reloj; si se envía, debe ser ISO 8601 con zona y válido. `mq135` es opcional.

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
- `docs/firmware_esp32_ejemplo.ino`: firmware del ESP32.

## Pruebas

```bash
npm test
```

El runner nativo cubre filtrado, tendencia, estados, actuadores, KPIs, persistencia y API REST. Consultar el [registro de Fase 3](docs/audit/FASE_3_CIERRE.md) para los checks ejecutados y las integraciones pendientes. La suite HTTP requiere un entorno aislado que permita loopback.

## API

`GET /api/health` · `/api/devices` · `/api/readings` (`device_id`, `from`, `to`, `last_minutes`, `status`, `limit`, `offset`, `order`) · `/api/readings/latest` · `/api/alerts` · `/api/kpis` · `/api/export.csv` · `/api/settings` (GET/PUT) · `/api/connection` · `/api/discards` · `POST /api/ingest` · `POST /api/simulator/scenario` (`{"scenario":"ocupado","paused":false}`) · `GET /api/simulator/status`.
WebSocket `/ws` emite `{type, data}` con `type` ∈ `reading`, `alert`, `device_status`, `settings`.

## Firmware del ESP32

`docs/firmware_esp32_ejemplo.ino` (MH-Z19B por UART2 GPIO16/17, DHT22 GPIO4, MQ-135 GPIO34, LED GPIO27, buzzer GPIO26, relé GPIO25). Librerías de Arduino: *PubSubClient*, *DHT sensor library* y *Adafruit Unified Sensor*. Edita Wi-Fi, broker y `TOPIC_BASE` (debe coincidir con el `.env`). El MH-Z19B necesita ~3 min de calentamiento: el firmware no publica antes. `PubSubClient` publica solo con QoS 0, por lo que `/alerta` y `/estado` salen con QoS 0; el Last Will sí usa QoS 1.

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
- [ ] Con el broker alcanzable, `GET /api/health` muestra `"connected": true`.
- [ ] Un mensaje de `mosquitto_pub` (o el ESP32) aparece en segundos como última lectura; los valores fuera de rango no aparecen y se cuentan en `/api/discards`.
- [ ] Si el ESP32 se apaga, el estado `offline` (Last Will) o 2× el intervalo sin datos lo marca “Sin conexión”.

## Solución de problemas

| Síntoma | Causa y solución |
|---|---|
| `Segmentation fault` al hacer `npm start`, o `exitCode: 3221225477` en `npm test` | Es el módulo `better-sqlite3` incompatible con tu versión de Node. Solución: `npm install better-sqlite3@12` (funciona con Node 20, 22 y superiores) y vuelve a `npm start`. Alternativa: pasar a Node 22 (`nvm install 22` y `nvm use 22`), luego `rm -rf node_modules` y `npm install`. |
| `npm ci` falla en `better-sqlite3` (`node-gyp`) | Conserva el lockfile y verifica primero la versión de Node y disponibilidad del binario nativo. El entorno comprobado usa Node 22 x64 y npm 10; si tu plataforma no tiene binario, prepara el toolchain nativo en un ambiente descartable. |
| “Puerto en uso” | Cambia `PORT` en `.env`. |
| Dashboard vacío en modo MQTT/HTTP | No hay histórico precargado: llegarán datos cuando el dispositivo publique. Revisa `GET /api/health` (`source.connected`) y la consola del backend. |
| Llegan datos ajenos o mezclados en MQTT | El broker público es compartido: usa un `MQTT_TOPIC_BASE` único. |
| `401` en `/api/ingest` | El token del `Authorization: Bearer` no coincide con `INGEST_TOKEN`. |
| `409` en `/api/ingest` o `/api/simulator/scenario` | `DATA_SOURCE` no es `http` / `simulator`. |
| Lecturas que no aparecen | Revisa `GET /api/discards`: el motivo (esquema o rango) queda registrado. |
| Horas raras en el dashboard | En simulador son horas simuladas. Con ESP32 real, sincroniza la hora por NTP o no envíes `ts`. |
| Quiero un historial de prueba nuevo | Arranca con un `DB_PATH` distinto, sin tocar el historial operativo. |
