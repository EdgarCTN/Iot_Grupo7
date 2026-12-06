# Contrato mínimo de predicción

`src/core/forecast.js` recibe identidad de dispositivo, timestamp de referencia (ms), cadencia, calidad, ventana cronológica de CO₂, variables ambientales disponibles, umbral y tamaño mínimo. A un predictor se le pasan los horizontes `[5,10,15,20]`. El reloj de evaluación del resultado tiene que compartir el dominio temporal de la serie; para datos simulados es el reloj lógico.

Devuelve método/versionado, instante de referencia, vigencia, disponibilidad, calidad, motivo de respaldo/indisponibilidad y concentraciones en ppm por horizonte. La interfaz actual es síncrona y no abre servicios de inferencia. Se valida identidad del método, alineación temporal, orden de los cuatro horizontes y valores finitos. El pronóstico se conserva con la lectura.

- **Pronóstico:** valores futuros por horizonte. La tendencia convencional extrapola desde la lectura actual y la persistencia mantiene su nivel.
- **ETA:** tiempo restante según un supuesto continuo. La función de cruce estima el primer intervalo posible entre el dato actual y cualquiera de los puntos de pronóstico, por interpolación, incluso si la predicción baja de nuevo antes de 20 min.
- **Decisión:** el backend actual sigue usando las reglas convencionales (no sustituye por defecto sus avisos por la interpretación de un pronóstico). Al alcanzar el umbral mantiene el aviso reactivo. Cuando falla, falta o expira el predictor, se usa tendencia si la ventana sigue válida; sin ventana, solo se conserva aviso reactivo si corresponde.

El punto de inyección convencional sigue aceptando un predictor síncrono por configuración programática. En Fase 6, `src/core/ridge.js` carga los [parámetros Ridge](../../data/evaluation/evidence/ml-v1/model/ridge_parameters.json) de Fase 5 en Node.js y comprueba el SHA-256 antes de usarlos. No requiere Python en operación.

- **Dos ventanas:** el clasificador operativo conserva su ventana convencional configurable (tres puntos por defecto). Ridge conserva cuatro lecturas vivas del mismo dispositivo separadas exactamente por 300 s (15 min entre extremos). Huecos, cambios de reloj/fuente y reinicios vacían la ventana. No se redondean timestamps ni se rellenan huecos para aparentar cadencia válida.
- **Dos salidas:** la serie lineal conserva el contrato `forecast` existente; `forecast.ridge` registra una salida experimental independiente, motivo de indisponibilidad, procedencia, hash y propuesta con referencia fija de 1.000 ppm. `forecast.comparison` coteja esa propuesta con la decisión operativa grabada. Si el umbral operativo se configuró a otro valor, marca `different_thresholds`. Ningún campo experimental alimenta el clasificador, el registro de alertas ni los actuadores.
- **Dos relojes en demostración:** `valid_until` se expresa en el reloj de la serie. `display_valid_until` vence en el reloj de pared tras un paso de reproducción o simulación; en telemetría usa la vigencia de la serie. El panel también retira las proyecciones sin conexión o de una referencia anterior.
- **Procedencia:** simulación, reproducción de terceros y telemetría no verificada se distinguen en los DTO. `replay` lee un extracto cronológico de una sola serie en SQLite en memoria, y el timestamp original permanece disponible. No convierte la diferencia entre medida y publicación en una latencia medida del producto.

La [Fase 5](../audit/FASE_5_CIERRE.md) compara métodos y fija sus limitaciones; la [Fase 6](../audit/FASE_6_CIERRE.md) verifica la integración en paralelo.
