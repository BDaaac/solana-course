/** Как срывается печать каждого тома. Порядок совпадает с id новелл в catalog.json. */
export type Gesture =
  | { kind: "drag"; x: number; y: number }
  /** turns > 0 — по часовой стрелке. */
  | { kind: "turn"; turns: number }
  | { kind: "tap"; count: number }
  | { kind: "hold" };

export interface RitualInfo {
  title: string;
  hint: string;
  gesture: Gesture;
  /** Сколько раз по дороге звучит предмет. */
  steps: number;
}

export const RITUALS: RitualInfo[] = [
  { title: "Вытяните карту судьбы", hint: "Потяните среднюю карту вверх", gesture: { kind: "drag", x: 0, y: -1 }, steps: 4 },
  { title: "Ударьте в гонг", hint: "Нажмите три раза, пусть завидуют", gesture: { kind: "tap", count: 3 }, steps: 3 },
  { title: "Откупорьте эликсир", hint: "Потяните пробку вверх", gesture: { kind: "drag", x: 0, y: -1 }, steps: 6 },
  { title: "Откройте дверь", hint: "Потяните ручку влево, если не страшно", gesture: { kind: "drag", x: -1, y: 0 }, steps: 5 },
  { title: "Отмотайте время назад", hint: "Проведите круг против часовой стрелки или держите", gesture: { kind: "turn", turns: -1 }, steps: 12 },
  { title: "Поверните ключ", hint: "Проведите полкруга по часовой стрелке или держите", gesture: { kind: "turn", turns: 0.5 }, steps: 5 },
  { title: "Вставьте карту аккаунта", hint: "Потяните карту вниз, в терминал", gesture: { kind: "drag", x: 0, y: 1 }, steps: 6 },
  { title: "Вызовите лифт", hint: "Удерживайте, пока он едет", gesture: { kind: "hold" }, steps: 7 },
];
