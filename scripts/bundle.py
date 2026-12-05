"""Build the single loader and its test-only engine fixture."""
from pathlib import Path

root = Path(__file__).resolve().parents[1]
modules = ['settings', 'theme', 'core', 'yomitan', 'ai', 'ui', 'web', 'youtube']
parts = ['\n'.join(line.rstrip() for line in (root / 'modules' / (name + '.js')).read_text().splitlines()) for name in modules]
engine = 'async function startKikiEngine(gm, playerApi) {\n"use strict";\n' + '\n;\n'.join(parts) + '\n}\n'
loader = (root / 'scripts/loader.template.js').read_text()
assert loader.count('// __KIKI_ENGINE__') == 1
(root / 'loader.user.js').write_text(loader.replace('// __KIKI_ENGINE__', engine))
(root / 'test/js/engine.generated.js').write_text(engine)
print('Built loader.user.js and test/js/engine.generated.js')
