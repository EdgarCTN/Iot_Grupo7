# Estado del proyecto

| Fase | Estado y evidencia |
|---|---|
| 1 y 1.1 — auditoría | Cerradas como auditoría. [Línea base técnica y revisión del manuscrito](docs/audit/FASE_1_1_CIERRE.md), con faltantes históricos y de verificación funcional identificados. |
| 2 — evaluación científica | Cerrada para métodos convencionales en simulación. [Resultados](docs/audit/FASE_2_CIERRE.md), [protocolo aplicado](evaluation/configs/PROTOCOLO_V1.md) y [evidencia recuperable](docs/audit/CONSERVACION_EVIDENCIA_FASE_2.md). |
| 3 — robustez | [Implementación y verificación parcial de integración](docs/audit/FASE_3_CIERRE.md): política temporal, seguridad local, simulador avanzado, campañas nuevas y contrato predictivo. Sin entrenamiento ML. |
| 4 — datos externos | Propuesta pendiente de autorización. No se han descargado datasets. |

Las pruebas específicas del evaluador pasaron. `npm test` del producto está pendiente de ejecución en un entorno aislado. El sketch no se ha validado físicamente y no hay mediciones de latencia en aula. El registro previo de entrega mencionaba 26 pruebas, pero no se dispone de su TAP histórico ni de una aprobación nueva de esa suite.
