# AulaCO₂

**AulaCO₂, framework IoT de dos capas para monitoreo y alerta temprana de CO₂ en aulas.** Su implementación de software de referencia se denomina **Aire CO₂**. El propósito es distinguir una advertencia predictiva remota de un aviso local al alcanzar un umbral configurable. El CO₂ es un indicador de ventilación en este contexto; 1000 ppm es la referencia experimental, no un límite universal ni una medida clínica.

## Contratos portables

| Límite | Entrada | Salida y condición |
|---|---|---|
| Adquisición local | Sensores, reloj y umbral local | Identidad, instante de medición con zona si disponible, CO₂ en ppm, temperatura °C y HR % cuando disponibles. Validar trama y guardar evidencia de fallos. |
| Decisión local | Última medición válida de CO₂ | Al alcanzar umbral, LED/buzzer y actuador opcional. El calendario y el aviso no deben depender del transporte. |
| Enlace | Observaciones y estado de conexión | Telemetría autenticada; el canal no decide alertas. Mantener identidad por dispositivo y declarar política de pérdidas. |
| Normalización remota | Observaciones y reloj de recepción | Lectura con tiempo, reloj y procedencia; distinguir simulación, datos de terceros y futura lectura física de su transporte. Límite del adaptador: validar esquema, rango e identidad. |
| Calidad y registro | Lectura normalizada; último dato por serie | Admitir al estado en orden estricto o separar archivo histórico; sin duplicados en el estado. Una observación tardía no emite aviso. Declarar cuándo se reinicia una ventana y registrar configuración/decisión por evento. |
| Analítica y decisión | Ventana válida, umbral y horizonte | Pendiente/ETA convencional; posibilidad de predictor intercambiable. Aviso preventivo bajo el umbral, reactivo desde el umbral incluso si el predictor no está disponible. |
| Evidencia y visualización | Lecturas, decisiones, estados y metadatos | Historial/exportación; alertas de distinto origen y frescura explícita. No reemplazar métricas científicas por indicadores operativos. |

La capa local (Edge IoT) incluye adquisición, validación, aviso y actuadores. En Aire CO₂ esta capa queda **especificada y emulada**: el simulador implementa LED, buzzer y ventilador como actuadores virtuales, sin nodo físico, y el flujo principal es simulador o reproducción de datos reales → pipeline → SQLite → REST/WebSocket → dashboard. El único firmware, `docs/firmware_esp32_ejemplo.ino`, es un **sketch de referencia no compilado ni validado físicamente**: usa MQTT sin TLS (puerto 1883), por lo que solo puede conectarse a un broker de la red local (el backend exige `mqtts://` para uno remoto), e incluye un MQ-135 opcional y un relé de ventilador que no forman parte del nodo de referencia del artículo (MH-Z19B, DHT22, LED y buzzer). No es un nodo desplegado ni evidencia de desempeño físico. La capa remota comprende adaptadores, calidad temporal, almacenamiento, análisis, eventos, visualización y exportación. Aire CO₂ usa JavaScript/Node.js, SQLite, MQTT/HTTP y WebSocket; el framework no obliga a usar esos productos ni un broker público.

La evaluación científica es **transversal**, no una tercera capa de decisión. Requiere generador reproducible, observaciones comunes por método en lazo abierto, reglas y criterio versionados, resultados individuales, verificación independiente cuando aplique, manifiesto y huellas. Con datos de terceros se exigirán licencia, procedencia, cadencia y separación temporal; con ML, predicción por horizonte, calidad, respaldo y evaluación fuera de muestra. Cambiar un detector, una referencia o un denominador requiere una campaña identificable.

### Diagramas editables

| Vista | Archivo |
|---|---|
| Arquitectura lógica | [01-logica.mmd](01-logica.mmd) |
| Arquitectura tecnológica | [02-aire-co2.mmd](02-aire-co2.mmd) |
| Flujo de telemetría | [03-telemetria.mmd](03-telemetria.mmd) |
| Flujo de alertas | [04-alertas.mmd](04-alertas.mmd) |
| Fases de desarrollo y evaluación | [05-fases.mmd](05-fases.mmd) |
| Arquitectura objetivo con predictor futuro | [06-objetivo.mmd](06-objetivo.mmd) |

Otra implementación puede cambiar sensores, protocolo, persistencia o UI si conserva los contratos: unidades y relojes explícitos, regla local independiente, precedencia del umbral reactivo, trazabilidad de parámetros y procedencia, y comparación científica separada. La autonomía física, la calibración y la latencia requieren medición y no se deducen del diseño.
