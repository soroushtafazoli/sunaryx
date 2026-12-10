import en from './en';
import fa from './fa';

const keys = (o: object, prefix = ''): string[] =>
  Object.entries(o).flatMap(([k, v]) =>
    typeof v === 'object' && v !== null ? keys(v, `${prefix}${k}.`) : [`${prefix}${k}`],
  );

const vars = (s: string) => [...s.matchAll(/{{(\w+)}}/g)].map((m) => m[1]).sort();
const entries = (o: object): [string, string][] =>
  keys(o).map((k) => [
    k,
    k.split('.').reduce<unknown>((a, p) => (a as Record<string, unknown>)[p], o) as string,
  ]);

describe('messages', () => {
  it('fa and en have the same keys', () => {
    expect(keys(fa).sort()).toEqual(keys(en).sort());
  });

  it('interpolates the same variables in both languages', () => {
    const faMap = new Map(entries(fa));
    for (const [key, text] of entries(en)) expect(vars(faMap.get(key) ?? ''), key).toEqual(vars(text));
  });

  it('has no empty strings', () => {
    for (const [key, text] of [...entries(en), ...entries(fa)]) expect(text.trim(), key).not.toBe('');
  });
});
