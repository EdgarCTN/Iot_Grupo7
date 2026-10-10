# Manual de uso — Aire CO₂ en Windows con Git Bash

Grupo 07 · UNMSM · Internet de las Cosas

Todos los comandos se escriben en **Git Bash** (no en CMD ni PowerShell). Cada paso indica **qué debes ver** si salió bien.

---

## Resumen rápido (si ya tienes Node.js y Git Bash)

```bash
cd ~/Desktop/proyectos/aire-co2     # la carpeta donde descomprimiste el zip
npm install                         # una sola vez (necesita Internet)
npm test                            # opcional: debe decir "# pass 26" y "# fail 0"
npm start                           # dejar esta ventana abierta
# Abrir en el navegador: http://localhost:3000
```

Si algún paso falla, ve a la sección **9. Problemas frecuentes**.

---

## 1. Requisitos

| Programa | Para qué | Obligatorio |
|---|---|---|
| **Node.js 20 LTS o 22 LTS** (<https://nodejs.org>) | Ejecutar el sistema | Sí |
| **Git para Windows** (incluye Git Bash) | Terminal | Sí |
| Navegador (Chrome, Edge, Firefox) | Ver el dashboard | Sí |
| **Mosquitto** (<https://mosquitto.org/download/>) | Probar MQTT con `mosquitto_pub` | Solo para la sección 7 |
| **Arduino IDE 2** | Cargar el firmware al ESP32 | Solo para la sección 8 |

### 1.1 Comprueba tus versiones

```bash
node -v      # debe mostrar v20.x o v22.x
npm -v
```

- Si dice `command not found`: instala Node.js y **cierra y abre Git Bash** de nuevo.
- Si tu versión es menor que 20 (por ejemplo v18): instala Node 20 o 22. Con `nvm`: `nvm install 22` y `nvm use 22`.

> **Importante:** el proyecto usa la librería `better-sqlite3` en la versión exacta **12.9.0**, que trae binario ya compilado para Node 20 y 22 en Windows. No hace falta instalar Visual Studio ni compilar nada.

---

## 2. Instalar el proyecto

### 2.1 Descomprimir
Descomprime `aire-co2-entrega.zip` en una carpeta fácil, por ejemplo `Desktop\proyectos\aire-co2`. Debe quedar así (dentro de esa carpeta están `package.json`, `src`, `public`, `docs`…).

### 2.2 Abrir Git Bash en esa carpeta
Dos formas:
- Explorador de Windows → entra a la carpeta → clic derecho → **Open Git Bash here**.
- O desde Git Bash: `cd ~/Desktop/proyectos/aire-co2`

Comprueba que estás en el lugar correcto:
```bash
ls
```
**Debes ver:** `package.json  README.md  src  public  docs  test ...`

### 2.3 Verificar la versión de la librería de base de datos
```bash
grep better-sqlite3 package.json
```
**Debes ver:** `"better-sqlite3": "12.9.0",` (exacto, sin `^`).
Si ves otra cosa (por ejemplo `^13.0.3` o `^12.2.0`), corrígelo:
```bash
sed -i 's/"better-sqlite3": "[^"]*"/"better-sqlite3": "12.9.0"/' package.json
```

### 2.4 Instalar dependencias
```bash
rm -rf node_modules package-lock.json
npm install
```
**Debes ver:** `added 138 packages` y `found 0 vulnerabilities`.
Es normal un aviso amarillo `npm warn deprecated prebuild-install ...`: se ignora.

### 2.5 Ejecutar las pruebas (recomendado)
```bash
npm test
```
**Debes ver al final:** `# tests 26`, `# pass 26`, `# fail 0`.
(Las líneas `1..21` y otros números intermedios no importan: lo que cuenta es `pass 26` y `fail 0`.)

---

## 3. Iniciar el sistema (modo simulador, sin hardware)

```bash
npm start
```
**Debes ver:** `Aire CO2 -> http://localhost:3000  (fuente: simulator)`

1. La primera vez, Windows puede mostrar el aviso del **Firewall**: elige **Permitir acceso** (redes privadas).
2. Abre el navegador en **<http://localhost:3000>**.
3. **No cierres la ventana de Git Bash** mientras uses el sistema. Para detenerlo: `Ctrl + C`.

**Debes ver en el navegador:** barra superior con “Tiempo real” en verde y “Fuente: Simulador”, tarjetas con valores y una gráfica de CO₂ ya con 24 h de historia que se sigue moviendo cada ~3 segundos.

---

## 4. Cómo usar el dashboard

### 4.1 Demostración de 1 minuto
1. En **Dashboard**, panel *Simulador* → clic en **Ocupado sin ventilación**.
2. En 15–30 s el estado pasa a **En ascenso** y luego a **Alerta temprana**: banner rojo con el ETA, LED rojo, buzzer “Sonando” y, tras 2 lecturas en alerta, ventilador “Encendido”.
3. Clic en **Ventilación** → el CO₂ baja, vuelve a **Normal** y el ventilador se apaga bajo 700 ppm.
4. Entra a **Alertas** (verás el evento con inicio, fin, duración, CO₂ máximo y ETA inicial) y a **Indicadores**.

> En modo simulador cada lectura llega cada 3 s y representa **5 minutos**; las horas mostradas son **simuladas**.

### 4.2 Qué hace cada pantalla

| Pantalla | Qué muestra | Cómo se usa |
|---|---|---|
| **Dashboard** | Estado (Normal / En ascenso / Alerta temprana), CO₂, temperatura, humedad, MQ-135, tendencia (ppm/min), ETA, gráficas y actuadores virtuales | Botones 1 h / 6 h / 24 h / 7 d para el rango; selector de dispositivo; en modo simulador, escenarios y Pausar/Reanudar |
| **Historial** | Tabla de lecturas (25 por página) | Filtra por dispositivo, fechas y estado; **Exportar CSV** descarga lo filtrado (se abre con Excel) |
| **Alertas** | Eventos de alerta | Muestra “En curso” mientras la alerta sigue activa |
| **Indicadores** | Variación de CO₂, tasa de incremento, tiempo hasta el umbral, reducción tras ventilar, % de alertas correctas | Elige rango (1 h a 7 d o Todo) y dispositivo |
| **Configuración** | Parámetros editables, datos de conexión para el ESP32, diagrama de arquitectura, integrantes | Cambia el umbral (por defecto 1000 ppm) y pulsa **Guardar cambios**: se aplica al instante y queda guardado |

Escenarios del simulador: **Vacío** (+0,5 ppm/min) · **Ocupado** (+6) · **Ocupado sin ventilación** (+12) · **Ventilación** (−25).

El botón de la esquina superior derecha alterna **modo claro/oscuro**.

---

## 5. Detener, reiniciar y limpiar

| Quiero… | Comando |
|---|---|
| Detener el sistema | `Ctrl + C` en la ventana donde corre |
| Volver a iniciarlo | `npm start` |
| Usar otro puerto | `PORT=3001 npm start` → <http://localhost:3001> |
| Borrar todo el historial y empezar de cero | Detener el sistema y `rm -f data/app.db*`; al iniciar de nuevo se regeneran 24 h simuladas |
| Ver si el sistema responde | `curl -s localhost:3000/api/health` (debe mostrar `"ok":true`) |

---

## 6. Configuración opcional (archivo `.env`)

```bash
cp .env.example .env
notepad .env
```
Edita, guarda, detén el sistema (`Ctrl + C`) y vuelve a ejecutar `npm start`.

| Variable | Defecto | Para qué |
|---|---|---|
| `PORT` | `3000` | Puerto |
| `DATA_SOURCE` | `simulator` | `simulator`, `mqtt` o `http` |
| `MQTT_URL` | `mqtt://broker.hivemq.com:1883` | Broker MQTT |
| `MQTT_TOPIC_BASE` | `iot/grupo07/aire` | Prefijo de tópicos |
| `INGEST_TOKEN` | `cambia-este-token` | Token para el modo HTTP |
| `DEVICE_INTERVAL_SECONDS` | `300` | Intervalo esperado del ESP32 real |

---

## 7. Pasar a datos reales

### 7.1 Opción A — MQTT (recomendada para el ESP32)

1. En `.env`: `DATA_SOURCE=mqtt`.
2. Si usas el broker público `broker.hivemq.com`, **cambia `MQTT_TOPIC_BASE` por uno único** (ej. `iot/grupo07-unmsm-2026/aire`): ese broker es compartido por todo el mundo.
3. Reinicia con `npm start`. **Debes ver** “Fuente: MQTT” arriba, y al ejecutar `curl -s localhost:3000/api/health` aparece `"connected":true`.

El panel del simulador desaparece y el dashboard estará vacío hasta que llegue el primer dato.

**Probar sin hardware con Mosquitto** (en otra ventana de Git Bash):
```bash
export PATH="$PATH:/c/Program Files/mosquitto"     # solo para esta ventana
BASE=iot/grupo07/aire/esp32-aula01                 # usa TU MQTT_TOPIC_BASE + /esp32-aula01
mosquitto_pub -h broker.hivemq.com -t $BASE/estado -q 1 -m online
mosquitto_pub -h broker.hivemq.com -t $BASE/telemetria \
  -m '{"device_id":"esp32-aula01","co2_ppm":705,"temp_c":22.6,"hum_pct":49,"mq135":195}'
```
**Debes ver** en el dashboard el CO₂ = 705 en pocos segundos. (Los tópicos no deben empezar con `/`.)

Provocar una **alerta temprana** (sube el CO₂ cada 5 s):
```bash
for v in 600 680 760 840 920; do
  mosquitto_pub -h broker.hivemq.com -t $BASE/telemetria \
    -m "{\"device_id\":\"esp32-aula01\",\"co2_ppm\":$v,\"temp_c\":23,\"hum_pct\":50}"
  sleep 5
done
```
Simular desconexión: `mosquitto_pub -h broker.hivemq.com -t $BASE/estado -q 1 -m offline`.

### 7.2 Opción B — HTTP

1. En `.env`: `DATA_SOURCE=http` e `INGEST_TOKEN=un-token-propio`. Reinicia con `npm start`.
2. Enviar una lectura:
```bash
curl -X POST http://localhost:3000/api/ingest \
  -H "Authorization: Bearer un-token-propio" -H "Content-Type: application/json" \
  -d '{"device_id":"esp32-aula01","co2_ppm":705,"temp_c":22.6,"hum_pct":49,"mq135":195}'
```
Respuesta `{"ok":true,...}` = aceptada. `422` = descartada (formato o rango), `401` = token incorrecto, `409` = `DATA_SOURCE` no es `http`.

Para enviar desde otro equipo, usa la IP de tu PC (`ipconfig | grep IPv4`), p. ej. `http://192.168.1.20:3000/api/ingest`, en la misma red y con el Firewall permitiendo el puerto. El firmware de ejemplo usa **MQTT**.

---

## 8. Firmware del ESP32 (Arduino IDE)

1. *Archivo → Preferencias → URLs del gestor de tarjetas*: añade el paquete **esp32 de Espressif**, y luego instala **esp32** desde el *Gestor de tarjetas*.
2. *Gestor de bibliotecas*: instala **PubSubClient**, **DHT sensor library** y **Adafruit Unified Sensor**.
3. Abre `docs/firmware_esp32_ejemplo.ino` y edita al inicio `WIFI_SSID`, `WIFI_PASS`, `MQTT_HOST` y `TOPIC_BASE` (**igual** al `MQTT_TOPIC_BASE` del `.env`).
4. *Herramientas →* placa **ESP32 Dev Module** y el **puerto COM** → **Subir**.
5. *Monitor Serie* a **115200**: verás “Publicado: {…}” cada 5 minutos, tras ~3 minutos de calentamiento del MH-Z19B.

Conexiones: MH-Z19B → GPIO16 (RX2) / GPIO17 (TX2) · DHT22 → GPIO4 · MQ-135 → GPIO34 · LED → GPIO27 · buzzer → GPIO26 · relé → GPIO25.

---

## 9. Problemas frecuentes

| Qué ves | Causa y solución |
|---|---|
| `node: command not found` / `npm: command not found` | Reinstala o abre de nuevo Git Bash tras instalar Node.js. Comprueba con `node -v`. |
| `npm install` muestra `EBADENGINE ... required: { node: '>=22' }` | Tienes un `package.json` antiguo con `better-sqlite3` 13. Aplica el `sed` del paso 2.3 y repite 2.4. |
| `No prebuilt binaries found` y luego `gyp ERR! find VS` | npm intenta compilar `better-sqlite3` porque la versión no es la 12.9.0. Aplica 2.3 y 2.4. Si persiste, usa Node 22: `nvm install 22` y `nvm use 22`, luego repite 2.4. |
| `Segmentation fault` al ejecutar `npm start`, o `exitCode: 3221225477` en `npm test` | La librería no corresponde a tu versión de Node. Aplica 2.3 y 2.4. |
| `Puerto en uso` / `EADDRINUSE` | `PORT=3001 npm start`, o libera el 3000: `netstat -ano \| grep :3000` y `taskkill //PID <numero> //F` (en Git Bash con **doble barra**). |
| `npm start` no muestra nada del servidor y el navegador no abre la página | Revisa que la ventana de Git Bash siga abierta con el mensaje `Aire CO2 -> http://localhost:3000`, que uses `http` (no `https`) y refresca con `Ctrl + F5`. |
| Indicador “Reconectando…” | El servidor se detuvo: vuelve a `npm start`. |
| Dashboard vacío en modo MQTT/HTTP | Normal hasta que llegue el primer dato. Revisa `curl -s localhost:3000/api/health` y `curl -s localhost:3000/api/discards`. |
| Veo datos de otras personas en MQTT | Broker público compartido: usa un `MQTT_TOPIC_BASE` único. |
| `mosquitto_pub: command not found` | Ejecuta el `export PATH=…` de la sección 7.1. |
| Un dato enviado no aparece | `curl -s localhost:3000/api/discards` muestra el motivo (formato o valor fuera de rango). |
| Dispositivo “Sin conexión” | No llegan datos hace 2× el intervalo (6 s con el simulador pausado; 10 min con el ESP32 por defecto). |

---

## 10. Chuleta de comandos

```bash
cd ~/Desktop/proyectos/aire-co2     # entrar al proyecto
npm install                         # instalar (una vez)
npm test                            # pruebas (# pass 26)
npm start                           # iniciar → http://localhost:3000
PORT=3001 npm start                 # otro puerto
rm -f data/app.db*                  # borrar historial (con el sistema detenido)
curl -s localhost:3000/api/health   # estado del sistema
# Ctrl + C                          # detener
```
