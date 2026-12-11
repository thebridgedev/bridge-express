import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * Supported versions (TBP-825): what the READMEs say bridge-express supports is what its peer and engine ranges
 * allow. CI installs, tests and boots the packed package on the oldest and newest Express major before a publish
 * (test-install.yml).
 */
const PACKAGE = join(__dirname, '..');
const pkg = JSON.parse(readFileSync(join(PACKAGE, 'package.json'), 'utf8')) as {
  peerDependencies: Record<string, string>;
  engines: { node: string };
};

/** The majors a caret range allows: `^4.0.0 || ^5.0.0` -> [4, 5]. */
export function majorsOf(range: string): number[] {
  return range.split('||').map((part) => {
    const match = /^\^(\d+)\.\d+\.\d+$/.exec(part.trim());
    if (match === null) throw new Error(`"${part.trim()}" is not a caret range; say in the README what it allows and teach this test`);
    return Number(match[1]);
  });
}

const spoken = (majors: number[]) => (majors.length === 1 ? String(majors[0]) : `${majors.slice(0, -1).join(', ')} and ${majors.at(-1)}`);

/** The line the READMEs must carry, worked out from package.json. */
export function supportedLine(peers: Record<string, string>, node: string): string {
  const express = peers['express'];
  if (express === undefined) throw new Error('bridge-express peers on express');
  const minimum = /^>=(\d+)\.(\d+)\.0$/.exec(node);
  if (minimum === null) throw new Error(`engines.node "${node}" is not ">=x.y.0"; teach this test`);
  return `**Supported versions:** Express ${spoken(majorsOf(express))}, on Node ${minimum[1]}.${minimum[2]} or later (peer range \`express ${express}\`; \`engines.node ${node}\`).`;
}

describe('supported versions', () => {
  it('works the line out from the ranges', () => {
    expect(supportedLine({ express: '^4.0.0 || ^5.0.0' }, '>=20.19.0')).toBe(
      '**Supported versions:** Express 4 and 5, on Node 20.19 or later (peer range `express ^4.0.0 || ^5.0.0`; `engines.node >=20.19.0`).',
    );
    expect(() => majorsOf('>=4')).toThrow(/not a caret range/);
  });

  it('supports the current major and the one before (Express 4 and 5)', () => {
    expect(majorsOf(pkg.peerDependencies['express'] as string)).toEqual(expect.arrayContaining([4, 5]));
  });

  it.each([['README.md', join(PACKAGE, 'README.md')], ['the repo README', join(PACKAGE, '..', 'README.md')]])('%s states the range package.json allows', (_name, path) => {
    expect(readFileSync(path, 'utf8')).toContain(supportedLine(pkg.peerDependencies, pkg.engines.node));
  });
});
