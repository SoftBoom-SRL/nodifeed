import { transformSync } from '@babel/core';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { swipeAction } from '@/domain/swipe';

const drag = (translationX: number, translationY = 0, velocityX = 0, velocityY = 0) =>
  swipeAction({ translationX, translationY, velocityX, velocityY }, 'yes', 'no', 'pass');

test('a destra, a sinistra e in alto', () => {
  expect(drag(120)).toBe('yes');
  expect(drag(-120)).toBe('no');
  expect(drag(10, -120)).toBe('pass');
});

test('un gesto corto conta solo se è veloce e nella stessa direzione', () => {
  expect(drag(50)).toBeNull();
  expect(drag(50, 0, 1000)).toBe('yes');
  expect(drag(50, 0, -1000)).toBeNull();
  expect(drag(-50, 0, -1000)).toBe('no');
  expect(drag(0, -50, 0, -1000)).toBe('pass');
  expect(drag(0, 200)).toBeNull();
});

/**
 * Le funzioni scritte dentro a un worklet vengono spostate da React Compiler, che le chiama _temp:
 * sul telefono non sono più worklet e chiamarle fa chiudere l'app. Qui si compila come per iPhone.
 */
test('nessun worklet usa una funzione spostata dal compilatore', () => {
  const root = join(__dirname, '../..');
  const files = readdirSync(join(root, 'src'), { recursive: true, encoding: 'utf8' })
    .filter((f) => /\.tsx?$/.test(f) && !f.includes('__tests__'))
    .map((f) => join(root, 'src', f))
    .filter((f) => /worklet|reanimated|gesture-handler/.test(readFileSync(f, 'utf8')));
  expect(files.length).toBeGreaterThan(1);

  let worklets = 0;
  for (const filename of files) {
    const { code } = transformSync(readFileSync(filename, 'utf8'), {
      filename,
      babelrc: false,
      configFile: false,
      presets: [require.resolve('babel-preset-expo', { paths: [require.resolve('expo/package.json')] })],
      caller: {
        name: 'metro',
        bundler: 'metro',
        platform: 'ios',
        isDev: false,
        engine: 'hermes',
        supportsReactCompiler: true,
        projectRoot: root,
      } as never,
    })!;
    for (const [, names] of code!.matchAll(/__closure\s*=\s*\[([^\]]*)\]/g)) {
      worklets++;
      expect(`${filename}: ${names}`).not.toMatch(/\b_temp\d*\b/);
    }
  }
  expect(worklets).toBeGreaterThan(5);
});
