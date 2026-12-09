/*
  Aire CO2 - Firmware de ejemplo (ESP32) - UNMSM Grupo 07
  Sensores: MH-Z19B (UART2), DHT22, MQ-135 (analogico, opcional)
  Actuadores locales: LED, buzzer, rele (ventilador)
  Librerias: PubSubClient, DHT sensor library (Adafruit), Adafruit Unified Sensor

  ESTADO: SKETCH DE REFERENCIA, NO COMPILADO NI VALIDADO FISICAMENTE.
  Nunca se compilo ni se monto en hardware; no hay mediciones de sensores, de latencia ni de
  consumo con este codigo. Es una integracion futura del proyecto Aire CO2, no su flujo principal
  (que es el simulador / la reproduccion de datos reales).

  MQTT SIN TLS: se conecta con PubSubClient + WiFiClient por el puerto 1883 (sin cifrado), asi que
  solo puede hablar con un broker de la red local. El backend exige mqtts:// (TLS) y credenciales
  para cualquier broker remoto, por lo que este sketch no sirve tal cual para uno remoto.

  DIFERENCIAS CON EL NODO DEL ARTICULO: el nodo de referencia descrito en el articulo usa
  MH-Z19B, DHT22, LED y buzzer. Este sketch incluye ademas un MQ-135 (opcional) y un rele para un
  ventilador, que NO forman parte de ese nodo.
*/
#include <WiFi.h>
#include <PubSubClient.h>
#include <DHT.h>
#include <time.h>
#include <freertos/FreeRTOS.h>
#include <freertos/queue.h>
#include <freertos/task.h>

#if __has_include("esp32_secrets.local.h")
#include "esp32_secrets.local.h"
#else
const char* WIFI_SSID   = "";
const char* WIFI_PASS   = "";
const char* MQTT_HOST   = "";
const uint16_t MQTT_PORT = 1883;
const char* MQTT_USER   = "";
const char* MQTT_PASS   = "";
#endif
const char* TOPIC_BASE  = "iot/grupo07/aire"; // debe coincidir con MQTT_TOPIC_BASE del backend
const char* DEVICE_ID   = "esp32-aula01";

const uint32_t INTERVALO_MS       = 300000;   // 5 min (igual a DEVICE_INTERVAL_SECONDS del backend)
const uint32_t CALENTAMIENTO_MS   = 180000;   // el MH-Z19B necesita ~3 min
const int      UMBRAL_PPM         = 1000;     // control local de contingencia
const int      VENTILADOR_OFF_PPM = 700;

// ---------- Pines ----------
#define PIN_MHZ_RX  16   // RX2 del ESP32 <- TX del MH-Z19B
#define PIN_MHZ_TX  17   // TX2 del ESP32 -> RX del MH-Z19B
#define PIN_DHT      4
#define PIN_MQ135   34
#define PIN_LED     27
#define PIN_BUZZER  26
#define PIN_RELE    25   // modulo de rele activo en alto

HardwareSerial mhz(2);
DHT dht(PIN_DHT, DHT22);
WiFiClient net;
PubSubClient mqtt(net);
char tTel[96], tAlerta[96], tEstado[96];
struct Packet { char telemetry[220]; char warning[120]; };
QueueHandle_t pending;

// Lectura de CO2 (ppm) del MH-Z19B; -1 si falla
int leerCO2() {
  const uint8_t cmd[9] = {0xFF, 0x01, 0x86, 0x00, 0x00, 0x00, 0x00, 0x00, 0x79};
  while (mhz.available()) mhz.read();
  mhz.write(cmd, 9);
  uint8_t r[9];
  int n = 0;
  uint32_t t0 = millis();
  while (n < 9 && millis() - t0 < 1000) {
    if (mhz.available()) r[n++] = mhz.read();
    else delay(1);
  }
  if (n < 9 || r[0] != 0xFF || r[1] != 0x86) return -1;
  uint8_t sum = 0;
  for (int i = 1; i < 8; i++) sum += r[i];
  sum = 0xFF - sum + 1;
  if (sum != r[8]) return -1;
  return r[2] * 256 + r[3];
}

int leerMQ135() {
  long acc = 0;
  for (int i = 0; i < 10; i++) { acc += analogRead(PIN_MQ135); delay(5); }
  return acc / 10; // valor crudo 0-4095
}

bool horaISO(char* out, size_t n) {
  const time_t now = time(nullptr);
  struct tm t;
  if (now < 1700000000 || !gmtime_r(&now, &t)) return false;
  return strftime(out, n, "%Y-%m-%dT%H:%M:%SZ", &t) != 0;
}

void conectarWiFi() {
  static uint32_t last = 0;
  if (!WIFI_SSID[0] || WiFi.status() == WL_CONNECTED) return;
  if (last && millis() - last < 15000) return;
  last = millis();
  WiFi.begin(WIFI_SSID, WIFI_PASS);
  Serial.println("Wi-Fi: intento de conexión");
}

// Puede bloquear su tarea de red, nunca el bucle de adquisición.
void asegurarMqtt() {
  if (!MQTT_HOST[0] || mqtt.connected() || WiFi.status() != WL_CONNECTED) return;
  static uint32_t ultimoIntento = 0;
  if (ultimoIntento && millis() - ultimoIntento < 5000) return;
  ultimoIntento = millis();
  String cid = String("esp32-") + DEVICE_ID + "-" + String((uint32_t)ESP.getEfuseMac(), HEX);
  bool usaAuth = MQTT_USER[0] != '\0';
  bool ok = mqtt.connect(cid.c_str(), usaAuth ? MQTT_USER : nullptr, usaAuth ? MQTT_PASS : nullptr,
                         tEstado, 1, true, "offline");
  Serial.println(ok ? "MQTT: conectado" : "MQTT: fallo, reintento en 5 s");
  if (ok) mqtt.publish(tEstado, "online", true);
}

// Control local de contingencia (el dashboard calcula su propio estado)
bool actuar(int co2) {
  static bool ventilador = false;
  static bool alertaPrev = false;
  bool alerta = co2 >= UMBRAL_PPM;
  digitalWrite(PIN_LED, alerta);
  digitalWrite(PIN_BUZZER, alerta);
  if (alerta) ventilador = true;
  else if (co2 < VENTILADOR_OFF_PPM) ventilador = false;
  digitalWrite(PIN_RELE, ventilador);
  bool notify = alerta && !alertaPrev;
  alertaPrev = alerta;
  return notify;
}

void adquirirLectura() {
  int co2 = leerCO2();
  if (co2 < 0) {
    Serial.println("Sensor CO2: trama inválida o sin respuesta");
    return;
  }
  Packet packet = {};
  if (actuar(co2)) {
    snprintf(packet.warning, sizeof packet.warning, "{\"device_id\":\"%s\",\"co2_ppm\":%d,\"umbral\":%d}", DEVICE_ID, co2, UMBRAL_PPM);
  }
  float temp = dht.readTemperature();
  float hum = dht.readHumidity();
  int mq = leerMQ135();
  char ts[32];
  if (isnan(temp) || isnan(hum)) {
    Serial.println("Sensor DHT22: telemetría ambiental omitida; decisión CO2 ejecutada");
  } else if (horaISO(ts, sizeof ts)) {
    snprintf(packet.telemetry, sizeof packet.telemetry,
             "{\"device_id\":\"%s\",\"ts\":\"%s\",\"co2_ppm\":%d,\"temp_c\":%.1f,\"hum_pct\":%.0f,\"mq135\":%d}",
             DEVICE_ID, ts, co2, temp, hum, mq);
  } else { // sin hora NTP: el backend usa la hora del servidor
    snprintf(packet.telemetry, sizeof packet.telemetry,
             "{\"device_id\":\"%s\",\"co2_ppm\":%d,\"temp_c\":%.1f,\"hum_pct\":%.0f,\"mq135\":%d}",
             DEVICE_ID, co2, temp, hum, mq);
  }
  if (pending && (packet.warning[0] || packet.telemetry[0])) xQueueOverwrite(pending, &packet);
}

void red(void*) {
  WiFi.mode(WIFI_STA);
  configTime(0, 0, "pool.ntp.org", "time.google.com");
  for (;;) {
    conectarWiFi();
    asegurarMqtt();
    mqtt.loop();
    Packet packet;
    if (xQueueReceive(pending, &packet, pdMS_TO_TICKS(100)) == pdTRUE) {
      bool ok = mqtt.connected();
      if (ok && packet.warning[0]) ok = mqtt.publish(tAlerta, packet.warning);
      if (packet.telemetry[0]) ok = (mqtt.connected() && mqtt.publish(tTel, packet.telemetry)) && ok;
      if (!ok) Serial.println("Transporte MQTT: paquete no entregado");
    }
  }
}

void setup() {
  Serial.begin(115200);
  pinMode(PIN_LED, OUTPUT);
  pinMode(PIN_BUZZER, OUTPUT);
  pinMode(PIN_RELE, OUTPUT);
  digitalWrite(PIN_LED, LOW);
  digitalWrite(PIN_BUZZER, LOW);
  digitalWrite(PIN_RELE, LOW);
  mhz.begin(9600, SERIAL_8N1, PIN_MHZ_RX, PIN_MHZ_TX);
  dht.begin();
  analogReadResolution(12);

  snprintf(tTel, sizeof tTel, "%s/%s/telemetria", TOPIC_BASE, DEVICE_ID);
  snprintf(tAlerta, sizeof tAlerta, "%s/%s/alerta", TOPIC_BASE, DEVICE_ID);
  snprintf(tEstado, sizeof tEstado, "%s/%s/estado", TOPIC_BASE, DEVICE_ID);

  mqtt.setServer(MQTT_HOST, MQTT_PORT);
  mqtt.setBufferSize(512);
  mqtt.setKeepAlive(30);
  mqtt.setSocketTimeout(3);
  pending = xQueueCreate(1, sizeof(Packet));
  if (!pending || xTaskCreate(red, "red", 6144, nullptr, 1, nullptr) != pdPASS) {
    if (pending) vQueueDelete(pending);
    pending = nullptr;
    Serial.println("Transporte: tarea no disponible; aviso local activo");
  }
}

void loop() {
  static uint32_t ultimoEnvio = 0;
  static bool primero = true;
  uint32_t ahora = millis();
  if ((primero && ahora >= CALENTAMIENTO_MS) || (!primero && ahora - ultimoEnvio >= INTERVALO_MS)) {
    primero = false;
    ultimoEnvio = ahora;
    adquirirLectura();
  }
  delay(10);
}
