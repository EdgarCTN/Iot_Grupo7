# Contrato mínimo de predicción

`src/core/forecast.js` recibe identidad de dispositivo, timestamp de referencia (ms), cadencia, calidad, ventana cronológica de CO₂, variables ambientales disponibles, umbral y tamaño mínimo. A un predictor se le pasan los horizontes `[5,10,15,20]`. El reloj de evaluación del resultado tiene que compartir el dominio temporal de la serie; para datos simulados es el reloj lógico.

Devuelve método/versionado, instante de referencia, vigencia, disponibilidad, calidad, motivo de respaldo/indisponibilidad y concentraciones en ppm por horizonte. La interfaz actual es síncrona y no abre servicios de inferencia. Se valida identidad del método, alineación temporal, orden de los cuatro horizontes y valores finitos. El pronóstico se conserva con la lectura.

- **Pronóstico:** valores futuros por horizonte. La tendencia convencional extrapola desde la lectura actual y la persistencia mantiene su nivel.
- **ETA:** tiempo restante según un supuesto continuo. La función de cruce estima el primer intervalo posible entre el dato actual y cualquiera de los puntos de pronóstico, por interpolación, incluso si la predicción baja de nuevo antes de 20 min.
- **Decisión:** el backend actual sigue usando las reglas convencionales (no sustituye por defecto sus avisos por la interpretación de un pronóstico). Al alcanzar el umbral mantiene el aviso reactivo. Cuando falla, falta o expira el predictor, se usa tendencia si la ventana sigue válida; sin ventana, solo se conserva aviso reactivo si corresponde.

El punto de inyección del pipeline acepta un predictor síncrono por configuración programática. De fábrica no hay modelo entrenado instalado. La capa futura deberá comparar persistencia/tendencia frente a Ridge, Random Forest o XGBoost según cobertura de datos y coste, con particiones cronológicas y por serie, y reportar error de concentración y resultados de alerta por separado. Los datos faltantes no se imputan sin una regla experimental versionada.
