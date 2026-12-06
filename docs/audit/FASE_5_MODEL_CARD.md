# AulaCO₂ — ficha del predictor Ridge `aulaco2-ml-v1`

**Estado:** candidato experimental congelado. Apto para una integración en paralelo en una fase posterior; no autorizado como sustituto operativo. [Cierre experimental](FASE_5_CIERRE.md) · [paquete y manifiesto](../../data/evaluation/evidence/ml-v1/model/).

## Uso previsto y contrato

Estimación de CO₂ interior en ppm a **5, 10, 15 y 20 min**. Cuatro regresores lineales directos Ridge (`alpha=10`, `StandardScaler` ajustado solo con train por horizonte), únicamente CO₂. El orden está fijado en el manifiesto y en `ridge_parameters.json`: valor actual; diferencia a 5 min; rezagos 5/10/15; media, desviación estándar poblacional, mínimo y máximo; pendiente OLS y cambio de pendiente entre mitades. Entrada derivada de cuatro valores observados sobre una rejilla causal de 5 min, misma aula/dispositivo, 15 min completos. El disparador reactivo ≥1.000 ppm es independiente.

El ejemplo Python offline requiere `timestamp` UTC ms y `co2` por punto; devuelve método, versión, referencia, vigencia, disponibilidad y cuatro concentraciones ordenadas. Vigencia hasta la siguiente referencia, sin reutilizar predicciones vencidas. No suministrar ventanas con un hueco, un punto no finito o referencia posterior a la decisión. Sin entrada válida: abstenerse; usar tendencia de tres puntos si su propia ventana es válida y, en su defecto, conservar solo el aviso reactivo si hay una lectura válida.

`ridge.joblib` contiene cuatro pipelines; cargar solo el artefacto local de confianza con la huella verificada. `ridge_parameters.json` contiene medias, escalas, pesos e interceptos por horizonte para una futura implementación sin Python. La fórmula portable reprodujo las salidas del paquete en **8.299 referencias de validación** con diferencia máxima **0 ppm** en este entorno. `example.json` contiene entrada y salida reales de validación. Identificador de entrenamiento: `92b03586b86d7ca662ae06d285991c703f2043aa20bb4addc0f881631156ecc4`.

## Datos, resultados y límites

Bangladesh, aula universitaria, Fase 4 CC BY 4.0. Objetivos reales train: **35.276 / 35.179 / 35.093 / 35.010** por horizonte. Validación cronológica para seleccionar, prueba de Bangladesh y 12 aulas de Castellón como dominios reservados. No se reentrenó con los holdouts; tampoco se entrenó con simulaciones.

| Dominio | MAE 5/10/15/20 min (ppm) | Detecciones a 20 min | Falsas propuestas / negativas |
|---|---|---:|---:|
| Bangladesh prueba | 18,92 / 33,09 / 47,38 / 60,91 | 30/40 | 12/6.048 |
| Castellón externo | 9,83 / 15,99 / 21,74 / 27,65 | 26/41 | 173/36.688 |

En Castellón, persistencia obtuvo menor MAE en los cuatro horizontes y la alerta original tuvo el mismo recall con mayor anticipación mediana. Ridge propone menos falsas alarmas a 20 min que la tendencia original en ambos dominios, pero el fijo 800 emite menos falsas alertas externas bajo la política de supresión. La transferencia de concentración y de alertas es parcial. No inferir ocupación o ventilación, efectividad de actuadores ni desempeño en Perú. El reloj de recepción de Bangladesh no está disponible. Ruido sintético de 30 ppm favoreció persistencia frente a Ridge a 20 min; las pérdidas redujeron disponibilidad y se benefician del respaldo. La evidencia es retrospectiva, ajena a una validación física.

En 128 ventanas de validación, inferencia del bundle precalentado, CPU y un hilo: **1,15 ms mediana / 1,41 ms p95**; artefacto comprimido **2.466 bytes**. Los tiempos excluyen adquisición, construcción de características y transporte. Mantener un comparador y monitorear cobertura, prevalencia y falsas emisiones antes de considerar un cambio de política.
