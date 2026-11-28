#!/usr/bin/env python3
"""Stage the pinned Vidia browser worker overlay."""

import argparse
from hashlib import sha256
from pathlib import Path, PurePosixPath
import tarfile
import zipfile

PACKAGES = (
    (
        "Searge", "ComfyUI_Searge_LLM", "241d4c8d8243515cf19cab2d2ee051745fc5f592",
        "045914aa1e4d8873bf21cc71a63366127abaeeee4e69cd02946106346ea0294c",
        {"LICENSE", "README.md", "__init__.py", "Searge_LLM_Node.py", "requirements.txt", "web"},
    ),
    (
        "MMAudio", "ComfyUI-MMAudio", "8eaeb72edc3aaf2059b57f2d96a1f6f689f19ae2",
        "ef49adf755188cce1b9ea0e74c8e31282424adaec5b6c7bcaa52a369557e4fd2",
        {"LICENSE", "readme.md", "__init__.py", "nodes.py", "requirements.txt", "configs", "mmaudio"},
    ),
)


def stage(archive, nodes_dir, package):
    name, folder, revision, expected_sha, runtime_paths = package
    if archive.stat().st_size > 2 * 1024 * 1024:
        raise ValueError(f"{name} archive exceeds size limit")
    if sha256(archive.read_bytes()).hexdigest() != expected_sha:
        raise ValueError(f"{name} archive SHA-256 mismatch")
    target = nodes_dir / folder
    if target.exists() or target.is_symlink():
        raise ValueError(f"Already present: {target}")
    with tarfile.open(archive, "r:gz") as source:
        files = {}
        for member in source:
            path = PurePosixPath(member.name)
            if path.is_absolute() or ".." in path.parts or path.parts[0] != f"{folder}-{revision}":
                raise ValueError(f"Unexpected {name} archive path")
            relative = path.parts[1:]
            if not relative or relative[0] not in runtime_paths or member.isdir():
                continue
            if not member.isfile() or relative in files or member.size > 1024 * 1024:
                raise ValueError(f"Unsupported {name} archive member")
            with source.extractfile(member) as file:
                files[relative] = file.read()
    if {path[0] for path in files} != runtime_paths:
        raise ValueError(f"Incomplete {name} runtime archive")
    target.mkdir()
    for pieces, contents in sorted(files.items()):
        path = target.joinpath(*pieces)
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(contents)
    print(f"Packaged {folder}@{revision} ({len(files)} files)")


def stage_lark(wheel, root):
    expected_sha = "c2276486b02f0f1b90be155f2c8ba4a8e194d42775786db622faccd652d8e80c"
    if wheel.stat().st_size != 111036 or sha256(wheel.read_bytes()).hexdigest() != expected_sha:
        raise ValueError("Lark wheel SHA-256 or size mismatch")
    allowed = {"lark", "lark-1.2.2.dist-info"}
    target = root / "usr/local/lib/python3.10/dist-packages"
    with zipfile.ZipFile(wheel) as source:
        files = {}
        for member in source.infolist():
            path = PurePosixPath(member.filename)
            if path.is_absolute() or ".." in path.parts or path.parts[0] not in allowed:
                raise ValueError("Unexpected Lark wheel path")
            if not member.is_dir():
                files[path] = source.read(member)
    if target.exists() or target.is_symlink():
        raise ValueError(f"Already present: {target}")
    for path, contents in sorted(files.items()):
        path = target / path
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(contents)
    print(f"Packaged Lark 1.2.2 ({len(files)} files)")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("root", type=Path, help="new directory for the worker overlay")
    parser.add_argument("searge_archive", type=Path)
    parser.add_argument("mmaudio_archive", type=Path)
    parser.add_argument("lark_wheel", type=Path)
    args = parser.parse_args()
    args.root.mkdir()
    nodes = args.root / "opt/model-release/nodes"
    nodes.mkdir(parents=True)
    for archive, package in zip((args.searge_archive, args.mmaudio_archive), PACKAGES):
        stage(archive, nodes, package)
    stage_lark(args.lark_wheel, args.root)


if __name__ == "__main__":
    main()
