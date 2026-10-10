import { z } from 'zod';

export const SCENARIOS = ['vacio', 'ocupado', 'ocupado_sin_ventilacion', 'ventilacion'];
export const STATUSES = ['Normal', 'En ascenso', 'Alerta temprana'];

// ts es tolerante: si no es parseable, el pipeline usa la hora del servidor
export const telemetrySchema = z.object({
  device_id: z.string().min(1).max(64).regex(/^[\w.-]+$/, 'solo letras, numeros, . _ -'),
  ts: z.string().optional(),
  co2_ppm: z.number().finite(),
  temp_c: z.number().finite(),
  hum_pct: z.number().finite(),
  mq135: z.number().finite().nullish(),
});

export const settingsSchema = z
  .object({
    threshold_ppm: z.number().min(400).max(5000),
    trend_n: z.number().int().min(2).max(20),
    eta_alert_min: z.number().min(1).max(240),
    rise_ppm_min: z.number().min(0.1).max(50),
    fan_off_ppm: z.number().min(400).max(5000),
    fan_on_readings: z.number().int().min(1).max(20),
  })
  .partial()
  .strict();

export const scenarioSchema = z
  .object({ scenario: z.enum(SCENARIOS).optional(), paused: z.boolean().optional() })
  .refine((b) => b.scenario !== undefined || b.paused !== undefined, 'indica scenario y/o paused');

const date = z.string().refine((s) => !Number.isNaN(Date.parse(s)), 'fecha invalida');

export const rangeQuery = z.object({
  device_id: z.string().optional(),
  from: date.optional(),
  to: date.optional(),
  last_minutes: z.coerce.number().positive().optional(),
  status: z.enum(STATUSES).optional(),
});

export const readingsQuery = rangeQuery.extend({
  limit: z.coerce.number().int().min(1).max(200000).default(500),
  offset: z.coerce.number().int().min(0).default(0),
  order: z.enum(['asc', 'desc']).default('asc'),
});

export const alertsQuery = rangeQuery.extend({
  limit: z.coerce.number().int().min(1).max(10000).default(200),
});
