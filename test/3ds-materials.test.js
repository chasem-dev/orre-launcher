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

// convert.py's material rules on their own (the whole module needs the add-on), with tev.py's combiner: a program
// whose first stage takes the material's constant, its colour and its alpha, and whose others pass it on.
const SETUP = `
import ast, json, tev
src = open(sys.argv[1] + '/convert.py', encoding='utf-8').read()
want = {'_flat_plan', '_glows', '_pick_diffuse_texcoord'}
body = [n for n in ast.parse(src).body if isinstance(n, ast.FunctionDef) and n.name in want]
scope = {'tev': tev, 'SKIP_TEX_SUFFIXES': ('nor.tga', 'mask.tga')}
exec(compile(ast.Module(body=body, type_ignores=[]), 'convert.py', 'exec'), scope)
REGS = {'S': {0xC0: 0x000E000E, **{base: 0x000F000F for base in tev.STAGES[1:]}}}
def material(**fields):
    return dict({'fsh': 'S', 'constants': [(0.92, 0.80, 0.48, 1.0)], 'constant_of': [0]}, **fields)
def model(*names):
    return {'meshes': [{'submeshes': [{'name': n, 'positions': [(0, 0, 0)], 'triangles': [(0, 0, 0)]} for n in names]}]}
`;

test('3DS models: a material with no texture of its own is drawn in its constant colour (Golett\'s eyes)', { skip: !python }, () => {
  const plan = JSON.parse(run(`${SETUP}
dummy = [{'name': 'DummyTex.tga', 'mapping': 0}]
mats = {'EyeInc': material(tex_coords=dummy, alpha_test=True),           # Golett's and Golurk's glows: yellow
        'Body': material(tex_coords=[{'name': 'Body1.tga', 'mapping': 0}]),  # has its own texture: as it was
        'Haze': material(tex_coords=dummy, blend_enabled=True),          # blended: as it was
        'Unused': material(tex_coords=dummy)}                             # on no mesh
tex = {'dummytex.tga': {'width': 32}, 'body1.tga': {'width': 256}}
plan = scope['_flat_plan'](model('EyeInc', 'Body', 'Haze'), mats, tex, REGS)
print(json.dumps({k: [v[0], v[1]] for k, v in plan.items()}))
`));
  // its colour reads no light (the constant alone): drawn unlit, baked over its first coordinates
  assert.deepEqual(plan, { EyeInc: ['unlit', 0] });
});

test('3DS models: an added glow read through a sphere map is added at the strength its combiner gives it', { skip: !python }, () => {
  const glows = JSON.parse(run(`${SETUP}
sphere = [{'name': 'GlowEnv.tga', 'mapping': 2}]
added = dict(blend_enabled=True, blend_dst=1)
mats = {'Glow': material(tex_coords=sphere, constants=[(0.56, 0.56, 0.56, 0.5)], **added),  # Xurkitree's field
        'Picture': material(tex_coords=[{'name': 'GlowEnv.tga', 'mapping': 0}], **added),  # on its coordinates
        'Mixed': material(tex_coords=sphere, blend_enabled=True, blend_dst=7)}             # blended, not added
tex = {'glowenv.tga': {'width': 64}}
print(json.dumps(scope['_glows'](mats, tex, REGS, set(mats))))
`));
  assert.deepEqual(Object.keys(glows), ['Glow']);
  assert.ok(Math.abs(glows.Glow - 0.28) < 0.01, String(glows.Glow));
});

test('3DS models: a part shown only in some motions is drawn translucent, so its alpha hides it (Marshadow\'s flames)', { skip: !python }, () => {
  const made = JSON.parse(run(`
import ast, json
from types import SimpleNamespace
src = open(sys.argv[1] + '/convert.py', encoding='utf-8').read()
body = [n for n in ast.parse(src).body if isinstance(n, ast.FunctionDef) and n.name == '_material_of']
# every kind of material, as _drawn_material makes it: solid (line art times colours), cut out, or already translucent
kinds = {'solid': (False, None), 'cut': (False, 'cut'), 'blended': (True, None)}
scope = {'_drawn_material': lambda gf_mat, *rest: SimpleNamespace(is_translucent=kinds[gf_mat][0], fragment_blending=kinds[gf_mat][1])}
exec(compile(ast.Module(body=body, type_ignores=[]), 'convert.py', 'exec'), scope)
print(json.dumps({k: [scope['_material_of'](k, {}, {}, 256, hideable).is_translucent for hideable in (False, True)] for k in kinds}))
`));
  // a solid one ignored the alpha that hides it, and stood round Marshadow at rest; a cut-out one's alpha test hides it
  assert.deepEqual(made, { solid: [false, true], cut: [false, false], blended: [true, true] });
});
