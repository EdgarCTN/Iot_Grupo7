# Guion de demostración (3 minutos) — Aire CO₂, Grupo 07

## Preparación (antes de empezar)
- Usa una base nueva de demostración: `DB_PATH=data/demo-fase3.db npm start` en Git Bash. Abrir <http://127.0.0.1:3000> en pantalla completa, tema claro, rango **6 h**.
- Tener lista la [arquitectura de AulaCO₂](arquitectura/AULACO2.md). No hace falta un broker para la demostración.
- Cada lectura simulada tarda 3 s y representa 5 minutos: una alerta completa se ve en ~40 s.
- Plan B si falla algo: el simulador no necesita Internet ni hardware; reiniciar con `npm start` basta.

## Guion

| Tiempo | Pantalla | Qué decir | Acción |
|---|---|---|---|
| 0:00–0:20 | Arquitectura | «AulaCO₂ separa aviso local y alerta remota. Aire CO₂ implementa la capa remota; el sketch ESP32 sigue pendiente de validación física.» | Señalar las dos capas y la fuente simulada. |
| 0:20–0:50 | Dashboard (estado *Normal*) | "Estado verde, CO₂ por debajo de 1000 ppm. La **tendencia** es la pendiente de una regresión lineal sobre las últimas lecturas, y el **ETA** estima en minutos cuándo llegaríamos al umbral. Abajo, 24 h de histórico y los actuadores virtuales." | Señalar tarjetas, línea de umbral y panel de actuadores |
| 0:50–1:35 | Dashboard | «Simulemos una subida sintética de CO₂.» | Clic en **Ocupado sin ventilación**, etiqueta del perfil clásico. Mostrar la distinción entre alerta preventiva y aviso reactivo, según el estado observado. |
| 1:35–2:05 | Dashboard | "Ahora abrimos ventanas." | Clic en **Ventilación**. El CO₂ baja, el estado vuelve a *Normal* y el ventilador se apaga bajo 700 ppm |
| 2:05–2:25 | Alertas | «El evento guarda inicio, cierre, CO₂ máximo, ETA inicial y parámetros de decisión.» | Mostrar un evento del historial. |
| 2:25–2:40 | Indicadores | "Medimos el desempeño: variación de CO₂, tasa de incremento, tiempo hasta el umbral, reducción al ventilar y **% de alertas correctas**." | Pasar por las 6 tarjetas |
| 2:40–3:00 | Historial y simulación ambiental | «El CSV conserva procedencia. En lazo cerrado el ventilador modifica solo la ventilación simulada.» | Mostrar exportación o el modo de lazo cerrado. |

## Reparto sugerido (6 integrantes)
1. Problema y arquitectura · 2. Sensores y firmware ESP32 · 3. Lógica de tendencia, ETA y estados · 4. Demostración en vivo del dashboard · 5. Alertas, KPIs y exportación · 6. Pruebas, MQTT/HTTP y cierre.

## Preguntas probables
- **¿Por qué regresión lineal y no un solo delta?** Reduce el ruido del sensor y usa los timestamps reales, no el índice de la lectura.
- **¿Qué es una alerta correcta?** Una que se activó con el CO₂ por debajo del umbral y que después sí lo alcanzó.
- **¿Qué pasa si el ESP32 se desconecta?** Se marca "sin conexión" por Last Will o tras 2× el intervalo esperado sin datos.
- **¿Y si llegan datos corruptos?** Se descartan por rango (CO₂ 400–5000, temperatura −10–60, humedad 0–100) y quedan registrados.
