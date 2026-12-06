import { z } from 'zod';
import { ENVIRONMENTS, TRANSPORTS } from '../simulation/environment.js';
import { SCENARIO_PARAMS } from '../sources/simulator.js';

export const SCENARIOS = [...Object.keys(SCENARIO_PARAMS), ...Object.keys(ENVIRONMENTS)];
export const STATUSES = ['Normal', 'En ascenso', 'Alerta temprana', 'Histórica'];

const deviceId = z.string().min(1).max(64).regex(/^[\w.-]+$/, 'solo letras, numeros, . _ -');
export const telemetrySchema = z.object({
  device_id: deviceId,
  ts: z.string().max(35).optional(),
  co2_ppm: z.number().finite(),
  temp_c: z.number().finite(),
  hum_pct: z.number().finite(),
  mq135: z.number().min(0).max(4095).nullish(),
}).strict();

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
  .object({
    scenario: z.enum(SCENARIOS).optional(), paused: z.boolean().optional(),
    mode: z.enum(['open', 'closed']).optional(), transport: z.enum(TRANSPORTS).optional(),
    seed: z.number().int().min(0).max(0xffffffff).optional(),
    parameters: z.object({
      volume_m3: z.number().min(30).max(2000),
      initial_ppm: z.number().min(400).max(4000),
      outdoor_ppm: z.number().min(400).max(1000),
      occupants: z.number().int().min(0).max(100),
      generation_l_s_person: z.number().min(0).max(0.03),
      ach: z.number().min(0).max(20),
      fan_ach: z.number().min(0).max(20),
      noise_ppm: z.number().min(0).max(40),
    }).partial().strict().optional(),
  }).strict()
  .refine((b) => Object.keys(b).length > 0, 'indica un cambio');

const date = z.string().refine((s) => !Number.isNaN(Date.parse(s)), 'fecha invalida');

export const rangeQuery = z.object({
  device_id: deviceId.optional(),
  from: date.optional(),
  to: date.optional(),
  last_minutes: z.coerce.number().positive().optional(),
  status: z.enum(STATUSES).optional(),
});

export const readingsQuery = rangeQuery.extend({
  limit: z.coerce.number().int().min(1).max(200000).default(500),
  offset: z.coerce.number().int().min(0).default(0),
  order: z.enum(['asc', 'desc']).default('asc'),
  scope: z.enum(['all', 'live']).default('all'),
});

export const alertsQuery = rangeQuery.extend({
  limit: z.coerce.number().int().min(1).max(10000).default(200),
});
