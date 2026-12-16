export interface Screen {
  width: number;
  height: number;
}

export const screens: readonly Screen[] = [
  { width: 390, height: 844 },
  { width: 1024, height: 768 },
  { width: 1440, height: 900 },
];

export function screenFor(width: number): Screen {
  return (
    screens.find((screen) => screen.width === width) ?? { width, height: 900 }
  );
}
