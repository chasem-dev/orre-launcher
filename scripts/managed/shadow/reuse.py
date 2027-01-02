"""Share immutable packs with the last complete build until the update succeeds."""
import filecmp
import os
from pathlib import Path
import re
import subprocess
import sys


def places_stamp(project, previous, tools, stamp):
    # The scenery trace records absolute paths, including the release ID. Verify
    # the old stamp first, then compare those inputs in the newly staged tree.
    # Only the NEW checkout's approved fingerprint tool may run.
    trace = previous / 'preview/.places.inputs'
    current = project / 'preview/.places.inputs'
    if trace.is_symlink() or current.exists() or current.is_symlink():
        return None
    discs = {Path(os.environ[key]).resolve() for key in ('LEGACY_XD', 'LEGACY_COLO')}
    lines = []
    for line in trace.read_text(encoding='utf-8').splitlines():
        kind, _, name = line.partition(' ')
        old = Path(name)
        if kind not in ('d', 'f') or not old.is_absolute() or '..' in old.parts:
            return None
        resolved = old.resolve()
        if resolved in discs:
            lines.append(line)
            continue
        # Windows traces can use an 8.3 alias above the checkout. Resolve
        # that prefix only. A redirected input inside the tree is a miss.
        base = next((p for p in old.parents if p.name == previous.name), None)
        if base is None or base.resolve() != previous:
            return None
        part = old.relative_to(base)
        if resolved != previous / part:
            return None
        new = project / part
        if not part.parts or part.parts[0] not in ('src', 'preview') or new.resolve() != new:
            return None
        if kind == 'd':
            if sorted(os.listdir(old)) != sorted(os.listdir(new)):
                return None
        elif not old.is_file() or not new.is_file() or not filecmp.cmp(old, new, shallow=False):
            return None
        lines.append(kind + ' ' + os.path.normcase(str(new)))

    def fingerprint(inputs, versions):
        return subprocess.check_output([sys.executable, '-I', '-B', project / 'src/fingerprint.py',
                                        '--list', inputs, '=' + versions], text=True).strip()

    if not lines or fingerprint(trace, tools.replace(project.name, previous.name)) != stamp:
        return None
    with current.open('x', encoding='utf-8') as out:
        out.writelines(line + '\n' for line in lines)
    return fingerprint(current, tools)


def reuse(project, commit, name, key):
    if not re.fullmatch('[0-9a-f]{40}', commit) or name not in ('pokemon', 'walks', 'places'):
        return
    previous = project.parent / commit
    preview = previous / 'preview'
    source = preview / (name + '.bin')
    target = project / 'preview' / source.name
    stamp = preview / ('.' + name + '.sources')
    if (previous == project or preview.resolve() != preview or target.parent.resolve() != target.parent
            or target.exists() or (target.parent / stamp.name).exists() or source.is_symlink() or not source.is_file() or not source.stat().st_size
            or stamp.is_symlink() or source.stat().st_mtime_ns > stamp.stat().st_mtime_ns
            or (preview / '.launcher-build').read_text().strip() != commit):
        return
    saved = stamp.read_text().strip()
    if not re.fullmatch('[0-9a-f]{64}', saved):
        return
    if name == 'places':
        key = places_stamp(project, previous, key, saved)
    elif saved != key:
        return
    if not key:
        return
    # All three writers publish by rename. Never share a writable stamp or
    # overwrite a partial update. Drives without hard links rebuild normally.
    os.link(source, target)
    with (target.parent / stamp.name).open('x') as out:
        out.write(key + '\n')
    print('Reusing ' + target.name + ' from the installed version.')


if __name__ == '__main__':
    try:
        reuse(Path(sys.argv[1]).resolve(), *sys.argv[2:])
    except (OSError, ValueError, subprocess.CalledProcessError) as error:
        print('Rebuilding ' + sys.argv[3] + ' instead of reusing it: ' + str(error))
