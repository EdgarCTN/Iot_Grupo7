# Suplemento avanzado — carga baja v1

La primera campaña avanzada no produjo oportunidades negativas con los parámetros de recinto predeterminados. Este **suplemento exploratorio** se preespecifica antes de generarlo, se informa por separado y no sustituye ni mezcla las tasas del protocolo avanzado principal.

- Ocho perfiles, ruido σ=4/12, transporte nominal/interrupción, 20 réplicas por celda (**640 sesiones**). Se busca soporte descriptivo para falsas alarmas, no estimar un efecto de aula. Se reduce la carga sintética a 4 ocupantes y se fija la renovación base en 0,95 h⁻¹; ningún resultado se condiciona a que la serie efectivamente no cruce.
- Mismos contratos de ambiente, ventanas, horizonte, ciclos, referencias, exposiciones insuficientes y comparadores de `PROTOCOL.md`. La semilla es SHA-256 (primer uint32 big endian) de `aulaco2-advanced-low-v1|42|perfil|réplica`, pareada entre ruidos y transportes. No se escogen réplicas ni semillas según resultados.
- Exporta series, latentes a un minuto, episodios y resúmenes independientes. Interpretar falsos avisos únicamente sobre oportunidades negativas con seguimiento suficiente. No combina esta tasa con la campaña de carga principal.
