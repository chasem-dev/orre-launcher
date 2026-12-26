#!/usr/bin/env python3
"""Bring a persistent build tree up to date with a freshly prepared source tree.

usage: sync_tree.py [--invalidate GLOB]... SOURCE TREE NAME...

Copies each top-level NAME of SOURCE into TREE. A file whose contents are unchanged keeps its
modification time, so the engine's ninja build in TREE recompiles only what changed. Files it
copied on an earlier run that SOURCE no longer has are removed. Anything else in TREE, such as
TREE/build with the compiled engine, is left alone. TREE/.legacy-sync lists what it copied.

The engine's link step recompiles a host file only when the file itself or one of a few engine
headers is newer than its object, so a change to any other header would go unnoticed. When a
file other than a C or C++ source changes, the files matching each GLOB (relative to TREE) are
deleted so they are rebuilt. TREE/.legacy-invalidate marks that until it is done, so an
interrupted run still deletes them next time.
"""
import glob
import os
import shutil
import sys

CHUNK = 1 << 20


def same(a, b):
    try:
        if os.path.getsize(a) != os.path.getsize(b):
            return False
        with open(a, 'rb') as fa, open(b, 'rb') as fb:
            while True:
                x, y = fa.read(CHUNK), fb.read(CHUNK)
                if x != y:
                    return False
                if not x:
                    return True
    except OSError:
        return False


def files(source, names):
    for name in names:
        top = os.path.join(source, name)
        if os.path.islink(top) or not os.path.isdir(top):
            yield name
            continue
        for root, dirs, entries in os.walk(top):
            dirs.sort()
            rel = os.path.relpath(root, source)
            for d in list(dirs):
                if os.path.islink(os.path.join(root, d)):
                    entries.append(d)
                    dirs.remove(d)
            for entry in sorted(entries):
                yield os.path.join(rel, entry)


def place(src, dst):
    """Copy src to dst through a temporary file, with a fresh modification time."""
    parent = os.path.dirname(dst)
    if os.path.lexists(dst) and (os.path.islink(dst) or os.path.isdir(dst)):
        if os.path.isdir(dst) and not os.path.islink(dst):
            shutil.rmtree(dst)
        else:
            os.remove(dst)
    os.makedirs(parent, exist_ok=True)
    temp = dst + '.legacy-sync-new'
    if os.path.lexists(temp):
        os.remove(temp)
    if os.path.islink(src):
        os.symlink(os.readlink(src), temp)
    else:
        shutil.copyfile(src, temp)
        shutil.copymode(src, temp)
    os.replace(temp, dst)


def main():
    args, invalidate = sys.argv[1:], []
    while len(args) >= 2 and args[0] == '--invalidate':
        invalidate.append(args[1])
        args = args[2:]
    if len(args) < 3:
        sys.exit(__doc__)
    source, tree, names = os.path.abspath(args[0]), os.path.abspath(args[1]), args[2:]
    os.makedirs(tree, exist_ok=True)
    marker = os.path.join(tree, '.legacy-invalidate')
    listing = os.path.join(tree, '.legacy-sync')
    try:
        with open(listing, encoding='utf-8') as f:
            before = set(f.read().splitlines())
    except OSError:
        before = set()
    now = list(files(source, names))
    stale = []
    for rel in now:
        src, dst = os.path.join(source, rel), os.path.join(tree, rel)
        if os.path.islink(src):
            if os.path.islink(dst) and os.readlink(dst) == os.readlink(src):
                continue
        elif not os.path.islink(dst) and os.path.isfile(dst) and same(src, dst):
            if os.stat(src).st_mode & 0o777 != os.stat(dst).st_mode & 0o777:
                shutil.copymode(src, dst)
            continue
        stale.append(rel)
    gone = sorted(before - set(now), reverse=True)
    if invalidate and any(not rel.endswith(('.c', '.cpp')) for rel in stale + gone):
        open(marker, 'w').close()
    for rel in stale:
        place(os.path.join(source, rel), os.path.join(tree, rel))
    changed = len(stale)
    removed = 0
    for rel in gone:
        dst = os.path.join(tree, rel)
        if os.path.lexists(dst) and not os.path.isdir(dst) or os.path.islink(dst):
            os.remove(dst)
            removed += 1
            # Clear the folders that leaves empty, up to the tree.
            parent = os.path.dirname(dst)
            while parent != tree and os.path.isdir(parent) and not os.listdir(parent):
                os.rmdir(parent)
                parent = os.path.dirname(parent)
    deleted = 0
    if os.path.exists(marker):
        for pattern in invalidate:
            for path in glob.glob(os.path.join(tree, pattern)):
                os.remove(path)
                deleted += 1
        os.remove(marker)
    with open(listing + '.new', 'w', encoding='utf-8') as f:
        f.write(''.join(rel + '\n' for rel in now))
    os.replace(listing + '.new', listing)
    print(f'{tree}: {changed} of {len(now)} files changed, {removed} removed')
    if deleted:
        print(f'A header changed: {deleted} compiled host files will be rebuilt')


if __name__ == '__main__':
    main()
