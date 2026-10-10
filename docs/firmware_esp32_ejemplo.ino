/*
  Aire CO2 - Firmware de ejemplo (ESP32) - UNMSM Grupo 07
  Sensores: MH-Z19B (UART2), DHT22, MQ-135 (analogico, opcional)
  Actuadores locales: LED, buzzer, rele (ventilador)
  Librerias: PubSubClient, DHT sensor library (Adafruit), Adafruit Unified Sensor
*/
#include <WiFi.h>
#include <PubSubClient.h>
#include <DHT.h>
#include <time.h>

// ---------- Configuracion (editar) ----------
const char* WIFI_SSID   = "TU_WIFI";
const char* WIFI_PASS   = "TU_CLAVE";
const char* MQTT_HOST   = "broker.hivemq.com";
const uint16_t MQTT_PORT = 1883;
const char* MQTT_USER   = "";                 // vacio si el broker no pide credenciales
const char* MQTT_PASS   = "";
const char* TOPIC_BASE  = "iot/grupo07/aire"; // debe coincidir con MQTT_TOPIC_BASE del backend
const char* DEVICE_ID   = "esp32-aula01";

const uint32_t INTERVALO_MS       = 300000;   // 5 min (igual a DEVICE_INTERVAL_SECONDS del backend)
const uint32_t CALENTAMIENTO_MS   = 180000;   // el MH-Z19B necesita ~3 min
const int      UMBRAL_PPM         = 1000;     // control local de contingencia
const int      VENTILADOR_OFF_PPM = 700;
const long     GMT_OFFSET_S       = -5 * 3600; // Lima (UTC-5)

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
  struct tm t;
  if (!getLocalTime(&t, 200)) return false;
  strftime(out, n, "%Y-%m-%dT%H:%M:%S-05:00", &t);
  return true;
}

void conectarWiFi() {
  if (WiFi.status() == WL_CONNECTED) return;
  Serial.printf("Wi-Fi: conectando a %s", WIFI_SSID);
  WiFi.mode(WIFI_STA);
  WiFi.begin(WIFI_SSID, WIFI_PASS);
  uint32_t t0 = millis();
  while (WiFi.status() != WL_CONNECTED && millis() - t0 < 20000) { delay(500); Serial.print('.'); }
  Serial.println(WiFi.status() == WL_CONNECTED ? " OK" : " fallo (se reintenta)");
}

// Reconexion MQTT sin bloquear, con Last Will (offline, QoS 1, retenido)
void asegurarMqtt() {
  if (mqtt.connected() || WiFi.status() != WL_CONNECTED) return;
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
void actuar(int co2) {
  static bool ventilador = false;
  static bool alertaPrev = false;
  bool alerta = co2 >= UMBRAL_PPM;
  digitalWrite(PIN_LED, alerta);
  digitalWrite(PIN_BUZZER, alerta);
  if (alerta) ventilador = true;
  else if (co2 < VENTILADOR_OFF_PPM) ventilador = false;
  digitalWrite(PIN_RELE, ventilador);
  if (alerta && !alertaPrev && mqtt.connected()) {
    char msg[120];
    snprintf(msg, sizeof msg, "{\"device_id\":\"%s\",\"co2_ppm\":%d,\"umbral\":%d}", DEVICE_ID, co2, UMBRAL_PPM);
    mqtt.publish(tAlerta, msg);
  }
  alertaPrev = alerta;
}

void publicarLectura() {
  int co2 = leerCO2();
  float temp = dht.readTemperature();
  float hum = dht.readHumidity();
  int mq = leerMQ135();
  if (co2 < 0 || isnan(temp) || isnan(hum)) {
    Serial.println("Lectura invalida (sensor), se omite");
    return;
  }
  actuar(co2);

  char ts[32], json[220];
  if (horaISO(ts, sizeof ts)) {
    snprintf(json, sizeof json,
             "{\"device_id\":\"%s\",\"ts\":\"%s\",\"co2_ppm\":%d,\"temp_c\":%.1f,\"hum_pct\":%.0f,\"mq135\":%d}",
             DEVICE_ID, ts, co2, temp, hum, mq);
  } else { // sin hora NTP: el backend usa la hora del servidor
    snprintf(json, sizeof json,
             "{\"device_id\":\"%s\",\"co2_ppm\":%d,\"temp_c\":%.1f,\"hum_pct\":%.0f,\"mq135\":%d}",
             DEVICE_ID, co2, temp, hum, mq);
  }
  bool ok = mqtt.connected() && mqtt.publish(tTel, json);
  Serial.printf("%s %s\n", ok ? "Publicado:" : "NO publicado:", json);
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
  conectarWiFi();
  configTime(GMT_OFFSET_S, 0, "pool.ntp.org", "time.google.com");
}

void loop() {
  static uint32_t ultimoEnvio = 0;
  static bool primero = true;
  conectarWiFi();
  asegurarMqtt();
  mqtt.loop();

  uint32_t ahora = millis();
  if (ahora < CALENTAMIENTO_MS) return; // calentamiento del MH-Z19B
  if (primero || ahora - ultimoEnvio >= INTERVALO_MS) {
    primero = false;
    ultimoEnvio = ahora;
    publicarLectura();
  }
}
