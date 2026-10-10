/** Un dispositivo esta en linea si hubo datos en las ultimas 2x el intervalo esperado. */
export function isOnline(lastSeenMs, nowMs, expectedIntervalMs) {
  return nowMs - lastSeenMs <= 2 * expectedIntervalMs;
}
