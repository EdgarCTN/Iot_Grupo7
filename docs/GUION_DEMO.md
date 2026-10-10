# Guion de demostración (3 minutos) — Aire CO₂, Grupo 07

## Preparación (antes de empezar)
- `rm data/app.db*` (si existe) y `npm start`. Abrir <http://localhost:3000> en pantalla completa, tema claro, rango **6 h**.
- Tener lista una segunda ventana con la vista **Configuración** (diagrama) y una terminal con los comandos `mosquitto_pub` del README.
- Cada lectura simulada tarda 3 s y representa 5 minutos: una alerta completa se ve en ~40 s.
- Plan B si falla algo: el simulador no necesita Internet ni hardware; reiniciar con `npm start` basta.

## Guion

| Tiempo | Pantalla | Qué decir | Acción |
|---|---|---|---|
| 0:00–0:20 | Configuración → diagrama | "El CO₂ alto en aulas cerradas baja la concentración. Nuestro ESP32 mide CO₂, temperatura y humedad y envía JSON por MQTT o HTTP a este backend, que no solo muestra el dato: **predice** cuándo se superará el umbral." | Mostrar el diagrama ESP32 → Wi-Fi → MQTT/HTTP → Backend → Dashboard |
| 0:20–0:50 | Dashboard (estado *Normal*) | "Estado verde, CO₂ por debajo de 1000 ppm. La **tendencia** es la pendiente de una regresión lineal sobre las últimas lecturas, y el **ETA** estima en minutos cuándo llegaríamos al umbral. Abajo, 24 h de histórico y los actuadores virtuales." | Señalar tarjetas, línea de umbral y panel de actuadores |
| 0:50–1:35 | Dashboard | "Simulemos un aula llena y sin ventilación." | Clic en **Ocupado sin ventilación**. Esperar: *En ascenso* → **Alerta temprana** (banner rojo con ETA, LED rojo, buzzer "Sonando"). A las 2 lecturas en alerta, el **ventilador** se enciende. Remarcar que la alerta llega **antes** de cruzar 1000 ppm |
| 1:35–2:05 | Dashboard | "Ahora abrimos ventanas." | Clic en **Ventilación**. El CO₂ baja, el estado vuelve a *Normal* y el ventilador se apaga bajo 700 ppm |
| 2:05–2:25 | Alertas | "Cada alerta queda registrada: inicio, fin, duración, CO₂ máximo y ETA inicial." | Mostrar el evento recién cerrado |
| 2:25–2:40 | Indicadores | "Medimos el desempeño: variación de CO₂, tasa de incremento, tiempo hasta el umbral, reducción al ventilar y **% de alertas correctas**." | Pasar por las 6 tarjetas |
| 2:40–3:00 | Historial + terminal | "Todo se exporta a CSV. Y para usar el ESP32 real solo cambiamos `DATA_SOURCE=mqtt`, sin tocar código." | Clic en **Exportar CSV**; mostrar en la terminal un `mosquitto_pub` y el dato aparecido (si hay modo MQTT preparado en otra instancia) |

## Reparto sugerido (6 integrantes)
1. Problema y arquitectura · 2. Sensores y firmware ESP32 · 3. Lógica de tendencia, ETA y estados · 4. Demostración en vivo del dashboard · 5. Alertas, KPIs y exportación · 6. Pruebas, MQTT/HTTP y cierre.

## Preguntas probables
- **¿Por qué regresión lineal y no un solo delta?** Reduce el ruido del sensor y usa los timestamps reales, no el índice de la lectura.
- **¿Qué es una alerta correcta?** Una que se activó con el CO₂ por debajo del umbral y que después sí lo alcanzó.
- **¿Qué pasa si el ESP32 se desconecta?** Se marca "sin conexión" por Last Will o tras 2× el intervalo esperado sin datos.
- **¿Y si llegan datos corruptos?** Se descartan por rango (CO₂ 400–5000, temperatura −10–60, humedad 0–100) y quedan registrados.
