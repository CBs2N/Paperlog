import type { WeatherId } from './types';

export interface WeatherMeta {
  id: WeatherId;
  label: string;
}

export const WEATHERS: readonly WeatherMeta[] = [
  { id: 'sunny', label: '晴' },
  { id: 'partly', label: '多云' },
  { id: 'cloudy', label: '阴' },
  { id: 'overcast', label: '霾' },
  { id: 'rain', label: '雨' },
  { id: 'storm', label: '雷雨' },
  { id: 'snow', label: '雪' },
  { id: 'fog', label: '雾' },
  { id: 'wind', label: '风' },
] as const;

const WEATHER_MAP = new Map<WeatherId, WeatherMeta>(WEATHERS.map((w) => [w.id, w]));

export function weatherLabel(id: WeatherId | null): string {
  return id ? WEATHER_MAP.get(id)?.label ?? '' : '';
}

export function weatherMeta(id: WeatherId | null): WeatherMeta | null {
  return id ? WEATHER_MAP.get(id) ?? null : null;
}
