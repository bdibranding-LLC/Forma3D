"""Resolve optional Windows collision helpers relative to this checkout."""
import ctypes
from pathlib import Path


def load_helper(filename, legacy_folder='contact-qa'):
    root = Path(__file__).resolve().parents[1]
    path = root / '.temp' / 'native' / filename
    if path.is_file():
        return ctypes.CDLL(str(path))
    # Existing studio installations may still use the previous local layout.
    legacy = root / 'backups' / legacy_folder / filename
    if legacy.is_file():
        return ctypes.CDLL(str(legacy))
    raise FileNotFoundError(f'Build {path} first. See docs/native-tests.md.')
