'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const DIR = path.join(__dirname, '..', 'scripts', '3ds2pkx');
const python = ['python3', 'python'].find(name => spawnSync(name, ['--version']).status === 0);

function run(code) {
  const result = spawnSync(python, ['-I', '-c', `import sys; sys.path.insert(0, sys.argv[1])\n${code}`, DIR], { encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr);
  return result.stdout.trim();
}

// Meowth's body (PTS_Def_BodyALW: texture where lit, texture + 2 * (shadow texture - 0.5) in shadow) and Venusaur's
// (PDC_Body_ShadowALW: texture where lit, times a bluish constant in shadow), as tev.program reads them from the ROM
const PROGRAMS = `
PTS = (((53743332, 768, 4, (0.3686, 0.3686, 0.3686, 0.0), 0), (268374003, 0, 3, (0.3686, 0.3686, 0.3686, 0.0), 0),
        (237113311, 1449984, 262147, (0.0, 0.0, 0.0, 0.0), 0), (267653107, 512, 4, (0.3686, 0.3686, 0.3686, 0.0), 0),
        (268374002, 8, 8, (0.3686, 0.3686, 0.3686, 0.0), 0), (268373999, 0, 1, (1.0, 1.0, 1.0, 0.0), 0)), 256, (0.0, 0.0, 0.0, 1.0))
PDC = (((240258787, 1057280, 65536, (0.0, 0.0, 0.0, 0.0), 0), (237965283, 1442304, 262145, (0.6941, 0.7686, 0.8196, 0.0), 0),
        (237244403, 512, 4, (0.0, 0.0, 0.0, 0.0), 0), (268374002, 8, 8, (0.0, 0.0, 0.0, 0.0), 0),
        (268374015, 0, 0, (0.6941, 0.7686, 0.8196, 0.0), 0), (268373999, 0, 1, (1.0, 1.0, 1.0, 0.0), 0)), 0, (0.0, 0.0, 0.0, 1.0))
`;

test('3DS shading: the combiner tells a cel-shaded body, and whether its shadow reads the shadow texture', { skip: !python }, () => {
  assert.deepEqual(JSON.parse(run(`
import shading, json
${PROGRAMS}
a, a1 = shading.shadow_of(PTS)
b, b1 = shading.shadow_of(PDC)
print(json.dumps([a is not None, a1, b is not None, b1]))
`)), [true, true, true, false]);
});

test('3DS shading: Meowth\'s painted neck shadow is drawn in its fur colour, its lines and other paint kept', { skip: !python }, () => {
  const [fur, neck, edge, line, paint] = JSON.parse(run(`
import shading, json
${PROGRAMS}
shadow, reads = shading.shadow_of(PTS)
# fur (shadow texture 104 101 104 darkens it to 191 180 160 in shadow), the disc under the head painted that shadow on
# a grey shadow texture, a texel halfway between, a black line, and the same colour as the disc that still darkens in
# shadow (paint of its own, not a painted shadow)
texels = [((239, 234, 208), (104, 101, 104))] * 300 + [((193, 182, 162), (127, 127, 127))] * 100 + \\
         [((216, 208, 185), (116, 114, 116))] * 4 + [((0, 0, 0), (127, 127, 127))] * 40 + [((193, 182, 162), (100, 100, 100))] * 4
px = bytes(c for (p, _q) in texels for c in p + (255,))
t1 = bytes(c for (_p, q) in texels for c in q + (255,))
n = len(texels)
bases = shading.plan(px, n, 1, t1, n, 1, shadow, reads)
out = shading.apply(px, n, 1, t1, n, 1, bases, shadow, reads)
print(json.dumps([list(out[i * 4:i * 4 + 3]) for i in (0, 300, 400, 404, 444)]))
`));
  assert.deepEqual(fur, [239, 234, 208]);
  assert.ok(neck.every((c, i) => Math.abs(c - fur[i]) <= 3), String(neck));
  assert.ok(edge.every((c, i) => Math.abs(c - fur[i]) <= 4), String(edge));
  assert.deepEqual(line, [0, 0, 0]);
  assert.deepEqual(paint, [193, 182, 162]);
});

test('3DS shading: lift() changes a shadow-textured body\'s colour texture, not a constant-shadowed one\'s', { skip: !python }, () => {
  assert.deepEqual(JSON.parse(run(`
import shading, json
${PROGRAMS}
shading.tev.program = lambda regs, m: regs
def tex(name, texels):
    return {'name': name, 'width': len(texels), 'height': 1, 'rgba_flipped': bytearray(c for p in texels for c in p + (255,))}
def mat(name, shader, units):
    return {'name': name, 'shader': shader, 'tex_coords': [{'name': u, 'mapping': 0, 'scale': (1.0, 1.0), 'rotation': 0.0,
            'translation': (0.0, 0.0)} for u in units]}
# Meowth's fur and painted neck shadow over its shadow texture; Venusaur's skin and its painted shade (Butterfree's
# wing dots are a shade like that, and must stay)
td = {'fur.tga': tex('Fur.tga', [(239, 234, 208)] * 300 + [(193, 182, 162)] * 100),
      'fur2.tga': tex('Fur2.tga', [(104, 101, 104)] * 300 + [(127, 127, 127)] * 100),
      'skin.tga': tex('Skin.tga', [(129, 193, 202)] * 300 + [(116, 173, 181)] * 100),
      'dummytex.tga': tex('DummyTex.tga', [(128, 128, 128)])}
mats = {'A': mat('A', 'PTS', ['Fur.tga', 'Fur2.tga']), 'B': mat('B', 'PDC', ['Skin.tga', 'DummyTex.tga'])}
done = shading.lift(mats, td, {'PTS': PTS, 'PDC': PDC})
# bytes, as the texture decoder gives: the bake keys its cache on them
print(json.dumps([sorted(done), list(td['fur.tga']['rgba_flipped'][1200:1203]), list(td['skin.tga']['rgba_flipped'][1200:1203]),
                  type(td['fur.tga']['rgba_flipped']).__name__]))
`)), [['fur.tga'], [239, 234, 208], [116, 173, 181], 'bytes']);
});

test('3DS shading: the converter lifts painted shadows before it grades the colours', { skip: !python }, () => {
  assert.equal(run(`
src = open(sys.argv[1] + '/convert.py', encoding='utf-8').read()
assert src.count('shading.lift(gf_mats, tex_dict, smoke_regs)') == 2
print('ok')
`), 'ok');
});
