"""End a test script that succeeded, without Python's own cleanup."""

from __future__ import annotations

import os
import sys
from collections.abc import Callable


def run_script(main: Callable[[], object]) -> None:
    """Run ``main``; a failure ends the script the normal way, with its traceback.

    After the last step a C extension sometimes crashes while the interpreter shuts down (exit code
    139), although every check passed. ``os._exit`` skips that round."""
    main()
    sys.stdout.flush()
    sys.stderr.flush()
    os._exit(0)
