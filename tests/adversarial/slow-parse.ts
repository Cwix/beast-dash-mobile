import { blocksOf } from '../../src/core/markdown';

export const PATTERNS: Record<string, (n: number) => string> = {
  'open brackets': (n) => '['.repeat(n),
  'open images': (n) => '!['.repeat(n / 2),
  'open links': (n) => '[a](<b'.repeat(n / 6),
  'nested links': (n) => '['.repeat(n / 2) + '](x)'.repeat(n / 8),
  'star openers': (n) => '*a '.repeat(n / 3),
  'star pairs': (n) => '**a *b '.repeat(n / 7),
  'underscores': (n) => '_a_'.repeat(n / 3),
  'only stars': (n) => '*'.repeat(n),
  'stars and words': (n) => `${'*'.repeat(n / 2)}a${'*'.repeat(n / 4)}`,
  'tildes': (n) => '~~a ~b '.repeat(n / 7),
  'backticks growing': (n) => {
    let out = '';
    for (let i = 1; out.length < n; i++) out += `a${'`'.repeat(i)}`;
    return out;
  },
  'open code spans': (n) => '`a'.repeat(n / 2),
  'angle brackets': (n) => '<'.repeat(n),
  'open tags': (n) => '<a b="'.repeat(n / 6),
  'open comments': (n) => '<!--'.repeat(n / 4),
  'autolinks': (n) => 'http://a.b/('.repeat(n / 12),
  'www dots': (n) => `www.${'a.'.repeat(n / 2)}`,
  'emails': (n) => 'a@'.repeat(n / 2),
  'email run': (n) => `${'a.'.repeat(n / 2)}@`,
  'backslashes': (n) => '\\'.repeat(n),
  'spaces': (n) => `a${' '.repeat(n)}b`,
  'space lines': (n) => `a\n${' \n'.repeat(n / 2)}b`,
  'tabs': (n) => `-${'\t'.repeat(n)}a`,
  'quotes nested': (n) => `${'>'.repeat(Math.min(n, 100000))} a`,
  'quote stairs': (n) => Array.from({ length: Math.floor(Math.sqrt(n)) }, (_, i) => `${'> '.repeat(i / 2)}a`).join('\n'),
  'list stairs': (n) => Array.from({ length: Math.floor(Math.sqrt(n)) }, (_, i) => `${' '.repeat(i * 2)}- a`).join('\n'),
  'list on one line': (n) => `${'- '.repeat(n / 2)}a`,
  'list items': (n) => '- a\n'.repeat(n / 4),
  'loose list': (n) => '- a\n\n'.repeat(n / 5),
  'table columns': (n) => `${'|a'.repeat(n / 6)}|\n${'|-'.repeat(n / 6)}|\n${'|b'.repeat(n / 6)}|`,
  'table rows': (n) => `|a|b|\n|-|-|\n${'|c|d|\n'.repeat(n / 6)}`,
  'table header only': (n) => `${'|'.repeat(n)}\n|-|`,
  'table dashes': (n) => `a|b\n${'-'.repeat(n)}`,
  'reference titles': (n) => `[a]: b "${'\\"'.repeat(n / 2)}`,
  'references': (n) => '[a]: b\n'.repeat(n / 7),
  'open fence': (n) => `\`\`\`js\n${'x\n'.repeat(n / 2)}`,
  'fence marks': (n) => '```\n~~~\n'.repeat(n / 8),
  'setext': (n) => 'a\n='.repeat(n / 3),
  'hashes': (n) => `# a ${'#'.repeat(n)}b`,
  'paragraphs': (n) => 'some words here\n\n'.repeat(n / 17),
  'one long line': (n) => 'word '.repeat(n / 5),
  'one long word': (n) => 'x'.repeat(n),
  'slashes': (n) => ' /a'.repeat(n / 3),
  'picture paths': (n) => '/a/b.png '.repeat(n / 9),
  'almost pictures': (n) => `/${'a.png.'.repeat(n / 6)}x`,
  'entities': (n) => '&amp;'.repeat(n / 5),
  'nulls': (n) => '\0'.repeat(n),
};

const name = process.argv[2];
if (import.meta.main && name) {
  const build = PATTERNS[name]!;
  const budget = Number(process.argv[3]);
  for (let n = 256; n <= budget; n *= 2) {
    const text = build(n);
    const start = performance.now();
    try {
      blocksOf(text);
    } catch (error) {
      console.log(JSON.stringify({ n, thrown: String(error).slice(0, 80) }));
      process.exit(0);
    }
    console.log(JSON.stringify({ n, ms: Math.round(performance.now() - start) }));
  }
}
