# Conservación y verificación de las campañas de Fase 3

Git conserva una copia canónica por protocolo: [principal](../../data/evaluation/evidence/advanced-v1/principal/) (960 sesiones) y [suplemento de carga baja](../../data/evaluation/evidence/advanced-v1/carga-baja/) (640 sesiones). Ambos protocolos aportan resultados distintos. Se versionan los manifiestos originales, índices de huellas, sesiones, episodios y resúmenes; el principal incluye además avisos, errores ETA, tabla por condición y la figura con sus datos fuente.

Las dos trazas mayores de cada campaña se guardan en un [ZIP sin pérdida](../../data/evaluation/evidence/advanced-v1-traces.zip), para que el repositorio pueda recuperar la evidencia completa sin almacenar CSV duplicados ni depender de Git LFS.

| Artefacto | Principal (bytes) | Carga baja (bytes) |
|---|---:|---:|
| `latent_1min.csv` (en ZIP) | 7 801 529 | 5 123 809 |
| `readings.csv` (en ZIP) | 2 979 736 | 1 560 024 |
| Original completo, sin compresión | 11 659 215 | 6 906 794 |

- **Total de originales:** 18 566 009 bytes. **Total en Git:** 2 543 365 bytes, de los cuales 1 442 454 bytes corresponden al ZIP y 1 100 911 a los archivos directos.
- **SHA-256 del ZIP:** `999796697c980a79d631ac67734a50125792974cd709372f9caca1545ff7b133`.
- Los índices originales [principal](../../data/evaluation/evidence/advanced-v1/principal/checksums.sha256) y [carga baja](../../data/evaluation/evidence/advanced-v1/carga-baja/checksums.sha256) identifican con SHA-256 cada archivo recuperado, incluidas las trazas. Sus huellas son respectivamente `9db959a03d4c3a5016d15fb6a5d4697d838fb5effc65f5e4ec273968b47cb64d` y `87c2d07134b6fba159fa3abc5763fcd81e7397f563724dadef54155d6e262bed`.
- `.gitattributes` preserva los bytes de evidencia y los finales de línea de los módulos registrados en los manifiestos. El manifiesto principal conserva la revisión original desde la que se ejecutó la Fase 3; el commit de consolidación no se sustituye en ese registro.

## Recuperar desde Git

Desde la raíz, usar un destino nuevo. Si ya existe, `New-Item` detiene el bloque antes de copiar.

```powershell
$evidence = 'data/evaluation/evidence'
$out = 'data/evaluation/advanced/recuperada-v1'
New-Item -ItemType Directory -Path $out -ErrorAction Stop | Out-Null
Copy-Item "$evidence/advanced-v1/*" $out -Recurse -ErrorAction Stop
python -I -S -B -m zipfile -e "$evidence/advanced-v1-traces.zip" $out
if ($LASTEXITCODE -ne 0) { throw 'No se pudieron extraer las trazas' }
node evaluation/src/verify.js "$out/principal"
if ($LASTEXITCODE -ne 0) { throw 'No coinciden las huellas de la campaña principal' }
node evaluation/src/verify.js "$out/carga-baja"
if ($LASTEXITCODE -ne 0) { throw 'No coinciden las huellas del suplemento' }
python -I -S -B evaluation/advanced/check_artifacts.py "$out/principal" "$out/carga-baja"
if ($LASTEXITCODE -ne 0) { throw 'No se pudieron reconciliar los datos' }
```

La recuperación reproduce los bytes archivados, incluidos los manifiestos. Para generar campañas nuevas en otros destinos, consultar los [comandos del cierre](FASE_3_CIERRE.md#dashboard-pruebas-y-operación). El manifiesto principal de una regeneración registra la revisión desde la que se ejecuta; no se espera que su SHA coincida si cambia la procedencia.

## Originales locales y exclusiones

| Protocolo | Ejecución original, sin borrar | Repetición, sin borrar |
|---|---|---|
| Principal | `data/evaluation/advanced/aulaco2-v1-a/` | `%LOCALAPPDATA%/Temp/opencode/aulaco2-advanced-v1-b/` |
| Carga baja | `data/evaluation/advanced/aulaco2-low-v1-a/` | `%LOCALAPPDATA%/Temp/opencode/aulaco2-low-v1-b/` |

Cada pareja conserva el mismo índice de huellas citado arriba. Las repeticiones sirven para comprobar determinismo, no aportan observaciones independientes y no se duplican en Git. El paquete versionado basta para una recuperación desde un clon. El borrador DOCX, las bases operativas, `node_modules/` y posibles credenciales locales quedan fuera; `package-lock.json` sí se versiona. Continúan pendientes la suite de integración con sockets, la prueba visual de navegador, la compilación ESP32 y la validación física.
