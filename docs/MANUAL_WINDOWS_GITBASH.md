# Manual de uso — Aire CO₂ en Windows con Git Bash

Grupo 07 · UNMSM · Internet de las Cosas

Todos los comandos de este manual se escriben en **Git Bash**, no en CMD ni en PowerShell.

---

## 1. Qué necesitas instalar (una sola vez)

| Programa | Para qué | Cómo comprobar (en Git Bash) |
|---|---|---|
| **Node.js 20 o superior** (versión LTS, <https://nodejs.org>) | Ejecutar el sistema | `node -v` → debe mostrar `v20…` o mayor |
| **Git para Windows** (incluye Git Bash) | La terminal | Ya lo tienes |
| **Navegador** (Chrome, Edge o Firefox) | Ver el dashboard | — |
| *Opcional:* **Mosquitto** (<https://mosquitto.org/download/>) | Probar MQTT con `mosquitto_pub` | `mosquitto_pub --help` |
| *Opcional:* **Arduino IDE 2** | Cargar el firmware al ESP32 | — |

> Si instalas Node.js con Git Bash ya abierto, **ciérralo y ábrelo de nuevo**; si no, `node` no será reconocido.

**Mosquitto en Git Bash:** tras instalarlo, agrégalo al PATH de la sesión:
```bash
export PATH="$PATH:/c/Program Files/mosquitto"
```
(Para que sea permanente, agrega esa línea al final del archivo `~/.bashrc`.)

---

## 2. Instalación del proyecto

1. Descomprime `aire-co2-entrega.zip` en una carpeta **sin espacios ni tildes**, por ejemplo `C:\proyectos\aire-co2`.
2. En el Explorador de Windows, entra a esa carpeta, clic derecho → **Open Git Bash here**
   (o desde cualquier Git Bash: `cd /c/proyectos/aire-co2`).
3. Instala las dependencias (necesita Internet solo esta vez):
```bash
npm install
```
Debe terminar con `found 0 vulnerabilities`.

> **Si falla con `node-gyp` o `gyp ERR!`:** borra lo instalado y repite.
> ```bash
> rm -rf node_modules package-lock.json
> npm install
> ```

---

## 3. Ejecución (modo simulador, sin hardware)

```bash
npm start
```
Verás: `Aire CO2 -> http://localhost:3000  (fuente: simulator)`.

1. La primera vez, Windows puede mostrar el aviso del **Firewall** → elige **Permitir acceso** en redes privadas.
2. Abre el navegador en **<http://localhost:3000>**.
3. **No cierres** la ventana de Git Bash mientras uses el sistema. Para detenerlo: `Ctrl + C`.

**Puerto ocupado:** `PORT=3001 npm start` y abre `http://localhost:3001`.

---

## 4. Cómo usar el dashboard

**Barra superior:** “Tiempo real” (verde = conectado al servidor), “Fuente: Simulador/MQTT/HTTP” y el botón de tema claro/oscuro.

### Dashboard
- **Insignia grande:** *Normal* (verde), *En ascenso* (ámbar) o *Alerta temprana* (rojo, con banner).
- **Tarjetas:** CO₂, temperatura, humedad, MQ-135, **tendencia** (ppm/min) y **ETA** (minutos hasta el umbral).
- **Rango de la gráfica:** botones 1 h / 6 h / 24 h / 7 d. La línea punteada es el umbral.
- **Actuadores virtuales:** LED (verde/amarillo/rojo), buzzer (solo en alerta) y ventilador (se enciende tras 2 lecturas seguidas en alerta y se apaga bajo 700 ppm).
- **Panel del simulador** (solo en modo simulador): elige el escenario y usa **Pausar/Reanudar**.

| Escenario | Qué simula |
|---|---|
| Vacío | Sala sin personas (+0,5 ppm/min) |
| Ocupado | Con ocupantes (+6 ppm/min) |
| Ocupado sin ventilación | Ascenso rápido (+12 ppm/min) |
| Ventilación | Ventanas abiertas (−25 ppm/min) |

> Cada lectura simulada llega cada 3 s y representa **5 minutos**. Por eso las horas son **simuladas** y avanzan más rápido que el reloj real.

### Historial
Tabla de lecturas (25 por página) con filtros de dispositivo, fechas y estado. **Exportar CSV** descarga el archivo respetando los filtros (se abre con Excel).

### Alertas
Cada evento con inicio, fin (o “En curso”), duración, CO₂ máximo y ETA inicial.

### Indicadores
Variación de CO₂, tasa de incremento, tiempo hasta el umbral, reducción tras ventilar y % de alertas correctas, por rango y dispositivo.

### Configuración
- Cambia el **umbral** (por defecto 1000 ppm) y demás parámetros → **Guardar cambios**. Se aplican de inmediato y quedan guardados.
- Muestra los **datos de conexión del ESP32** (broker, tópicos, JSON de ejemplo y token), el diagrama de arquitectura y los integrantes.

### Demostración rápida (1 minuto)
1. Dashboard → clic en **Ocupado sin ventilación**.
2. En unos 15–30 s pasa a **Alerta temprana** (banner rojo, LED rojo, buzzer, y luego ventilador).
3. Clic en **Ventilación** → vuelve a *Normal*.
4. Revisa **Alertas** e **Indicadores**.

El guion completo de 3 minutos está en `docs/GUION_DEMO.md`.

---

## 5. Configuración con el archivo `.env` (opcional)

```bash
cp .env.example .env
notepad .env
```
Guarda, detén el servidor (`Ctrl + C`) y vuelve a ejecutar `npm start`. Variables principales:

| Variable | Defecto | Para qué |
|---|---|---|
| `PORT` | `3000` | Puerto |
| `DATA_SOURCE` | `simulator` | `simulator`, `mqtt` o `http` |
| `MQTT_URL` | `mqtt://broker.hivemq.com:1883` | Broker MQTT |
| `MQTT_TOPIC_BASE` | `iot/grupo07/aire` | Prefijo de tópicos |
| `INGEST_TOKEN` | `cambia-este-token` | Token para el modo HTTP |
| `DEVICE_INTERVAL_SECONDS` | `300` | Intervalo esperado del ESP32 real |

**Empezar de cero** (borra todo el historial): detén el servidor y ejecuta
```bash
rm -f data/app.db*
```

---

## 6. Pasar a datos reales

### Opción A — MQTT (recomendada para el ESP32)
1. En `.env`: `DATA_SOURCE=mqtt`.
2. Si usas el broker público `broker.hivemq.com`, **cambia `MQTT_TOPIC_BASE` por uno único**, por ejemplo `iot/grupo07-unmsm-2026/aire` (ese broker es compartido por todo el mundo).
3. `npm start` → arriba debe decir “Fuente: MQTT”. Comprueba la conexión:
```bash
curl -s http://localhost:3000/api/health
```
Busca `"connected":true`.

**Probar sin hardware** (usa tu propio `MQTT_TOPIC_BASE`; en Git Bash los tópicos no deben empezar con `/`):
```bash
BASE=iot/grupo07/aire/esp32-aula01
mosquitto_pub -h broker.hivemq.com -t $BASE/estado -q 1 -m online
mosquitto_pub -h broker.hivemq.com -t $BASE/telemetria \
  -m '{"device_id":"esp32-aula01","co2_ppm":705,"temp_c":22.6,"hum_pct":49,"mq135":195}'
```
Provocar una **alerta temprana** (subida de CO₂ cada 5 s):
```bash
for v in 600 680 760 840 920; do
  mosquitto_pub -h broker.hivemq.com -t $BASE/telemetria \
    -m "{\"device_id\":\"esp32-aula01\",\"co2_ppm\":$v,\"temp_c\":23,\"hum_pct\":50}"
  sleep 5
done
```
Simular desconexión: `mosquitto_pub -h broker.hivemq.com -t $BASE/estado -q 1 -m offline`.

### Opción B — HTTP
1. En `.env`: `DATA_SOURCE=http` e `INGEST_TOKEN=un-token-propio`.
2. Probar desde Git Bash:
```bash
curl -X POST http://localhost:3000/api/ingest \
  -H "Authorization: Bearer un-token-propio" -H "Content-Type: application/json" \
  -d '{"device_id":"esp32-aula01","co2_ppm":705,"temp_c":22.6,"hum_pct":49,"mq135":195}'
```
Respuestas: `202` aceptado · `422` descartado por rango/formato · `401` token incorrecto · `409` `DATA_SOURCE` no es `http`.

Si el ESP32 enviara por HTTP desde otra máquina, usa la IP de tu PC (`ipconfig | grep IPv4`), p. ej. `http://192.168.1.20:3000/api/ingest`, con ambos en la misma red y el Firewall permitiendo el puerto. El firmware de ejemplo usa **MQTT**; para HTTP habría que adaptarlo.

---

## 7. Firmware del ESP32 (Arduino IDE)

1. Arduino IDE 2 → *Archivo → Preferencias → URLs del gestor de tarjetas* y añade el paquete **esp32 de Espressif**; luego *Gestor de tarjetas* → instala **esp32**.
2. *Gestor de bibliotecas* → instala **PubSubClient**, **DHT sensor library** y **Adafruit Unified Sensor**.
3. Abre `docs/firmware_esp32_ejemplo.ino` y edita al inicio: `WIFI_SSID`, `WIFI_PASS`, `MQTT_HOST` y `TOPIC_BASE` (**igual** al `MQTT_TOPIC_BASE` del `.env`).
4. *Herramientas →* placa **ESP32 Dev Module** y el **puerto COM** correspondiente → **Subir**.
5. Abre el *Monitor Serie* a **115200**. Verás “Publicado: {…}” cada 5 minutos, tras ~3 minutos de calentamiento del MH-Z19B.

Conexiones: MH-Z19B → GPIO16 (RX2) / GPIO17 (TX2) · DHT22 → GPIO4 · MQ-135 → GPIO34 · LED → GPIO27 · buzzer → GPIO26 · relé → GPIO25.

---

## 8. Pruebas automáticas

```bash
npm test
```
Debe terminar con `# pass 26` y `# fail 0`.

---

## 9. Solución de problemas

| Problema | Solución |
|---|---|
| `npm: command not found` / `node: command not found` | Cierra y abre Git Bash tras instalar Node.js; si persiste, reinstala Node marcando “Add to PATH”. |
| `Segmentation fault` al hacer `npm start`, o `exitCode: 3221225477` en `npm test` | Es el módulo `better-sqlite3` incompatible con tu versión de Node. Solución: `npm install better-sqlite3@12` (funciona con Node 20, 22 y superiores) y vuelve a `npm start`. Alternativa: pasar a Node 22 (`nvm install 22` y `nvm use 22`), luego `rm -rf node_modules` y `npm install`. |
| `gyp ERR!` en `npm install` | `rm -rf node_modules package-lock.json` y `npm install` de nuevo. |
| `Puerto en uso` | `PORT=3001 npm start`, o libera el 3000: `netstat -ano \| grep :3000` y luego `taskkill //PID <numero> //F` (en Git Bash va con **doble barra**). |
| La página no carga | Confirma que `npm start` sigue corriendo y usa `http://localhost:3000` (no `https`). Refresca con `Ctrl + F5`. |
| Indicador “Reconectando…” | El servidor se detuvo; vuelve a ejecutar `npm start`. |
| Dashboard vacío en modo MQTT/HTTP | Es normal hasta que llegue el primer dato. Revisa `curl -s localhost:3000/api/health` y `curl -s localhost:3000/api/discards`. |
| Veo datos de otras personas en MQTT | Broker público compartido: cambia `MQTT_TOPIC_BASE` por uno único. |
| `mosquitto_pub: command not found` | Ejecuta el `export PATH=…` de la sección 1. |
| Un dato enviado no aparece | Mira `/api/discards`: guarda el motivo (formato o valor fuera de rango). |
| Dispositivo “Sin conexión” | No llegan datos desde hace 2× el intervalo (6 s en simulador pausado; 10 min con el ESP32 por defecto). |
| Quiero reiniciar el historial | Detén el servidor y `rm -f data/app.db*`. |

---

## 10. Chuleta de comandos

```bash
cd /c/proyectos/aire-co2     # entrar al proyecto
npm install                  # instalar (una vez)
npm start                    # iniciar → http://localhost:3000
npm test                     # pruebas
PORT=3001 npm start          # otro puerto
rm -f data/app.db*           # borrar historial (servidor detenido)
curl -s localhost:3000/api/health   # estado del sistema
# Ctrl + C                   # detener el servidor
```
