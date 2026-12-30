export interface WeatherData {
  天空: string;
  降水: string;
  强度: string;
  风力: number;
  气温: number | '';
  能见度: string;
  特殊: string[];
}
export const weatherChoices: Record<'天空'|'降水'|'强度'|'能见度'|'环境', readonly string[]>;
export function readWeatherObject(raw: unknown): WeatherData | null;
export function sceneWeatherHint(chat: unknown[], chatId: string, source?: unknown[], swipe?: boolean, compressed?: (id: number) => boolean, frequency?: number): string;
