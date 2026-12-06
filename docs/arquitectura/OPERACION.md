# Operación, datos y seguridad de Aire CO₂

## Configuración

El proceso escucha en **127.0.0.1**, incluso en modo remoto. No arrancar dos escritores sobre la misma base: el estado de decisión se mantiene por proceso. Use Node 22 LTS y npm 10 para replicar el entorno verificado; `npm ci` instala el árbol exacto del lockfile (requiere caché o registro). El lockfile v3 se generó con npm 10.9.3 en un directorio descartable usando `npm install --package-lock-only --offline --ignore-scripts --no-audit --no-fund`. Sus **138 paquetes resueltos** coinciden con las versiones instaladas relevantes; no se añadieron dependencias directas.

| Modo | Contrato |
|---|---|
| `local` (por defecto) | Simulador sin credenciales de panel, accesible solo por loopback, con `Host` local y `Origin` del mismo origen si el navegador lo envía. No usar reenvío de puertos. |
| `development` | Mismos controles que local; usar una BD distinta y valores de prueba, no secretos de despliegue. |
| `remote` | Requiere un proxy local autenticado que termine TLS y preserve `Host` público y `Origin`. Configurar `PUBLIC_ORIGIN=https://…` y un `PROXY_TOKEN` de ≥32 caracteres. El proxy **elimina Authorization del cliente** para el panel y solo inyecta el secreto del backend tras autenticar al cliente. Aplicar el mismo control al upgrade `/ws` y a recursos estáticos. Para `/api/ingest` usa la credencial de ingesta independiente. Probar la configuración antes de exponerla; el repositorio no configura el proxy por sí solo. |

`POST /api/ingest` requiere `INGEST_TOKEN` propio en modo HTTP. Se guarda fuera del repositorio y del navegador; no aparece en `/api/connection`, logs ni descartes nuevos. Conservar `.env` local. No se registran cuerpos rechazados y la API no devuelve cuerpos de descartes antiguos. En despliegue remoto separar credenciales del proxy, de ingesta y del broker; rotarlas si estaban expuestas antes de la actualización.

El broker predeterminado es `mqtt://127.0.0.1:1883`; cualquier broker remoto (y el modo remoto) exige `mqtts://`, usuario y contraseña separados de la URL. Use un broker privado con validación de certificado y ACL por tópico: cada nodo publica únicamente su propio `telemetria`, `estado` y `alerta`; la cuenta del backend solo se suscribe a su espacio. El adaptador verifica forma del tópico e igualdad `device_id`–tópico. No use un broker público ni almacene credenciales en URLs. El sketch de referencia usa TCP para una LAN privada de laboratorio; TLS con CA y credencial por dispositivo sigue pendiente para el firmware.

## Tiempo, persistencia y reconexión

| Situación | Tratamiento |
|---|---|
| `ts` ausente | Usar recepción como tiempo efectivo y marcar `clock=receipt`. Si viene informado, exigir fecha ISO 8601 válida con zona. |
| Fecha real >60 s en el futuro, o par dispositivo–tiempo repetido | Rechazar. La primera observación queda intacta, aunque otra carga del mismo instante diga otro valor. |
| Tiempo anterior al último operativo, o real con retraso >2 cadencias | Guardar como `Histórica` (`late` o `stale`); no altera el estado, la conexión, los eventos ni los KPIs operativos. |
| Intervalo distinto de la cadencia, hasta 1,5× | Declarar irregularidad y usar distancias reales. |
| Hueco >1,5× la cadencia de medición, cambio de reloj o >2 cadencias operativas sin recepción | Reiniciar ventana; cerrar el evento anterior en la última lectura confiable y volver a evaluar. Simulación usa reloj lógico para tendencias y reloj del servidor para conexión; cambiar entre fuente real y simulador requiere identidad/BD separada. |
| Ventana incompleta | Sin extrapolación; sigue disponible la regla reactiva. |

SQLite agrega columnas e índices sin reescribir lecturas previas. Las marcas preexistentes permanecen, incluso duplicados históricos; se deduplican al reconstruir la ventana. La configuración se guarda transaccionalmente y se incluye como snapshot al abrir un evento. Ante un hueco o cambio de parámetros no se da por observada la continuidad. El registro de lectura/dispositivo/alerta confirma antes de emitir por WS. Los errores de almacenamiento siguen siendo errores de operación; el temporizador del simulador se pausa ante uno.

El navegador vuelve a consultar dispositivos, conexión y lecturas en el rango visible al reconectar. Une el snapshot y las lecturas recibidas, con orden y deduplicación. No implementa entrega exactamente una vez ni un cursor durable de eventos. La conexión WS tiene límites sencillos de clientes, mensaje y cola. CSV exige acotar rangos de más de **50.000 filas** y conserva procedencia. Los KPIs siguen siendo resúmenes operativos; cargas sostenidas, retención y despliegue real por medir.

## Firmware y comprobaciones

El sketch acepta `docs/esp32_secrets.local.h` (ignorado) con las constantes `WIFI_SSID`, `WIFI_PASS`, `MQTT_HOST`, `MQTT_PORT`, `MQTT_USER` y `MQTT_PASS`. Su adquisición y actuación local viven en el bucle principal, con una cola de tamaño uno hacia una tarea de red. Si falla DHT se omite la telemetría combinada, pero se decide localmente con CO₂ válido. Si falla CO₂ se conserva el último estado y se informa el error; no usar esto como un diseño de seguridad física validado. La cola puede descartar o sustituir muestras cuando el enlace falla, no es almacenamiento durable. No hay garantía física de latencia o autonomía hasta compilar, montar y medir.

Para la integración completa ejecutar `npm test` desde la raíz en un ambiente aislado que permita su loopback. Para casos sin servidor se pueden invocar directamente `node --test test/temporal.test.js test/storage.test.js test/environment.test.js test/forecast.test.js test/access.test.js`.
