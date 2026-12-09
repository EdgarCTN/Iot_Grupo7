# Estado del proyecto

| Fase | Estado y evidencia |
|---|---|
| 1 y 1.1 — auditoría | Cerradas como auditoría. [Línea base técnica y revisión del manuscrito](docs/audit/FASE_1_1_CIERRE.md), con faltantes históricos y de verificación funcional identificados. |
| 2 — evaluación científica | Cerrada para métodos convencionales en simulación. [Resultados](docs/audit/FASE_2_CIERRE.md), [protocolo aplicado](evaluation/configs/PROTOCOLO_V1.md) y [evidencia recuperable](docs/audit/CONSERVACION_EVIDENCIA_FASE_2.md). |
| 3 — robustez | [Implementación y verificación parcial de integración](docs/audit/FASE_3_CIERRE.md): política temporal, seguridad local, simulador avanzado, campañas nuevas y contrato predictivo. Sin entrenamiento ML. |
| 4 — datos externos | [Preparación, auditoría y cierre reproducible](docs/audit/FASE_4_CIERRE.md). Bangladesh para evaluación temporal y Castellón para evaluación externa, con objetivos observados a 5/10/15/20 min. Sin entrenamiento ni validación física propia. |
| 5 — predicción | [Entrenamiento y evaluación retrospectiva](docs/audit/FASE_5_CIERRE.md). Ridge seleccionado en validación para prueba en paralelo posterior; la política convencional sigue activa. Sin integración ni validación física. |
| 6 — integración experimental | [Ridge en Node.js y dashboard predictivo](docs/audit/FASE_6_CIERRE.md). Paridad Python–JavaScript, `npm test` completo (58 pruebas), servidor, WebSocket y MQTT local de extremo a extremo verificados; revisión visual en Chromium a 1366 y 375 px hecha. Pendientes: otros navegadores, tema oscuro y accesibilidad, y todo lo físico. |

Las pruebas específicas del evaluador pasaron. **Verificado el 2026-12-09** (Node 22.23.5, npm 10.9.9, Python 3.12.3): `npm test` con 58 pruebas aprobadas y 0 fallidas, incluida la prueba MQTT de extremo a extremo con un broker `aedes` local; `python -m unittest discover -s ml/tests` con 23 aprobadas; el servidor arranca con el simulador y `GET /api/health` responde `ok`. La revisión visual se hizo solo en Chromium 158 headless (Playwright) a 1366 y 375 px: capturas en [`docs/audit/qa/`](docs/audit/qa/); no se probó Edge ni otros navegadores. El sketch no se ha compilado ni validado físicamente y no hay mediciones de latencia en aula. El registro previo de entrega mencionaba 26 pruebas; esa cifra histórica sigue sin verificarse, y la suite actual reemplaza esa referencia.
