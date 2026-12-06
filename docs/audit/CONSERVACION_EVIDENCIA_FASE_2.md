# Conservación y verificación de la campaña de Fase 2

Una sola campaña completa queda disponible desde Git. El [directorio canónico](../../data/evaluation/evidence/convencionales-v1/) contiene el manifiesto canónico, el índice de huellas, sesiones y semillas, resultados agregados, el cotejo del oráculo, los perfiles, los 400 casos de interés histórico y las tablas y figuras finales. Las cuatro trazas de mayor tamaño se conservan, sin pérdida, en el [ZIP de trazas](../../data/evaluation/evidence/convencionales-v1-traces.zip), junto al directorio. Se versiona un solo ZIP; no requiere Git LFS ni almacenamiento externo para recuperar la campaña.

| Artefacto | Bytes originales | Conservación |
|---|---:|---|
| `readings.csv` | 26 113 429 | ZIP |
| `detections.csv` | 12 696 547 | ZIP |
| `eta_errors.csv` | 6 991 318 | ZIP |
| `preventive_episodes.csv` | 1 982 047 | ZIP |
| `sessions.csv` | 2 166 440 | CSV directo |
| `profile_comparison.csv` | 818 248 | CSV directo |
| `comparison.csv` | 398 805 | CSV directo |
| Original completo | 51 463 406 | Local, sin sobrescribir |
| Archivos directos y ZIP canónicos | 12 943 770 | Git |

- ZIP de 9 263 867 bytes, SHA-256 `ec91e72eececcbd8cdcbc4ce083ecd8c9bf48409f5c734ab6a5e4ea439e05f70`. Los SHA-256 **por archivo descomprimido** están en [checksums.sha256](../../data/evaluation/evidence/convencionales-v1/checksums.sha256), cuyo SHA-256 es `caf9543b6360fac697ce5b85c9ec045770c4f83e3363cbae6cde6da43c53ef10`.
- El [manifiesto archivado](../../data/evaluation/evidence/convencionales-v1/manifest.json) es exactamente la representación canónica usada por `verify.js`: solo omite ruta local, fecha y duración. SHA-256 `2c99f98ceea3a99582fb01da34a5bf9a3743280b84396393284338ac12009153`. El contenido científico y las huellas originales se preservan. `.gitattributes` evita la conversión de fin de línea de las evidencias.

## Recuperar desde un clon

Desde la raíz, en PowerShell, usar un destino nuevo. Si existe, `New-Item` detiene el bloque antes de escribir.

```powershell
$evidence = 'data/evaluation/evidence'
$out = 'data/evaluation/simulation/recuperada-v1'
New-Item -ItemType Directory -Path $out -ErrorAction Stop | Out-Null
Copy-Item "$evidence/convencionales-v1/*" $out -Recurse -ErrorAction Stop
python -I -S -B -m zipfile -e "$evidence/convencionales-v1-traces.zip" $out
if ($LASTEXITCODE -ne 0) { throw 'No se pudieron extraer las trazas' }
node evaluation/src/verify.js $out
if ($LASTEXITCODE -ne 0) { throw 'No coinciden las huellas' }
python -I -S -B evaluation/test/check_artifacts.py $out
if ($LASTEXITCODE -ne 0) { throw 'No se pudo reconciliar la evidencia' }
```

La [guía del ejecutor](../../evaluation/README.md) permite regenerar resultados sin usar los originales. Una campaña posterior registrará su propio commit, estado de trabajo y posiblemente otros fines de línea de los archivos preexistentes del producto. No debe compararse su manifiesto como si fuera el de la campaña histórica archivada. El paquete recuperado sí permite verificar las 21 huellas de la campaña exacta. Las referencias locales al DOCX en los informes de auditoría requieren la copia académica; no son un requisito para recuperar ni verificar la evidencia archivada.

## Originales locales conservados

| Ubicación en el entorno de ejecución original | SHA-256 del índice | SHA-256 del manifiesto original |
|---|---|---|
| `data/evaluation/simulation/convencionales-v1-final/` | `caf9543b6360fac697ce5b85c9ec045770c4f83e3363cbae6cde6da43c53ef10` | `646f66d1a90bb47156f3561596026c6a599f1235eab77b9897970640438496df` |
| `%LOCALAPPDATA%/Temp/opencode/aulaco2-convencionales-v1-final-repeticion/` | `caf9543b6360fac697ce5b85c9ec045770c4f83e3363cbae6cde6da43c53ef10` | `8bbb6510cdeff2491dbddda9bee11a6135e8c3c6dec57682d7c898b451f83d36` |
| `data/evaluation/simulation/convencionales-v1-a/` | `9f9753051e3755be14d6cec4f9fcd3836c58c23fdc5d04caeda314e5b5240ac0` | `28083c6f81bc0c31a4a3c562f49a67b43f4f2398f53d8b378512ea7508ba9b88` |
| `%LOCALAPPDATA%/Temp/opencode/aulaco2-convencionales-v1-b/` | `9f9753051e3755be14d6cec4f9fcd3836c58c23fdc5d04caeda314e5b5240ac0` | `1cae06e0844c5b7c4c5dd97ed22041caee2df3b9f59b5235ceda7a99a43a60bd` |

Las dos primeras son la pareja definitiva. Las dos últimas corresponden a la verificación anterior a separar el descubrimiento de pruebas; las salidas científicas coinciden, pero cambia la huella de procedencia del manifiesto. Los archivos locales no se borraron. Las copias del directorio temporal no son un requisito de recuperación.

El remoto `origin` es público. El manuscrito `Articulo_G7_IoT_CO2.docx` se conserva local, fuera del historial: contiene autoría y un borrador cuya publicación no es necesaria para auditar el código ni los datos. SHA-256 `27ad2a66acfb2f90f3cf054637899149740e902e40b80c9673f82c8dcfd1987f`. Las 926 lecturas y las dos cifras históricas 194/200 siguen sin respaldo original. El paquete no contiene lecturas físicas, bases operativas ni dependencias instaladas.
